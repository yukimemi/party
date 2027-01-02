import type { Card } from "../../cards/cards.ts";
import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { chooseBet, choosePlay, type Play } from "./bot.ts";
import { isBust, isNatural, scoreOf, valueOf } from "./hand.ts";

/** What everybody starts with. */
export const START_CHIPS = 100;
/** The bets on offer, smallest first. Below the first, a seat sits the rest out. */
export const BETS = [10, 20, 50, 100] as const;
const DECKS = 6;
/** A fresh shoe before a hand could run it dry. */
const RESHUFFLE_AT = 80;

export type Outcome = "blackjack" | "win" | "push" | "lose" | "bust";

interface Seat {
  id: string;
  chips: number;
  /** Nothing yet, or sitting this hand out. */
  bet: number;
  hand: Card[];
  /** Nothing more to choose this hand. */
  done: boolean;
  /** How the latest hand went for it; it stays on the table, cards too, until the next deal. */
  outcome: Outcome | null;
  /** What the latest hand made of its chips. */
  net: number | null;
}

interface BlackjackState {
  seats: Seat[];
  /** The second card stays face down while the seats play. */
  dealer: Card[];
  /** What is left of the shoe. */
  shoe: Card[];
  phase: "bet" | "play" | "over";
  /** Seat whose choice it is while playing. */
  at: number;
  /** 1-based. */
  hand: number;
  hands: number;
  seconds: number;
  turn: number;
}

export interface SeatView {
  chips: number;
  bet: number;
  hand: Card[];
  done: boolean;
  outcome: Outcome | null;
  net: number | null;
}

export interface BlackjackView {
  seats: Record<string, SeatView>;
  /** Null for the card still face down. */
  dealer: (Card | null)[];
  phase: BlackjackState["phase"];
  hand: number;
  hands: number;
  /** Whose choice it is while playing. */
  at: string | null;
  /** What you can bet right now. */
  bets: number[];
  canDouble: boolean;
}

export interface Settlement {
  outcome: Outcome;
  /** Won or lost, against the bet. */
  net: number;
  chips: number;
}

export type BlackjackEvent =
  | { type: "begin"; of: number }
  | { type: "bet"; by: string; amount: number }
  | { type: "shuffle" }
  /** Everybody's first two cards, and the dealer's face-up one. */
  | { type: "deal"; cards: Record<string, Card[]>; up: Card }
  | { type: "natural"; by: string }
  | { type: "hit"; by: string; card: Card }
  | { type: "double"; by: string; card: Card }
  | { type: "stand"; by: string }
  | { type: "bust"; by: string }
  /** `dealer` is its whole hand by then: a phone that just came back may have missed the deal. */
  | { type: "reveal"; dealer: Card[] }
  | { type: "draw"; dealer: Card[] }
  | { type: "settle"; results: Record<string, Settlement>; dealer: number }
  | { type: "next"; hand: number }
  | { type: "over" };

export type BlackjackMove = { t: "bet"; amount: number } | { t: Play };

const EVENT_MS: Record<BlackjackEvent["type"], number> = {
  begin: 1700,
  bet: 300,
  shuffle: 1300,
  deal: 0,
  natural: 1300,
  hit: 650,
  double: 1100,
  stand: 450,
  bust: 1200,
  reveal: 1000,
  draw: 800,
  settle: 2600,
  next: 1300,
  over: 1000,
};
const DEAL_CARD_MS = 140;

const newShoe = (rng: () => number) => shuffled(Array.from({ length: DECKS * 52 }, (_, i) => i % 52), rng);

function draw(state: BlackjackState, rng: () => number): Card {
  // Only a table of very long hands gets here; six decks hide the repeat.
  if (!state.shoe.length) state.shoe = newShoe(rng);
  return state.shoe.pop()!;
}

export const betsFor = (chips: number) => BETS.filter((bet) => bet <= chips);
const canPlay = (seat: Seat) => seat.chips >= BETS[0];
const canDouble = (seat: Seat) => seat.hand.length === 2 && seat.chips >= seat.bet;
const inHand = (state: BlackjackState) => state.seats.filter((s) => s.bet > 0);
const betting = (state: BlackjackState) =>
  state.phase === "bet" ? state.seats.filter((s) => s.bet === 0 && canPlay(s)) : [];

function settle(seat: Seat, dealer: readonly Card[]): Settlement {
  const mine = scoreOf(seat.hand).total;
  const theirs = scoreOf(dealer).total;
  const [outcome, back]: [Outcome, number] =
    mine > 21
      ? ["bust", 0]
      : isNatural(seat.hand)
        ? isNatural(dealer)
          ? ["push", seat.bet]
          : ["blackjack", seat.bet * 2.5]
        : isNatural(dealer)
          ? ["lose", 0]
          : theirs > 21 || mine > theirs
            ? ["win", seat.bet * 2]
            : mine === theirs
              ? ["push", seat.bet]
              : ["lose", 0];
  seat.chips += back;
  seat.outcome = outcome;
  seat.net = back - seat.bet;
  return { outcome, net: seat.net, chips: seat.chips };
}

/** The dealer plays, everybody is paid, and the next hand opens, if there is one. */
function finish(state: BlackjackState, rng: () => number): BlackjackEvent[] {
  const events: BlackjackEvent[] = [{ type: "reveal", dealer: [...state.dealer] }];
  // Nobody left to beat: the dealer keeps what it has.
  const contested = inHand(state).some((s) => !isBust(s.hand) && !isNatural(s.hand));
  if (contested)
    while (scoreOf(state.dealer).total < 17) {
      state.dealer.push(draw(state, rng));
      events.push({ type: "draw", dealer: [...state.dealer] });
    }
  const results = Object.fromEntries(inHand(state).map((s) => [s.id, settle(s, state.dealer)]));
  events.push({ type: "settle", results, dealer: scoreOf(state.dealer).total });
  state.turn++;
  if (state.hand >= state.hands || !state.seats.some(canPlay)) {
    state.phase = "over";
    return [...events, { type: "over" }];
  }
  state.hand++;
  state.phase = "bet";
  for (const seat of state.seats) Object.assign(seat, { bet: 0, done: false });
  return [...events, { type: "next", hand: state.hand }];
}

/** Hands the choice to the next seat still playing, or to the dealer. */
function onward(state: BlackjackState, rng: () => number): BlackjackEvent[] {
  state.turn++;
  const next = state.seats.findIndex((s, i) => i > state.at && s.bet > 0 && !s.done);
  if (next < 0) return finish(state, rng);
  state.at = next;
  return [];
}

function deal(state: BlackjackState, rng: () => number): BlackjackEvent[] {
  const events: BlackjackEvent[] = [];
  if (state.shoe.length < RESHUFFLE_AT) {
    state.shoe = newShoe(rng);
    events.push({ type: "shuffle" });
  }
  for (const seat of state.seats) Object.assign(seat, { hand: [], outcome: null, net: null });
  state.dealer = [];
  const seats = inHand(state);
  for (let round = 0; round < 2; round++) {
    for (const seat of seats) seat.hand.push(draw(state, rng));
    state.dealer.push(draw(state, rng));
  }
  state.phase = "play";
  state.at = -1;
  events.push({ type: "deal", cards: Object.fromEntries(seats.map((s) => [s.id, [...s.hand]])), up: state.dealer[0] });
  for (const seat of seats)
    if (isNatural(seat.hand)) {
      seat.done = true;
      events.push({ type: "natural", by: seat.id });
    }
  // The dealer peeks under a ten or an ace; with a natural nobody gets to choose.
  if (valueOf(state.dealer[0]) >= 10 && isNatural(state.dealer)) {
    for (const seat of seats) seat.done = true;
    return [...events, ...finish(state, rng)];
  }
  return [...events, ...onward(state, rng)];
}

function bet(state: BlackjackState, seat: Seat, amount: number, rng: () => number): BlackjackEvent[] {
  seat.bet = amount;
  seat.chips -= amount;
  const events: BlackjackEvent[] = [{ type: "bet", by: seat.id, amount }];
  return betting(state).length ? events : [...events, ...deal(state, rng)];
}

function play(state: BlackjackState, seat: Seat, choice: Play, rng: () => number): BlackjackEvent[] {
  const events: BlackjackEvent[] = [];
  if (choice === "stand") {
    seat.done = true;
    events.push({ type: "stand", by: seat.id });
  } else {
    if (choice === "double") {
      seat.chips -= seat.bet;
      seat.bet *= 2;
      seat.done = true;
    }
    const card = draw(state, rng);
    seat.hand.push(card);
    events.push({ type: choice, by: seat.id, card });
    const { total } = scoreOf(seat.hand);
    if (total > 21) events.push({ type: "bust", by: seat.id });
    // Nothing to gain from another card.
    if (total >= 21) seat.done = true;
  }
  if (!seat.done) {
    state.turn++;
    return events;
  }
  return [...events, ...onward(state, rng)];
}

export const blackjack: GameRules<BlackjackState, BlackjackView, BlackjackEvent> = {
  name: "ブラックジャック",
  summary: "ディーラーより21に近づけろ。引きすぎたらバースト!",
  howTo: {
    goal: "決まった回数の勝負のあと、チップをいちばん多く持っている。",
    flow: [
      "まずチップを賭ける。配られた2枚を見て、ディーラーと勝負",
      "ヒットで1枚引き、スタンドで止める。21を超えたらバースト",
      "ダブルは賭けを倍にして、1枚だけ引く",
      "ディーラーより21に近ければ勝ち。最初の2枚で21なら1.5倍",
    ],
  },
  icon: "🂡",
  bots: true,
  takeover: true,
  options: [
    {
      key: "hands",
      name: "勝負の回数",
      hint: `全員${START_CHIPS}チップから。最後にチップの多い人が勝ち`,
      initial: 5,
      choices: [[3, "3回"], [5, "5回"], [8, "8回"]],
    },
    { key: "seconds", name: "持ち時間", hint: "時間がくると、いちばん安く賭けるかスタンドする", initial: 0, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
  ],
  seats: () => ({ min: 2, max: 8 }),

  start(ids, { hands, seconds }, { rng }) {
    const state: BlackjackState = {
      seats: ids.map((id) => ({ id, chips: START_CHIPS, bet: 0, hand: [], done: false, outcome: null, net: null })),
      dealer: [],
      shoe: newShoe(rng),
      phase: "bet",
      at: 0,
      hand: 1,
      hands,
      seconds,
      turn: 0,
    };
    return { state, events: [{ type: "begin", of: hands }] };
  },

  move(state, id, move, { rng }): BlackjackEvent[] | Refusal {
    const { t, amount } = (move ?? {}) as Partial<Record<string, unknown>>;
    if (state.phase === "bet") {
      const seat = betting(state).find((s) => s.id === id);
      if (!seat) return "notYourTurn";
      return t === "bet" && betsFor(seat.chips).includes(amount as (typeof BETS)[number])
        ? bet(state, seat, amount as number, rng)
        : "badMove";
    }
    const seat = state.seats[state.at];
    if (state.phase !== "play" || seat.id !== id) return "notYourTurn";
    if (t === "hit" || t === "stand" || (t === "double" && canDouble(seat))) return play(state, seat, t, rng);
    return "badMove";
  },

  act(state, id, { rng, isCpu }, late) {
    const careful = late && !isCpu(id);
    if (state.phase === "bet") {
      const seat = state.seats.find((s) => s.id === id)!;
      const bets = betsFor(seat.chips);
      return bet(state, seat, careful ? bets[0] : chooseBet(bets, rng), rng);
    }
    const seat = state.seats[state.at];
    return play(state, seat, careful ? "stand" : choosePlay(seat.hand, state.dealer[0], canDouble(seat)), rng);
  },

  waiting: (state) =>
    state.phase === "bet" ? betting(state).map((s) => s.id) : state.phase === "play" ? [state.seats[state.at].id] : [],
  inPlay: ({ seats }, id) => seats.some((s) => s.id === id && (s.bet > 0 || canPlay(s))),
  turn: ({ turn }) => turn,
  limit: ({ seconds }) => (seconds ? { ms: seconds * 1000 } : null),
  track: ({ hand, hands }) => (hand >= hands ? "pinch" : "battle"),
  eventMs: (event) =>
    event.type === "deal" ? 400 + DEAL_CARD_MS * 2 * (Object.keys(event.cards).length + 1) : EVENT_MS[event.type],

  result(state) {
    if (state.phase !== "over") return null;
    const { length } = state.seats;
    return rank(state.seats.map((s) => ({ id: s.id, points: s.chips }))).map((s) => ({ ...s, points: length - s.place }));
  },

  view(state, id) {
    const mine = state.seats.find((s) => s.id === id);
    const acting = state.phase === "play" ? state.seats[state.at] : null;
    return {
      seats: Object.fromEntries(
        state.seats.map(({ id, chips, bet, hand, done, outcome, net }): [string, SeatView] => [
          id,
          { chips, bet, hand: [...hand], done, outcome, net },
        ]),
      ),
      dealer: state.dealer.map((card, i) => (i === 1 && state.phase === "play" ? null : card)),
      phase: state.phase,
      hand: state.hand,
      hands: state.hands,
      at: acting?.id ?? null,
      bets: mine && betting(state).includes(mine) ? betsFor(mine.chips) : [],
      canDouble: acting !== null && acting === mine && canDouble(mine),
    };
  },
};

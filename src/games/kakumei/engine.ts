import { type Card, isJoker, shuffledDeck, type Suit, TOP_RANK } from "../../cards/cards.ts";
import { DIAMOND_3, sortHand, SPADE_3, strength } from "./cards.ts";
import {
  type Field,
  type Illegal,
  isSingleJoker,
  nextNumberLock,
  nextSuitLock,
  type Play,
  resolvePlay,
} from "./plays.ts";
import type { Rules } from "./options.ts";

export interface Seat {
  id: string;
  hand: Card[];
}

export interface TrickPlay extends Play {
  by: string;
}

export interface Pending {
  kind: "give" | "discard";
  seat: number;
  max: number;
}

export interface Exchange {
  /** Seat that picks what to give back, and who receives it. */
  rich: number;
  poor: number;
  count: number;
  done: boolean;
}

export interface Game {
  rules: Rules;
  phase: "exchange" | "play" | "over";
  seats: Seat[];
  turn: number;
  dir: 1 | -1;
  trick: TrickPlay[];
  lastPlayer: number;
  passed: boolean[];
  revolution: boolean;
  elevenBack: boolean;
  suitLock: Suit[] | null;
  numberLock: boolean;
  /** Choices owed by whoever just played, resolved before the turn moves. */
  pending: Pending[];
  /** What happens to the trick once `pending` is empty. */
  after: { cut: boolean; skip: number } | null;
  exchanges: Exchange[];
  /** Seats that went out, best first. */
  finished: number[];
  /** Seats dropped to the bottom, worst first. */
  fallen: number[];
  /** Last round's winner, who falls on losing first place. */
  champion: number | null;
  /** Last round's order upside down: the standings if its loser, listed first, wins. */
  uprising: number[] | null;
}

export type KakumeiEvent =
  | { type: "deal" }
  | { type: "exchange"; from: string; to: string; count: number }
  | ({ type: "play" } & TrickPlay)
  | { type: "pass"; by: string }
  | { type: "stairs"; by: string; count: number }
  | { type: "spade3"; by: string }
  | { type: "revolution"; by: string; on: boolean }
  | { type: "elevenBack"; by: string; on: boolean }
  | { type: "suitLock"; suits: Suit[] }
  | { type: "numberLock" }
  | { type: "reverse"; by: string }
  | { type: "skip"; by: string; count: number }
  | { type: "eightCut"; by: string }
  | { type: "give"; by: string; to: string; count: number }
  | { type: "discard"; by: string; cards: Card[] }
  | { type: "lastCard"; by: string }
  | { type: "finish"; by: string; place: number }
  | { type: "foul"; by: string }
  | { type: "fallen"; by: string }
  | { type: "gekokujo"; by: string }
  | { type: "clear"; leader: string }
  | { type: "over" };

export type Refusal = Illegal | "notYourTurn" | "badCards" | "mustLead";

export const isReversed = (g: Pick<Game, "revolution" | "elevenBack">) =>
  g.revolution !== g.elevenBack;

export const fieldOf = (game: Game): Field => ({
  rules: game.rules,
  top: game.trick.at(-1) ?? null,
  reversed: isReversed(game),
  suitLock: game.suitLock,
  numberLock: game.numberLock,
});

const isOut = (game: Game, seat: number) =>
  game.finished.includes(seat) || game.fallen.includes(seat);

const step = (game: Game, seat: number, by = 1) => {
  const n = game.seats.length;
  return (((seat + game.dir * by) % n) + n) % n;
};

function nextActive(game: Game, seat: number): number {
  let s = step(game, seat);
  while (isOut(game, s)) s = step(game, s);
  return s;
}

function take(seat: Seat, cards: readonly Card[]): boolean {
  const chosen = new Set(cards);
  if (chosen.size !== cards.length) return false;
  if (!cards.every((c) => seat.hand.includes(c))) return false;
  seat.hand = seat.hand.filter((c) => !chosen.has(c));
  return true;
}

/**
 * Deals a round. `previous` is last round's order, best first, and is only
 * passed when the same people are still seated.
 */
export function startRound(
  ids: readonly string[],
  rules: Rules,
  previous: readonly string[] | null,
  rng: () => number,
): { game: Game; events: KakumeiEvent[] } {
  const seats: Seat[] = ids.map((id) => ({ id, hand: [] }));
  const offset = Math.floor(rng() * seats.length);
  shuffledDeck(rules.jokers, rng).forEach((card, i) => {
    seats[(i + offset) % seats.length].hand.push(card);
  });
  const order = previous?.map((id) => ids.indexOf(id)) ?? null;
  const game: Game = {
    rules,
    phase: "play",
    seats,
    turn: order
      ? order[order.length - 1]
      : seats.findIndex((s) => s.hand.includes(DIAMOND_3)),
    dir: 1,
    trick: [],
    lastPlayer: -1,
    passed: seats.map(() => false),
    revolution: false,
    elevenBack: false,
    suitLock: null,
    numberLock: false,
    pending: [],
    after: null,
    exchanges: [],
    finished: [],
    fallen: [],
    champion: order ? order[0] : null,
    uprising: order?.toReversed() ?? null,
  };
  const events: KakumeiEvent[] = [{ type: "deal" }];

  if (order && rules.exchange) {
    const n = order.length;
    const pairs =
      n >= 4
        ? [
            { rich: order[0], poor: order[n - 1], count: 2 },
            { rich: order[1], poor: order[n - 2], count: 1 },
          ]
        : [{ rich: order[0], poor: order[n - 1], count: 1 }];
    for (const { rich, poor, count } of pairs) {
      const best = sortHand(seats[poor].hand).slice(-count);
      take(seats[poor], best);
      seats[rich].hand.push(...best);
      game.exchanges.push({ rich, poor, count, done: false });
      events.push({ type: "exchange", from: seats[poor].id, to: seats[rich].id, count });
    }
    game.phase = "exchange";
  }
  return { game, events };
}

/** The seats the game is waiting for. */
export function waitingSeats(game: Game): number[] {
  if (game.phase === "over") return [];
  if (game.phase === "exchange")
    return game.exchanges.filter((e) => !e.done).map((e) => e.rich);
  return [game.pending[0]?.seat ?? game.turn];
}

export function returnCards(
  game: Game,
  seat: number,
  cards: readonly Card[],
): KakumeiEvent[] | Refusal {
  const exchange = game.exchanges.find((e) => e.rich === seat && !e.done);
  if (game.phase !== "exchange" || !exchange) return "notYourTurn";
  if (cards.length !== exchange.count || !take(game.seats[seat], cards)) return "badCards";
  game.seats[exchange.poor].hand.push(...cards);
  exchange.done = true;
  if (game.exchanges.every((e) => e.done)) game.phase = "play";
  return [
    {
      type: "exchange",
      from: game.seats[seat].id,
      to: game.seats[exchange.poor].id,
      count: exchange.count,
    },
  ];
}

/** Going out on a joker, an 8, or the strongest rank is a foul when enabled. */
export function isFoulFinish(play: Play, rules: Rules, reversed: boolean): boolean {
  if (!rules.forbiddenFinish) return false;
  if (play.cards.some(isJoker)) return true;
  if (rules.eightCut && play.ranks.includes(8)) return true;
  return play.ranks.some((r) => strength(r, reversed) === TOP_RANK);
}

export function playCards(
  game: Game,
  seat: number,
  cards: readonly Card[],
): KakumeiEvent[] | Refusal {
  if (game.phase !== "play" || game.pending.length || game.turn !== seat) return "notYourTurn";
  const { rules } = game;
  const field = fieldOf(game);
  const player = game.seats[seat];
  if (new Set(cards).size !== cards.length || !cards.every((c) => player.hand.includes(c)))
    return "badCards";
  const play = resolvePlay(cards, field);
  if (typeof play === "string") return play;
  take(player, cards);

  const by = player.id;
  const count = (rank: number) => play.ranks.filter((r) => r === rank).length;
  const events: KakumeiEvent[] = [{ type: "play", ...play, by }];

  const hadLock = game.suitLock !== null;
  game.suitLock = nextSuitLock(play, field);
  const hadNumberLock = game.numberLock;
  game.numberLock = nextNumberLock(play, field);
  game.trick.push({ ...play, by });
  game.lastPlayer = seat;
  if (!rules.passLock) game.passed.fill(false);

  const spade3 = isSingleJoker(field.top) && play.cards[0] === SPADE_3;
  if (spade3) events.push({ type: "spade3", by });
  if (play.kind === "stairs") events.push({ type: "stairs", by, count: cards.length });
  if (
    rules.revolution &&
    cards.length >= 4 &&
    (play.kind === "group" || rules.stairRevolution)
  ) {
    game.revolution = !game.revolution;
    events.push({ type: "revolution", by, on: game.revolution });
  }
  if (rules.elevenBack && count(11)) {
    game.elevenBack = !game.elevenBack;
    events.push({ type: "elevenBack", by, on: game.elevenBack });
  }
  const eight = rules.eightCut && count(8) > 0;
  if (!eight && !spade3) {
    if (game.suitLock && !hadLock) events.push({ type: "suitLock", suits: game.suitLock });
    if (game.numberLock && !hadNumberLock) events.push({ type: "numberLock" });
  }
  if (rules.nineReverse && count(9)) {
    game.dir = game.dir === 1 ? -1 : 1;
    events.push({ type: "reverse", by });
  }
  const skip = rules.fiveSkip ? count(5) : 0;
  if (eight) events.push({ type: "eightCut", by });

  if (player.hand.length === 0) {
    settle(game, seat, isFoulFinish(play, rules, field.reversed), events);
  } else {
    if (rules.sevenGive && count(7)) game.pending.push({ kind: "give", seat, max: count(7) });
    if (rules.tenDiscard && count(10))
      game.pending.push({ kind: "discard", seat, max: count(10) });
    if (player.hand.length === 1) events.push({ type: "lastCard", by });
  }
  game.after = { cut: eight || spade3, skip };
  proceed(game, seat, events);
  return events;
}

/** Answers a 7-give or 10-discard with up to the owed number of cards. */
export function settlePending(
  game: Game,
  seat: number,
  cards: readonly Card[],
): KakumeiEvent[] | Refusal {
  const pending = game.pending[0];
  if (game.phase !== "play" || pending?.seat !== seat) return "notYourTurn";
  const player = game.seats[seat];
  if (cards.length > pending.max || !take(player, cards)) return "badCards";
  game.pending.shift();

  const events: KakumeiEvent[] = [];
  if (cards.length) {
    if (pending.kind === "give") {
      const to = game.seats[nextActive(game, seat)];
      to.hand.push(...cards);
      events.push({ type: "give", by: player.id, to: to.id, count: cards.length });
    } else {
      events.push({ type: "discard", by: player.id, cards: [...cards] });
    }
    if (player.hand.length === 0) {
      game.pending = [];
      settle(game, seat, false, events);
    } else if (player.hand.length === 1) {
      events.push({ type: "lastCard", by: player.id });
    }
  }
  proceed(game, seat, events);
  return events;
}

export function pass(game: Game, seat: number): KakumeiEvent[] | Refusal {
  if (game.phase !== "play" || game.pending.length || game.turn !== seat) return "notYourTurn";
  if (!game.trick.length) return "mustLead";
  game.passed[seat] = true;
  const events: KakumeiEvent[] = [{ type: "pass", by: game.seats[seat].id }];
  game.after = { cut: false, skip: 0 };
  proceed(game, seat, events);
  return events;
}

/** Records a seat going out, plus whatever that does to everyone else. */
function settle(game: Game, seat: number, foul: boolean, events: KakumeiEvent[]) {
  const by = game.seats[seat].id;
  if (foul) {
    game.fallen.push(seat);
    events.push({ type: "foul", by });
  } else {
    game.finished.push(seat);
    events.push({ type: "finish", by, place: game.finished.length });
    const { champion, uprising } = game;
    if (
      game.rules.gekokujo &&
      game.seats.length >= 3 &&
      game.finished.length === 1 &&
      uprising?.[0] === seat
    ) {
      game.finished = [...uprising];
      game.fallen = [];
      game.phase = "over";
      events.push({ type: "gekokujo", by }, { type: "over" });
      return;
    }
    if (
      game.rules.miyakoOchi &&
      game.seats.length >= 3 &&
      game.finished.length === 1 &&
      champion !== null &&
      !isOut(game, champion)
    ) {
      game.fallen.push(champion);
      events.push({ type: "fallen", by: game.seats[champion].id });
    }
  }
  const left = game.seats.map((_, i) => i).filter((i) => !isOut(game, i));
  if (left.length <= 1) {
    game.finished.push(...left);
    game.phase = "over";
    events.push({ type: "over" });
  }
}

/** Moves the turn on, or clears the table, once nothing is owed. */
function proceed(game: Game, seat: number, events: KakumeiEvent[]) {
  if (game.phase === "over" || game.pending.length || !game.after) return;
  const { cut, skip } = game.after;
  game.after = null;
  if (cut) return clear(game, seat, events);

  let toSkip = skip;
  let s = step(game, seat);
  // Coming back round to whoever played last means nobody beat them.
  while (s !== game.lastPlayer) {
    if (!isOut(game, s) && !game.passed[s]) {
      if (toSkip === 0) {
        if (skip) events.push({ type: "skip", by: game.seats[seat].id, count: skip });
        game.turn = s;
        return;
      }
      toSkip--;
    }
    s = step(game, s);
  }
  if (skip) events.push({ type: "skip", by: game.seats[seat].id, count: skip });
  clear(game, game.lastPlayer, events);
}

function clear(game: Game, leader: number, events: KakumeiEvent[]) {
  game.trick = [];
  game.passed.fill(false);
  game.suitLock = null;
  game.numberLock = false;
  game.elevenBack = false;
  game.lastPlayer = -1;
  game.turn = isOut(game, leader) ? nextActive(game, leader) : leader;
  events.push({ type: "clear", leader: game.seats[game.turn].id });
}

/** Final order, best first. Only meaningful once the round is over. */
export const finalOrder = (game: Game): string[] =>
  [...game.finished, ...game.fallen.toReversed()].map((s) => game.seats[s].id);

export const TITLES = ["大富豪", "富豪", "平民", "貧民", "大貧民"] as const;
export type Title = (typeof TITLES)[number];

export function titleFor(place: number, total: number): Title {
  if (place === 0) return "大富豪";
  if (place === total - 1) return "大貧民";
  if (total >= 4 && place === 1) return "富豪";
  if (total >= 4 && place === total - 2) return "貧民";
  return "平民";
}

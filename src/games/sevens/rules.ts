import { type Card, isJoker, JOKER, shuffledDeck, suitOf, type Suit } from "../../cards/cards.ts";
import type { GameRules, Refusal } from "../../game/module.ts";
import { choose } from "./bot.ts";
import { cardAt, KING, numberOf, type Rows, spotsIn, SUITS } from "./rows.ts";

interface Seat {
  id: string;
  hand: Card[];
  /** Passes it can still afford. */
  passes: number;
}

interface SevensState {
  seats: Seat[];
  rows: Rows;
  tunnel: boolean;
  /** Cards that went down in the latest move. */
  fresh: Card[];
  /** Who emptied their hand, in order. */
  done: string[];
  /** Who ran out of passes, in order. */
  fallen: string[];
  /** Seat whose turn it is. */
  at: number;
  seconds: number;
  turn: number;
}

export interface SeatView {
  cards: number;
  passes: number;
  /** 1-based once it is settled. */
  place: number | null;
  fallen: boolean;
}

export interface SevensView {
  seats: Record<string, SeatView>;
  hand: Card[];
  rows: Rows;
  /** Cards that could go down now. */
  spots: Card[];
  fresh: Card[];
  tunnel: boolean;
}

export type SevensEvent =
  | { type: "deal" }
  | { type: "sevens"; first: string }
  | { type: "lay"; by: string; card: Card }
  /** `from` had to lay `card` and took the joker for it. */
  | { type: "joker"; by: string; card: Card; from: string }
  | { type: "pass"; by: string; left: number }
  | { type: "drop"; by: string; cards: Card[]; joker: boolean }
  /** A row came to one end, and now grows back from `spot`. */
  | { type: "tunnel"; spot: Card }
  | { type: "row"; suits: Suit[] }
  | { type: "lastCard"; by: string }
  | { type: "finish"; by: string; place: number }
  | { type: "over" };

export type SevensMove =
  | { t: "lay"; card: Card }
  /** Plays the joker as `card`. */
  | { t: "joker"; card: Card }
  | { t: "pass" };

const EVENT_MS: Record<SevensEvent["type"], number> = {
  deal: 1700,
  sevens: 1500,
  lay: 520,
  joker: 2100,
  pass: 520,
  drop: 2300,
  tunnel: 1400,
  row: 1400,
  lastCard: 800,
  finish: 1700,
  over: 900,
};

const sorted = (hand: readonly Card[]) => [...hand].sort((a, b) => suitOf(a) - suitOf(b) || numberOf(a) - numberOf(b));
const isOut = ({ done, fallen }: SevensState, id: string) => done.includes(id) || fallen.includes(id);
const stillIn = (state: SevensState) => state.seats.filter((s) => !isOut(state, s.id));
const isOver = (state: SevensState) => stillIn(state).length < 2;
const spotsOf = ({ rows, tunnel }: SevensState) => spotsIn(rows, tunnel);

/** Everybody from first to last; whoever is still in comes before those who fell. */
const orderOf = (state: SevensState) => [
  ...state.done,
  ...stillIn(state).map((s) => s.id),
  ...state.fallen.toReversed(),
];

/** Puts cards on the table, and tells what that did to the rows. */
function put(state: SevensState, by: string, cards: readonly Card[]): SevensEvent[] {
  const { rows } = state;
  const reached = (suit: Suit) => [rows[suit].slice(0, 6), rows[suit].slice(7)].map((end) => !end.includes(null));
  const before = SUITS.map(reached);
  for (const card of cards) rows[suitOf(card)][numberOf(card) - 1] = by;
  state.fresh = [...cards];
  const after = SUITS.map(reached);
  const suits = SUITS.filter((s) => after[s].every(Boolean) && !before[s].every(Boolean));
  const events: SevensEvent[] = suits.length ? [{ type: "row", suits }] : [];
  if (state.tunnel)
    for (const suit of SUITS) {
      const [low, high] = after[suit];
      if (low === high || before[suit][low ? 0 : 1]) continue;
      const spot = spotsOf(state).find((c) => suitOf(c) === suit)!;
      events.push({ type: "tunnel", spot });
    }
  return events;
}

/** Hands the turn on, and wraps up once only one player is left. */
function advance(state: SevensState): SevensEvent[] {
  state.turn++;
  if (isOver(state)) return [{ type: "over" }];
  do state.at = (state.at + 1) % state.seats.length;
  while (isOut(state, state.seats[state.at].id));
  return [];
}

/** What a smaller hand means for its owner. */
function shrink(state: SevensState, { id, hand }: Seat): SevensEvent[] {
  if (hand.length === 1) return [{ type: "lastCard", by: id }];
  return hand.length ? [] : [{ type: "finish", by: id, place: state.done.push(id) }];
}

function lay(state: SevensState, seat: Seat, card: Card): SevensEvent[] {
  seat.hand.splice(seat.hand.indexOf(card), 1);
  const changes = put(state, seat.id, [card]);
  return [{ type: "lay", by: seat.id, card }, ...changes, ...shrink(state, seat), ...advance(state)];
}

function playJoker(state: SevensState, seat: Seat, card: Card): SevensEvent[] {
  // A gap in a row means that somebody is still holding the card for it.
  const owner = state.seats.find((s) => s.hand.includes(card))!;
  seat.hand.splice(seat.hand.indexOf(JOKER), 1);
  owner.hand.splice(owner.hand.indexOf(card), 1, JOKER);
  const changes = put(state, owner.id, [card]);
  return [
    { type: "joker", by: seat.id, card, from: owner.id },
    ...changes,
    ...shrink(state, seat),
    ...advance(state),
  ];
}

function pass(state: SevensState, seat: Seat): SevensEvent[] {
  if (seat.passes > 0) {
    seat.passes--;
    return [{ type: "pass", by: seat.id, left: seat.passes }, ...advance(state)];
  }
  const cards = sorted(seat.hand.filter((c) => !isJoker(c)));
  const joker = seat.hand.some(isJoker);
  seat.hand = [];
  state.fallen.push(seat.id);
  const changes = put(state, seat.id, cards);
  return [{ type: "drop", by: seat.id, cards, joker }, ...changes, ...advance(state)];
}

export const sevens: GameRules<SevensState, SevensView, SevensEvent> = {
  name: "七並べ",
  summary: "7からとなりへ、順番にカードを並べる。止めたいカードは、にぎりしめて…パス!",
  howTo: {
    goal: "手札を先に出し切る。",
    flow: [
      "7のカードから、となりの数字へ順番に並べる",
      "出せるカードがないときはパスする",
      "パスできる回数には限りがある。使いすぎに注意",
    ],
  },
  icon: "7️⃣",
  bots: true,
  options: [
    {
      key: "passes",
      name: "パス",
      hint: "出せるときでもパスできる。使い切って、出せるカードもなくなると脱落。手札は全部、場の決まった場所に並ぶ",
      initial: 3,
      choices: [[3, "3回"], [5, "5回"]],
    },
    {
      key: "joker",
      name: "ジョーカー",
      hint: "1枚入り。つぎに置ける場所ならどこにでも使える。そこの本物を持っている人は、その場で出してジョーカーを引き取る。持ったまま脱落すると、ジョーカーは消える",
      initial: 1,
    },
    {
      key: "tunnel",
      name: "トンネル",
      hint: "7からAまで並んだマークは、8側が止まって、つぎはKから逆向きに並べる。Kまで並んだら、つぎはAから",
      initial: 0,
    },
    { key: "seconds", name: "持ち時間", hint: "時間がくると、CPU がかわりに出すかパスする", initial: 0, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
  ],
  seats: () => ({ min: 3, max: 8 }),

  start(ids, { passes, joker, tunnel, seconds }, { rng }) {
    const deck = shuffledDeck(joker, rng);
    const extra = Math.floor(rng() * ids.length);
    const dealt = ids.map((id, seat) => ({
      id,
      hand: deck.filter((_, i) => (i + extra) % ids.length === seat),
      passes,
    }));
    const rows = SUITS.map((suit) =>
      Array.from({ length: KING }, (_, i) => (i === 6 ? dealt.find((s) => s.hand.includes(cardAt(suit, 7)))!.id : null)),
    );
    const sevenOf = SUITS.map((suit) => cardAt(suit, 7));
    // As the old rule has it, ♦7 opens.
    const first = rows[2][6]!;
    const state: SevensState = {
      seats: dealt.map((s) => ({ ...s, hand: s.hand.filter((c) => !sevenOf.includes(c)) })),
      rows,
      tunnel: tunnel === 1,
      fresh: sevenOf,
      done: [],
      fallen: [],
      at: ids.indexOf(first),
      seconds,
      turn: 0,
    };
    return { state, events: [{ type: "deal" }, { type: "sevens", first }] };
  },

  move(state, id, move): SevensEvent[] | Refusal {
    const { t, card } = (move ?? {}) as Partial<Record<string, unknown>>;
    const seat = state.seats[state.at];
    if (isOver(state) || seat.id !== id) return "notYourTurn";
    const spots = spotsOf(state);
    const fits = spots.includes(card as Card);
    const held = seat.hand.includes(card as Card);
    switch (t) {
      case "lay":
        return fits && held ? lay(state, seat, card as Card) : "badMove";
      case "joker":
        return fits && !held && seat.hand.includes(JOKER) ? playJoker(state, seat, card as Card) : "badMove";
      case "pass": {
        const stuck = !seat.hand.some((c) => isJoker(c) || spots.includes(c));
        return seat.passes > 0 || stuck ? pass(state, seat) : "mustLay";
      }
      default:
        return "badMove";
    }
  },

  act(state, _, { rng }) {
    const seat = state.seats[state.at];
    const { card, joker } = choose(seat, state.rows, state.tunnel, rng);
    if (card === null) return pass(state, seat);
    return joker ? playJoker(state, seat, card) : lay(state, seat, card);
  },

  waiting: (state) => (isOver(state) ? [] : [state.seats[state.at].id]),
  turn: ({ turn }) => turn,
  limit: ({ seconds }) => (seconds ? { ms: seconds * 1000 } : null),
  track: (state) => (stillIn(state).some((s) => s.hand.length === 1) ? "pinch" : "battle"),
  eventMs: ({ type }) => EVENT_MS[type],

  result(state) {
    if (!isOver(state)) return null;
    return orderOf(state).map((id, i, order) => ({ id, points: order.length - 1 - i, place: i + 1 }));
  },

  view(state, id) {
    const order = orderOf(state);
    return {
      seats: Object.fromEntries(
        state.seats.map((seat): [string, SeatView] => [
          seat.id,
          {
            cards: seat.hand.length,
            passes: seat.passes,
            place: isOut(state, seat.id) ? order.indexOf(seat.id) + 1 : null,
            fallen: state.fallen.includes(seat.id),
          },
        ]),
      ),
      hand: sorted(state.seats.find((s) => s.id === id)?.hand ?? []),
      rows: state.rows,
      spots: isOver(state) ? [] : spotsOf(state),
      fresh: state.fresh,
      tunnel: state.tunnel,
    };
  },
};


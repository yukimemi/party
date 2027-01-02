import { type Card, rankOf, shuffledDeck } from "../../cards/cards.ts";
import { type Company, type GameRules, type Refusal, shuffled } from "../../game/module.ts";

/** How often a hand may be mixed up while somebody is choosing from it. */
export const SHUFFLES = 3;
/** Time to enjoy the pairs in a fresh hand before they go by themselves. */
const THROW_MS = 12_000;
/** This few cards between the last two, and every draw can end it. */
const PINCH_CARDS = 5;

type Phase = "throw" | "pick" | "over";

export interface Pair {
  by: string;
  cards: [Card, Card];
}

interface Seat {
  id: string;
  /** In the order its backs are shown to the neighbour. */
  hand: Card[];
  /** Done with the pairs it was dealt. */
  thrown: boolean;
}

/** One card changing hands. Nobody's business but theirs. */
interface Swap {
  by: string;
  from: string;
  card: Card;
}

interface BabaState {
  seats: Seat[];
  phase: Phase;
  /** ジジ抜き: the card taken out before dealing, which leaves its rank odd. */
  aside: Card | null;
  /** Every pair thrown so far, face up. */
  heap: Pair[];
  /** Who got rid of everything, best first. */
  out: string[];
  /** Seat choosing a card from the next one still in. */
  picker: number;
  /** Where the picker's finger rests. */
  touch: number | null;
  /** The card its owner has pushed up. */
  bait: number | null;
  /** Counts the times a hand was mixed up under the picker's finger. */
  mix: number;
  shuffles: number;
  /** Cards a CPU still runs its finger over before taking one. */
  hovers: number;
  swap: Swap | null;
  seconds: number;
  turn: number;
}

export interface SeatView {
  cards: number;
  thrown: boolean;
  /** 1-based once out. */
  place: number | null;
}

export interface BabaView {
  phase: Phase;
  jiji: boolean;
  seats: Record<string, SeatView>;
  hand: Card[];
  heap: Pair[];
  picker: string | null;
  victim: string | null;
  touch: number | null;
  bait: number | null;
  mix: number;
  /** Times the victim may still shuffle. */
  shuffles: number;
  /** The card you just drew, or just lost. */
  swap: Swap | null;
  /** Who was left with what, once it is over. */
  truth: { loser: string; card: Card; aside: Card | null } | null;
  /** Only ever set by a phone, while the card is on its way. */
  pulled?: { by: string; from: string; nth: number };
}

export type BabaEvent =
  | { type: "deal"; jiji: boolean }
  | { type: "pairs"; by: string; pairs: Pair[] }
  | { type: "begin"; by: string }
  /** A CPU's finger. People send theirs without an event. */
  | { type: "hover"; nth: number }
  | { type: "shuffle"; by: string }
  | { type: "draw"; by: string; from: string; nth: number }
  /** What came of the draw: thrown at once, or kept with no word about it. */
  | { type: "pair"; pair: Pair }
  | { type: "keep"; by: string }
  | { type: "out"; by: string; place: number }
  | { type: "duel"; ids: string[] }
  | { type: "end"; loser: string; card: Card; aside: Card | null };

export type BabaMove =
  | { t: "throw" }
  /** A finger on a card, not yet a choice. */
  | { t: "touch"; nth: number }
  /** `mix` tells whether the hand still lies as it did when this was chosen. */
  | { t: "pick"; nth: number; mix: number }
  | { t: "shuffle" }
  | { t: "bait"; nth: number | null };

/** Splits a hand into its pairs and what is left of it. */
export function pairUp(hand: readonly Card[]): { pairs: [Card, Card][]; rest: Card[] } {
  const pairs: [Card, Card][] = [];
  const single = new Map<number, Card>();
  for (const card of hand) {
    const match = single.get(rankOf(card));
    if (match === undefined) single.set(rankOf(card), card);
    else {
      pairs.push([match, card]);
      single.delete(rankOf(card));
    }
  }
  const rest = new Set(single.values());
  return { pairs, rest: hand.filter((card) => rest.has(card)) };
}

const nextIn = ({ seats }: BabaState, from: number) => {
  let seat = from;
  do seat = (seat + 1) % seats.length;
  while (!seats[seat].hand.length);
  return seat;
};
const victimOf = (state: BabaState) => state.seats[nextIn(state, state.picker)];
const stillIn = ({ seats }: BabaState) => seats.filter((s) => s.hand.length > 0);

/** Opens the next choice, unless only one player is left holding cards. */
function open(state: BabaState, picker: number, { rng, isCpu }: Company) {
  state.turn++;
  Object.assign(state, { touch: null, bait: null, shuffles: 0, hovers: 0 });
  if (stillIn(state).length < 2) {
    state.phase = "over";
    return;
  }
  state.phase = "pick";
  state.picker = picker;
  const { id, hand } = victimOf(state);
  if (hand.length < 2) return;
  // Only a person is worth the theatre. As bait any card will do: a CPU must
  // not give away where the joker is either.
  if (!isCpu(id)) state.hovers = rng() < 0.6 ? 2 : 1;
  else if (rng() < 0.3) state.bait = Math.floor(rng() * hand.length);
}

/** Who just ran out of cards, and whether that settles it. */
function leave(state: BabaState, seats: readonly Seat[]): BabaEvent[] {
  const before = state.seats.length - state.out.length;
  const events = seats
    .filter((seat) => !seat.hand.length)
    .map(({ id }): BabaEvent => ({ type: "out", by: id, place: state.out.push(id) }));
  const left = stillIn(state);
  if (left.length === 1) {
    const [{ id, hand }] = left;
    return [...events, { type: "end", loser: id, card: hand[0], aside: state.aside }];
  }
  if (left.length === 2 && before > 2) events.push({ type: "duel", ids: left.map((s) => s.id) });
  return events;
}

function throwPairs(state: BabaState, seat: Seat, company: Company): BabaEvent[] {
  const { pairs, rest } = pairUp(seat.hand);
  const thrown = pairs.map((cards): Pair => ({ by: seat.id, cards }));
  seat.hand = rest;
  seat.thrown = true;
  state.heap.push(...thrown);
  const events: BabaEvent[] = [{ type: "pairs", by: seat.id, pairs: thrown }];
  if (!state.seats.every((s) => s.thrown)) return events;
  events.push(...leave(state, state.seats));
  open(state, nextIn(state, Math.floor(company.rng() * state.seats.length)), company);
  if (state.phase === "pick") events.push({ type: "begin", by: state.seats[state.picker].id });
  return events;
}

function draw(state: BabaState, nth: number, company: Company): BabaEvent[] {
  const { rng } = company;
  const taker = state.seats[state.picker];
  const from = victimOf(state);
  const [card] = from.hand.splice(nth, 1);
  // What is left was just looked over, and the new card has to get lost in the hand.
  from.hand = shuffled(from.hand, rng);
  const match = taker.hand.findIndex((c) => rankOf(c) === rankOf(card));
  const events: BabaEvent[] = [{ type: "draw", by: taker.id, from: from.id, nth }];
  if (match < 0) {
    taker.hand.splice(Math.floor(rng() * (taker.hand.length + 1)), 0, card);
    events.push({ type: "keep", by: taker.id });
  } else {
    const pair: Pair = { by: taker.id, cards: [taker.hand.splice(match, 1)[0], card] };
    state.heap.push(pair);
    events.push({ type: "pair", pair });
  }
  state.swap = { by: taker.id, from: from.id, card };
  events.push(...leave(state, [from, taker]));
  open(state, nextIn(state, state.picker), company);
  return events;
}

const EVENT_MS: Record<Exclude<BabaEvent["type"], "pairs">, number> = {
  deal: 1800,
  begin: 1400,
  hover: 480,
  shuffle: 600,
  draw: 950,
  pair: 1000,
  keep: 750,
  out: 1600,
  duel: 1600,
  end: 3400,
};

export const baba: GameRules<BabaState, BabaView, BabaEvent> = {
  name: "ババ抜き",
  summary: "となりの手札から1枚引く。指でなぞると、相手のスマホでもカードが動く。顔に出すな!",
  howTo: {
    goal: "手札を早くなくして、最後にジョーカーを持たない人になる。",
    flow: [
      "同じ数字のペアを捨てて、手札をそろえる",
      "順番に、となりの人の手札から1枚引く",
      "手札がなくなった人から勝ち抜け。最後まで残った人の負け",
    ],
  },
  icon: "🃏",
  bots: true,
  options: [
    {
      key: "jiji",
      name: "ジジ抜き",
      hint: "ジョーカーなし。こっそり抜いた1枚の相方がジジ。どれなのか、最後までだれも知らない",
      initial: 0,
    },
    { key: "seconds", name: "持ち時間", hint: "時間がくると、かってに1枚引く", initial: 0, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
  ],
  seats: () => ({ min: 2, max: 8 }),

  start(ids, { jiji, seconds }, { rng }) {
    const deck = shuffledDeck(jiji ? 0 : 1, rng);
    const aside = jiji ? deck.pop()! : null;
    const first = Math.floor(rng() * ids.length);
    const state: BabaState = {
      seats: ids.map((id, seat) => ({
        id,
        hand: deck.filter((_, i) => (i + first) % ids.length === seat),
        thrown: false,
      })),
      phase: "throw",
      aside,
      heap: [],
      out: [],
      picker: 0,
      touch: null,
      bait: null,
      mix: 0,
      shuffles: 0,
      hovers: 0,
      swap: null,
      seconds,
      turn: 0,
    };
    return { state, events: [{ type: "deal", jiji: aside !== null }] };
  },

  move(state, id, move, company): BabaEvent[] | Refusal {
    const { t, nth, mix } = (move ?? {}) as Partial<Record<string, unknown>>;
    if (t === "throw") {
      const seat = state.seats.find((s) => s.id === id);
      return state.phase === "throw" && seat && !seat.thrown ? throwPairs(state, seat, company) : "tooLate";
    }
    if (state.phase !== "pick") return "tooLate";
    const victim = victimOf(state);
    const onCard = Number.isInteger(nth) && (nth as number) >= 0 && (nth as number) < victim.hand.length;
    const picking = state.seats[state.picker].id === id;
    switch (t) {
      case "touch":
        if (!picking) return "tooLate";
        if (!onCard) return "badMove";
        state.touch = nth as number;
        return [];
      case "pick":
        if (!picking) return "tooLate";
        if (!onCard) return "badMove";
        return mix === state.mix ? draw(state, nth as number, company) : "mixed";
      case "shuffle":
        if (victim.id !== id || state.shuffles >= SHUFFLES || victim.hand.length < 2) return "tooLate";
        victim.hand = shuffled(victim.hand, company.rng);
        Object.assign(state, { touch: null, bait: null, mix: state.mix + 1, shuffles: state.shuffles + 1 });
        return [{ type: "shuffle", by: id }];
      case "bait":
        if (victim.id !== id) return "tooLate";
        if (nth !== null && !onCard) return "badMove";
        state.bait = nth as number | null;
        return [];
      default:
        return "badMove";
    }
  },

  // A finger on a card is only for show, unless running out of time draws that card.
  isFleeting: ({ seconds }, move) => !seconds && (move as Partial<BabaMove> | null)?.t === "touch",

  act(state, id, company, late) {
    const { rng } = company;
    if (state.phase === "throw") return throwPairs(state, state.seats.find((s) => s.id === id)!, company);
    const { length } = victimOf(state).hand;
    const random = Math.floor(rng() * length);
    if (late || !state.hovers) return draw(state, state.touch ?? random, company);
    state.hovers--;
    // Curious about a card that sticks out, and never twice over the same one.
    const nth = state.bait !== null && rng() < 0.4 ? state.bait : random;
    state.touch = nth === state.touch ? (nth + 1) % length : nth;
    return [{ type: "hover", nth: state.touch }];
  },

  waiting(state) {
    if (state.phase === "throw") return state.seats.filter((s) => !s.thrown).map((s) => s.id);
    return state.phase === "pick" ? [state.seats[state.picker].id] : [];
  },
  turn: ({ turn }) => turn,
  limit({ phase, seconds }) {
    if (phase === "throw") return { ms: THROW_MS, silent: true };
    return seconds ? { ms: seconds * 1000 } : null;
  },

  track(state) {
    const left = stillIn(state);
    const cards = left.reduce((sum, { hand }) => sum + hand.length, 0);
    return state.phase === "pick" && left.length === 2 && cards <= PINCH_CARDS ? "pinch" : "baba.sneak";
  },
  eventMs: (event) => (event.type === "pairs" ? 500 + event.pairs.length * 90 : EVENT_MS[event.type]),

  result({ phase, seats, out }) {
    if (phase !== "over") return null;
    const loser = seats.find((s) => !out.includes(s.id))!.id;
    return [...out, loser].map((id, i) => ({ id, points: seats.length - 1 - i, place: i + 1 }));
  },

  view(state, id) {
    const { seats, phase, aside, heap, out, touch, bait, mix, shuffles, swap } = state;
    const picking = phase === "pick";
    const [last] = phase === "over" ? stillIn(state) : [];
    return {
      phase,
      jiji: aside !== null,
      seats: Object.fromEntries(
        seats.map((seat): [string, SeatView] => [
          seat.id,
          {
            cards: seat.hand.length,
            thrown: seat.thrown,
            place: out.includes(seat.id) ? out.indexOf(seat.id) + 1 : null,
          },
        ]),
      ),
      hand: seats.find((s) => s.id === id)?.hand ?? [],
      heap,
      picker: picking ? seats[state.picker].id : null,
      victim: picking ? victimOf(state).id : null,
      touch,
      bait,
      mix,
      shuffles: SHUFFLES - shuffles,
      swap: swap && (swap.by === id || swap.from === id) ? swap : null,
      truth: last ? { loser: last.id, card: last.hand[0], aside } : null,
    };
  },
};

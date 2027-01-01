import {
  type Card,
  type Suit,
  isJoker,
  JOKER_RANK,
  LOW_RANK,
  makeCard,
  rankOf,
  suitOf,
  TOP_RANK,
} from "../../cards/cards.ts";
import { SPADE_3, strength } from "./cards.ts";
import type { Rules } from "./options.ts";

export interface Play {
  kind: "group" | "stairs";
  /** In display order; jokers sit in the slot they stand in for. */
  cards: Card[];
  /** What each card counts as, jokers resolved. */
  ranks: number[];
  /** Group rank, or the lowest rank of the stairs. */
  rank: number;
  /** Suits of the natural cards; one entry for stairs. */
  suits: Suit[];
}

/** Everything that decides whether a play may land on the table. */
export interface Field {
  rules: Rules;
  top: Play | null;
  /** Revolution XOR eleven-back. */
  reversed: boolean;
  suitLock: Suit[] | null;
  numberLock: boolean;
}

export type Illegal =
  | "shape"
  | "kind"
  | "count"
  | "weak"
  | "suitLock"
  | "numberLock";

const union = (a: readonly Suit[], b: readonly Suit[]) =>
  [...new Set([...a, ...b])].sort() as Suit[];

const suitWidth = (play: Play) =>
  play.kind === "stairs" ? 1 : play.cards.length;

export const isSingleJoker = (play: Play | null) =>
  play !== null && play.cards.length === 1 && isJoker(play.cards[0]);

/** Every shape a set of cards can be read as. */
function interpretations(cards: readonly Card[], rules: Rules): Play[] {
  const jokers = cards.filter(isJoker);
  const naturals = cards.filter((c) => !isJoker(c));
  const total = cards.length;
  if (total === 0) return [];

  const ranks = naturals.map(rankOf);
  if (ranks.every((r) => r === ranks[0])) {
    const rank = ranks[0] ?? JOKER_RANK;
    const group: Play = {
      kind: "group",
      cards: [...naturals.sort((a, b) => a - b), ...jokers],
      ranks: cards.map(() => rank),
      rank,
      suits: union(naturals.map(suitOf), []),
    };
    // Two readings of one natural plus two jokers: the triple is never weaker
    // than guessing which stairs were meant, unless the table asks for stairs.
    if (total < 3 || naturals.length !== 1) return [group];
    return [group, ...stairs(naturals, jokers, rules)];
  }
  return stairs(naturals, jokers, rules);
}

function stairs(naturals: Card[], jokers: Card[], rules: Rules): Play[] {
  const total = naturals.length + jokers.length;
  if (!rules.stairs || total < 3) return [];
  const suit = suitOf(naturals[0]);
  if (naturals.some((c) => suitOf(c) !== suit)) return [];
  const byRank = new Map(naturals.map((c) => [rankOf(c), c]));
  if (byRank.size !== naturals.length) return [];

  const plays: Play[] = [];
  const min = Math.min(...byRank.keys());
  const max = Math.max(...byRank.keys());
  const last = Math.min(min, TOP_RANK - total + 1);
  for (let low = Math.max(LOW_RANK, max - total + 1); low <= last; low++) {
    let used = 0;
    const ranks = Array.from({ length: total }, (_, i) => low + i);
    plays.push({
      kind: "stairs",
      cards: ranks.map((r) => byRank.get(r) ?? jokers[used++]),
      ranks,
      rank: low,
      suits: [suit],
    });
  }
  return plays;
}

function check(play: Play, field: Field): Illegal | null {
  const { top, reversed, rules } = field;
  if (!top) return null;
  if (rules.spade3 && isSingleJoker(top) && play.cards.length === 1 && play.cards[0] === SPADE_3)
    return null;
  if (play.cards.length !== top.cards.length) return "count";
  if (play.kind !== top.kind) return "kind";
  if (strength(play.rank, reversed) <= strength(top.rank, reversed)) return "weak";
  if (field.suitLock && union(field.suitLock, play.suits).length > suitWidth(play))
    return "suitLock";
  if (
    field.numberLock &&
    play.rank !== JOKER_RANK &&
    play.rank !== top.rank + (reversed ? -1 : 1)
  )
    return "numberLock";
  return null;
}

/** Reads the cards as the strongest play the table accepts. */
export function resolvePlay(
  cards: readonly Card[],
  field: Field,
): Play | Illegal {
  const readings = interpretations(cards, field.rules);
  if (readings.length === 0) return "shape";
  let reason: Illegal | null = null;
  let best: Play | null = null;
  for (const play of readings) {
    const illegal = check(play, field);
    if (illegal) {
      reason ??= illegal;
      continue;
    }
    // A group reading comes first and wins outright on an empty table.
    if (best?.kind === "group") continue;
    if (
      !best ||
      strength(play.rank, field.reversed) > strength(best.rank, field.reversed)
    )
      best = play;
  }
  return best ?? reason ?? "shape";
}

/** The suit lock in force once `play` lands on `top`. */
export function nextSuitLock(play: Play, field: Field): Suit[] | null {
  const { top, rules } = field;
  if (!rules.suitLock || !top) return null;
  if (field.suitLock) return union(field.suitLock, play.suits);
  if (play.kind !== top.kind || !play.suits.length || !top.suits.length) return null;
  const suits = union(top.suits, play.suits);
  return suits.length <= suitWidth(play) ? suits : null;
}

export function nextNumberLock(play: Play, field: Field): boolean {
  const { top, rules, reversed } = field;
  if (field.numberLock) return true;
  return (
    rules.numberLock &&
    top !== null &&
    play.kind === "group" &&
    top.kind === "group" &&
    play.rank === top.rank + (reversed ? -1 : 1) &&
    play.rank !== JOKER_RANK
  );
}

function* subsets<T>(items: readonly T[], size: number, from = 0): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= items.length - size; i++)
    for (const rest of subsets(items, size - 1, i + 1)) yield [items[i], ...rest];
}

/** Legal plays, some repeated. Jokers only fill gaps the hand cannot. */
export function legalMoves(hand: readonly Card[], field: Field): Play[] {
  const { top } = field;
  const jokers = hand.filter(isJoker);
  const held = new Set(hand);
  const moves: Play[] = [];
  const add = (cards: Card[]) => {
    const play = resolvePlay(cards, field);
    if (typeof play !== "string") moves.push(play);
  };

  if (top?.kind !== "stairs") {
    const byRank = new Map<number, Card[]>();
    for (const card of hand)
      if (!isJoker(card)) {
        const same = byRank.get(rankOf(card));
        if (same) same.push(card);
        else byRank.set(rankOf(card), [card]);
      }
    const sizes = top ? [top.cards.length] : [1, 2, 3, 4, 5, 6];
    for (const size of sizes) {
      if (size <= jokers.length) add(jokers.slice(0, size));
      for (const same of byRank.values())
        for (let wild = 0; wild <= jokers.length && wild < size; wild++)
          for (const naturals of subsets(same, size - wild))
            add([...naturals, ...jokers.slice(0, wild)]);
    }
  }

  if (field.rules.stairs && top?.kind !== "group") {
    for (let suit = 0; suit < 4; suit++)
      for (let low = LOW_RANK; low <= TOP_RANK - 2; low++) {
        const run: Card[] = [];
        let wild = 0;
        for (let rank = low; rank <= TOP_RANK; rank++) {
          const card = makeCard(suit as Suit, rank);
          if (held.has(card)) run.push(card);
          else if (wild < jokers.length) run.push(jokers[wild++]);
          else break;
          if (run.length < 3 || run.length - wild < 1) continue;
          // One natural and two jokers reads as a triple when leading.
          if (!top && run.length - wild === 1) continue;
          if (!top || run.length === top.cards.length) add([...run]);
        }
      }
  }
  return moves;
}

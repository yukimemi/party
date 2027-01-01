import { shuffled } from "../../game/module.ts";

/** 0..51 = suit * 13 + (rank - 3), 52 and 53 are the jokers. */
export type Card = number;
/** 0 ♠, 1 ♥, 2 ♦, 3 ♣ */
export type Suit = 0 | 1 | 2 | 3;

export const SUIT_MARKS = ["♠", "♥", "♦", "♣"] as const;

/** Ranks run 3..15 in normal strength order (11 J, 12 Q, 13 K, 14 A, 15 = "2"). */
export const LOW_RANK = 3;
export const TOP_RANK = 15;
export const JOKER_RANK = 16;

export const makeCard = (suit: Suit, rank: number): Card =>
  suit * 13 + (rank - LOW_RANK);
export const SPADE_3 = makeCard(0, 3);
export const DIAMOND_3 = makeCard(2, 3);
export const JOKER = 52;

export const isJoker = (card: Card) => card >= JOKER;
export const suitOf = (card: Card) => Math.floor(card / 13) as Suit;
export const rankOf = (card: Card) =>
  isJoker(card) ? JOKER_RANK : (card % 13) + LOW_RANK;

export function rankLabel(rank: number): string {
  if (rank === JOKER_RANK) return "JOKER";
  if (rank === 15) return "2";
  if (rank === 14) return "A";
  return ["J", "Q", "K"][rank - 11] ?? String(rank);
}

const SUIT_NAMES = ["スペード", "ハート", "ダイヤ", "クラブ"];

/** How a screen reader says it. */
export const cardName = (card: Card) =>
  isJoker(card) ? "ジョーカー" : `${SUIT_NAMES[suitOf(card)]}の${rankLabel(rankOf(card))}`;

/** Jokers stay on top whichever way the order runs. */
export function strength(rank: number, reversed: boolean): number {
  if (rank === JOKER_RANK) return 99;
  return reversed ? LOW_RANK + TOP_RANK - rank : rank;
}

export function sortHand(hand: readonly Card[], reversed = false): Card[] {
  return [...hand].sort(
    (a, b) =>
      strength(rankOf(a), reversed) - strength(rankOf(b), reversed) || a - b,
  );
}

export const shuffledDeck = (jokers: number, rng: () => number): Card[] =>
  shuffled(Array.from({ length: 52 + jokers }, (_, i) => i), rng);

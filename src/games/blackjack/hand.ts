import { type Card, rankOf } from "../../cards/cards.ts";

/** Aces count 11 here; `scoreOf` brings them down to 1 when they have to. */
export function valueOf(card: Card): number {
  const rank = rankOf(card);
  if (rank === 14) return 11;
  if (rank === 15) return 2;
  return Math.min(rank, 10);
}

export interface Score {
  total: number;
  /** An ace still counts 11, so one more card cannot bust it. */
  soft: boolean;
}

export function scoreOf(hand: readonly Card[]): Score {
  let total = 0;
  let aces = 0;
  for (const card of hand) {
    total += valueOf(card);
    if (valueOf(card) === 11) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

export const isNatural = (hand: readonly Card[]) => hand.length === 2 && scoreOf(hand).total === 21;
export const isBust = (hand: readonly Card[]) => scoreOf(hand).total > 21;

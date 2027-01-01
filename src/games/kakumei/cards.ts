import { type Card, JOKER_RANK, LOW_RANK, makeCard, rankOf, TOP_RANK } from "../../cards/cards.ts";

export const SPADE_3 = makeCard(0, 3);
export const DIAMOND_3 = makeCard(2, 3);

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

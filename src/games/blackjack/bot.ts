import type { Card } from "../../cards/cards.ts";
import { scoreOf, valueOf } from "./hand.ts";

export type Play = "hit" | "stand" | "double";

/** Basic strategy, without splits. */
export function choosePlay(hand: readonly Card[], up: Card, canDouble: boolean): Play {
  const { total, soft } = scoreOf(hand);
  const dealer = valueOf(up);
  if (canDouble && !soft && (total === 11 || (total === 10 && dealer <= 9) || (total === 9 && dealer >= 3 && dealer <= 6)))
    return "double";
  if (soft) return total <= 17 || (total === 18 && dealer >= 9) ? "hit" : "stand";
  if (total <= 11) return "hit";
  if (total === 12) return dealer >= 4 && dealer <= 6 ? "stand" : "hit";
  if (total <= 16) return dealer <= 6 ? "stand" : "hit";
  return "stand";
}

/** Mostly small, now and then bold. `bets` are the ones it can afford, smallest first. */
export function chooseBet(bets: readonly number[], rng: () => number): number {
  const roll = rng();
  if (roll < 0.15) return bets.at(-1)!;
  if (roll < 0.45) return bets[Math.min(1, bets.length - 1)];
  return bets[0];
}

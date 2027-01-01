import { type Card, isJoker } from "../../cards/cards.ts";
import { behind, type Rows, spotsIn } from "./rows.ts";

interface Choice {
  /** Null to pass. */
  card: Card | null;
  /** Play the joker as `card`. */
  joker?: boolean;
}

/** Cards only it can lay are its hold on the others, so it gives those up last. */
export function choose(
  { hand, passes }: { hand: readonly Card[]; passes: number },
  rows: Rows,
  tunnel: boolean,
  rng: () => number,
): Choice {
  const spots = spotsIn(rows, tunnel);
  /** How much more a card opens up for its own hand than for everybody else's. */
  const worth = (card: Card) => {
    const next = behind(rows, card, tunnel);
    const own = next.filter((c) => hand.includes(c)).length;
    return own * 3 - (next.length - own);
  };
  const best = (cards: readonly Card[]) => {
    const worths = cards.map(worth);
    const top = Math.max(...worths);
    return { card: cards[worths.indexOf(top)], worth: top };
  };
  const own = spots.filter((c) => hand.includes(c));
  if (own.length) {
    const pick = best(own);
    // The last pass is for when nothing fits at all.
    if (pick.worth < 0 && passes > 1 && hand.length > 2 && rng() < 0.45) return { card: null };
    return { card: pick.card };
  }
  // With every pass left there is no hurry to help somebody out with the joker.
  if (hand.some(isJoker) && (hand.length === 1 || passes < 2 || rng() < 0.5)) return { card: best(spots).card, joker: true };
  return { card: null };
}

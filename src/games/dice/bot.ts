import { type Bid, chance, FACES, isHit, lowestFace, smallestRaise } from "./bids.ts";

export type Choice = ({ t: "bid" } & Bid) | { t: "doubt" } | { t: "exact" };

/** How often the CPU talks up a face it may not have at all. */
const BLUFF = 0.18;
/** How much of a die it reads into somebody else naming a face. */
const TRUST = 0.5;
/** A bid nobody would doubt puts nobody under pressure. */
const TIMID = 0.25;
/** Keeps two CPUs with the same dice from playing the same game. */
const WHIM = 0.12;
/** Below this, somebody who ran out of time doubts. */
const HOPELESS = 0.2;

interface Situation {
  hand: readonly number[];
  last: Bid | null;
  /** Faces the others have named this round. */
  named: ReadonlySet<number>;
  /** Dice on the whole table. */
  total: number;
  joker: boolean;
  exact: boolean;
  /** Has lost a die that calling it exactly would bring back. */
  short: boolean;
}

/** Weighs every sensible choice by how likely it is to cost a die. */
export function choose({ hand, last, named, total, joker, exact, short }: Situation, rng: () => number): Choice {
  const lowest = lowestFace(joker);
  const unseen = total - hand.length;
  const bluffed = rng() < BLUFF ? lowest + Math.floor(rng() * (FACES + 1 - lowest)) : null;
  const truth = (bid: Bid, extra = 0) => {
    const known = hand.filter((die) => isHit(die, bid.face, joker)).length + extra;
    const plain = chance(bid, unseen, joker, known);
    return named.has(bid.face) ? (1 - TRUST) * plain + TRUST * chance(bid, unseen - 1, joker, known + 1) : plain;
  };

  let best: Choice = { t: "doubt" };
  let least = Infinity;
  const consider = (choice: Choice, cost: number) => {
    const felt = cost + rng() * WHIM;
    if (felt >= least) return;
    best = choice;
    least = felt;
  };

  const from = smallestRaise(last, total, joker);
  if (from)
    for (let count = from.count; count <= (last ? Math.min(total, from.count + 2) : total); count++)
      for (let face = count === from.count ? from.face : lowest; face <= FACES; face++) {
        const bid = { count, face };
        const looks = chance(bid, total, joker);
        consider({ t: "bid", ...bid }, (1 - truth(bid, face === bluffed ? 2 : 0)) * (1 - looks) + TIMID * looks);
      }
  if (last) {
    const holds = truth(last);
    // Its own dice may already settle the matter.
    if (holds < 1) consider({ t: "doubt" }, holds);
    if (exact) {
      const spot = holds - truth({ count: last.count + 1, face: last.face });
      if (spot > 0) consider({ t: "exact" }, 1 - spot - (short ? 0.15 : 0));
    }
  }
  return best;
}

/** For somebody who ran out of time. Goes by what the whole table knows, so it gives no dice away. */
export function chooseLate(last: Bid | null, total: number, joker: boolean): Choice {
  const raise = smallestRaise(last, total, joker);
  return !raise || (last && chance(last, total, joker) < HOPELESS) ? { t: "doubt" } : { t: "bid", ...raise };
}

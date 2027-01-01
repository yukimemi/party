/** "At least `count` dice on the whole table show `face`." */
export interface Bid {
  count: number;
  face: number;
}

export const FACES = 6;

/** With jokers, ones belong to every face and cannot be bid on. */
export const lowestFace = (joker: boolean) => (joker ? 2 : 1);

/** Whether a die speaks for a bid on `face`. */
export const isHit = (die: number, face: number, joker: boolean) => die === face || (joker && die === 1);

/** The fewest dice of `face` that still raise `last`. */
export const leastCount = (face: number, last: Bid | null) =>
  !last ? 1 : face > last.face ? last.count : last.count + 1;

export const isRaise = ({ count, face }: Bid, last: Bid | null, total: number, joker: boolean) =>
  face >= lowestFace(joker) && face <= FACES && count <= total && count >= leastCount(face, last);

/** Null when every die on the table is already spoken for. */
export function smallestRaise(last: Bid | null, total: number, joker: boolean): Bid | null {
  const lowest = lowestFace(joker);
  if (!last) return { count: 1, face: lowest };
  if (last.face < FACES) return { count: last.count, face: last.face + 1 };
  return last.count < total ? { count: last.count + 1, face: lowest } : null;
}

/** How likely a bid is to hold, given `known` hits besides `unseen` dice. */
export function chance({ count }: Bid, unseen: number, joker: boolean, known = 0): number {
  const p = joker ? 2 / FACES : 1 / FACES;
  const needed = count - known;
  if (needed <= 0) return 1;
  if (needed > unseen) return 0;
  let exactly = (1 - p) ** unseen;
  let fewer = 0;
  for (let hits = 0; hits < needed; hits++) {
    fewer += exactly;
    exactly *= ((unseen - hits) / (hits + 1)) * (p / (1 - p));
  }
  return Math.max(0, 1 - fewer);
}

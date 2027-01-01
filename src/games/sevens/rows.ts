import { type Card, type Suit, suitOf } from "../../cards/cards.ts";

export const SUITS: readonly Suit[] = [0, 1, 2, 3];
export const KING = 13;

/** Who laid each card, by suit and then from A to K; null where a gap is left. */
export type Rows = (string | null)[][];

/** Where a card lies in its row: 1 for A up to 13 for K. */
export const numberOf = (card: Card) => ((card % 13) + 2) % 13 + 1;
export const cardAt = (suit: Suit, number: number): Card => suit * 13 + ((number + 10) % 13);

/** First gap when walking from `number` in steps of `by`, or null when there is none. */
function gapFrom(row: Rows[number], number: number, by: 1 | -1): number | null {
  for (let n = number; n >= 1 && n <= KING; n += by) if (row[n - 1] === null) return n;
  return null;
}

/** Cards of one suit that can go down next. */
function gapsIn(row: Rows[number], tunnel: boolean): number[] {
  const down = gapFrom(row, 7, -1);
  const up = gapFrom(row, 7, 1);
  // Through the tunnel: a row that has reached one end comes back from the other.
  const ends = !tunnel ? [down, up] : down === null ? [gapFrom(row, KING, -1)] : up === null ? [gapFrom(row, 1, 1)] : [down, up];
  return ends.filter((n) => n !== null);
}

/** Every card that could go down right now, whoever holds it. */
export const spotsIn = (rows: Rows, tunnel: boolean): Card[] =>
  SUITS.flatMap((suit) => gapsIn(rows[suit], tunnel).map((n) => cardAt(suit, n)));

/** What laying `card` opens up, one after the other, down to the end of its row. */
export function behind(rows: Rows, card: Card, tunnel: boolean): Card[] {
  const suit = suitOf(card);
  const row = [...rows[suit]];
  const before = new Set(gapsIn(row, tunnel));
  const opened: Card[] = [];
  for (let next: number | undefined = numberOf(card); next !== undefined; ) {
    row[next - 1] = "";
    next = gapsIn(row, tunnel).find((n) => !before.has(n));
    if (next !== undefined) opened.push(cardAt(suit, next));
  }
  return opened;
}

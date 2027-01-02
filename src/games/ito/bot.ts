import { sameWord } from "../../game/text.ts";
import type { Theme } from "./themes.ts";

/** Picks a guide word from the theme's 10-step scale, nudging to a neighbour if already taken. */
export function hintFor(num: number, theme: Theme, used: readonly string[]): string {
  const { scale } = theme;
  const band = Math.max(0, Math.min(scale.length - 1, Math.floor((num - 1) / 10)));
  const taken = (word: string) => used.some((other) => sameWord(other, word));
  if (!taken(scale[band])) return scale[band];

  const exact = (num - 0.5) / 10 - 0.5;
  const preferUp = exact >= band;
  for (let delta = 1; delta < scale.length; delta++) {
    const first = preferUp ? band + delta : band - delta;
    const second = preferUp ? band - delta : band + delta;
    if (first >= 0 && first < scale.length && !taken(scale[first])) return scale[first];
    if (second >= 0 && second < scale.length && !taken(scale[second])) return scale[second];
  }
  // Every step is said already: hedge rather than repeat somebody's word.
  return `${scale[band]}くらい`;
}

/** Picks where a CPU inserts its own card using only its own number and the current line length. */
export function placeIndex(num: number, lineLength: number): number {
  const index = Math.round((num / 101) * lineLength);
  return Math.max(0, Math.min(lineLength, index));
}

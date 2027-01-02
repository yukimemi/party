/** How long a drawing takes to redraw itself. */
export const REPLAY_MS = 2600;
/** Drawings are kept as strokes on a square this many units wide. */
export const PAPER = 600;
/** Numbers in one drawing. Keeps the largest room well inside one storage value. */
export const INK = 7000;
/** The first is the paper itself, which makes it the eraser. */
export const COLORS = [
  "#ffffff", "#1d1b26", "#e5323f", "#ff8a1f", "#ffcf24",
  "#21a65b", "#2b9bf0", "#3b4cc9", "#a04fd6", "#ff8fb8", "#8a5a34", "#ffd9b8",
] as const;
export const WIDTHS = [6, 14, 34] as const;

/** Colour and width by index, then x and y of every point. */
export type Stroke = number[];

export const inkOf = (strokes: readonly Stroke[]) => strokes.reduce((n, s) => n + s.length, 0);

const within = (value: unknown, limit: number) =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < limit;

export function isArt(value: unknown, maxInk = INK): value is Stroke[] {
  return (
    Array.isArray(value) &&
    value.length <= maxInk &&
    value.every(
      (stroke: unknown) =>
        Array.isArray(stroke) &&
        stroke.length >= 4 &&
        stroke.length <= maxInk &&
        stroke.length % 2 === 0 &&
        within(stroke[0], COLORS.length) &&
        within(stroke[1], WIDTHS.length) &&
        stroke.every((n) => within(n, PAPER + 1)),
    ) &&
    inkOf(value as Stroke[]) <= maxInk
  );
}

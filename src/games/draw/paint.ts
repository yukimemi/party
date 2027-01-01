import { COLORS, PAPER, type Stroke, WIDTHS } from "./art.ts";

/** Sharp enough for a phone held close, small enough to keep a whole book around. */
export const CANVAS = 900;

export const pointsIn = (strokes: readonly Stroke[]) => strokes.reduce((n, s) => n + (s.length - 2) / 2, 0);

export function paintStroke(g: CanvasRenderingContext2D, stroke: Stroke, points = Infinity) {
  const count = Math.min((stroke.length - 2) / 2, Math.ceil(points));
  if (count < 1) return;
  const x = (i: number) => stroke[2 + i * 2];
  const y = (i: number) => stroke[3 + i * 2];
  g.strokeStyle = COLORS[stroke[0]];
  g.lineWidth = WIDTHS[stroke[1]];
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.moveTo(x(0), y(0));
  // Through the midpoints, so that few points still make a smooth curve.
  for (let i = 1; i < count - 1; i++) g.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  g.lineTo(x(count - 1), y(count - 1));
  g.stroke();
}

/** Repaints everything, or only the first `points` of it. */
export function paint(canvas: HTMLCanvasElement, strokes: readonly Stroke[], points = Infinity) {
  const g = canvas.getContext("2d");
  if (!g) return;
  g.setTransform(CANVAS / PAPER, 0, 0, CANVAS / PAPER, 0, 0);
  g.clearRect(0, 0, PAPER, PAPER);
  for (const stroke of strokes) {
    if (points <= 0) break;
    paintStroke(g, stroke, points);
    points -= (stroke.length - 2) / 2;
  }
}

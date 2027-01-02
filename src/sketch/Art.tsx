import { useEffect, useEffectEvent, useRef } from "react";
import type { ServerClock } from "../net/clock.ts";
import { inkOf, type Stroke } from "./art.ts";
import { CANVAS, paint, pointsIn } from "./paint.ts";
import "./style.css";

const DEFAULT_REPLAY_MS = 2600;

/** A drawing, optionally replayed from the shared turn time (whole or from `from`). */
export function Art({
  strokes,
  replay,
}: {
  strokes: readonly Stroke[];
  replay?: { at: number; clock: ServerClock; ms?: number; from?: number };
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Quiet room updates bring the same drawing in a new array.
  const readStrokes = useEffectEvent(() => strokes);
  const at = replay?.at;
  const clock = replay?.clock;
  const ms = replay?.ms ?? DEFAULT_REPLAY_MS;
  const from = replay?.from ?? 0;
  const count = strokes.length;
  const ink = inkOf(strokes);
  useEffect(() => {
    const canvas = ref.current!;
    const current = readStrokes();
    if (
      at === undefined ||
      !clock ||
      clock.now() >= at + ms ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return paint(canvas, current);
    const fixed = pointsIn(current.slice(0, from));
    const added = pointsIn(current.slice(from));
    if (added <= 0) return paint(canvas, current);
    let frame = 0;
    const draw = () => {
      const done = Math.max(0, Math.min(1, (clock.now() - at) / ms));
      paint(canvas, current, fixed + added * done);
      if (done < 1) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [at, clock, ms, from, count, ink]);
  return (
    <div className="paper">
      <canvas ref={ref} width={CANVAS} height={CANVAS} role="img" aria-label="絵" />
      {!strokes.length && <p className="paper-blank">(まっしろ)</p>}
    </div>
  );
}

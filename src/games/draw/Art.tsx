import { useEffect, useEffectEvent, useRef } from "react";
import type { ServerClock } from "../../net/clock.ts";
import type { Stroke } from "./art.ts";
import { CANVAS, paint, pointsIn } from "./paint.ts";
import { REPLAY_MS } from "./rules.ts";

/** A finished drawing, optionally replayed from the shared page turn. */
export function Art({ strokes, replay }: { strokes: Stroke[]; replay?: { at: number; clock: ServerClock } }) {
  const ref = useRef<HTMLCanvasElement>(null);
  // Quiet room updates bring the same drawing in a new array.
  const readStrokes = useEffectEvent(() => strokes);
  const at = replay?.at;
  const clock = replay?.clock;
  useEffect(() => {
    const canvas = ref.current!;
    const strokes = readStrokes();
    if (at === undefined || !clock || clock.now() >= at + REPLAY_MS
      || matchMedia("(prefers-reduced-motion: reduce)").matches) return paint(canvas, strokes);
    const total = pointsIn(strokes);
    let frame = 0;
    const draw = () => {
      const done = Math.max(0, Math.min(1, (clock.now() - at) / REPLAY_MS));
      paint(canvas, strokes, total * done);
      if (done < 1) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [at, clock]);
  return (
    <div className="paper">
      <canvas ref={ref} width={CANVAS} height={CANVAS} role="img" aria-label="絵" />
      {!strokes.length && <p className="paper-blank">(まっしろ)</p>}
    </div>
  );
}

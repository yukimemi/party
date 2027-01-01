import { useEffect, useRef } from "react";
import type { Stroke } from "./art.ts";
import { CANVAS, paint, pointsIn } from "./paint.ts";
import { REPLAY_MS } from "./rules.ts";

/** A finished drawing. With `replay` it draws itself again, stroke by stroke. */
export function Art({ strokes, replay = false }: { strokes: Stroke[]; replay?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const first = useRef(replay);
  useEffect(() => {
    const canvas = ref.current!;
    if (!first.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return paint(canvas, strokes);
    const total = pointsIn(strokes);
    const from = performance.now();
    let frame = 0;
    const draw = () => {
      const done = Math.min(1, (performance.now() - from) / REPLAY_MS);
      paint(canvas, strokes, total * done);
      if (done < 1) frame = requestAnimationFrame(draw);
      else first.current = false;
    };
    draw();
    return () => cancelAnimationFrame(frame);
    // Every update brings the same drawing in a new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="paper">
      <canvas ref={ref} width={CANVAS} height={CANVAS} role="img" aria-label="絵" />
      {!strokes.length && <p className="paper-blank">(まっしろ)</p>}
    </div>
  );
}

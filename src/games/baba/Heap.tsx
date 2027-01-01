import { useLayoutEffect, useRef, useState } from "react";
import { CardFace } from "../../cards/CardFace.tsx";
import { fly } from "../../cards/fly.ts";
import type { Pair } from "./rules.ts";

/** Older pairs are buried anyway. */
const VISIBLE = 14;
const GAP_MS = 90;

/** Every pair thrown so far, in a mess. */
export function Heap({ heap }: { heap: readonly Pair[] }) {
  const [seen, setSeen] = useState({ length: heap.length, before: heap.length });
  if (seen.length !== heap.length) setSeen({ length: heap.length, before: seen.length });
  const first = Math.max(0, heap.length - VISIBLE);
  return (
    <div className="heap" aria-hidden="true">
      {heap.slice(first).map((pair, i) => (
        <Thrown key={first + i} nth={first + i} pair={pair} wait={first + i - seen.before} />
      ))}
    </div>
  );
}

function Thrown({ nth, pair: { by, cards }, wait }: { nth: number; pair: Pair; wait: number }) {
  const ref = useRef<HTMLDivElement>(null);
  // Only what arrives while we watch flies in.
  const [delay] = useState(wait * GAP_MS);
  useLayoutEffect(() => {
    if (delay >= 0) return fly(ref.current, by, { delay, spin: 140 });
  }, [by, delay]);
  // Any fixed scatter will do, as long as a pair keeps its own.
  const [x, y, tilt] = [71, 43, 61].map((range, i) => (((nth + 1) * (nth + 7) * [29, 17, 47][i]) % range) - range / 2);
  return (
    <div className="thrown" style={{ transform: `translate(${x}cqw, ${y}cqh) rotate(${tilt}deg)` }}>
      <div ref={ref}>
        {cards.map((card) => (
          <CardFace key={card} card={card} />
        ))}
      </div>
    </div>
  );
}

import { type PointerEvent, useEffect, useRef, useState } from "react";
import { COLORS, INK, inkOf, PAPER, type Stroke, WIDTHS } from "./art.ts";
import { CANVAS, paint } from "./paint.ts";

/** Points closer together than this say nothing new. */
const STEP = 4;
const COLOR_NAMES = ["消しゴム", "黒", "赤", "オレンジ", "黄", "緑", "水色", "青", "紫", "ピンク", "茶", "肌色"];

/** The easel. Keeps `onChange` up to date, the line being drawn included. */
export function Sketch({ onChange }: { onChange: (strokes: Stroke[]) => void }) {
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ pointer: number; stroke: Stroke } | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [color, setColor] = useState(1);
  const [width, setWidth] = useState(0);
  const left = INK - inkOf(strokes);

  useEffect(() => paint(base.current!, strokes), [strokes]);

  const change = (next: Stroke[]) => {
    setStrokes(next);
    onChange(next);
  };
  const extend = (e: PointerEvent, stroke: Stroke) => {
    const box = top.current!.getBoundingClientRect();
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const { clientX, clientY } of events.length ? events : [e]) {
      const clamp = (v: number) => Math.max(0, Math.min(PAPER, Math.round(v * PAPER)));
      const x = clamp((clientX - box.x) / box.width);
      const y = clamp((clientY - box.y) / box.height);
      const n = stroke.length;
      if (n > 2 && Math.hypot(x - stroke[n - 2], y - stroke[n - 1]) < STEP) continue;
      if (n + 2 <= left) stroke.push(x, y);
    }
    paint(top.current!, [stroke]);
    if (stroke.length >= 4) onChange([...strokes, stroke]);
  };
  const finish = (e: PointerEvent) => {
    const { current } = live;
    if (current?.pointer !== e.pointerId) return;
    live.current = null;
    paint(top.current!, []);
    if (current.stroke.length >= 4) change([...strokes, current.stroke]);
  };

  return (
    <div className="sketch">
      <div className="paper">
        <canvas ref={base} width={CANVAS} height={CANVAS} />
        <canvas
          ref={top}
          width={CANVAS}
          height={CANVAS}
          aria-label="お絵かき用紙"
          onPointerDown={(e) => {
            // A palm or a second finger must not join the line.
            if (live.current || left < 4) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            live.current = { pointer: e.pointerId, stroke: [color, width] };
            extend(e, live.current.stroke);
          }}
          onPointerMove={(e) => {
            if (live.current?.pointer === e.pointerId) extend(e, live.current.stroke);
          }}
          onPointerUp={finish}
          onPointerCancel={finish}
        />
      </div>
      <div className="ink" data-low={left < INK * 0.15} role="meter" aria-label="インクの残り" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((left / INK) * 100)}>
        <i style={{ width: `${(left / INK) * 100}%` }} />
      </div>
      <div className="palette" role="radiogroup" aria-label="色">
        {COLORS.map((paint, i) => (
          <button
            type="button"
            key={paint}
            role="radio"
            aria-checked={i === color}
            aria-label={COLOR_NAMES[i]}
            style={{ background: paint }}
            onClick={() => setColor(i)}
          >
            {i === 0 && "消"}
          </button>
        ))}
      </div>
      <div className="pens">
        <div role="radiogroup" aria-label="太さ">
          {WIDTHS.map((w, i) => (
            <button type="button" key={w} role="radio" aria-checked={i === width} aria-label={["細い", "ふつう", "太い"][i]} onClick={() => setWidth(i)}>
              <i style={{ width: 5 + w * 0.6, height: 5 + w * 0.6 }} />
            </button>
          ))}
        </div>
        <button type="button" className="btn" disabled={!strokes.length} onClick={() => change(strokes.slice(0, -1))}>
          1つ戻す
        </button>
        <button
          type="button"
          className="btn"
          disabled={!strokes.length}
          onClick={() => {
            if (confirm("ぜんぶ消しますか?")) change([]);
          }}
        >
          全消し
        </button>
      </div>
    </div>
  );
}

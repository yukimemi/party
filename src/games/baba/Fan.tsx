import { type CSSProperties, type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef } from "react";
import { type Card, cardName } from "../../cards/cards.ts";
import { CardFace } from "../../cards/CardFace.tsx";
import { fly } from "../../cards/fly.ts";

interface FanProps {
  /** Your own cards, or just how many backs there are. */
  cards: readonly Card[] | number;
  /** The card a finger rests on. */
  touch: number | null;
  /** The card its owner pushed up. */
  bait: number | null;
  pulled?: { by: string; nth: number };
  label: string;
  /** The finger moved on to another card. */
  onSlide?: (nth: number) => void;
  onTap?: (nth: number) => void;
}

export function Fan({ cards, touch, bait, pulled, label, onSlide, onTap }: FanProps) {
  const ref = useRef<HTMLDivElement>(null);
  const places = typeof cards === "number" ? Array.from({ length: cards }, (_, i) => i) : cards;
  const last = places.length - 1;
  const slots = places.map((card, nth) => ({ card, nth }));
  // Kept in one order in the page, so that a shuffle can be seen moving them.
  slots.sort((a, b) => a.card - b.card);

  const slide = ({ clientX }: PointerEvent) => {
    const fan = ref.current!;
    const { left, width } = fan.getBoundingClientRect();
    const step = (width - (fan.firstElementChild as HTMLElement).offsetWidth) / Math.max(1, last);
    onSlide?.(Math.max(0, Math.min(last, step > 0 ? Math.floor((clientX - left) / step) : 0)));
  };
  const step = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) onSlide?.(Math.max(0, Math.min(last, (touch ?? (by > 0 ? -1 : last + 1)) + by)));
  };
  const slider = onSlide && {
    role: "slider",
    tabIndex: 0,
    "aria-valuemin": 1,
    "aria-valuemax": last + 1,
    "aria-valuenow": (touch ?? 0) + 1,
    onKeyDown: step,
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      slide(e);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) slide(e);
    },
  };

  return (
    <div
      ref={ref}
      className="fan"
      aria-label={label}
      data-slide={Boolean(onSlide)}
      data-faces={typeof cards !== "number"}
      style={{ "--n": places.length } as CSSProperties}
      {...slider}
    >
      {slots.map(({ card, nth }) => (
        <FanCard
          key={card}
          card={typeof cards === "number" ? null : card}
          nth={nth}
          last={last}
          touched={touch === nth}
          baited={bait === nth}
          pulledBy={pulled?.nth === nth ? pulled.by : null}
          onTap={onTap && (() => onTap(nth))}
        />
      ))}
    </div>
  );
}

function FanCard({
  card,
  nth,
  last,
  touched,
  baited,
  pulledBy,
  onTap,
}: {
  card: Card | null;
  nth: number;
  last: number;
  touched: boolean;
  baited: boolean;
  pulledBy: string | null;
  onTap?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (pulledBy) return fly(ref.current, pulledBy, { ms: 800, spin: 20, away: true });
  }, [pulledBy]);
  const face = card === null ? <span className="card card-back" /> : <CardFace card={card} />;
  return (
    <div
      ref={ref}
      className="fan-card"
      data-touched={touched || pulledBy !== null}
      data-baited={baited}
      data-pulled={pulledBy !== null}
      style={{ "--at": last ? nth / last : 0.5, "--bend": last ? ((nth * 2) / last - 1) * Math.min(1, last / 6) : 0, zIndex: nth } as CSSProperties}
    >
      {onTap && card !== null ? (
        <button type="button" aria-label={cardName(card)} aria-pressed={baited} onClick={onTap}>
          {face}
        </button>
      ) : (
        face
      )}
    </div>
  );
}

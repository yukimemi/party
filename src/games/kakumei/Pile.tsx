import { useLayoutEffect, useRef, useState } from "react";
import { CardFace } from "../../cards/CardFace.tsx";
import type { TrickPlay } from "./engine.ts";

/** Older plays are buried anyway. */
const VISIBLE = 5;

/** `laid` counts the plays of the whole round, these included. */
export function Pile({ plays, laid }: { plays: readonly TrickPlay[]; laid: number }) {
  // A cleared trick stays around for its way off the table.
  const [last, setLast] = useState({ plays, laid });
  if (plays.length && last.laid !== laid) setLast({ plays, laid });
  const sweeping = !plays.length && last.plays.length > 0;
  const shown = plays.length ? plays : last.plays;
  return (
    <div id="pile" className="pile" data-sweeping={sweeping}>
      {!plays.length && <span className="pile-empty">場</span>}
      {shown.slice(-VISIBLE).map((play, i, { length }) => {
        const depth = length - 1 - i;
        const nth = last.laid - depth;
        return <Thrown key={nth} nth={nth} play={play} depth={depth} />;
      })}
    </div>
  );
}

function Thrown({ nth, play, depth }: { nth: number; play: TrickPlay; depth: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { by, cards } = play;
  // Any fixed scatter will do, as long as a card keeps its own.
  const tilt = ((nth * 47) % 19) - 9;
  const dx = ((nth * 31) % 17) - 8;
  const dy = ((nth * 23) % 13) - 6;

  useLayoutEffect(() => {
    const el = ref.current;
    const seat = document.querySelector(`[data-seat="${by}"]`)?.getBoundingClientRect();
    if (!el || !seat) return;
    const here = el.getBoundingClientRect();
    const x = seat.x + seat.width / 2 - (here.x + here.width / 2);
    const y = seat.y + seat.height / 2 - (here.y + here.height / 2);
    const flight = el.animate(
      [
        { translate: `${x}px ${y}px`, scale: 0.5, rotate: `${tilt * 9}deg`, opacity: 0.4 },
        { translate: "0 0", scale: 1.32, rotate: "0deg", opacity: 1, offset: 0.62, easing: "cubic-bezier(.6,0,1,.6)" },
        { translate: "0 0", scale: 1, rotate: "0deg", opacity: 1 },
      ],
      { duration: 210, easing: "cubic-bezier(.2,.7,.3,1)" },
    );
    return () => flight.cancel();
  }, [by, tilt]);

  return (
    <div
      ref={ref}
      className="thrown"
      data-depth={Math.min(depth, 2)}
      style={{ transform: `translate(${dx}px, ${dy - depth * 7}px) rotate(${tilt}deg)` }}
    >
      {cards.map((card) => (
        <CardFace key={card} card={card} />
      ))}
    </div>
  );
}

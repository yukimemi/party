import { middleOf } from "../fx/director.ts";

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Middle of a player's seat on screen, or of the table when it has none. */
export const seatCenter = (id?: string) =>
  (id && middleOf(document.querySelector(`[data-seat="${id}"]`))) ||
  middleOf(document.getElementById("pile")) || { x: innerWidth / 2, y: innerHeight * 0.42 };

/** Flies a card in from a player's seat, or `away` to it. Returns how to call it off. */
export function fly(
  card: HTMLElement | null,
  seat: string,
  { delay = 0, ms = 420, spin = 0, away = false } = {},
) {
  const here = middleOf(card);
  if (!card || !here || calm.matches) return;
  const there = seatCenter(seat);
  const gone = {
    translate: `${there.x - here.x}px ${there.y - here.y}px`,
    scale: 0.55,
    rotate: `${spin}deg`,
    opacity: away ? 0 : 0.3,
  };
  const landed = { translate: "0 0", scale: 1, rotate: "0deg", opacity: 1 };
  const flight = card.animate(
    away
      ? [landed, { ...landed, translate: "0 -46px", scale: 1.15, offset: 0.35 }, gone]
      : [gone, { ...landed, scale: 1.3, offset: 0.7 }, landed],
    { duration: ms, delay, easing: "cubic-bezier(.3,.6,.3,1)", fill: away ? "forwards" : "backwards" },
  );
  return () => flight.cancel();
}

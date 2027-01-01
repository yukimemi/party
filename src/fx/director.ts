import { particles } from "./particles.ts";

export interface Banner {
  key: number;
  text: string;
  sub?: string;
  tone: "crimson" | "gold" | "cyan" | "violet" | "steel" | "green" | "red" | "yellow" | "blue";
  /** `slam` owns the screen; `strip` is a passing remark. */
  size: "slam" | "strip";
  ms: number;
}

export const GOLD = ["#ffd75e", "#fff3c4", "#ff9f1c"];
export const CRIMSON = ["#ff2e55", "#ff7b3d", "#ffd1a8"];
export const VIOLET = ["#c78bff", "#ffffff", "#5a3bff"];
export const PARTY = ["#ff2e55", "#ffd75e", "#38e8ff", "#7dff9b", "#c78bff", "#ffffff"];

const calm = matchMedia("(prefers-reduced-motion: reduce)");

export function shake(power: number, ms: number) {
  if (calm.matches) return;
  const stage = document.getElementById("stage");
  const frames = Array.from({ length: 9 }, (_, i) => {
    const left = 1 - i / 8;
    const x = (Math.random() * 2 - 1) * power * left;
    const y = (Math.random() * 2 - 1) * power * left;
    return { transform: `translate(${x}px, ${y}px) rotate(${x * 0.04}deg)` };
  });
  stage?.animate(frames, { duration: ms, easing: "linear" });
}

export function flash(color: string, peak: number, ms: number) {
  if (calm.matches) return;
  document
    .getElementById("flash")
    ?.animate(
      [
        { background: color, opacity: peak },
        { background: color, opacity: 0 },
      ],
      { duration: ms, easing: "ease-out" },
    );
}

export function buzz(pattern: number[]) {
  navigator.vibrate?.(pattern);
}

export const middleOf = (element: Element | null | undefined) => {
  const rect = element?.getBoundingClientRect();
  return rect && { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
};

let nextKey = 1;

export function banner(
  size: Banner["size"],
  tone: Banner["tone"],
  text: string,
  sub?: string,
  ms = size === "slam" ? 1200 : 750,
): Banner {
  return { key: nextKey++, size, tone, text, sub, ms };
}

/** Confetti for the standings screen. */
export function celebrate() {
  for (const [x, delay] of [[0, 0], [innerWidth, 160], [innerWidth / 2, 420]] as const)
    setTimeout(
      () =>
        particles.burst({ x, y: innerHeight * 0.65, count: 80, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 3, spread: 0.8, gravity: 520 }),
      delay,
    );
}

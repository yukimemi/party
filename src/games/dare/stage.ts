import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, middleOf, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { DareEvent, PassReason } from "./rules.ts";
import { SPIN_MS } from "./wheel.ts";

const SPIN = "だれに止まる?";
const DONE = ["やったね!", "さん、ナイス挑戦!"] as const;
const PASS = "つぎ、いこう!";
const PASS_SUBS: Record<PassReason, string> = {
  self: "パスもぜんぜんOK",
  time: "時間になりました",
  away: "先に進みます",
};
const END = ["結果発表!", "みんな、おつかれさま!"] as const;

export const DARE_SHOUTS = [SPIN, ...DONE, PASS, ...Object.values(PASS_SUBS), ...END, "0123456789回目"].join("");

export const DARE_REFUSALS: Partial<Record<string, string>> = {
  tooLate: "もうつぎに進みました",
  tooEarly: "まだ押せません",
  badMove: "その操作はできません",
};

export function stageDare(event: DareEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "spin":
      return banner("strip", "violet", SPIN, `${event.round}回目`, 900);
    case "done": {
      flash("#ffd75e", 0.45, 500);
      if (event.who === view.you) buzz([40, 40, 100]);
      particles.burst({ ...middle, count: 90, colors: PARTY, speed: 1100, shape: "paper", size: 5, life: 2, gravity: 620 });
      const name = view.players.find((p) => p.id === event.who)?.name ?? "";
      return banner("slam", "gold", DONE[0], name + DONE[1], 1900);
    }
    case "pass":
      return banner("strip", "cyan", PASS, PASS_SUBS[event.why], 1300);
    case "end":
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), VIOLET[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: 70, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      return banner("slam", "violet", END[0], END[1], 2100);
  }
}

export function soundDare(audio: Audio, event: DareEvent, at: number, position: Position): number {
  switch (event.type) {
    case "spin":
      travel(audio, [67, 72, 76, 79], at, 0.09, position);
      hiss(audio, audio.hall, { at: at + 0.35, length: 0.6, gain: 0.22, filter: "bandpass", from: 500, to: 3200, q: 1.2, attack: 0.4 });
      // The band steps back, so that the wheel can be heard slowing down.
      return SPIN_MS / 1000 - 0.6;
    case "done":
      for (const [i, note] of [79, 83, 86, 91].entries()) bell(audio, audio.se, note, at + i * 0.08, 0.4, 0.5);
      stab(audio, [67, 71, 74, 79], at + 0.24, 0.9, 1);
      return 1.3;
    case "pass":
      travel(audio, [72, 76, 79], at, 0.09, position);
      return 0.5;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.3, 1.2);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
      boom(audio, at + 0.44, 0.7);
      return 1.8;
  }
}

/** One hop of the wheel; `part` runs up to 1 as it slows, and the notes climb with it. */
export function playHop(audio: Audio, at: number, part: number) {
  tone(audio, audio.se, { type: "triangle", from: 660 * 2 ** (part ** 2), at, length: 0.07, gain: 0.16 + 0.16 * part ** 3 });
  hiss(audio, audio.se, { at, length: 0.02, gain: 0.14, filter: "bandpass", from: 2800, q: 2 });
}

/** The wheel has stopped. */
export function playLanding(audio: Audio, at: number) {
  boom(audio, at, 0.6);
  slash(audio, at, 0.5);
  stab(audio, [60, 64, 67, 72, 76], at + 0.02, 1, 1.1);
}

/** The dare opens. */
export function playOpening(audio: Audio, at: number) {
  bell(audio, audio.se, 84, at, 0.35, 0.35);
  bell(audio, audio.se, 91, at + 0.09, 0.35, 0.6);
}

export function showLanding(face: Element | null, you: boolean) {
  const middle = middleOf(face);
  if (middle) {
    particles.ring(middle.x, middle.y, 150, GOLD[0], 14, 0.6);
    particles.burst({ ...middle, count: 60, colors: GOLD, speed: 800 });
  }
  shake(you ? 12 : 6, 320);
  if (you) buzz([60, 40, 160]);
}

export const CHEERS = [
  { face: "👏", label: "拍手する" },
  { face: "📣", label: "声援を送る" },
  { face: "🎉", label: "お祝いする" },
] as const;
export type Cheer = (typeof CHEERS)[number]["face"];

/** Somebody cheers: from their own phone only, so it comes from where they sit. */
export function cheer(face: Cheer, button: Element, audio: Audio | null) {
  const middle = middleOf(button)!;
  buzz([20]);
  particles.burst({ ...middle, count: 26, colors: PARTY, speed: 900, shape: face === "👏" ? "spark" : "paper", size: 4, life: 1.3, spread: 0.6 });
  if (!audio) return;
  const at = audio.ctx.currentTime;
  switch (face) {
    case "👏":
      for (let i = 0; i < 5; i++)
        hiss(audio, audio.se, { at: at + i * 0.11, length: 0.06, gain: 0.5, filter: "bandpass", from: 1300 + (i % 2) * 300, q: 1.1 });
      break;
    case "📣":
      for (const [offset, length] of [[0, 0.1], [0.14, 0.1], [0.28, 0.35]])
        for (const hz of [466, 587])
          tone(audio, audio.se, { type: "sawtooth", from: hz, at: at + offset, length, gain: 0.16, cutoff: 2600, attack: 0.01 });
      break;
    case "🎉":
      hiss(audio, audio.se, { at, length: 0.12, gain: 0.5, filter: "lowpass", from: 4000, to: 500 });
      for (const [i, note] of [84, 88, 91, 96].entries()) bell(audio, audio.se, note, at + 0.05 + i * 0.05, 0.22, 0.4);
  }
}

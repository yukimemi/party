import { bell, boom, type Position, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type Kind, ROUND_MS } from "./rules.ts";
import type { TapEvent } from "./rules.ts";

export const KIND_NAMES: Record<Kind, string> = { mash: "連打", just: "ぴったり", rhythm: "リズム" };

export const TAP_SHOUTS = "連打・タイミング全回第0123456789ラストぴったりリズムの勝ち!だれも押さなかったそこまで";

export function stageTap(event: TapEvent, view: RoomView): Banner | null {
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "open":
      shake(10, 400);
      buzz([30]);
      particles.burst({ ...middle, count: 60, colors: PARTY, speed: 900 });
      return banner("slam", "violet", "連打・タイミング", `全${event.count}回`, 1850);
    case "round":
      if (event.last) flash("#ffd75e", 0.4, 500);
      return banner("slam", event.last ? "gold" : "cyan", event.last ? "ラスト!" : `第${event.number}回`, KIND_NAMES[event.kind], 1400);
    case "result": {
      if (!event.winners.length) return banner("slam", "steel", "だれも押さなかった", undefined, 1600);
      const mine = event.winners.includes(view.you);
      flash("#ffd75e", 0.5, 500);
      if (mine) buzz([40, 40, 40, 40, 160]);
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      return banner("slam", "gold", `${event.winners.map(name).join("・")}の勝ち!`, KIND_NAMES[event.kind], 1600);
    }
    case "end":
      shake(8, 300);
      return banner("slam", "gold", "そこまで!", undefined, 950);
  }
}

export function soundTap(audio: Audio, event: TapEvent, at: number, position: Position): number {
  switch (event.type) {
    case "open":
      travel(audio, [72, 76, 79, 84, 79, 84, 88], at, 0.09, position);
      stab(audio, [60, 64, 67, 72], at + 0.7, 1, 1.1);
      boom(audio, at + 0.7, 0.6);
      return 1.6;
    case "round": {
      stab(audio, event.last ? [57, 60, 64, 69] : [60, 64, 67, 72], at, 0.3, 0.9);
      // 3, 2, 1 on the last seconds before the start.
      const start = at + ROUND_MS / 1000;
      for (let i = 1; i <= 3; i++) playCount(audio, start - i, false);
      // A rhythm round counts itself in from the start.
      if (event.kind !== "rhythm") playCount(audio, start, true);
      return ROUND_MS / 1000;
    }
    case "result":
      if (!event.winners.length) {
        tone(audio, audio.se, { type: "sawtooth", from: 196, to: 150, at, length: 0.6, gain: 0.2, cutoff: 1500 });
        return 0.8;
      }
      for (const [note, offset] of [[88, 0], [84, 0.17], [88, 0.4]] as const) bell(audio, audio.se, note, at + offset, 0.5, 0.8);
      stab(audio, [60, 64, 67, 72, 76], at + 0.6, 0.9, 1.1);
      return 1.5;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1;
  }
}

/** One count before a round, or the start itself. */
export const playCount = (audio: Audio, at: number, go: boolean) =>
  tone(audio, audio.se, { type: "square", from: go ? 1760 : 880, at, length: go ? 0.35 : 0.1, gain: 0.22, cutoff: 4000 });

/** One beat of the count-in; the first of the bar louder. */
export const playBeat = (audio: Audio, at: number, first: boolean) =>
  tone(audio, audio.se, { type: "triangle", from: first ? 1568 : 1046, at, length: 0.06, gain: first ? 0.4 : 0.28 });

/** This phone's own press. */
export function playPress(audio: Audio) {
  tone(audio, audio.se, { from: 300, to: 90, at: audio.ctx.currentTime, length: 0.07, gain: 0.5 });
}

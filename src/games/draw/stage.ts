import { bell, boom, type Position, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { REPLAY_MS } from "../../sketch/art.ts";
import type { DrawEvent, Task } from "./rules.ts";

const CALLS: Record<Task["kind"], [text: string, tone: Banner["tone"]]> = {
  word: ["お題を決めよう", "gold"],
  art: ["描け!", "crimson"],
  text: ["これ、なに?", "cyan"],
};

export const DRAW_SHOUTS = "お題を決めよう描け!これ、なに?答え合わせの本どうしてこうなった伝わった!おしまい";

export function stageDraw(event: DrawEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  switch (event.type) {
    case "step": {
      const [text, tone] = CALLS[event.kind];
      buzz([30]);
      return banner("slam", tone, text, view.table?.game === "draw" ? `${event.step + 1} / ${view.table.steps}` : undefined, 1350);
    }
    case "reveal":
      flash("#fff1c2", 0.5, 600);
      shake(10, 400);
      return banner("slam", "violet", "答え合わせ", "いったい、どこで変わった?", 1850);
    case "open":
      return banner("strip", "gold", `${who(event.owner)} の本`, undefined, 1500);
    case "flip":
      return null;
    case "verdict": {
      const sub = `${event.from} → ${event.to}`;
      if (!event.same) {
        shake(6, 300);
        return banner("strip", "steel", "どうしてこうなった", sub, 2100);
      }
      flash("#ffd75e", 0.5, 600);
      shake(12, 450);
      buzz([40, 40, 120]);
      for (let i = 0; i < 3; i++)
        particles.ring(innerWidth / 2, innerHeight * 0.42, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: 80, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      return banner("slam", "gold", "伝わった!", sub, 2100);
    }
    case "end":
      return banner("slam", "gold", "おしまい", undefined, 950);
  }
}

export function soundDraw(audio: Audio, event: DrawEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "step":
      travel(audio, event.kind === "art" ? [67, 72, 76, 79] : [79, 76, 72, 76], at, 0.07, position);
      stab(audio, [60, 64, 67, 72], at + 0.28, 0.5, 0.8);
      return 0.8;
    case "reveal":
      for (let i = 0; i < 14; i++)
        hiss(audio, se, { at: at + i * 0.055, length: 0.05, gain: 0.12 + i * 0.025, filter: "bandpass", from: 1400, q: 0.8 });
      stab(audio, [62, 67, 71, 74], at + 0.8, 1, 1.2);
      boom(audio, at + 0.8, 0.7);
      return 1.6;
    case "open":
      hiss(audio, se, { at, length: 0.35, gain: 0.35, filter: "bandpass", from: 700, to: 4200, q: 1, attack: 0.12 });
      travel(audio, [72, 79, 84], at + 0.2, 0.09, position);
      return 0;
    case "flip":
      hiss(audio, se, { at, length: 0.22, gain: 0.35, filter: "bandpass", from: 900, to: 3600, q: 1, attack: 0.06 });
      if (event.art) {
        // A pencil at work for as long as the drawing takes.
        for (let t = 0.15; t < REPLAY_MS / 1000; t += 0.13)
          hiss(audio, se, { at: at + t, length: 0.11, gain: 0.09, filter: "bandpass", from: 3000 + 1400 * Math.sin(t * 9), to: 2200, q: 2, attack: 0.03 });
      } else {
        bell(audio, se, 76, at + 0.2, 0.3, 0.3);
        bell(audio, se, 83, at + 0.3, 0.3, 0.5);
      }
      return 0;
    case "verdict":
      if (event.same) {
        travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
        stab(audio, [60, 64, 67, 72, 76], at + 0.5, 1.3, 1.3);
        boom(audio, at + 0.5, 0.7);
        return 1.8;
      }
      [67, 66, 65, 64].forEach((note, i) =>
        tone(audio, i === 3 ? hall : se, { type: "sawtooth", from: midiToHz(note), at: at + i * 0.2, length: i === 3 ? 0.8 : 0.18, gain: 0.2, cutoff: 1500 }),
      );
      return 1.2;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1;
  }
}

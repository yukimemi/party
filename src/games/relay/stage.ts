import { bell, boom, type Position, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type RelayEvent, STROKE_REPLAY_MS } from "./rules.ts";

export const RELAY_SHOUTS = "第1234567890問ちがう!ラストチャンス!正解!ざんねん…おしまい";

export function stageRelay(event: RelayEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  switch (event.type) {
    case "picture":
      buzz([30]);
      return banner("slam", "cyan", `第${event.picture + 1}問`, `当てる人: ${who(event.guesser)}`, 1500);
    case "stroke":
      return null;
    case "miss":
      shake(5, 220);
      return banner("strip", "steel", "ちがう!", `「${event.text}」`, 1100);
    case "final":
      buzz([40, 40]);
      return banner("slam", "violet", "ラストチャンス!", `${who(event.guesser)} の最後の答え`, 1400);
    case "reveal": {
      if (!event.hit) {
        shake(6, 300);
        return banner("strip", "crimson", "ざんねん…", `正解は「${event.word}」`, 1900);
      }
      flash("#ffd75e", 0.5, 600);
      shake(12, 450);
      buzz([40, 40, 120]);
      for (let i = 0; i < 3; i++)
        particles.ring(innerWidth / 2, innerHeight * 0.42, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({
          x,
          y: innerHeight * 0.7,
          count: 80,
          colors: PARTY,
          speed: 1500,
          shape: "paper",
          size: 5,
          life: 2.6,
          spread: 0.7,
          gravity: 620,
        });
      return banner("slam", "gold", "正解!", `「${event.word}」 +${event.points}点`, 2100);
    }
    case "end":
      return banner("slam", "gold", "おしまい", undefined, 950);
  }
}

export function soundRelay(audio: Audio, event: RelayEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "picture":
      travel(audio, [67, 72, 76, 79], at, 0.07, position);
      stab(audio, [60, 64, 67, 72], at + 0.28, 0.5, 0.8);
      return 0.8;
    case "stroke":
      if (event.count > 0) {
        hiss(audio, se, { at, length: 0.18, gain: 0.25, filter: "bandpass", from: 900, to: 3200, q: 1, attack: 0.05 });
        for (let t = 0.12; t < STROKE_REPLAY_MS / 1000; t += 0.13)
          hiss(audio, se, {
            at: at + t,
            length: 0.1,
            gain: 0.09,
            filter: "bandpass",
            from: 3000 + 1400 * Math.sin(t * 9),
            to: 2200,
            q: 2,
            attack: 0.03,
          });
      } else {
        bell(audio, se, 64, at, 0.2, 0.22);
      }
      return 0;
    case "miss":
      [64, 60].forEach((note, i) =>
        tone(audio, se, { type: "sawtooth", from: midiToHz(note), at: at + i * 0.12, length: 0.14, gain: 0.18, cutoff: 1400 }),
      );
      return 0.5;
    case "final":
      travel(audio, [72, 75, 79, 84], at, 0.07, position);
      stab(audio, [62, 67, 71, 74], at + 0.3, 0.6, 0.9);
      return 0.9;
    case "reveal":
      if (event.hit) {
        travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
        stab(audio, [60, 64, 67, 72, 76], at + 0.5, 1.3, 1.3);
        boom(audio, at + 0.5, 0.7);
        return 1.8;
      }
      [67, 66, 65, 64].forEach((note, i) =>
        tone(audio, i === 3 ? hall : se, {
          type: "sawtooth",
          from: midiToHz(note),
          at: at + i * 0.2,
          length: i === 3 ? 0.8 : 0.18,
          gain: 0.2,
          cutoff: 1500,
        }),
      );
      return 1.2;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1;
  }
}

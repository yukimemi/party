import { bell, boom, type Position, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf } from "../../game/protocol.ts";
import type { ItoEvent } from "./rules.ts";

export const ITO_SHOUTS = "数字を配ったよ並べよう!オープン!パーフェクト!/成功0123456789クリア協力";

export const ITO_REFUSALS: Partial<Record<string, string>> = {
  tooLate: "もう次の場面に進みました",
  digits: "数字は使えないよ! 言葉だけでたとえてね",
  unplaced: "先に自分のカードを列に置いてね",
  badMove: "その操作はできません",
};

export const placeIto = (_place: number, { score }: TableOf<"ito">) =>
  score && score.ok === score.total ? "クリア!" : "協力";

export function stageIto(event: ItoEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";

  switch (event.type) {
    case "deal":
      buzz([30]);
      return banner("slam", "cyan", "数字を配ったよ", "言葉だけでたとえよう", 1500);
    case "line":
      buzz([30, 30]);
      return banner("slam", "gold", "並べよう!", "小さい順になるように相談", 1400);
    case "reveal":
      buzz([40, 40, 40]);
      shake(8, 300);
      return banner("slam", "violet", "オープン!", "小さい順になっているかな…", 1700);
    case "flip":
      if (event.ok) {
        flash("#ffd75e", 0.35, 380);
        particles.burst({ ...middle, count: 48, colors: GOLD, speed: 680 });
        if (event.who === view.you) buzz([25]);
        return banner("strip", "gold", String(event.number), `${name(event.who)} OK!`, 1250);
      }
      flash("#ff2e55", 0.5, 450);
      shake(14, 380);
      buzz([120]);
      return banner("strip", "crimson", String(event.number), `${name(event.who)} ぎゃく!`, 1250);
    case "end": {
      const perfect = event.score === event.total;
      if (perfect) {
        for (let i = 0; i < 3; i++)
          particles.ring(middle.x, middle.y, innerHeight * (0.28 + i * 0.18), GOLD[i], 18, 0.8 + i * 0.2);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 70, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
        return banner("slam", "gold", "パーフェクト!", `${event.total}枚ぜんぶ成功!`, 2200);
      }
      particles.ring(middle.x, middle.y, innerHeight * 0.32, VIOLET[0], 14, 0.8);
      return banner(
        "slam",
        event.score >= Math.ceil(event.total * 0.7) ? "cyan" : "steel",
        `${event.score}/${event.total} 成功`,
        "つぎはパーフェクトを目指そう!",
        2200,
      );
    }
  }
}

export function soundIto(audio: Audio, event: ItoEvent, at: number, position: Position): number {
  const { se } = audio;
  switch (event.type) {
    case "deal":
      travel(audio, [64, 67, 71, 76], at, 0.1, position);
      stab(audio, [60, 64, 67, 72], at + 0.42, 0.7, 0.7);
      return 1.3;
    case "line":
      travel(audio, [72, 76, 79, 84], at, 0.08, position);
      stab(audio, [65, 69, 72, 77], at + 0.32, 0.6, 0.85);
      return 1.0;
    case "reveal":
      for (let i = 0; i < 20; i++)
        hiss(audio, se, { at: at + i * 0.075, length: 0.06, gain: 0.08 + i * 0.015, filter: "bandpass", from: 1400, q: 0.8 });
      return 1.7;
    case "flip":
      if (event.ok) {
        // The bigger the card, the higher the bell: a good line climbs.
        const pitch = 60 + Math.round(event.number / 4);
        bell(audio, se, pitch, at, 0.45, 0.28);
        bell(audio, se, pitch + 7, at + 0.1, 0.45, 0.65);
        stab(audio, [64, 67, 71, 76], at + 0.1, 0.55, 0.7);
        return 0.9;
      }
      boom(audio, at, 0.75);
      for (const offset of [0, 0.22])
        tone(audio, se, { type: "square", from: 165, to: 118, at: at + offset, length: 0.2, gain: 0.22, cutoff: 900 });
      return 1.0;
    case "end":
      if (event.score === event.total) {
        stab(audio, [60, 64, 67, 72], at, 0.24, 0.8);
        stab(audio, [65, 69, 72, 77], at + 0.22, 0.24, 0.8);
        stab(audio, [67, 71, 74, 79, 84], at + 0.44, 1.3, 1.3);
        travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
        boom(audio, at + 0.44, 0.7);
        return 1.9;
      }
      stab(audio, [60, 64, 67, 72], at, 0.3, 0.7);
      stab(audio, [62, 65, 69, 74], at + 0.3, 1.0, 0.8);
      return 1.5;
  }
}

import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { NgwordEvent } from "./rules.ts";

export const NGWORD_SHOUTS = "ワード確認スタート!アウトはずれ離席降参1位正解タイムアップ決着";

const nameOf = (view: RoomView, id: string) => view.players.find((p) => p.id === id)?.name ?? "";

export function stageNgword(event: NgwordEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "deal":
      buzz([30]);
      return banner("slam", "cyan", "ワード確認", "自分のだけはヒミツ!", 1550);
    case "talk":
      return banner("slam", "gold", "スタート!", "会話で自分のワードを当てよう", 1450);
    case "out": {
      const name = nameOf(view, event.who);
      if (event.reason === "left") {
        return banner("strip", "steel", "離席", `${name}（${event.word}）`, 1700);
      }
      if (event.reason === "quit") {
        if (event.who === view.you) buzz([80]);
        return banner("strip", "steel", "降参", `${name}「${event.word}」`, 1700);
      }
      if (event.reason === "ng") {
        flash("#ff2e55", 0.55, 550);
        shake(16, 450);
        if (event.who === view.you) buzz([200, 60, 200]);
        particles.burst({ ...middle, count: 90, colors: CRIMSON, speed: 950 });
        return banner("slam", "crimson", "アウト!", `${name}「${event.word}」`, 2500);
      }
      flash("#ff1744", 0.45, 500);
      shake(10, 350);
      if (event.who === view.you) buzz([180]);
      return banner("slam", "steel", "はずれ!", `${name} 正解は「${event.word}」`, 2500);
    }
    case "guess": {
      const name = nameOf(view, event.who);
      flash("#ffd75e", 0.5, 550);
      shake(8, 300);
      if (event.who === view.you) buzz([60, 40, 120]);
      particles.burst({ ...middle, count: 110, colors: GOLD, speed: 1000 });
      const title = event.order === 1 ? "1位正解!" : "正解!";
      return banner("slam", "gold", title, `${name}「${event.word}」`, 2500);
    }
    case "end": {
      const colors = event.reason === "all" ? GOLD : VIOLET;
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), colors[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({
          x,
          y: innerHeight * 0.7,
          count: 70,
          colors: PARTY,
          speed: 1500,
          shape: "paper",
          size: 5,
          life: 2.6,
          spread: 0.7,
          gravity: 620,
        });
      return event.reason === "time"
        ? banner("slam", "violet", "タイムアップ!", "結果発表", 2100)
        : banner("slam", "gold", "決着!", "全員のワードが出そろった", 2100);
    }
  }
}

export function soundNgword(audio: Audio, event: NgwordEvent, at: number, position: Position): number {
  const { se } = audio;
  switch (event.type) {
    case "deal":
      travel(audio, [67, 71, 74, 79], at, 0.09, position);
      stab(audio, [60, 64, 67, 72], at + 0.36, 0.7, 0.75);
      return 1.2;
    case "talk":
      travel(audio, [72, 76, 79, 84], at, 0.08, position);
      stab(audio, [60, 64, 67, 72], at + 0.32, 0.6, 0.85);
      return 1;
    case "out":
      if (event.reason === "left" || event.reason === "quit") {
        tone(audio, se, { type: "triangle", from: 420, to: 240, at, length: 0.35, gain: 0.22 });
        return 0.5;
      }
      if (event.reason === "ng") {
        boom(audio, at, 1);
        slash(audio, at, 0.9);
        stab(audio, [50, 53, 57, 62], at + 0.05, 1.2, 1.15);
        return 1.5;
      }
      for (const offset of [0, 0.28])
        tone(audio, se, { type: "square", from: 155, to: 120, at: at + offset, length: 0.22, gain: 0.22, cutoff: 900 });
      return 1;
    case "guess":
      bell(audio, se, 84, at, 0.5, 0.35);
      bell(audio, se, 88, at + 0.1, 0.5, 0.35);
      bell(audio, se, 91, at + 0.2, 0.55, 0.9);
      stab(audio, event.order === 1 ? [65, 69, 72, 77, 81] : [60, 64, 67, 72], at + 0.2, 1, 1);
      return 1.3;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.3, 1.2);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
      boom(audio, at + 0.44, 0.7);
      return 1.8;
  }
}

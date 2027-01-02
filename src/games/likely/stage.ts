import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, flash, GOLD, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf } from "../../game/protocol.ts";
import { titleOf } from "./prompts.ts";
import { type LikelyEvent, STEP_MS, stepsOf } from "./rules.ts";

export const LIKELY_SHOUTS = "お題0123456789ラスト!集計中…同票投票なし結果発表";

export const LIKELY_REFUSALS: Partial<Record<string, string>> = {
  tooLate: "この投票はもう締め切りました",
  tooSoon: "まだ締め切れません",
  voted: "もう投票しています",
  badMove: "その操作はできません",
};

/** A seat given up during the game is gone from the room by the time of the recap. */
export const nameOf = (view: RoomView, id: string) => view.players.find((p) => p.id === id)?.name ?? "退出した人";

/** Lets the bars out ahead of the new state, which comes with the crown. */
export function reduceLikely(table: TableOf<"likely">, event: LikelyEvent): TableOf<"likely"> {
  return event.type === "bars" ? { ...table, phase: "bars", canClose: false, outcome: event.outcome } : table;
}

export function stageLikely(event: LikelyEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "prompt":
      buzz([30]);
      return banner("slam", event.last ? "crimson" : "cyan", event.last ? "ラスト!" : `お題${event.number}`, "ぴったりな人に投票しよう", 1600);
    case "count":
      buzz([40, 40, 40]);
      return banner("slam", "violet", "集計中…", "いちばん票を集めたのは…", 1700);
    case "bars":
      return null;
    case "crown": {
      const [first, ...tied] = event.who;
      flash("#ffd75e", 0.5, 550);
      shake(12, 400);
      if (event.who.includes(view.you)) buzz([60, 40, 60, 40, 160]);
      particles.burst({ ...middle, count: 120, colors: GOLD, speed: 1050 });
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: 50, colors: PARTY, speed: 1400, shape: "paper", size: 5, life: 2.4, spread: 0.7, gravity: 620 });
      return tied.length
        ? banner("slam", "gold", "同票!", `${event.who.length}人で「${titleOf(event.prompt)}」`, 2400)
        : banner("slam", "gold", nameOf(view, first), titleOf(event.prompt), 2400);
    }
    case "none":
      return banner("slam", "steel", "投票なし", "このお題はおあずけ。つぎへ!", 2100);
    case "end":
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      return banner("slam", "gold", "結果発表!", "今日の「話題の人」は…", 1900);
  }
}

export function soundLikely(audio: Audio, event: LikelyEvent, at: number, position: Position): number {
  const { se } = audio;
  switch (event.type) {
    case "prompt":
      travel(audio, [67, 72, 76, 79], at, 0.09, position);
      stab(audio, event.last ? [57, 60, 64, 69] : [60, 64, 67, 72], at + 0.36, 0.7, 0.8);
      return 1.2;
    case "count":
      for (let i = 0; i < 22; i++)
        hiss(audio, se, { at: at + i * 0.078, length: 0.06, gain: 0.08 + i * 0.017, filter: "bandpass", from: 1400, q: 0.8 });
      return 1.8;
    case "bars": {
      // One bell for each group of bars, climbing towards the winner.
      const steps = stepsOf(event.outcome.tally).length;
      for (let i = 0; i < steps; i++) bell(audio, se, 64 + i * 4, at + (i * STEP_MS) / 1000, 0.4, 0.5);
      hiss(audio, se, { at: at + (steps * STEP_MS) / 1000, length: 0.6, gain: 0.25, filter: "bandpass", from: 500, to: 5000, q: 1.2, attack: 0.5 });
      return (steps * STEP_MS) / 1000 + 0.6;
    }
    case "crown":
      boom(audio, at, 0.9);
      slash(audio, at, 0.7);
      stab(audio, event.who.length > 1 ? [62, 65, 69, 74] : [65, 69, 72, 77, 81], at, 1.3, 1.25);
      travel(audio, [77, 81, 84, 89], at + 0.25, 0.09, position);
      return 1.6;
    case "none":
      for (const offset of [0, 0.3])
        tone(audio, se, { type: "triangle", from: 330, to: 220, at: at + offset, length: 0.26, gain: 0.22 });
      return 0.9;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
      boom(audio, at + 0.44, 0.7);
      return 1.7;
  }
}

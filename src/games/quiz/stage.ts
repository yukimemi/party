import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type QuizEvent, RIGHT_POINTS } from "./rules.ts";

export const QUIZ_SHOUTS = "早押しクイズ第0123456789問最終問題!正解!ブブー!ざんねん!そこまで!";

export function stageQuiz(event: QuizEvent, view: RoomView): Banner | null {
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "open":
      shake(10, 400);
      buzz([30]);
      particles.burst({ ...middle, count: 60, colors: PARTY, speed: 900 });
      return banner("slam", "violet", "早押しクイズ", `全${event.count}問`, 1850);
    case "question":
      if (event.last) flash("#ffd75e", 0.4, 500);
      return banner("slam", event.last ? "gold" : "cyan", event.last ? "最終問題!" : `第${event.number}問`, event.genre, 1400);
    case "buzz": {
      const mine = event.who === view.you;
      const at = middleOf(document.querySelector(".quiz-pad")) ?? middle;
      flash("#ff2e55", 0.45, 350);
      shake(mine ? 16 : 9, 350);
      if (mine) buzz([60, 30, 60]);
      particles.ring(at.x, at.y, innerHeight * 0.45, CRIMSON[0], 20, 0.6);
      particles.burst({ ...at, count: 50, colors: CRIMSON, speed: 1100 });
      return banner("strip", "crimson", `${name(event.who)}!`, mine ? "答えをえらんで!" : "答えをどうぞ!", 850);
    }
    case "right": {
      const mine = event.who === view.you;
      flash("#ffd75e", 0.55, 600);
      shake(12, 450);
      if (mine) buzz([40, 40, 40, 40, 160]);
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: mine ? 110 : 60, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      return banner("slam", "gold", "正解!", `${name(event.who)} +${RIGHT_POINTS}点`, 1800);
    }
    case "wrong":
      flash("#3a4fd8", 0.5, 450);
      shake(14, 450);
      if (event.who === view.you) buzz([250]);
      return banner("slam", "steel", "ブブー!", `${name(event.who)} ${event.late ? "時間切れ" : "おてつき"}`, 1400);
    case "missed":
      return banner("slam", "steel", "ざんねん!", `答えは「${event.answer}」`, 1600);
    case "end":
      shake(8, 300);
      return banner("slam", "gold", "そこまで!", undefined, 950);
  }
}

export function soundQuiz(audio: Audio, event: QuizEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "open":
      travel(audio, [72, 76, 79, 84, 79, 84, 88], at, 0.09, position);
      stab(audio, [60, 64, 67, 72], at + 0.7, 1, 1.1);
      boom(audio, at + 0.7, 0.6);
      return 1.6;
    case "question":
      // "De-den!"
      stab(audio, event.last ? [57, 60, 64, 69] : [60, 64, 67, 72], at, 0.14, 0.9);
      stab(audio, event.last ? [56, 62, 64, 71] : [60, 65, 69, 72], at + 0.2, event.last ? 1.2 : 0.7, 1.2);
      boom(audio, at + 0.2, event.last ? 0.9 : 0.45);
      if (event.last) slash(audio, at, 0.7);
      return 1.1;
    case "buzz":
      for (const [note, offset] of [[88, 0], [84, 0.16]] as const) bell(audio, se, note, at + offset, 0.5, 0.9);
      travel(audio, [76, 79, 84, 88], at + 0.25, 0.05, position);
      boom(audio, at, 0.5);
      return 0.6;
    case "right":
      for (const [note, offset] of [[88, 0], [84, 0.17], [88, 0.4], [84, 0.57]] as const)
        bell(audio, se, note, at + offset, 0.5, 0.8);
      stab(audio, [60, 64, 67, 72, 76], at + 0.85, 1.1, 1.2);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.85, 0.07, position);
      return 2;
    case "wrong":
      for (const [offset, length] of [[0, 0.16], [0.24, 0.7]] as const)
        for (const hz of [116, 123])
          tone(audio, se, { type: "sawtooth", from: hz, at: at + offset, length, gain: 0.3, attack: 0.01, cutoff: 1300 });
      hiss(audio, hall, { at: at + 0.24, length: 0.3, gain: 0.25, filter: "lowpass", from: 900, to: 200 });
      return 1.1;
    case "missed":
      [67, 66, 65, 64].forEach((note, i) =>
        tone(audio, i === 3 ? hall : se, { type: "sawtooth", from: midiToHz(note), at: at + i * 0.18, length: i === 3 ? 0.8 : 0.16, gain: 0.2, cutoff: 1500 }),
      );
      return 1.3;
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1;
  }
}

/** The thump of this phone's own button, before the server has a say. */
export function playPress(audio: Audio) {
  const at = audio.ctx.currentTime;
  tone(audio, audio.se, { from: 240, to: 60, at, length: 0.14, gain: 0.8 });
  tone(audio, audio.se, { type: "square", from: 1320, at, length: 0.28, gain: 0.2, cutoff: 4000 });
}

/** One letter appearing. */
export const playLetter = (audio: Audio, at: number) =>
  hiss(audio, audio.se, { at, length: 0.018, gain: 0.16, filter: "bandpass", from: 3400, q: 3 });

/** One second of the last call; the final three press harder. */
export const playSecond = (audio: Audio, at: number, left: number) =>
  tone(audio, audio.se, { type: "triangle", from: left <= 3 ? 1320 : 880, at, length: 0.07, gain: left <= 3 ? 0.3 : 0.16 });

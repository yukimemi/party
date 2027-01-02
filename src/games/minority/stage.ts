import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type Goal, type MinorityEvent, tally, type Verdict } from "./rules.ts";

export const MINORITY_SHOUTS =
  "少数派多数派第0123456789問最終問題!出そろった!時間切れ!1人だけ!同じ人数!全員いっしょ!だれもいない…結果発表!";

export const MINORITY_REFUSALS: Partial<Record<string, string>> = {
  tooLate: "この問題はもう締め切りました",
  picked: "一度えらんだら変えられません",
  badMove: "その操作はできません",
};

/** What a question came to, in one shout. */
const SHOUT: Record<Verdict["kind"], string> = {
  lone: "1人だけ!",
  minority: "少数派!",
  majority: "多数派!",
  tie: "同じ人数!",
  unanimous: "全員いっしょ!",
  nobody: "だれもいない…",
};

const AIM: Record<Goal, [open: string, close: string]> = {
  minority: ["みんなと違うほうをえらべ!", "少ないのは、どっち?"],
  majority: ["みんなと同じほうをえらべ!", "多いのは、どっち?"],
};

export function stageMinority(event: MinorityEvent, view: RoomView): Banner | null {
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "open":
      shake(10, 400);
      buzz([30]);
      particles.burst({ ...middle, count: 60, colors: PARTY, speed: 900 });
      return banner("slam", "violet", event.goal === "minority" ? "少数派" : "多数派", AIM[event.goal][0], 1900);
    case "question":
      if (event.last) flash("#ffd75e", 0.4, 500);
      return banner("slam", event.last ? "gold" : "cyan", event.last ? "最終問題!" : `第${event.number}問`, event.text, 1400);
    case "close":
      buzz([30, 30, 30]);
      shake(6, 1500);
      return banner("strip", "steel", event.all ? "出そろった!" : "時間切れ!", AIM[event.goal][1], 1500);
    case "split": {
      // The numbers are on the table; a banner would only cover them.
      const counts = tally(event.picks);
      flash("#ffffff", 0.35, 400);
      shake(12, 350);
      buzz([50]);
      for (const side of [0, 1] as const) {
        const at = middleOf(document.querySelector(`.side[data-side="${side}"]`));
        if (at && counts[side]) particles.burst({ ...at, count: 16 + counts[side] * 6, colors: side ? PARTY : CRIMSON, speed: 700 });
      }
      return null;
    }
    case "verdict": {
      const { kind, answer, winners, points } = event;
      if (answer === null) {
        shake(8, 300);
        return banner("slam", "steel", SHOUT[kind], "だれも点が入らない!", 1900);
      }
      const mine = winners.includes(view.you);
      const name = view.players.find((p) => p.id === winners[0])?.name ?? "";
      const who = mine ? "あなた" : kind === "lone" ? name : `${winners.length}人`;
      flash("#ffd75e", kind === "lone" ? 0.6 : 0.4, 600);
      shake(kind === "lone" ? 18 : 10, 450);
      for (let i = 0; i < (kind === "lone" ? 3 : 1); i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
      if (mine) {
        buzz([40, 40, 40, 40, 160]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 90, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      }
      return banner("slam", mine ? "gold" : "cyan", SHOUT[kind], `「${answer}」の${who}に +${points}点!`, 1900);
    }
    case "end":
      shake(8, 300);
      return banner("slam", "gold", "結果発表!", undefined, 1150);
  }
}

export function soundMinority(audio: Audio, event: MinorityEvent, at: number, position: Position, you: string): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "open":
      travel(audio, [64, 69, 72, 76, 72, 76, 81], at, 0.09, position);
      stab(audio, [57, 60, 64, 69], at + 0.7, 1, 1.1);
      boom(audio, at + 0.7, 0.6);
      return 1.6;
    case "question":
      for (const [note, offset] of [[76, 0], [83, 0.14]] as const) bell(audio, se, note, at + offset, 0.45, 0.6);
      stab(audio, event.last ? [56, 62, 64, 71] : [57, 60, 64, 69], at + 0.28, event.last ? 1.1 : 0.6, 1.1);
      boom(audio, at + 0.28, event.last ? 0.9 : 0.4);
      if (event.last) slash(audio, at, 0.7);
      return 1.1;
    case "close":
      // A drum roll, swelling until the numbers drop.
      for (let i = 0; i < 26; i++)
        hiss(audio, se, { at: at + 0.1 + i * 0.07, length: 0.06, gain: 0.06 + i * 0.013, filter: "bandpass", from: 1400, q: 0.8 });
      return 1.9;
    case "split":
      boom(audio, at, 0.9);
      stab(audio, [60, 65, 67, 72], at, 0.9, 1.1);
      hiss(audio, hall, { at, length: 0.9, gain: 0.3, filter: "highpass", from: 5200 });
      return 1;
    case "verdict": {
      if (event.answer === null) {
        [64, 63, 62, 61].forEach((note, i) =>
          tone(audio, i === 3 ? hall : se, { type: "sawtooth", from: midiToHz(note), at: at + i * 0.17, length: i === 3 ? 0.8 : 0.15, gain: 0.2, cutoff: 1500 }),
        );
        return 1.3;
      }
      const lone = event.kind === "lone";
      stab(audio, [60, 64, 67, 72], at, 0.16, 0.9);
      stab(audio, lone ? [62, 65, 69, 74, 77] : [64, 67, 72, 76], at + 0.22, lone ? 0.2 : 1.1, 1.1);
      if (lone) {
        stab(audio, [67, 71, 74, 79, 84], at + 0.46, 1.2, 1.3);
        boom(audio, at + 0.46, 0.8);
      }
      // The phones that scored sparkle.
      if (event.winners.includes(you))
        [84, 88, 91, 96].forEach((note, i) => bell(audio, se, note, at + 0.5 + i * 0.08, 0.35, 0.6));
      return 1.7;
    }
    case "end":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1.1;
  }
}

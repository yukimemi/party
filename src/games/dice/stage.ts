import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type DiceEvent, HIT_MS, LIFT_MS } from "./rules.ts";

export const DICE_SHOUTS = "サイコロを振れ!第0123456789ラウンドダウト!ぴったり!ほんとだった!ウソだった!大当たり!はずれ!脱落…1個もどった!優勝!";

const PENTATONIC = [0, 2, 4, 7, 9];
/** Each matching die sounds a step above the one before. */
const climb = (count: number) => 67 + PENTATONIC[(count - 1) % 5] + 12 * Math.min(2, Math.floor((count - 1) / 5));

export function stageDice(event: DiceEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  const seatOf = (id: string) => middleOf(document.querySelector(`[data-seat="${id}"]`)) ?? middle;

  switch (event.type) {
    case "roll": {
      buzz([25, 40, 25, 40, 25, 40, 60]);
      const sub = `${who(event.opener)} から。サイコロは全部で${event.total}個`;
      return event.round === 1 ? banner("slam", "gold", "サイコロを振れ!", sub, 1600) : banner("strip", "violet", `第${event.round}ラウンド`, sub, 1600);
    }

    case "bid": {
      const at = middleOf(document.getElementById("bid")) ?? middle;
      const hot = event.risk > 0.6;
      particles.burst({ ...at, count: 14 + Math.round(event.risk * 40), colors: hot ? CRIMSON : GOLD, speed: 350 + event.risk * 500 });
      if (hot) shake(3 + event.risk * 6, 220);
      if (event.by === view.you) buzz([18]);
      return null;
    }

    case "call": {
      const sub = `${who(event.by)} が ${who(event.bid.by)} に勝負!`;
      if (event.bid.by === view.you) buzz([60, 40, 160]);
      if (event.call === "exact") {
        flash("#38e8ff", 0.45, 450);
        particles.ring(middle.x, middle.y, innerHeight * 0.45, "#38e8ff", 20, 0.7);
        return banner("slam", "cyan", "ぴったり!", sub, 1400);
      }
      particles.cut("#ffffff", -0.5);
      particles.cut("#ff2e55", 0.35);
      flash("#ff1744", 0.6, 500);
      shake(18, 500);
      particles.burst({ ...middle, count: 90, colors: CRIMSON, speed: 1100 });
      return banner("slam", "crimson", "ダウト!", sub, 1400);
    }

    case "lift": {
      const { from, to, bid } = event;
      const at = seatOf(event.id);
      for (let count = from + 1; count <= to; count++)
        setTimeout(() => {
          particles.burst({ ...at, count: 12, colors: GOLD, speed: 420 });
          if (count !== bid.count) return;
          const tally = middleOf(document.getElementById("tally")) ?? middle;
          particles.ring(tally.x, tally.y, innerWidth * 0.5, GOLD[0], 16, 0.7);
          flash("#ffd75e", 0.35, 400);
          shake(9, 300);
          buzz([70]);
        }, LIFT_MS + (count - from - 1) * HIT_MS);
      return null;
    }

    case "verdict": {
      const { show, right, loser } = event;
      const { bid, call, by, count } = show;
      if (loser === view.you) buzz([250]);
      const sub = `${bid.face}の目は${count}個。${loser ? `${who(loser)} は1個減る` : `${who(by)} の読み勝ち`}`;
      if (call === "exact") {
        if (!right) {
          shake(8, 300);
          return banner("slam", "steel", "はずれ!", sub, 1900);
        }
        fanfare(middle);
        return banner("slam", "gold", "大当たり!", sub, 1900);
      }
      if (!right) {
        flash("#ffd75e", 0.45, 500);
        shake(10, 350);
        particles.burst({ ...middle, count: 90, colors: GOLD, speed: 1000 });
        return banner("slam", "gold", "ほんとだった!", sub, 1900);
      }
      flash("#c78bff", 0.5, 500);
      shake(16, 450);
      particles.burst({ ...middle, count: 110, colors: VIOLET, speed: 1000 });
      return banner("slam", "violet", "ウソだった!", sub, 1900);
    }

    case "dice": {
      const at = seatOf(event.id);
      if (event.change > 0) {
        particles.ring(at.x, at.y, 130, GOLD[0], 10, 0.5);
        particles.burst({ ...at, count: 40, colors: GOLD, speed: 600 });
        return banner("strip", "gold", "1個もどった!", who(event.id), 1100);
      }
      particles.burst({ ...at, count: 36, colors: ["#fffaf0", "#b9a5d8", "#ff2e55"], speed: 700, shape: "paper", size: 5, life: 1.3 });
      if (!event.place) return null;
      flash("#0a0716", 0.6, 600);
      shake(12, 400);
      return banner("slam", "steel", "脱落…", `${who(event.id)} は${event.place}位`, 1800);
    }

    case "win":
      fanfare(middle);
      if (event.id === view.you) buzz([40, 40, 40, 40, 160]);
      return banner("slam", "gold", "優勝!", who(event.id), 2300);
  }
}

function fanfare({ x, y }: { x: number; y: number }) {
  flash("#fff1c2", 0.55, 600);
  shake(12, 450);
  for (let i = 0; i < 3; i++) particles.ring(x, y, innerHeight * (0.3 + i * 0.2), GOLD[i], 18, 0.8 + i * 0.2);
  for (const side of [0, innerWidth])
    particles.burst({ x: side, y: innerHeight * 0.7, count: 80, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
}

export function soundDice(audio: Audio, event: DiceEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "roll":
      // Dice against the cup, then the cup against the table.
      for (let t = 0; t < 1; t += 0.045 + Math.random() * 0.03) {
        hiss(audio, se, { at: at + t, length: 0.03, gain: 0.16 + 0.2 * Math.random(), filter: "bandpass", from: 2200 + Math.random() * 2600, q: 3 });
        tone(audio, se, { type: "triangle", from: 700 + Math.random() * 500, at: at + t, length: 0.03, gain: 0.1 });
      }
      tone(audio, se, { from: 190, to: 55, at: at + 1.08, length: 0.25, gain: 0.8 });
      hiss(audio, se, { at: at + 1.08, length: 0.08, gain: 0.5, filter: "lowpass", from: 1400 });
      return event.round === 1 ? 1.2 : 0;

    case "bid": {
      const root = 62 + Math.round(event.risk * 12);
      tone(audio, se, { from: 180, to: 70, at, length: 0.14, gain: 0.55 });
      bell(audio, se, root + 7, at, 0.3, 0.35);
      bell(audio, se, root + 12, at + 0.1, 0.3, 0.5);
      if (event.risk > 0.6) stab(audio, [root - 12, root - 9, root - 6], at + 0.1, 0.5, 0.6);
      return 0;
    }

    case "call":
      if (event.call === "exact") {
        travel(audio, [76, 79, 83, 88], at, 0.07, position);
        stab(audio, [64, 68, 71, 76], at + 0.3, 0.9, 1.1);
        return 1.5;
      }
      slash(audio, at, 1);
      boom(audio, at + 0.1, 1);
      stab(audio, [50, 53, 56, 62], at + 0.1, 1, 1.3);
      return 1.5;

    case "lift": {
      const { from, to, bid } = event;
      hiss(audio, se, { at, length: 0.3, gain: 0.35, filter: "bandpass", from: 500, to: 3200, q: 1, attack: 0.12 });
      tone(audio, hall, { from: 110, to: 60, at, length: 0.35, gain: 0.7 });
      for (let count = from + 1; count <= to; count++) {
        const when = at + (LIFT_MS + (count - from - 1) * HIT_MS) / 1000;
        bell(audio, se, climb(count), when, 0.45, 0.5);
        if (count === bid.count) {
          stab(audio, [60, 64, 67, 72], when, 0.7, 1.1);
          boom(audio, when, 0.5);
        }
      }
      if (from === to) tone(audio, se, { type: "triangle", from: 196, to: 130, at: at + LIFT_MS / 1000, length: 0.2, gain: 0.3 });
      return 1;
    }

    case "verdict":
      boom(audio, at, 0.9);
      if (event.show.call === "exact" && !event.right) {
        for (const offset of [0, 0.3])
          tone(audio, se, { type: "square", from: 150, to: 120, at: at + offset, length: 0.24, gain: 0.22, cutoff: 900 });
      } else if (event.show.call === "exact" || !event.right) {
        travel(audio, [72, 76, 79, 84, 88], at, 0.07, position);
        stab(audio, [60, 64, 67, 72, 76], at + 0.35, 1.2, 1.2);
      } else {
        slash(audio, at, 0.8);
        stab(audio, [49, 55, 58, 64], at, 1.3, 1.2);
      }
      return 1.6;

    case "dice":
      if (event.change > 0) {
        travel(audio, [79, 84, 91], at, 0.08, position);
        return 0.5;
      }
      // One die clattering off the table.
      [0, 0.16, 0.27, 0.34].forEach((t, i) =>
        tone(audio, se, { type: "triangle", from: 900 - i * 110, to: 420, at: at + t, length: 0.06, gain: 0.35 - i * 0.07 }),
      );
      if (event.place)
        [67, 66, 65, 62].forEach((note, i) =>
          tone(audio, i === 3 ? hall : se, { type: "sawtooth", from: midiToHz(note), at: at + 0.4 + i * 0.2, length: i === 3 ? 0.8 : 0.18, gain: 0.2, cutoff: 1500 }),
        );
      return event.place ? 1.6 : 0.4;

    case "win":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.3, 1.3);
      travel(audio, [72, 76, 79, 84, 88, 91], at + 0.5, 0.08, position);
      boom(audio, at + 0.44, 0.7);
      return 1.8;
  }
}

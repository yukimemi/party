import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Card, cardMark, rankLabel, rankOf, SUIT_MARKS, suitOf } from "../../cards/cards.ts";
import { seatCenter } from "../../cards/fly.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { SevensEvent } from "./rules.ts";
import { cardAt, numberOf } from "./rows.ts";

export const SEVENS_SHOUTS = "七並べパスジョーカー!トンネル開通!コンプリート!脱落…リーチ!一抜け!0123456789位あがり!決着";
export const SEVENS_REFUSALS = { mustLay: "まだ出せるカードがある!" };

const GREEN = ["#7dff9b", "#eafff0", "#38e8ff"];

const slotCenter = (card: Card) => middleOf(document.querySelector(`[data-slot="${card}"]`)) ?? seatCenter();

export function stageSevens(event: SevensEvent, view: RoomView): Banner | null {
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;
  const center = seatCenter();

  switch (event.type) {
    case "deal":
      return banner("slam", "green", "七並べ", "となりへ、となりへ", 1600);
    case "sevens":
      for (let i = 0; i < 4; i++) setTimeout(() => shake(4, 130), 300 + i * 110);
      return banner("strip", "gold", "7を場へ!", `♦7 を出した ${name(event.first)} から`, 1400);
    case "lay": {
      // Lands with the card.
      setTimeout(() => {
        const at = slotCenter(event.card);
        particles.burst({ ...at, count: 16, colors: GREEN, speed: 330 });
        particles.ring(at.x, at.y, 46, GREEN[0], 5, 0.4);
      }, 280);
      if (mine) buzz([18]);
      return null;
    }
    case "pass":
      return banner("strip", "steel", "パス", `${name(event.by)} あと${event.left}回`, 600);
    case "joker": {
      const at = slotCenter(event.card);
      particles.cut("#ffe58a", -0.35, at.y);
      flash("#c78bff", 0.5, 500);
      shake(12, 400);
      particles.burst({ ...at, count: 90, colors: VIOLET, speed: 900 });
      if (event.from === view.you) buzz([60, 40, 60]);
      return banner("slam", "violet", "ジョーカー!", `${name(event.from)} は ${cardMark(event.card)} を出して引き取る`, 2000);
    }
    case "drop": {
      const at = seatCenter(event.by);
      flash("#000000", 0.6, 700);
      shake(18, 500);
      particles.burst({ ...at, count: 80, colors: ["#8c7a5b", "#ffd75e", "#3a2f22"], speed: 520, gravity: 1100, life: 1.4, size: 5, shape: "ember" });
      if (mine) buzz([250]);
      return banner("slam", "crimson", "脱落…", `${name(event.by)} の手札が場に並ぶ`, 2100);
    }
    case "tunnel": {
      const at = slotCenter(event.spot);
      for (let i = 0; i < 3; i++) setTimeout(() => particles.ring(at.x, at.y, 90 + i * 90, GREEN[i], 12, 0.6), i * 130);
      shake(8, 300);
      return banner("slam", "cyan", "トンネル開通!", `${SUIT_MARKS[suitOf(event.spot)]} は、つぎは ${rankLabel(rankOf(event.spot))}`, 1300);
    }
    case "row":
      for (const suit of event.suits)
        for (let n = 0; n < 13; n++) setTimeout(() => particles.burst({ ...slotCenter(cardAt(suit, n + 1)), count: 9, colors: GOLD, speed: 420 }), n * 35);
      return banner("slam", "gold", "コンプリート!", `${event.suits.map((s) => SUIT_MARKS[s]).join(" ")} が全部そろった`, 1300);
    case "lastCard":
      particles.ring(seatCenter(event.by).x, seatCenter(event.by).y, 90, CRIMSON[0], 8);
      return banner("strip", "crimson", "リーチ!", `${name(event.by)} あと1枚`, 750);
    case "finish": {
      const first = event.place === 1;
      particles.burst({ ...seatCenter(event.by), count: first ? 140 : 60, colors: first ? GOLD : PARTY, speed: 800, life: 1.4 });
      if (mine) {
        buzz([40, 40, 40, 40, 140]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 90, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      }
      if (first) shake(10, 400);
      return banner("slam", first ? "gold" : "cyan", first ? "一抜け!" : `${event.place}位あがり!`, name(event.by), 1600);
    }
    case "over":
      particles.ring(center.x, center.y, innerHeight * 0.5, GOLD[0], 14, 0.7);
      return banner("slam", "gold", "決着", undefined, 900);
  }
}

const PENTATONIC = [0, 2, 4, 7, 9];
const scale = (i: number) => 67 + PENTATONIC[i % 5] + 12 * Math.floor(i / 5);

export function soundSevens(audio: Audio, event: SevensEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  const land = (when: number, gain: number) => {
    hiss(audio, se, { at: when, length: 0.06, gain, filter: "bandpass", from: 1900, to: 800, q: 0.7 });
    tone(audio, se, { from: 180, to: 70, at: when, length: 0.13, gain });
  };
  switch (event.type) {
    case "deal":
      for (let i = 0; i < 16; i++)
        hiss(audio, se, {
          at: at + i * 0.07,
          length: 0.05,
          gain: position.size < 2 || i % position.size === position.index ? 0.4 : 0.06,
          filter: "bandpass",
          from: 2600,
          q: 0.8,
        });
      return 0;
    case "sevens":
      for (let i = 0; i < 4; i++) {
        land(at + 0.3 + i * 0.11, 0.6);
        bell(audio, hall, [72, 76, 79, 84][i], at + 0.3 + i * 0.11, 0.3, 0.6);
      }
      stab(audio, [60, 64, 67, 72], at + 0.8, 0.7, 0.9);
      return 1;
    case "lay":
      // The higher the card, the higher the note, so a growing row climbs away from the middle.
      land(at + 0.27, 0.6);
      bell(audio, se, scale(numberOf(event.card)), at + 0.28, 0.24, 0.5);
      return 0;
    case "pass":
      tone(audio, se, { type: "triangle", from: 330, to: 200, at, length: 0.18, gain: 0.26 });
      return 0;
    case "joker":
      slash(audio, at, 0.9);
      stab(audio, [62, 65, 69, 74], at + 0.2, 0.9, 1);
      boom(audio, at + 0.2, 0.6);
      for (let i = 0; i < 5; i++) tone(audio, hall, { type: "triangle", from: 520 + i * 130, to: 900 + i * 160, at: at + 0.75 + i * 0.09, length: 0.11, gain: 0.3 });
      return 1.3;
    case "drop":
      tone(audio, se, { type: "sawtooth", from: 700, to: 60, at, length: 0.8, gain: 0.3, cutoff: 1800 });
      boom(audio, at + 0.75, 0.9);
      event.cards.forEach((_, i) => land(at + 0.27 + i * 0.11, 0.35));
      return 1.3;
    case "tunnel":
      hiss(audio, se, { at, length: 0.5, gain: 0.45, filter: "bandpass", from: 250, to: 5000, q: 1.2, attack: 0.42 });
      stab(audio, [57, 64, 69, 76], at + 0.45, 0.8, 1);
      return 0.9;
    case "row":
      travel(audio, Array.from({ length: 13 }, (_, i) => scale(i)), at, 0.045, position);
      stab(audio, [60, 64, 67, 72, 76], at + 0.6, 0.8, 1.1);
      return 1;
    case "lastCard":
      for (const offset of [0, 0.14, 0.28]) bell(audio, se, 88, at + offset, 0.3, 0.25);
      return 0;
    case "finish":
      travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
      stab(audio, event.place === 1 ? [60, 64, 67, 72, 76] : [57, 60, 65, 69], at + 0.5, 1.1, event.place === 1 ? 1.3 : 0.8);
      if (event.place === 1) boom(audio, at + 0.5, 0.7);
      return 0.9;
    case "over":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 1;
  }
}

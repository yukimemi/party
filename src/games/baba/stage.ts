import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { cardMark } from "../../cards/cards.ts";
import { seatCenter } from "../../cards/fly.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf } from "../../game/protocol.ts";
import type { BabaEvent } from "./rules.ts";

export const BABA_SHOUTS = "ババ抜きジジ抜き勝負!一抜け!0123456789位あがり!一騎打ち!ババだ!ジジだ!";

const PINK = ["#ff8fc7", "#ffe3f1", "#c78bff"];

export function stageBaba(event: BabaEvent, view: RoomView): Banner | null {
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const center = seatCenter();

  switch (event.type) {
    case "deal":
      return banner("slam", "violet", event.jiji ? "ジジ抜き" : "ババ抜き", event.jiji ? "どれがジジかは、だれも知らない" : "ジョーカーを持っていても、顔に出すな", 1700);
    case "pairs":
      if (event.pairs.length)
        setTimeout(() => particles.burst({ ...center, count: 14 + event.pairs.length * 6, colors: PINK, speed: 380 }), 330);
      if (event.by === view.you) buzz([20, 30, 20]);
      return null;
    case "begin":
      shake(6, 250);
      return banner("slam", "crimson", "勝負!", `${name(event.by)} から引く`, 1300);
    case "hover":
      return null;
    case "shuffle":
      particles.ring(center.x, center.y, 150, "#c78bff", 8, 0.45);
      return banner("strip", "violet", "シャッフル!", name(event.by), 600);
    case "draw":
      // The same for every card: a phone must not give away what came.
      if (event.by === view.you) buzz([25]);
      return null;
    case "pair": {
      const { by, cards } = event.pair;
      setTimeout(() => {
        particles.burst({ ...center, count: 44, colors: GOLD, speed: 620 });
        particles.ring(center.x, center.y, 130, GOLD[0], 9, 0.5);
        shake(5, 200);
      }, 290);
      if (by === view.you) buzz([30, 30, 50]);
      return banner("strip", "gold", "ペア!", `${name(by)} ${cards.map(cardMark).join(" ")}`, 900);
    }
    case "keep":
      particles.ring(seatCenter(event.by).x, seatCenter(event.by).y, 70, "#c4d2ff", 5, 0.4);
      return null;
    case "out": {
      const at = seatCenter(event.by);
      const first = event.place === 1;
      particles.burst({ ...at, count: first ? 140 : 70, colors: first ? GOLD : PARTY, speed: 820, life: 1.4 });
      if (event.by === view.you) {
        buzz([40, 40, 40, 40, 140]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 80, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      }
      if (first) shake(10, 400);
      return banner("slam", first ? "gold" : "cyan", first ? "一抜け!" : `${event.place}位あがり!`, name(event.by), 1500);
    }
    case "duel":
      particles.cut("#ffffff", -0.4);
      flash("#ff2e55", 0.4, 450);
      shake(12, 400);
      buzz([40, 40, 80]);
      return banner("slam", "crimson", "一騎打ち!", event.ids.map(name).join(" と "), 1500);
    case "end": {
      const at = seatCenter(event.loser);
      flash("#000000", 0.8, 1100);
      setTimeout(() => {
        flash("#c78bff", 0.6, 700);
        shake(22, 700);
        for (let i = 0; i < 3; i++) particles.ring(at.x, at.y, innerHeight * (0.3 + i * 0.22), (event.aside === null ? VIOLET : CRIMSON)[i], 20, 0.8 + i * 0.2);
        particles.burst({ ...at, count: 150, colors: VIOLET, speed: 1100, life: 1.8, size: 5, shape: "ember" });
        if (event.loser === view.you) buzz([300]);
      }, 420);
      return banner(
        "slam",
        "violet",
        event.aside === null ? "ババだ!" : "ジジだ!",
        event.aside === null ? `${name(event.loser)} の手に残った` : `${cardMark(event.card)} が ${name(event.loser)} の手に残った`,
        3200,
      );
    }
  }
}

export function soundBaba(audio: Audio, event: BabaEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  const card = (when: number, gain: number) =>
    hiss(audio, se, { at: when, length: 0.06, gain, filter: "bandpass", from: 2400, to: 900, q: 0.8 });
  switch (event.type) {
    case "deal":
      for (let i = 0; i < 16; i++)
        card(at + i * 0.075, position.size < 2 || i % position.size === position.index ? 0.4 : 0.06);
      stab(audio, [57, 60, 64, 68], at, 0.9, 0.7);
      return 0.9;
    case "pairs":
      event.pairs.forEach((_, i) => {
        card(at + 0.28 + i * 0.09, 0.4);
        bell(audio, se, 76 + [0, 3, 7, 12][i % 4], at + 0.3 + i * 0.09, 0.16, 0.3);
      });
      return 0;
    case "begin":
      slash(audio, at, 0.7);
      boom(audio, at + 0.15, 0.7);
      stab(audio, [57, 64, 69, 72], at + 0.15, 0.8, 1);
      return 0.9;
    case "hover":
      tone(audio, hall, { type: "triangle", from: 520 + event.nth * 22, to: 600 + event.nth * 22, at, length: 0.12, gain: 0.16 });
      return 0;
    case "shuffle":
      for (let i = 0; i < 12; i++) card(at + i * 0.038, 0.16 + (i % 4) * 0.07);
      return 0;
    case "draw":
      // Two held breaths and a whoosh, whatever the card.
      for (const offset of [0, 0.22])
        tone(audio, se, { from: 92, to: 55, at: at + offset, length: 0.16, gain: 0.5 });
      hiss(audio, se, { at: at + 0.3, length: 0.55, gain: 0.34, filter: "bandpass", from: 500, to: 5200, q: 1.3, attack: 0.4 });
      return 0;
    case "pair":
      card(at + 0.28, 0.5);
      travel(audio, [76, 81, 88], at + 0.24, 0.07, position);
      stab(audio, [57, 64, 69, 73], at + 0.3, 0.5, 0.6);
      return 0;
    case "keep":
      card(at, 0.4);
      tone(audio, se, { type: "triangle", from: 230, to: 150, at: at + 0.02, length: 0.2, gain: 0.3 });
      return 0;
    case "out":
      travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
      stab(audio, event.place === 1 ? [60, 64, 67, 72, 76] : [57, 60, 65, 69], at + 0.5, 1, event.place === 1 ? 1.3 : 0.8);
      return 0.8;
    case "duel":
      slash(audio, at, 1);
      boom(audio, at + 0.18, 1);
      stab(audio, [45, 52, 57, 60], at + 0.18, 1, 1.1);
      return 1.1;
    case "end":
      hiss(audio, se, { at, length: 0.42, gain: 0.5, filter: "bandpass", from: 300, to: 6000, attack: 0.38 });
      boom(audio, at + 0.42, 1);
      stab(audio, [44, 50, 56, 59], at + 0.42, 1.4, 1.2);
      // Something has the last laugh.
      for (let i = 0; i < 6; i++) {
        const hz = midiToHz(70 - i * 2);
        tone(audio, hall, { type: "sawtooth", from: hz * 1.12, to: hz * 0.9, at: at + 1.1 + i * 0.17, length: 0.13, gain: 0.3, cutoff: 1800 });
      }
      return 2.3;
  }
}

export const placeBaba = (place: number, { seats }: TableOf<"baba">) =>
  place === Object.keys(seats).length ? "負け…" : `${place}位`;

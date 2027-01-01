import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf, TimedEvent } from "../../game/protocol.ts";
import type { JinrouEvent } from "./rules.ts";

export const JINROU_SHOUTS =
  "あなたは、だれ?朝がきたおそわれた…みんな無事!投票!開票同じ票決選投票へ追放追放なし夜がきた村の勝ち!人狼の勝ち!";

const SUNRISE = ["#ffe9a8", "#ffb35c", "#ffffff"];
const PETALS = ["#ffb7c9", "#fff3c4", "#b9f0c8", "#ffffff"];

export function stageJinrou(event: JinrouEvent, view: RoomView): Banner | null {
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const middle = { x: innerWidth / 2, y: innerHeight * 0.42 };
  switch (event.type) {
    case "deal":
      buzz([30]);
      return banner("slam", "violet", "あなたは、だれ?", "この中に、人狼がいる…", 2100);
    case "dawn":
      flash("#ffe2a6", 0.55, 1400);
      particles.burst({ x: middle.x, y: innerHeight * 0.8, count: 60, colors: SUNRISE, speed: 700, shape: "ember", size: 4, life: 2.4, spread: 0.9, gravity: -60 });
      return banner("slam", "gold", "朝がきた", `${event.day}日目の朝`, 1900);
    case "news":
      if (event.victim) {
        shake(8, 450);
        flash("#2a3568", 0.5, 900);
        buzz([120, 80, 120]);
        return banner("slam", "steel", "おそわれた…", nameOf(event.victim), 2000);
      }
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.6, count: 50, colors: PETALS, speed: 1200, shape: "paper", size: 5, life: 3, spread: 0.8, gravity: 300 });
      return banner("slam", "green", "みんな無事!", "だれもおそわれなかった", 2000);
    case "vote":
      buzz([40, 40, 40]);
      return banner("slam", "crimson", "投票!", "追放するのは、だれ?", 1600);
    case "count":
      return banner("strip", "steel", "開票", undefined, 1000);
    case "tie":
      buzz([40, 40, 40]);
      return banner("slam", "violet", "同じ票!", "もう一度だけ、決選投票", 2200);
    case "exile":
      if (!event.who) return banner("slam", "steel", "追放なし", "きょうは、だれも村を出ない", 2400);
      shake(14, 500);
      flash("#0a0716", 0.6, 800);
      if (event.who === view.you) buzz([200]);
      particles.cut("#ffd1a8", -0.5);
      for (let i = 0; i < 2; i++) particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), CRIMSON[i], 16, 0.8 + i * 0.2);
      return banner("slam", "crimson", "追放", `${nameOf(event.who)} は村を出ていった`, 2600);
    case "night":
      // The same for everybody, as is all that happens until dawn.
      buzz([60]);
      return banner("slam", "steel", "夜がきた", "スマホをかくして、しずかに…", 2400);
    case "end": {
      const won = event.winner === "village";
      for (let i = 0; i < 3; i++)
        particles.ring(middle.x, middle.y, innerHeight * (0.3 + i * 0.2), (won ? GOLD : CRIMSON)[i], 18, 0.8 + i * 0.2);
      for (const x of [0, innerWidth])
        particles.burst({ x, y: innerHeight * 0.7, count: 80, colors: won ? PARTY : CRIMSON, speed: 1500, shape: "paper", size: 5, life: 2.8, spread: 0.7, gravity: 560 });
      return banner("slam", won ? "gold" : "crimson", won ? "村の勝ち!" : "人狼の勝ち!", won ? "人狼は、もういない" : "村は人狼のものになった", 2600);
    }
  }
}

/** Something howls, far away. */
function howl(audio: Audio, at: number) {
  for (const [note, detune] of [[57, 0], [57, 9], [64, -6]]) {
    tone(audio, audio.hall, { type: "triangle", from: midiToHz(note), to: midiToHz(note + 7), at, length: 1.1, gain: 0.28, attack: 0.3, detune });
    tone(audio, audio.hall, { type: "triangle", from: midiToHz(note + 7), to: midiToHz(note + 4), at: at + 0.9, length: 1.1, gain: 0.2, attack: 0.15, detune });
  }
}

export function soundJinrou(audio: Audio, event: JinrouEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "deal":
      howl(audio, at);
      travel(audio, [62, 65, 69, 74], at + 0.9, 0.14, position);
      return 2;
    case "dawn":
      // Three notes of a cockerel, then birds from phone to phone.
      for (const [note, offset, length] of [[72, 0, 0.16], [76, 0.18, 0.16], [81, 0.36, 0.7]] as const)
        tone(audio, hall, { type: "sawtooth", from: midiToHz(note), to: midiToHz(note + 1), at: at + offset, length, gain: 0.24, attack: 0.03, cutoff: 2600 });
      stab(audio, [65, 69, 72, 77], at + 0.9, 1.5, 0.8);
      travel(audio, [89, 93, 96, 91, 96, 98], at + 1.1, 0.13, position);
      return 2.2;
    case "news":
      if (event.victim) {
        boom(audio, at, 0.8);
        for (const offset of [0, 0.8, 1.6]) bell(audio, hall, 50, at + offset, 0.5, 1.4);
        stab(audio, [50, 53, 57, 60], at + 0.05, 1.8, 0.8);
      } else {
        stab(audio, [65, 69, 72, 77], at, 0.3, 0.8);
        stab(audio, [67, 72, 76, 79], at + 0.28, 1.2, 1);
        travel(audio, [77, 81, 84, 89], at + 0.3, 0.09, position);
      }
      return 2.2;
    case "vote":
      slash(audio, at, 0.9);
      boom(audio, at + 0.15, 0.8);
      stab(audio, [57, 60, 64, 69], at + 0.15, 0.8, 1.1);
      return 1;
    case "count": {
      const rows = new Set(Object.values(event.votes)).size;
      for (let i = 0; i < 10; i++)
        hiss(audio, se, { at: at + i * 0.07, length: 0.06, gain: 0.08 + i * 0.02, filter: "bandpass", from: 1400, q: 0.8 });
      // One knock for each row as it lands.
      for (let i = 0; i < rows; i++) {
        tone(audio, se, { from: 190 + i * 18, to: 90, at: at + 0.9 + i * 0.45, length: 0.18, gain: 0.5 });
        hiss(audio, hall, { at: at + 0.9 + i * 0.45, length: 0.05, gain: 0.3, filter: "bandpass", from: 900 });
      }
      return 1 + rows * 0.45;
    }
    case "tie":
      slash(audio, at, 0.7);
      stab(audio, [58, 61, 64, 67], at + 0.1, 1.3, 1);
      return 1.4;
    case "exile":
      if (!event.who) {
        stab(audio, [60, 65, 67, 72], at, 1.4, 0.7);
        return 1.3;
      }
      boom(audio, at, 1);
      // The village gate falls shut.
      hiss(audio, hall, { at: at + 0.5, length: 0.5, gain: 0.5, filter: "lowpass", from: 900, to: 120 });
      stab(audio, [45, 52, 57, 60], at, 1.9, 1.1);
      bell(audio, hall, 57, at + 0.6, 0.4, 1.6);
      return 2;
    case "night":
      howl(audio, at + 0.2);
      // An owl, each half on another phone.
      for (const [offset, mine] of [[1.5, position.index % 2 === 0], [1.85, position.index % 2 === 1]] as const)
        tone(audio, mine || position.size < 2 ? se : hall, { from: 392, to: 349, at: at + offset, length: 0.28, gain: mine ? 0.26 : 0.06, attack: 0.05 });
      return 2.2;
    case "end":
      if (event.winner === "village") {
        stab(audio, [60, 65, 69, 72], at, 0.25, 0.8);
        stab(audio, [62, 67, 71, 74], at + 0.22, 0.25, 0.8);
        stab(audio, [65, 69, 72, 77], at + 0.44, 1.6, 1.3);
        travel(audio, [72, 77, 81, 84, 89, 93], at + 0.5, 0.08, position);
      } else {
        howl(audio, at + 0.3);
        stab(audio, [50, 53, 57, 61], at, 0.5, 1);
        stab(audio, [50, 57, 62, 65], at + 0.5, 1.8, 1.3);
      }
      boom(audio, at + 0.44, 0.8);
      return 2.4;
  }
}

type Table = TableOf<"jinrou">;

/** Sets the scenes that play before the new state comes in. */
export function reduceJinrou(table: Table, event: TimedEvent<"jinrou">): Table {
  const fell = (id: string): Table => ({
    ...table,
    alive: table.alive.filter((other) => other !== id),
    fallen: [...table.fallen, { id, day: table.day - 1, how: "attacked" }],
  });
  switch (event.type) {
    case "dawn":
      return { ...table, phase: "dawn", day: event.day, news: undefined };
    case "news":
      return event.victim ? { ...fell(event.victim), news: event.victim } : { ...table, news: null };
    case "count":
      return { ...table, counting: true, ballots: [...table.ballots, event.votes] };
    case "end":
      return { ...table, phase: "finale", counting: false, winner: event.winner };
    default:
      return table;
  }
}

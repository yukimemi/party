import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake, VIOLET } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf, TimedEvent } from "../../game/protocol.ts";
import { SUIT_MARKS } from "../../cards/cards.ts";
import { type KakumeiEvent, titleFor } from "./engine.ts";

const CYAN = ["#38e8ff", "#c9fbff", "#5a8bff"];
const STRIP_MS = 800;

export const KAKUMEI_SHOUTS =
  "第0123456789戦革命返し11バック数しばり8切りスペ3返し9リバース5飛ばし7渡し10捨てカード交換リーチ!一抜け!位上がり!反則上がり都落ち下剋上決着階段";

/** Middle of a seat on screen, or of the table when it has none. */
const seatCenter = (id?: string) =>
  (id && middleOf(document.querySelector(`[data-seat="${id}"]`))) ||
  middleOf(document.getElementById("pile")) || { x: innerWidth / 2, y: innerHeight * 0.42 };

export function stageKakumei(event: KakumeiEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;
  const center = seatCenter();

  switch (event.type) {
    case "deal":
      return banner("slam", "gold", `第${view.round}戦`, "いざ、勝負", 1500);

    case "play": {
      const n = event.cards.length;
      const strong = event.ranks.some((r) => r >= 14);
      // Land with the card, not when it leaves the hand.
      setTimeout(() => {
        particles.burst({
          ...center,
          count: 8 + n * 7 + (strong ? 18 : 0),
          colors: strong ? GOLD : CYAN,
          speed: 260 + n * 90,
        });
        if (strong || n >= 2) particles.ring(center.x, center.y, 70 + n * 30, strong ? GOLD[0] : CYAN[0], 6, 0.45);
        shake(2 + n * 2 + (strong ? 3 : 0), 180);
      }, 130);
      if (mine) buzz([18]);
      return null;
    }

    case "stairs":
      for (let i = 0; i < event.count; i++)
        setTimeout(
          () =>
            particles.burst({
              x: innerWidth * ((i + 1) / (event.count + 1)),
              y: center.y + 60 - i * 26,
              count: 22,
              colors: CYAN,
              speed: 420,
              spread: 0.6,
            }),
          i * 80,
        );
      return banner("strip", "cyan", "階段", `${event.count}連`, STRIP_MS);

    case "revolution":
      setTimeout(() => {
        flash(event.on ? "#ff1744" : "#fff1c2", 0.85, 700);
        shake(22, 700);
        buzz([80, 40, 160]);
        const colors = event.on ? CRIMSON : GOLD;
        for (let i = 0; i < 3; i++)
          particles.ring(center.x, center.y, innerHeight * (0.45 + i * 0.25), colors[i], 26, 0.8 + i * 0.2);
        particles.burst({ ...center, count: 190, colors, speed: 1300, gravity: 260, life: 1.7, size: 4 });
        particles.burst({ x: center.x, y: innerHeight, count: 90, colors, speed: 1100, gravity: -120, life: 2, size: 5, shape: "ember", spread: 0.9 });
      }, 420);
      return event.on
        ? banner("slam", "crimson", "革命", `${who(event.by)} が強さをひっくり返した!`, 2300)
        : banner("slam", "gold", "革命返し", `${who(event.by)} が世界を元に戻した!`, 2300);

    case "elevenBack":
      flash("#7a5cff", 0.4, 400);
      particles.ring(center.x, center.y, 320, "#a48bff", 14);
      shake(6, 260);
      return banner("slam", "violet", "11バック", event.on ? "流れるまで強さ逆転" : "強さが元に戻った", 950);

    case "suitLock":
      particles.ring(center.x, center.y, 200, "#c4d2ff", 12, 0.4);
      shake(7, 220);
      buzz([30, 30, 30]);
      return banner("slam", "steel", "しばり", event.suits.map((s) => SUIT_MARKS[s]).join(" "), 820);

    case "numberLock":
      particles.ring(center.x, center.y, 200, "#c4d2ff", 12, 0.4);
      shake(7, 220);
      return banner("slam", "steel", "数しばり", "連番だけ!", 820);

    case "eightCut":
      particles.cut("#e9ffff", -0.32);
      setTimeout(() => particles.cut("#38e8ff", 0.42), 130);
      setTimeout(() => {
        flash("#d8fbff", 0.45, 300);
        shake(12, 320);
        particles.burst({ ...center, count: 70, colors: CYAN, speed: 950 });
      }, 200);
      if (mine) buzz([25, 30, 50]);
      return banner("slam", "cyan", "8切り", undefined, 950);

    case "spade3":
      particles.cut("#ffffff", -0.5);
      setTimeout(() => {
        flash("#c78bff", 0.5, 400);
        shake(14, 380);
        particles.burst({ ...center, count: 110, colors: VIOLET, speed: 1000 });
      }, 220);
      return banner("slam", "violet", "スペ3返し", `${who(event.by)} がジョーカーを討ち取った!`, 1250);

    case "reverse":
      particles.ring(center.x, center.y, 260, "#7dff9b", 10);
      return banner("strip", "cyan", "9リバース", "逆回り!", STRIP_MS);

    case "skip":
      return banner("strip", "cyan", "5飛ばし", `${event.count}人飛ばし`, STRIP_MS);

    case "give":
      return banner("strip", "gold", "7渡し", `${who(event.by)} → ${who(event.to)} に${event.count}枚`, STRIP_MS);

    case "discard":
      return banner("strip", "steel", "10捨て", `${who(event.by)} が${event.cards.length}枚捨てた`, STRIP_MS);

    case "exchange":
      return banner("strip", "gold", "カード交換", `${who(event.from)} → ${who(event.to)} に${event.count}枚`, 900);

    case "lastCard":
      particles.ring(seatCenter(event.by).x, seatCenter(event.by).y, 90, "#ff2e55", 8);
      return banner("strip", "crimson", "リーチ!", `${who(event.by)} あと1枚`, 750);

    case "finish": {
      const at = seatCenter(event.by);
      const first = event.place === 1;
      particles.burst({ ...at, count: first ? 140 : 60, colors: first ? GOLD : PARTY, speed: 800, life: 1.4 });
      if (mine) {
        buzz([40, 40, 40, 40, 140]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 90, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      }
      if (first) shake(10, 400);
      return banner("slam", first ? "gold" : "cyan", first ? "一抜け!" : `${event.place}位 上がり!`, who(event.by), 1600);
    }

    case "foul":
      flash("#30003a", 0.7, 700);
      shake(16, 500);
      return banner("slam", "violet", "反則上がり", `${who(event.by)} は最下位へ…`, 1600);

    case "fallen":
      setTimeout(() => {
        flash("#000000", 0.75, 900);
        shake(20, 600);
        const at = seatCenter(event.by);
        particles.burst({ ...at, count: 80, colors: ["#8c7a5b", "#ffd75e", "#3a2f22"], speed: 500, gravity: 1200, life: 1.4, size: 5, shape: "ember" });
      }, 800);
      if (mine) buzz([300]);
      return banner("slam", "crimson", "都落ち", `大富豪 ${who(event.by)}、大貧民へ転落!`, 2100);

    case "gekokujo": {
      const at = seatCenter(event.by);
      particles.burst({ x: center.x, y: innerHeight, count: 90, colors: CRIMSON, speed: 1200, gravity: -140, life: 1.8, size: 5, shape: "ember", spread: 0.9 });
      setTimeout(() => {
        flash("#ff1744", 0.8, 600);
        shake(24, 600);
        buzz(mine ? [60, 40, 60, 40, 300] : [80, 40, 160]);
        for (let i = 0; i < 3; i++)
          particles.ring(at.x, at.y, innerHeight * (0.4 + i * 0.25), CRIMSON[i], 24, 0.8 + i * 0.2);
      }, 620);
      setTimeout(() => {
        flash("#ffd75e", 0.7, 700);
        shake(16, 500);
        particles.burst({ ...at, count: 200, colors: GOLD, speed: 1300, gravity: 260, life: 1.8, size: 4 });
      }, 1100);
      return banner("slam", "gold", "下剋上", `${who(event.by)} が全順位を逆転!`, 2600);
    }

    case "over":
      return banner("slam", "gold", "決着", undefined, 900);

    case "pass":
    case "clear":
      return null;
  }
}

const PENTATONIC = [0, 2, 4, 7, 9];
const scale = (i: number) => 72 + PENTATONIC[i % 5] + 12 * Math.floor(i / 5);

export function soundKakumei(audio: Audio, event: KakumeiEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "deal":
      for (let i = 0; i < 16; i++) {
        const mine = position.size < 2 || i % position.size === position.index;
        hiss(audio, se, { at: at + i * 0.07, length: 0.05, gain: mine ? 0.4 : 0.06, filter: "bandpass", from: 2600, q: 0.8 });
      }
      return 0;
    case "exchange":
    case "give":
      hiss(audio, se, { at, length: 0.35, gain: 0.35, filter: "bandpass", from: 600, to: 4200, q: 1.2, attack: 0.1 });
      bell(audio, se, 79, at + 0.25, 0.25);
      bell(audio, se, 84, at + 0.33, 0.25);
      return 0;
    case "play": {
      const weight = Math.min(1, 0.45 + event.cards.length * 0.14);
      hiss(audio, se, { at, length: 0.07, gain: weight, filter: "bandpass", from: 1700, to: 700, q: 0.7 });
      tone(audio, se, { from: 190, to: 62, at, length: 0.16, gain: weight });
      // An A, a 2 or a joker rings.
      if (event.ranks.some((r) => r >= 14)) {
        stab(audio, [57, 64, 69], at, 0.45, 0.5);
        bell(audio, hall, 88, at + 0.03, 0.22, 0.9);
      }
      return 0;
    }
    case "pass":
      tone(audio, se, { type: "triangle", from: 330, to: 210, at, length: 0.16, gain: 0.22 });
      return 0;
    case "stairs":
      travel(audio, Array.from({ length: event.count * 2 }, (_, i) => scale(i)), at, 0.065, position);
      return 0;
    case "spade3":
      slash(audio, at, 0.9);
      stab(audio, [62, 65, 69, 74], at + 0.22, 0.9, 0.9);
      boom(audio, at + 0.22, 0.6);
      return 0;
    case "revolution":
      hiss(audio, se, { at, length: 0.42, gain: 0.5, filter: "bandpass", from: 300, to: 6000, attack: 0.38 });
      boom(audio, at + 0.42, 1);
      stab(audio, event.on ? [45, 57, 60, 64, 69] : [48, 60, 64, 67, 72], at + 0.42, 1.5, 1.3);
      boom(audio, at + 0.85, 0.7);
      stab(audio, event.on ? [44, 56, 59, 64, 68] : [53, 60, 65, 69, 77], at + 0.85, 1.4, 1.2);
      return 1.8;
    case "elevenBack":
      tone(audio, se, { type: "sawtooth", from: 880, to: 110, at, length: 0.5, gain: 0.28, cutoff: 2400 });
      stab(audio, [55, 58, 62], at + 0.35, 0.5, 0.6);
      return 0;
    case "suitLock":
    case "numberLock":
      for (let i = 0; i < 3; i++) {
        tone(audio, hall, { type: "square", from: 2100 - i * 260, at: at + i * 0.075, length: 0.09, gain: 0.14 });
        hiss(audio, se, { at: at + i * 0.075, length: 0.05, gain: 0.35, filter: "bandpass", from: 3800, q: 5 });
      }
      tone(audio, se, { from: 150, to: 60, at: at + 0.24, length: 0.3, gain: 0.8 });
      return 0;
    case "reverse":
      tone(audio, se, { type: "square", from: 300, to: 1200, at, length: 0.22, gain: 0.13, cutoff: 3000 });
      tone(audio, se, { type: "square", from: 1200, to: 300, at: at + 0.24, length: 0.26, gain: 0.13, cutoff: 3000 });
      return 0;
    case "skip":
      for (let i = 0; i <= event.count; i++)
        tone(audio, se, { type: "square", from: 420, to: 980, at: at + i * 0.13, length: 0.11, gain: 0.14, cutoff: 3000 });
      return 0;
    case "eightCut":
      slash(audio, at, 1);
      slash(audio, at + 0.13, 0.7);
      boom(audio, at + 0.2, 0.55);
      return 0;
    case "discard":
      hiss(audio, se, { at, length: 0.4, gain: 0.4, filter: "lowpass", from: 5000, to: 300 });
      return 0;
    case "lastCard":
      for (const offset of [0, 0.14, 0.28])
        bell(audio, se, 88, at + offset, 0.3, 0.25);
      return 0;
    case "finish": {
      const first = event.place === 1;
      travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
      stab(audio, first ? [60, 64, 67, 72, 76] : [57, 60, 65, 69], at + 0.5, 1.2, first ? 1.3 : 0.8);
      if (first) boom(audio, at + 0.5, 0.7);
      return 0;
    }
    case "foul":
    case "fallen":
      tone(audio, se, { type: "sawtooth", from: 700, to: 60, at, length: 0.85, gain: 0.3, cutoff: 1800 });
      boom(audio, at + 0.8, 1);
      stab(audio, [41, 47, 53, 56], at + 0.8, 1.3, 1.1);
      return event.type === "fallen" ? 1.9 : 0;
    case "gekokujo":
      // Drums gather, then the world turns over: a dark chord lifts into a bright one.
      for (let i = 0; i < 8; i++)
        tone(audio, se, { from: 130 + i * 12, to: 55, at: at + 0.6 * (1 - (1 - i / 8) ** 1.6), length: 0.16, gain: 0.35 + i * 0.06 });
      hiss(audio, se, { at, length: 0.62, gain: 0.5, filter: "bandpass", from: 250, to: 7000, attack: 0.55 });
      boom(audio, at + 0.62, 1);
      stab(audio, [45, 57, 60, 64, 69], at + 0.62, 0.6, 1.2);
      boom(audio, at + 1.1, 0.9);
      stab(audio, [48, 60, 64, 67, 72, 76], at + 1.1, 1.6, 1.3);
      travel(audio, [72, 76, 79, 84, 88, 91, 96], at + 1.1, 0.07, position);
      return 2;
    case "clear":
      hiss(audio, se, { at, length: 0.3, gain: 0.22, filter: "bandpass", from: 3200, to: 500, attack: 0.08 });
      return 0;
    case "over":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      return 0;
  }
}

/** Cards land the moment they are played, long before the rest of the chain is over. */
export function reduceKakumei(
  table: TableOf<"kakumei">,
  event: TimedEvent<"kakumei">,
  you: string,
): TableOf<"kakumei"> {
  if (event.type !== "play") return table;
  const { by, cards } = event;
  const seat = table.seats[by];
  return {
    ...table,
    seats: { ...table.seats, [by]: { ...seat, cards: seat.cards - cards.length } },
    hand: by === you ? table.hand.filter((c) => !cards.includes(c)) : table.hand,
    trick: [...table.trick, event],
    laid: table.laid + 1,
  };
}

export const placeKakumei = (place: number, { seats }: TableOf<"kakumei">) =>
  titleFor(place - 1, Object.keys(seats).length);

import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, midiToHz, tone } from "../../audio/synth.ts";
import {
  type Banner,
  banner,
  buzz,
  CRIMSON,
  flash,
  GOLD,
  middleOf,
  PARTY,
  shake,
  VIOLET,
} from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import { type Color, COLOR_MARKS, COLOR_NAMES, colorOf, isSymbol } from "./cards.ts";
import type { RasuichiEvent } from "./rules.ts";

export const RASUICHI_SHOUTS =
  "0123456789+第戦♥赤★黄♣緑◆青!枚引いたドロースキップリバース割り込み手札交換全員ラスイチ言い忘れ見破ったシロだったあがり位決着";

/** By card colour, brightest first. */
const SPARKS: Record<Color, string[]> = {
  0: ["#ff4d5e", "#ffb3a8", "#ff8a3d"],
  1: ["#ffd23f", "#fff3c4", "#ffa51f"],
  2: ["#2fe08a", "#c9ffe0", "#9dff5a"],
  3: ["#4aa3ff", "#cfe6ff", "#38e8ff"],
};
const TONES = ["red", "yellow", "green", "blue"] as const;

/** Each colour has its own note, so an ear can follow the pile. */
const COLOR_NOTES: Record<Color, number> = { 0: 76, 1: 79, 2: 83, 3: 74 };

const PENTATONIC = [0, 2, 4, 7, 9];
const scale = (i: number) => 72 + PENTATONIC[i % 5] + 12 * Math.floor(i / 5);

const pileCenter = () =>
  middleOf(document.getElementById("pile")) ?? { x: innerWidth / 2, y: innerHeight * 0.42 };

const seatCenter = (id: string) =>
  middleOf(document.querySelector(`[data-seat="${id}"]`)) ?? pileCenter();

/** Sends face-down cards across the table, all landing within the beat. */
function fly(from: { x: number; y: number }, to: { x: number; y: number }, count: number) {
  const layer = document.getElementById("flights");
  if (!layer || document.hidden) return;
  const shown = Math.min(count, 14);
  const gap = Math.min(70, 420 / shown);
  for (let i = 0; i < shown; i++) {
    const card = document.createElement("div");
    card.className = "card-back flying";
    layer.append(card);
    const spin = (Math.random() * 2 - 1) * 200;
    const flight = card.animate(
      [
        { transform: `translate(${from.x}px, ${from.y}px) translate(-50%, -50%)`, opacity: 1 },
        {
          transform: `translate(${to.x}px, ${to.y}px) translate(-50%, -50%) rotate(${spin}deg) scale(0.45)`,
          opacity: 0.9,
        },
      ],
      { duration: 330, delay: i * gap, easing: "cubic-bezier(.3,.1,.3,1)", fill: "backwards" },
    );
    flight.onfinish = flight.oncancel = () => card.remove();
  }
}

export function stageRasuichi(event: RasuichiEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;
  const center = pileCenter();

  switch (event.type) {
    case "deal":
      return banner("slam", "gold", `第${view.round}戦`, "いざ、勝負", 1500);

    case "play": {
      const n = event.cards.length;
      const color = colorOf(event.cards[n - 1]);
      const colors = color === null ? PARTY : SPARKS[color];
      const strong = event.cards.some(isSymbol);
      // Land with the card, not when it leaves the hand.
      setTimeout(() => {
        particles.burst({
          ...center,
          count: 12 + n * 12 + (strong ? 18 : 0),
          colors,
          speed: 300 + n * 120 + (strong ? 150 : 0),
        });
        if (strong || n > 1) particles.ring(center.x, center.y, 80 + n * 40, colors[0], 7, 0.45);
        shake(2 + n * 3 + (strong ? 3 : 0), 180);
      }, 130);
      if (mine) buzz([18]);
      return null;
    }

    case "wild": {
      const colors = SPARKS[event.color];
      flash(colors[0], event.four ? 0.6 : 0.4, 500);
      particles.ring(center.x, center.y, innerHeight * 0.5, colors[0], 22, 0.7);
      particles.burst({ ...center, count: 70, colors, speed: 900 });
      return banner(
        "strip",
        TONES[event.color],
        `${COLOR_MARKS[event.color]} ${COLOR_NAMES[event.color]}!`,
        event.four ? "+4 のおまけつき" : undefined,
      );
    }

    case "stack": {
      const heat = Math.min(1, event.total / 16);
      flash("#ff1744", 0.3 + heat * 0.4, 450);
      shake(8 + heat * 16, 420);
      particles.burst({ ...center, count: 50 + event.total * 8, colors: CRIMSON, speed: 700 + heat * 700 });
      buzz([30 + event.total * 5]);
      return banner(
        "slam",
        "crimson",
        `+${event.total}`,
        event.total >= 10 ? "もう誰にも止められない" : "どんどん重なる!",
        880,
      );
    }

    case "draw": {
      const deck = middleOf(document.getElementById("deck")) ?? center;
      fly(deck, seatCenter(event.by), event.count);
      if (event.why === "turn") return event.count > 2 ? banner("strip", "steel", `${event.count}枚引いた`, who(event.by), 640) : null;
      if (mine) buzz(Array.from({ length: Math.min(event.count, 8) * 2 }, () => 28));
      if (event.why === "fine") return null;
      shake(4 + event.count, 400);
      return banner("strip", "crimson", `${event.count}枚ドロー!`, who(event.by), 640);
    }

    case "skip":
      particles.cut("#ffffff", -0.3);
      return banner("strip", "steel", "スキップ", `${who(event.who)} はお休み`, 680);

    case "reverse":
      particles.ring(center.x, center.y, 260, "#7dff9b", 12);
      particles.ring(center.x, center.y, 150, "#ffffff", 8, 0.4);
      return banner("strip", "cyan", "リバース", event.dir === 1 ? "右回り ↻" : "左回り ↺", 720);

    case "jumpIn":
      particles.cut("#ffffff", -0.5);
      particles.cut("#c78bff", 0.4);
      flash("#c78bff", 0.4, 350);
      shake(12, 300);
      return banner("slam", "violet", "割り込み!", who(event.by), 680);

    case "swap": {
      const [a, b] = [seatCenter(event.by), seatCenter(event.to)];
      fly(a, b, 6);
      fly(b, a, 6);
      flash("#7a5cff", 0.4, 400);
      return banner("slam", "violet", "手札交換", `${who(event.by)} ⇄ ${who(event.to)}`, 1080);
    }

    case "rotate": {
      if (view.table?.game === "rasuichi") {
        const { dir } = view.table;
        const seats = view.table.seats.filter((s) => s.place === null).map((s) => seatCenter(s.id));
        seats.forEach((from, i) => fly(from, seats[(i + dir + seats.length) % seats.length], 4));
      }
      flash("#7a5cff", 0.4, 400);
      return banner("slam", "violet", "全員交換", "手札がぐるっと回る!", 1080);
    }

    case "call": {
      const at = seatCenter(event.by);
      flash("#ffd75e", 0.45, 400);
      shake(10, 350);
      particles.ring(at.x, at.y, innerWidth * 0.8, GOLD[0], 18, 0.7);
      particles.burst({ ...at, count: 80, colors: GOLD, speed: 900 });
      if (mine) buzz([40, 30, 80]);
      return banner("slam", "gold", "ラスイチ!", who(event.by), 930);
    }

    case "caught": {
      const at = seatCenter(event.target);
      flash("#ff1744", 0.5, 500);
      shake(16, 450);
      particles.burst({ ...at, count: 90, colors: CRIMSON, speed: 900 });
      if (event.target === view.you) buzz([200]);
      return banner("slam", "crimson", "言い忘れ!", `${who(event.by)} が ${who(event.target)} を指摘`, 1180);
    }

    case "challenge":
      particles.cut("#ffffff", -0.5);
      setTimeout(() => {
        flash(event.success ? "#c78bff" : "#0a0716", 0.6, 500);
        shake(14, 400);
        if (event.success) particles.burst({ ...center, count: 110, colors: VIOLET, speed: 1000 });
      }, 220);
      return event.success
        ? banner("slam", "violet", "見破った!", `${who(event.target)} のハッタリだった`, 1450)
        : banner("slam", "steel", "シロだった", `${who(event.by)} は2枚追加…`, 1450);

    case "finish": {
      const at = seatCenter(event.by);
      const first = event.place === 1;
      flash("#fff1c2", 0.6, 600);
      shake(14, 500);
      for (let i = 0; i < 3; i++)
        particles.ring(center.x, center.y, innerHeight * (0.35 + i * 0.25), GOLD[i], 20, 0.8 + i * 0.2);
      particles.burst({ ...at, count: first ? 160 : 60, colors: first ? GOLD : PARTY, speed: 1000, life: 1.5 });
      if (mine) {
        buzz([40, 40, 40, 40, 140]);
        for (const x of [0, innerWidth])
          particles.burst({ x, y: innerHeight * 0.7, count: 90, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
      }
      return banner(
        "slam",
        first ? "gold" : "cyan",
        first ? "あがり!" : `${event.place}位!`,
        `${who(event.by)} +${event.points}点`,
        1800,
      );
    }

    case "over":
      return banner("slam", "gold", "決着", undefined, 900);

    case "pass":
      return null;
  }
}

/** How long the music makes room, in seconds. */
const DUCK_S: Partial<Record<RasuichiEvent["type"], number>> = { call: 0.7, caught: 1, challenge: 1 };

export function soundRasuichi(audio: Audio, event: RasuichiEvent, at: number, position: Position): number {
  const { se, hall } = audio;
  switch (event.type) {
    case "deal":
      for (let i = 0; i < 16; i++) {
        const mine = position.size < 2 || i % position.size === position.index;
        hiss(audio, se, { at: at + i * 0.07, length: 0.05, gain: mine ? 0.4 : 0.06, filter: "bandpass", from: 2600, q: 0.8 });
      }
      break;
    case "swap":
    case "rotate":
      for (let i = 0; i < 4; i++)
        hiss(audio, se, { at: at + i * 0.11, length: 0.3, gain: 0.35, filter: "bandpass", from: i % 2 ? 4200 : 600, to: i % 2 ? 600 : 4200, q: 1.2, attack: 0.1 });
      travel(audio, [71, 74, 78, 81, 86, 90], at + 0.2, 0.09, position);
      break;
    case "play": {
      const weight = Math.min(1, 0.45 + event.cards.length * 0.14);
      hiss(audio, se, { at, length: 0.07, gain: weight, filter: "bandpass", from: 1700, to: 700, q: 0.7 });
      tone(audio, se, { from: 190, to: 62, at, length: 0.16, gain: weight });
      event.cards.forEach((card, i) => {
        const color = colorOf(card);
        if (color !== null) bell(audio, hall, COLOR_NOTES[color], at + 0.03 + i * 0.06, 0.2, 0.45);
      });
      if (event.cards.some(isSymbol)) stab(audio, [55, 62, 67], at, 0.4, 0.5);
      break;
    }
    case "wild": {
      const root = COLOR_NOTES[event.color] - 12;
      travel(audio, Array.from({ length: 8 }, (_, i) => scale(i)), at, 0.04, position);
      stab(audio, [root, root + 4, root + 7, root + 12], at + 0.3, 0.8, event.four ? 1.2 : 0.9);
      if (event.four) boom(audio, at + 0.3, 0.7);
      break;
    }
    case "stack": {
      // Every extra card on the stack pushes the hit up a step.
      const lift = Math.min(12, event.total / 2);
      boom(audio, at, Math.min(1, 0.5 + event.total * 0.04));
      stab(audio, [47, 54, 59, 63].map((n) => n + lift), at, 0.7, 1.1);
      tone(audio, se, { type: "sawtooth", from: 220, to: 440 + event.total * 60, at, length: 0.5, gain: 0.2, cutoff: 2600 });
      break;
    }
    case "draw": {
      const shown = Math.min(event.count, 14);
      const gap = Math.min(0.07, 0.42 / shown);
      for (let i = 0; i < shown; i++) {
        hiss(audio, se, { at: at + i * gap, length: 0.06, gain: 0.34, filter: "bandpass", from: 2400 + i * 160, q: 0.8 });
        if (event.why !== "turn")
          tone(audio, se, { type: "square", from: 520 - i * 24, at: at + i * gap, length: 0.06, gain: 0.12, cutoff: 2400 });
      }
      if (event.why === "penalty") tone(audio, se, { type: "sawtooth", from: 500, to: 70, at: at + 0.1, length: 0.55, gain: 0.25, cutoff: 1600 });
      break;
    }
    case "pass":
      tone(audio, se, { type: "triangle", from: 330, to: 210, at, length: 0.16, gain: 0.22 });
      break;
    case "jumpIn":
      slash(audio, at, 1);
      slash(audio, at + 0.13, 0.7);
      boom(audio, at + 0.2, 0.55);
      break;
    case "challenge":
      slash(audio, at, 0.9);
      if (event.success) {
        stab(audio, [62, 65, 69, 74], at + 0.22, 0.9, 1);
        boom(audio, at + 0.22, 0.7);
      } else
        [67, 66, 65, 64].forEach((note, i) =>
          tone(audio, se, { type: "sawtooth", from: midiToHz(note), at: at + 0.25 + i * 0.18, length: i === 3 ? 0.6 : 0.16, gain: 0.2, cutoff: 1500 }),
        );
      break;
    case "reverse":
      tone(audio, se, { type: "square", from: 300, to: 1200, at, length: 0.22, gain: 0.13, cutoff: 3000 });
      tone(audio, se, { type: "square", from: 1200, to: 300, at: at + 0.24, length: 0.26, gain: 0.13, cutoff: 3000 });
      break;
    case "skip":
      for (let i = 0; i < 2; i++)
        tone(audio, se, { type: "square", from: 420, to: 980, at: at + i * 0.13, length: 0.11, gain: 0.14, cutoff: 3000 });
      break;
    case "call":
      // Two rising stabs: "last one!"
      stab(audio, [62, 67, 71], at, 0.18, 0.9);
      stab(audio, [67, 71, 74, 79], at + 0.16, 0.8, 1.3);
      boom(audio, at + 0.16, 0.6);
      for (let i = 0; i < 4; i++) bell(audio, se, 91, at + 0.2 + i * 0.1, 0.26, 0.25);
      break;
    case "finish": {
      const first = event.place === 1;
      travel(audio, [72, 76, 79, 84, 88, 91], at, 0.08, position);
      stab(audio, first ? [60, 64, 67, 72, 76] : [57, 60, 65, 69], at + 0.5, 1.2, first ? 1.3 : 0.8);
      if (first) boom(audio, at + 0.5, 0.7);
      break;
    }
    case "caught":
      // A referee's whistle, then the drop.
      for (const offset of [0, 0.16])
        tone(audio, se, { type: "square", from: 2350, to: 2500, at: at + offset, length: 0.12, gain: 0.14 });
      tone(audio, se, { type: "sawtooth", from: 700, to: 60, at: at + 0.35, length: 0.6, gain: 0.3, cutoff: 1800 });
      boom(audio, at + 0.4, 0.9);
      break;
    case "over":
      stab(audio, [60, 64, 67, 72], at, 0.25, 0.8);
      stab(audio, [65, 69, 72, 77], at + 0.22, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.44, 1.2, 1.2);
      break;
  }
  return DUCK_S[event.type] ?? 0;
}

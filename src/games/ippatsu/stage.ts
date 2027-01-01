import { bell, boom, type Position, slash, stab, travel } from "../../audio/effects.ts";
import type { Audio } from "../../audio/engine.ts";
import { hiss, tone } from "../../audio/synth.ts";
import { type Banner, banner, buzz, CRIMSON, flash, GOLD, middleOf, PARTY, shake } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView, TableOf, TimedEvent } from "../../game/protocol.ts";
import type { Grade } from "./engine.ts";
import type { IppatsuEvent } from "./rules.ts";
import { byKind, handTitle, tileName } from "./tiles.ts";

const JADE = ["#3de2a0", "#d6ffe9", "#1fa97a"];
/** How hard each size of win hits. */
const FORCE: Record<Grade, number> = { plain: 0, mangan: 1, haneman: 2, baiman: 3, yakuman: 5 };
const GRADES: Record<Grade, string> = {
  plain: "",
  mangan: "どんと満貫!",
  haneman: "でかい!",
  baiman: "とんでもない!",
  yakuman: "一生に何度かの役満!!",
};

const tableCenter = () =>
  middleOf(document.getElementById("core")) ?? { x: innerWidth / 2, y: innerHeight * 0.42 };

const seatCenter = (id: string) =>
  middleOf(document.querySelector(`[data-seat="${id}"]`)) ?? tableCenter();

/** Paper from both edges of the screen, on the winner's own phone. */
function shower(count: number) {
  for (const x of [0, innerWidth])
    particles.burst({ x, y: innerHeight * 0.7, count, colors: PARTY, speed: 1500, shape: "paper", size: 5, life: 2.6, spread: 0.7, gravity: 620 });
}

const CALLS = { chi: "チー!", pon: "ポン!", kan: "カン!" } as const;

/** Fires the visuals of one event and returns what to shout about it. */
export function stageIppatsu(event: IppatsuEvent, view: RoomView): Banner | null {
  const who = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const mine = "by" in event && event.by === view.you;
  const center = tableCenter();

  switch (event.type) {
    case "deal": {
      const title = handTitle(event.wind, event.hand);
      const notes = [event.last && "オーラス", event.honba > 0 && `${event.honba}本場`, `親 ${who(event.dealer)}`];
      return banner("slam", event.last ? "crimson" : "green", title, notes.filter(Boolean).join(" ・ "), 1550);
    }

    case "draw":
      return null;

    case "discard": {
      if (mine) buzz([14]);
      if (!event.riichi) return null;
      const at = seatCenter(event.by);
      particles.ring(center.x, center.y, innerWidth * 0.6, GOLD[0], 14, 0.6);
      particles.burst({ ...at, count: 40, colors: GOLD, speed: 700 });
      shake(8, 250);
      return null;
    }

    case "riichi": {
      const at = seatCenter(event.by);
      flash("#ffe9a8", 0.7, 500);
      particles.cut("#ffffff", -0.5);
      setTimeout(() => particles.cut(GOLD[0], 0.45), 110);
      setTimeout(() => {
        shake(20, 500);
        particles.ring(center.x, center.y, innerHeight * 0.7, GOLD[2], 24, 0.8);
        particles.burst({ ...at, count: 130, colors: [...GOLD, ...CRIMSON], speed: 1200 });
      }, 200);
      buzz([30, 40, 120]);
      return banner("slam", "gold", event.double ? "ダブルリーチ!" : "リーチ!", who(event.by), 1450);
    }

    case "call": {
      const at = seatCenter(event.by);
      particles.ring(at.x, at.y, 200, JADE[0], 12);
      particles.burst({ ...at, count: 34, colors: JADE, speed: 600 });
      shake(5, 200);
      if (mine) buzz([30]);
      return banner("strip", "green", CALLS[event.kind], `${who(event.by)} ← ${who(event.from)}`, 760);
    }

    case "kan":
      flash("#3de2a0", 0.35, 400);
      shake(14, 400);
      particles.ring(center.x, center.y, innerWidth * 0.7, JADE[0], 18, 0.7);
      return banner("slam", "green", "カン!", who(event.by), 860);

    case "north":
      particles.ring(center.x, center.y, 180, "#9fc8ff", 10);
      return banner("strip", "steel", "北", `${who(event.by)} が抜いた`, 620);

    case "dora":
      particles.burst({ ...center, count: 40, colors: GOLD, speed: 500 });
      return banner("strip", "gold", "新ドラ", `表示牌 ${tileName(event.tile)}`, 660);

    case "win": {
      const at = seatCenter(event.by);
      const ron = event.from !== null;
      flash(ron ? "#ff1744" : "#fff1c2", 0.75, 600);
      particles.cut("#ffffff", -0.5);
      particles.cut(ron ? CRIMSON[0] : GOLD[0], 0.4);
      shake(event.ippatsu ? 30 : 22, 600);
      particles.burst({ ...at, count: event.ippatsu ? 220 : 130, colors: event.ippatsu ? PARTY : ron ? CRIMSON : GOLD, speed: 1300, life: 1.3 });
      if (mine) buzz([40, 40, 40, 40, 160]);
      else if (event.from === view.you) buzz([260]);
      const how = ron ? `${who(event.by)} ← ${who(event.from!)}` : who(event.by);
      // The moment the whole app is named after.
      if (event.ippatsu) return banner("slam", "violet", "一発!!", `${ron ? "ロン" : "ツモ"} ${how}`, 1350);
      return banner("slam", ron ? "crimson" : "gold", ron ? "ロン!" : "ツモ!", how, 1350);
    }

    case "value": {
      const force = FORCE[event.grade];
      const ms = event.grade === "yakuman" ? 4050 : 2050;
      for (let i = 0; i <= force; i++)
        setTimeout(() => {
          particles.ring(center.x, center.y, innerHeight * (0.35 + i * 0.12), GOLD[i % 3], 18, 0.9);
          particles.burst({ ...center, count: 50 + force * 22, colors: force > 2 ? PARTY : GOLD, speed: 800 + force * 160, life: 1.4 });
          shake(5 + force * 5, 350);
        }, i * 260);
      if (force > 2) flash("#ffffff", 0.9, 900);
      if (mine) shower(50 + force * 30);
      return banner(
        "slam",
        event.grade === "yakuman" ? "violet" : force ? "gold" : "green",
        event.title,
        [`${event.points.toLocaleString()}点`, GRADES[event.grade]].filter(Boolean).join(" ・ "),
        ms,
      );
    }

    case "drawn":
      return banner("slam", event.reason === "流し満貫" ? "gold" : "steel", event.reason, undefined, 1550);

    case "over":
      return banner("slam", "gold", "終局", undefined, 900);
  }
}

/** A tile put down hard on a wooden table. */
function clack(audio: Audio, at: number, gain: number) {
  hiss(audio, audio.se, { at, length: 0.025, gain: gain * 0.9, filter: "bandpass", from: 3800, q: 0.9 });
  tone(audio, audio.se, { type: "triangle", from: 1900, to: 900, at, length: 0.05, gain: gain * 0.5 });
  tone(audio, audio.se, { from: 260, to: 120, at, length: 0.09, gain: gain * 0.7 });
}

/** A struck gong, out of tune with itself. */
function gong(audio: Audio, at: number, gain: number) {
  for (const [hz, share] of [[98, 1], [147, 0.6], [233, 0.5], [311, 0.35], [523, 0.2]])
    tone(audio, audio.hall, { from: hz, to: hz * 0.985, at, length: 2.6, gain: gain * share, attack: 0.01 });
  hiss(audio, audio.hall, { at, length: 1.2, gain: gain * 0.25, filter: "bandpass", from: 2400, to: 500 });
}

const FANFARES: Record<Grade, number[][]> = {
  plain: [[62, 66, 69, 74]],
  mangan: [[62, 66, 69], [67, 71, 74, 79]],
  haneman: [[62, 66, 69], [64, 69, 73], [66, 69, 74, 78, 81]],
  baiman: [[62, 65, 69], [65, 69, 72], [67, 72, 76], [69, 74, 78, 81, 86]],
  yakuman: [[50, 57, 62], [53, 60, 65], [55, 62, 67], [58, 65, 70], [60, 67, 72], [62, 66, 69, 74, 78, 81, 86]],
};

/** `at` is context time. */
export function soundIppatsu(audio: Audio, event: IppatsuEvent, at: number, position: Position, you: string): number {
  const { se, hall } = audio;
  const own = "by" in event && event.by === you;
  switch (event.type) {
    case "deal":
      gong(audio, at, 0.28);
      // Tiles being stacked, all over the room.
      for (let i = 0; i < 16; i++) {
        const mine = position.size < 2 || i % position.size === position.index;
        clack(audio, at + 0.35 + i * 0.07, mine ? 0.4 : 0.05);
      }
      break;
    case "draw":
      hiss(audio, se, { at, length: 0.05, gain: own ? 0.2 : 0.05, filter: "bandpass", from: 1500, to: 2600, q: 0.8 });
      break;
    case "discard":
      // Loudest from the phone of whoever threw it.
      clack(audio, at, event.riichi ? 1 : own ? 0.8 : 0.35);
      if (event.riichi) {
        // The stick rolling out.
        for (let i = 0; i < 5; i++) bell(audio, hall, 86 + i * 2, at + 0.12 + i * 0.05, 0.14, 0.3);
        boom(audio, at, 0.5);
      }
      break;
    case "riichi":
      slash(audio, at, 1);
      slash(audio, at + 0.12, 0.7);
      boom(audio, at + 0.2, 1);
      stab(audio, [50, 57, 62, 65], at + 0.2, 0.25, 1);
      stab(audio, [57, 62, 65, 69, 74], at + 0.48, 1, 1.4);
      if (event.double) gong(audio, at + 0.48, 0.3);
      return 1;
    case "call":
      clack(audio, at, 0.8);
      clack(audio, at + 0.09, 0.8);
      if (event.kind === "kan") boom(audio, at + 0.09, 0.7);
      stab(audio, event.kind === "chi" ? [69, 74] : [62, 69, 74], at + 0.05, 0.3, 0.6);
      break;
    case "kan":
      for (let i = 0; i < 4; i++) clack(audio, at + i * 0.08, 0.8);
      boom(audio, at + 0.3, 0.9);
      stab(audio, [50, 57, 62, 69], at + 0.3, 0.6, 1);
      break;
    case "north":
      clack(audio, at, 0.7);
      travel(audio, [74, 79, 81], at + 0.08, 0.08, position);
      break;
    case "dora":
      travel(audio, [74, 78, 81, 86, 90], at, 0.07, position);
      break;
    case "win":
      clack(audio, at, 1);
      slash(audio, at + 0.03, 1);
      boom(audio, at + 0.12, 1);
      if (event.from === null) {
        stab(audio, [62, 66, 69, 74], at + 0.12, 0.9, 1.3);
        travel(audio, [74, 78, 81, 86, 90, 93], at + 0.25, 0.08, position);
      } else {
        stab(audio, [50, 56, 62, 65], at + 0.12, 0.9, 1.4);
        slash(audio, at + 0.24, 0.8);
      }
      if (event.ippatsu) {
        for (let i = 0; i < 10; i++) bell(audio, se, 86 + (i % 5) * 2, at + 0.4 + i * 0.06, 0.24, 0.3);
        gong(audio, at + 0.4, 0.35);
      }
      return 1;
    case "value": {
      const chords = FANFARES[event.grade];
      const gap = event.grade === "yakuman" ? 0.34 : 0.2;
      chords.forEach((notes, i) => {
        const final = i === chords.length - 1;
        stab(audio, notes, at + i * gap, final ? 1.5 : gap, final ? 1.3 : 0.9);
        if (event.grade !== "plain") boom(audio, at + i * gap, final ? 1 : 0.5);
      });
      const end = at + chords.length * gap;
      travel(audio, [74, 78, 81, 86, 90, 93, 98], end, 0.07, position);
      if (event.grade === "yakuman") {
        gong(audio, at, 0.4);
        gong(audio, end, 0.5);
        for (let i = 0; i < 24; i++) bell(audio, hall, 74 + [0, 4, 7, 12, 16][i % 5], end + 0.5 + i * 0.07, 0.14, 0.4);
      }
      return event.grade === "yakuman" ? 3.5 : 1.2;
    }
    case "drawn":
      gong(audio, at, 0.3);
      [69, 65, 64, 62].forEach((note, i) => bell(audio, hall, note, at + 0.2 + i * 0.2, 0.3, 0.8));
      break;
    case "over":
      stab(audio, [62, 66, 69, 74], at, 0.25, 0.8);
      stab(audio, [67, 71, 74, 79], at + 0.22, 0.25, 0.8);
      stab(audio, [69, 73, 76, 81], at + 0.44, 1.2, 1.2);
      break;
  }
  return 0;
}

/** Moves a thrown tile from its player's hand to their river. */
export function reduceIppatsu(table: TableOf<"ippatsu">, event: TimedEvent<"ippatsu">, you: string): TableOf<"ippatsu"> {
  if (event.type !== "discard") return table;
  const { by, tile, drawn, riichi } = event;
  if (table.seats.some((s) => s.river.some((d) => d.tile === tile))) return table;
  const own = by === you;
  return {
    ...table,
    hand: own ? [...table.hand, ...(table.drawn === null ? [] : [table.drawn])].filter((t) => t !== tile).sort(byKind) : table.hand,
    drawn: own ? null : table.drawn,
    options: null,
    claim: null,
    latest: by,
    seats: table.seats.map((s) =>
      s.id === by ? { ...s, river: [...s.river, { tile, drawn, riichi, taken: false }] } : s,
    ),
  };
}

/** Tenths to "+12.3". */
export const scoreIppatsu = (tenths: number) =>
  `${tenths > 0 ? "+" : tenths < 0 ? "−" : "±"}${(Math.abs(tenths) / 10).toFixed(1)}`;

export const IPPATSU_REFUSALS = {
  badTile: "その牌は使えません",
  barred: "鳴いた牌はすぐには捨てられません",
  notReady: "まだできません",
  tooLate: "ひと足遅かった!",
};

/** Hands are named after what is in them, so every character a name can hold. */
export const IPPATSU_SHOUTS =
  "東南西北一二三四五六七八九十局オーラス本場親 ダブルリチ!ポンカ新ドロツモ発終流種牌風連打家立直開槓し満貫翻符0123456789跳倍数え役トプ国士無双面暗刻単騎大元喜小字色清老頭緑子純正蓮宝燈車輪天和地";

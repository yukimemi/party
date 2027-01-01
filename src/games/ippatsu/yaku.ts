import type { Rules } from "./options.ts";
import { countKinds, isSevenPairs, isThirteenOrphans, splitHand } from "./shape.ts";
import {
  GREEN,
  isHonor,
  isOrphan,
  isRed,
  isTerminal,
  type Kind,
  kindOf,
  NORTH,
  RED,
  suitOf,
  type Tile,
  WHITE,
} from "./tiles.ts";

export interface Meld {
  type: "chi" | "pon" | "kan" | "addedKan" | "closedKan";
  /** The claimed tile is first, unless nothing was claimed. */
  tiles: Tile[];
  /** Seat the tile came from; the player's own for a closed kan. */
  from: number;
}

export interface WinContext {
  /** Concealed tiles, the winning one included. */
  hand: readonly Tile[];
  melds: readonly Meld[];
  tile: Tile;
  tsumo: boolean;
  seatWind: Kind;
  roundWind: Kind;
  riichi: "none" | "riichi" | "double";
  ippatsu: boolean;
  /** Won on a replacement tile. */
  rinshan: boolean;
  /** Robbed from a kan. */
  chankan: boolean;
  /** No tiles left to draw. */
  last: boolean;
  /** Nobody has called and the winner has not discarded yet. */
  first: boolean;
  /** Won off the tile a riichi was declared with. */
  onRiichiTile: boolean;
  /** Kinds counting as dora; a kind listed twice counts twice. */
  dora: readonly Kind[];
  ura: readonly Kind[];
  /** Norths set aside. */
  norths: number;
  rules: Rules;
}

export interface YakuLine {
  name: string;
  /** Null for a limit hand, which has no count. */
  han: number | null;
}

export interface HandValue {
  yaku: YakuLine[];
  han: number;
  fu: number;
  /** How many limit hands at once; 0 for an ordinary hand. */
  yakuman: number;
}

interface Block {
  type: "run" | "triplet" | "quad";
  kind: Kind;
  /** Called, or a triplet completed by someone else's tile. */
  open: boolean;
}

const blockOf = (meld: Meld): Block => ({
  type: meld.type === "chi" ? "run" : meld.type === "pon" ? "triplet" : "quad",
  kind: Math.min(...meld.tiles.map(kindOf)),
  open: meld.type !== "closedKan",
});

export const isConcealed = (melds: readonly Meld[]) => melds.every((m) => m.type === "closedKan");

const GREENS: readonly Kind[] = [19, 20, 21, 23, 25, GREEN];

/** Points before doubling for seats, and the name of the limit they reach. */
export function baseOf({ han, fu, yakuman }: HandValue, rules: Rules): { base: number; limit: string | null } {
  if (yakuman > 1) return { base: 8000 * yakuman, limit: `${["", "", "ダブル", "トリプル"][yakuman] ?? `${yakuman}倍`}役満` };
  if (yakuman) return { base: 8000, limit: "役満" };
  if (han >= 13) return { base: 8000, limit: "数え役満" };
  if (han >= 11) return { base: 6000, limit: "三倍満" };
  if (han >= 8) return { base: 4000, limit: "倍満" };
  if (han >= 6) return { base: 3000, limit: "跳満" };
  const base = fu * 2 ** (han + 2);
  if (han === 5 || base >= 2000 || (rules.roundUp && base >= 1920)) return { base: 2000, limit: "満貫" };
  return { base, limit: null };
}

/** The best reading of a complete hand, or null when it has no yaku. */
export function evaluate(ctx: WinContext): HandValue | null {
  const counts = countKinds(ctx.hand);
  const concealed = isConcealed(ctx.melds);
  const won = kindOf(ctx.tile);
  const readings: HandValue[] = [];
  const add = (reading: HandValue | null) => {
    if (reading) readings.push(reading);
  };

  if (!ctx.melds.length) {
    if (isThirteenOrphans(counts)) return limitHand(ctx, [counts[won] === 2 ? "国士無双十三面" : "国士無双"]);
    if (isSevenPairs(counts)) add(sevenPairs(ctx, counts));
  }

  const called = ctx.melds.map(blockOf);
  for (const { pair, groups } of splitHand(counts)) {
    // The winning tile may finish any block that holds its kind.
    if (pair === won) add(standard(ctx, concealed, pair, groups.map(closed), called, "pair"));
    const tried = new Set<string>();
    groups.forEach((group, i) => {
      const inside = group.type === "run" ? won >= group.kind && won <= group.kind + 2 : won === group.kind;
      if (!inside || (group.type === "run" && suitOf(won) !== suitOf(group.kind))) return;
      const label = `${group.type}${group.kind}`;
      if (tried.has(label)) return;
      tried.add(label);
      const blocks = groups.map(closed);
      let wait: Wait;
      if (group.type === "triplet") {
        wait = "twoPairs";
        blocks[i].open = !ctx.tsumo;
      } else {
        const place = won - group.kind;
        const edge = (place === 2 && group.kind % 9 === 0) || (place === 0 && group.kind % 9 === 6);
        wait = place === 1 || edge ? "gap" : "sides";
      }
      add(standard(ctx, concealed, pair, blocks, called, wait));
    });
  }
  if (!readings.length) return null;
  const worth = (v: HandValue) => baseOf(v, ctx.rules).base * 1000 + v.han * 10 + v.fu / 100;
  return readings.reduce((a, b) => (worth(b) > worth(a) ? b : a));
}

const closed = ({ type, kind }: { type: "run" | "triplet"; kind: Kind }): Block => ({ type, kind, open: false });

type Wait = "pair" | "twoPairs" | "gap" | "sides";

function limitHand(ctx: WinContext, names: string[]): HandValue {
  const all = [...blessings(ctx), ...names];
  return { yaku: all.map((name) => ({ name, han: null })), han: 0, fu: 0, yakuman: all.length };
}

function blessings({ first, tsumo, seatWind }: WinContext): string[] {
  if (!first || !tsumo) return [];
  return [seatWind === 27 ? "天和" : "地和"];
}

/** Yaku that depend on how the win came about, not on the tiles. */
function circumstances(ctx: WinContext, concealed: boolean): YakuLine[] {
  const out: YakuLine[] = [];
  const add = (on: boolean, name: string, han: number) => {
    if (on) out.push({ name, han });
  };
  add(ctx.riichi === "riichi", "リーチ", 1);
  add(ctx.riichi === "double", "ダブルリーチ", 2);
  add(ctx.ippatsu, "一発", 1);
  add(concealed && ctx.tsumo, "門前清自摸和", 1);
  add(ctx.rinshan && ctx.tsumo, "嶺上開花", 1);
  add(ctx.chankan, "槍槓", 1);
  add(ctx.last && ctx.tsumo && !ctx.rinshan, "海底摸月", 1);
  add(ctx.last && !ctx.tsumo && !ctx.chankan, "河底撈魚", 1);
  add(ctx.rules.swallow && ctx.onRiichiTile, "燕返し", 1);
  return out;
}

/** Yaku any reading of the same tiles shares. */
export function tileYaku(rules: Rules, kinds: readonly Kind[], concealed: boolean): YakuLine[] {
  const out: YakuLine[] = [];
  if (kinds.every((k) => !isOrphan(k)) && (concealed || rules.openTanyao)) out.push({ name: "タンヤオ", han: 1 });
  const suits = new Set(kinds.filter((k) => !isHonor(k)).map(suitOf));
  const honors = kinds.some(isHonor);
  if (suits.size === 1)
    out.push(honors ? { name: "混一色", han: concealed ? 3 : 2 } : { name: "清一色", han: concealed ? 6 : 5 });
  if (honors && suits.size > 0 && kinds.every(isOrphan)) out.push({ name: "混老頭", han: 2 });
  if (rules.fiveGates && suits.size === 3 && kinds.some((k) => k >= 27 && k < WHITE) && kinds.some((k) => k >= WHITE))
    out.push({ name: "五門斉", han: 2 });
  return out;
}

const BONUS: readonly string[] = ["ドラ", "赤ドラ", "北ドラ", "裏ドラ"];
export const isBonus = ({ name }: YakuLine) => BONUS.includes(name);

/** Adds dora and the like, or gives up on a hand without a yaku. */
function total(ctx: WinContext, yaku: YakuLine[], fu: number): HandValue | null {
  const lucky = ctx.rules.renhou && ctx.first && !ctx.tsumo;
  if (!yaku.length && !lucky) return null;
  const tiles = [...ctx.hand, ...ctx.melds.flatMap((m) => m.tiles)];
  const count = (dora: readonly Kind[]) =>
    dora.reduce((n, k) => n + tiles.filter((t) => kindOf(t) === k).length + (k === NORTH ? ctx.norths : 0), 0);
  const lines = [...yaku];
  const add = (name: string, han: number) => {
    if (han) lines.push({ name, han });
  };
  add("ドラ", count(ctx.dora));
  add("赤ドラ", tiles.filter(isRed).length);
  add("北ドラ", ctx.norths);
  if (ctx.riichi !== "none") add("裏ドラ", count(ctx.ura));
  const han = lines.reduce((n, line) => n + (line.han ?? 0), 0);
  // Worth a mangan by itself; it never adds to anything else.
  if (lucky && (!yaku.length || baseOf({ yaku, han, fu, yakuman: 0 }, ctx.rules).base <= 2000))
    return { yaku: [{ name: "人和", han: 5 }], han: 5, fu, yakuman: 0 };
  return yaku.length ? { yaku: lines, han, fu, yakuman: 0 } : null;
}

function sevenPairs(ctx: WinContext, counts: readonly number[]): HandValue | null {
  const kinds = counts.flatMap((n, kind) => (n ? [kind] : []));
  const limits = [];
  if (kinds.every(isHonor)) limits.push("字一色");
  if (isWheels(ctx, counts)) limits.push("大車輪");
  if (limits.length || blessings(ctx).length) return limitHand(ctx, limits);
  return total(ctx, [...circumstances(ctx, true), { name: "七対子", han: 2 }, ...tileYaku(ctx.rules, kinds, true)], 25);
}

const isWheels = (ctx: WinContext, counts: readonly number[]) =>
  ctx.rules.wheels && [10, 11, 12, 13, 14, 15, 16].every((k) => counts[k] === 2);

function standard(
  ctx: WinContext,
  concealed: boolean,
  pair: Kind,
  own: Block[],
  called: readonly Block[],
  wait: Wait,
): HandValue | null {
  const blocks = [...own, ...called];
  const kinds = [pair, ...blocks.flatMap((b) => (b.type === "run" ? [b.kind, b.kind + 1, b.kind + 2] : [b.kind]))];
  const runs = blocks.filter((b) => b.type === "run");
  const solids = blocks.filter((b) => b.type !== "run");
  const quads = blocks.filter((b) => b.type === "quad");
  const hidden = solids.filter((b) => !b.open).length;
  const has = (kind: Kind) => solids.some((b) => b.kind === kind);

  const limits: string[] = [];
  if (hidden === 4) limits.push(wait === "pair" ? "四暗刻単騎" : "四暗刻");
  const dragons = [WHITE, GREEN, RED].filter(has).length;
  if (dragons === 3) limits.push("大三元");
  const winds = [27, 28, 29, 30].filter(has).length;
  if (winds === 4) limits.push("大四喜");
  if (winds === 3 && pair >= 27 && pair <= NORTH) limits.push("小四喜");
  if (kinds.every(isHonor)) limits.push("字一色");
  if (kinds.every(isTerminal)) limits.push("清老頭");
  if (kinds.every((k) => GREENS.includes(k))) limits.push("緑一色");
  if (quads.length === 4) limits.push("四槓子");
  const counts = countKinds(ctx.hand);
  if (!ctx.melds.length) {
    const start = suitOf(pair) * 9;
    const nine = start < 27 && Array.from({ length: 9 }, (_, i) => counts[start + i] - (i === 0 || i === 8 ? 3 : 1));
    if (nine && nine.every((n) => n >= 0) && nine.reduce((a, b) => a + b, 0) === 1)
      limits.push(nine[kindOf(ctx.tile) - start] === 1 ? "純正九蓮宝燈" : "九蓮宝燈");
    if (isWheels(ctx, counts)) limits.push("大車輪");
  }
  if (limits.length || blessings(ctx).length) return limitHand(ctx, limits);

  const yaku = circumstances(ctx, concealed);
  const add = (on: boolean, name: string, han: number) => {
    if (on) yaku.push({ name, han });
  };
  const less = concealed ? 0 : 1;
  const pairFu = (pair >= WHITE ? 2 : 0) + (pair === ctx.seatWind ? 2 : 0) + (pair === ctx.roundWind ? 2 : 0);
  const pinfu = concealed && runs.length === 4 && pairFu === 0 && wait === "sides";
  add(pinfu, "平和", 1);

  let twins = 0;
  const seen = new Map<Kind, number>();
  for (const { kind } of runs) seen.set(kind, (seen.get(kind) ?? 0) + 1);
  for (const n of seen.values()) twins += Math.floor(n / 2);
  add(concealed && twins === 1, "一盃口", 1);
  add(concealed && twins === 2, "二盃口", 3);

  add(has(ctx.roundWind), `場風 ${"東南西北"[ctx.roundWind - 27]}`, 1);
  add(has(ctx.seatWind), `自風 ${"東南西北"[ctx.seatWind - 27]}`, 1);
  add(has(WHITE), "白", 1);
  add(has(GREEN), "發", 1);
  add(has(RED), "中", 1);

  const runAt = (kind: Kind) => runs.some((b) => b.kind === kind);
  const ranks = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  add(ranks.some((r) => runAt(r) && runAt(9 + r) && runAt(18 + r)), "三色同順", 2 - less);
  add([0, 9, 18].some((s) => runAt(s) && runAt(s + 3) && runAt(s + 6)), "一気通貫", 2 - less);
  add(ranks.some((r) => has(r) && has(9 + r) && has(18 + r)), "三色同刻", 2);
  add(
    ctx.rules.threeInARow && [0, 9, 18].some((s) => ranks.slice(0, 7).some((r) => [0, 1, 2].every((i) => has(s + r + i)))),
    "三連刻",
    2,
  );
  add(solids.length === 4, "対々和", 2);
  add(hidden === 3, "三暗刻", 2);
  add(quads.length === 3, "三槓子", 2);
  add(dragons === 2 && pair >= WHITE, "小三元", 2);

  const outside =
    runs.length > 0 &&
    isOrphan(pair) &&
    blocks.every((b) => (b.type === "run" ? b.kind % 9 === 0 || b.kind % 9 === 6 : isOrphan(b.kind)));
  if (outside) add(true, kinds.some(isHonor) ? "混全帯幺九" : "純全帯幺九", (kinds.some(isHonor) ? 2 : 3) - less);
  yaku.push(...tileYaku(ctx.rules, kinds, concealed));

  return total(ctx, yaku, fuOf(ctx, blocks, concealed, pinfu, pairFu, wait));
}

function fuOf(
  ctx: WinContext,
  blocks: readonly Block[],
  concealed: boolean,
  pinfu: boolean,
  pairFu: number,
  wait: Wait,
): number {
  if (pinfu && ctx.tsumo) return 20;
  let fu = 20 + pairFu;
  if (concealed && !ctx.tsumo) fu += 10;
  if (ctx.tsumo) fu += 2;
  if (wait === "pair" || wait === "gap") fu += 2;
  for (const { type, kind, open } of blocks)
    if (type !== "run") fu += 2 * (open ? 1 : 2) * (isOrphan(kind) ? 2 : 1) * (type === "quad" ? 4 : 1);
  // An open hand with nothing in it still counts as thirty.
  return Math.max(30, Math.ceil(fu / 10) * 10);
}

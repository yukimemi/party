import type { Rules } from "./options.ts";
import { countKinds } from "./shape.ts";
import { GREEN, isRed, type Kind, kindOf, NORTH, RED, type Tile, WHITE } from "./tiles.ts";
import { evaluate, isBonus, isConcealed, type Meld, tileYaku, type YakuLine } from "./yaku.ts";

export interface Outlook {
  /** Yaku the hand has whichever way it wins. */
  sure: YakuLine[];
  /** Yaku that hang on the winning tile, or on the hand staying as it looks now. */
  maybe: YakuLine[];
  /** Dora: worth han, but no yaku. */
  bonus: YakuLine[];
  /** Ready, yet no wait wins off a discard. */
  yakuless: boolean;
}

interface Holding {
  /** Concealed tiles, `won` included. */
  hand: readonly Tile[];
  melds: readonly Meld[];
  /** What the hand waits for, empty when it is not ready. */
  waits: readonly Kind[];
  /** The tile just drawn, when it completes the hand. */
  won: Tile | null;
  seatWind: Kind;
  roundWind: Kind;
  riichi: boolean;
  dora: readonly Kind[];
  norths: number;
  rules: Rules;
}

/** The yaku in a hand still being played. */
export function outlookOf(holding: Holding): Outlook {
  const { hand, melds, waits, won, dora, norths } = holding;
  const tiles = [...hand, ...melds.flatMap((m) => m.tiles)];
  const count = (kind: Kind) => tiles.filter((t) => kindOf(t) === kind).length + (kind === NORTH ? norths : 0);
  const bonus = [
    { name: "ドラ", han: dora.reduce((n, kind) => n + count(kind), 0) },
    { name: "赤ドラ", han: tiles.filter(isRed).length },
    { name: "北ドラ", han: norths },
  ].filter(({ han }) => han > 0);

  if (won !== null) return { sure: winWith(holding, hand, won, true), maybe: [], bonus, yakuless: false };
  if (!waits.length) return { ...unready(holding, tiles), bonus, yakuless: false };

  const wins = waits.map((kind) => {
    const tile = kind * 4 + 1;
    return winWith(holding, [...hand, tile], tile, false);
  });
  const sure: YakuLine[] = [];
  const maybe: YakuLine[] = [];
  for (const line of new Map(wins.flat().map((l) => [l.name, l])).values())
    (wins.every((lines) => lines.some((l) => l.name === line.name)) ? sure : maybe).push(line);
  return { sure, maybe, bonus, yakuless: !sure.length && !maybe.length };
}

function winWith(
  { melds, seatWind, roundWind, riichi, rules }: Holding,
  hand: readonly Tile[],
  tile: Tile,
  tsumo: boolean,
): YakuLine[] {
  const value = evaluate({
    hand,
    melds,
    tile,
    tsumo,
    seatWind,
    roundWind,
    riichi: riichi ? "riichi" : "none",
    ippatsu: false,
    rinshan: false,
    chankan: false,
    last: false,
    first: false,
    onRiichiTile: false,
    dora: [],
    ura: [],
    norths: 0,
    rules,
  });
  return value ? value.yaku.filter((line) => !isBonus(line)) : [];
}

/** Honour triplets count already; the rest holds only if the tiles keep to it. */
function unready({ hand, melds, seatWind, roundWind, rules }: Holding, tiles: readonly Tile[]) {
  const counts = countKinds(tiles);
  const sure: YakuLine[] = [];
  const add = (kind: Kind, name: string) => {
    if (counts[kind] >= 3) sure.push({ name, han: 1 });
  };
  add(roundWind, `場風 ${"東南西北"[roundWind - 27]}`);
  add(seatWind, `自風 ${"東南西北"[seatWind - 27]}`);
  add(WHITE, "白");
  add(GREEN, "發");
  add(RED, "中");

  const kinds = counts.flatMap((n, kind) => (n ? [kind] : []));
  // Five gates would show for nearly any scattered hand.
  const maybe = tileYaku({ ...rules, fiveGates: false }, kinds, isConcealed(melds));
  if (!melds.length && countKinds(hand).filter((n) => n === 2).length >= 5) maybe.unshift({ name: "七対子", han: 2 });
  return { sure, maybe };
}

import type { ReactNode } from "react";
import { isHonor, isRed, type Kind, KINDS, kindOf, rankOf, suitOf, type Tile, tileName } from "./tiles.ts";

const INK = "#1b2340";
const SCARLET = "#c8102e";
const LEAF = "#0a7a3f";
const AZURE = "#1f4fbf";
const KANJI = '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif';

type Spot = [x: number, y: number, color: string];

const grid = (columns: number[], rows: [y: number, color: string][]): Spot[] =>
  rows.flatMap(([y, color]) => columns.map((x): Spot => [x, y, color]));

/** Radius, then where the circles go. */
const CIRCLES: [number, Spot[]][] = [
  [21, [[30, 40, SCARLET]]],
  [13, [[30, 21, LEAF], [30, 59, AZURE]]],
  [11, [[14, 16, AZURE], [30, 40, SCARLET], [46, 64, LEAF]]],
  [11.5, [[17, 21, AZURE], [43, 21, LEAF], [17, 59, LEAF], [43, 59, AZURE]]],
  [10, [[15, 17, AZURE], [45, 17, LEAF], [30, 40, SCARLET], [15, 63, LEAF], [45, 63, AZURE]]],
  [10, grid([18, 42], [[16, LEAF], [41, SCARLET], [64, SCARLET]])],
  [8.5, [[12, 12, LEAF], [30, 20, LEAF], [48, 28, LEAF], ...grid([19, 41], [[48, SCARLET], [68, SCARLET]])]],
  [8.5, grid([19, 41], [[12, AZURE], [31, AZURE], [50, AZURE], [69, AZURE]])],
  [8.5, grid([11, 30, 49], [[14, AZURE], [40, SCARLET], [66, LEAF]])],
];

/** Stick length, then where the bamboo goes. One of bamboo is a bird. */
const STICKS: [number, Spot[]][] = [
  [0, []],
  [32, [[30, 21, LEAF], [30, 59, AZURE]]],
  [32, [[30, 21, AZURE], [16, 59, LEAF], [44, 59, LEAF]]],
  [32, [[16, 21, AZURE], [44, 21, LEAF], [16, 59, LEAF], [44, 59, AZURE]]],
  [32, [[13, 21, LEAF], [47, 21, AZURE], [30, 40, SCARLET], [13, 59, AZURE], [47, 59, LEAF]]],
  [32, grid([12, 30, 48], [[21, LEAF], [59, AZURE]])],
  [22, [[30, 14, SCARLET], ...grid([12, 30, 48], [[41, LEAF], [67, AZURE]])]],
  [30, []],
  [22, [[14, LEAF], [40, LEAF], [66, LEAF]].flatMap(([y]) => [[12, y, LEAF], [30, y, SCARLET], [48, y, AZURE]] as Spot[])],
];

function Circle({ x, y, r, color }: { x: number; y: number; r: number; color: string }) {
  return (
    <>
      <circle cx={x} cy={y} r={r} fill={color} />
      <circle cx={x} cy={y} r={r * 0.62} fill="none" stroke="#fffdf4" strokeWidth={r * 0.2} />
      <circle cx={x} cy={y} r={r * 0.24} fill="#fffdf4" />
    </>
  );
}

function Stick({ x, y, length, color, turn = 0 }: { x: number; y: number; length: number; color: string; turn?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}>
      <rect x="-4.5" y={-length / 2} width="9" height={length} rx="4.5" fill={color} />
      <path d={`M-5.5 0h11M0 ${-length / 2 + 5}V-4M0 4V${length / 2 - 5}`} stroke="#fffdf4" strokeWidth="2" />
    </g>
  );
}

const BIRD = (
  <g fill="none" strokeLinecap="round">
    <path d="M24 46C14 52 10 62 11 74M28 50c-5 7-7 15-6 25M33 50c0 9 1 16 3 24" stroke={LEAF} strokeWidth="5" />
    <path d="M20 42c0-12 9-16 17-17l6-3c4 10 1 27-12 29-6 1-11-3-11-9z" fill={LEAF} />
    <path d="M24 38c5 6 12 5 16-1" stroke="#fffdf4" strokeWidth="2.5" />
    <circle cx="41" cy="16" r="8" fill={SCARLET} />
    <path d="M48 14l8 4-8 2z" fill="#e8a200" />
    <path d="M36 8l-4-5M41 7V1" stroke={SCARLET} strokeWidth="3" />
    <circle cx="43" cy="14" r="1.8" fill="#fffdf4" />
    <path d="M31 51v8M38 48v9" stroke={SCARLET} strokeWidth="2.5" />
  </g>
);

const text = (y: number, size: number, color: string, char: string) => (
  <text x="30" y={y} fontSize={size} fontWeight="800" fontFamily={KANJI} textAnchor="middle" fill={color}>
    {char}
  </text>
);

function drawing(kind: Kind, red: boolean): ReactNode {
  const i = rankOf(kind) - 1;
  const paint = (color: string) => (red ? SCARLET : color);
  switch (suitOf(kind)) {
    case 0:
      return (
        <>
          {text(36, 36, paint(INK), "一二三四五六七八九"[i])}
          {text(73, 36, SCARLET, "萬")}
        </>
      );
    case 1: {
      const [r, spots] = CIRCLES[i];
      return spots.map(([x, y, color]) => <Circle key={`${x},${y}`} x={x} y={y} r={r} color={paint(color)} />);
    }
    case 2: {
      if (i === 0) return BIRD;
      if (i === 7)
        return [1, -1].map((side) => (
          <g key={side} transform={side < 0 ? "matrix(1 0 0 -1 0 80)" : undefined}>
            <Stick x={9} y={21} length={32} color={side < 0 ? AZURE : LEAF} />
            <Stick x={51} y={21} length={32} color={side < 0 ? AZURE : LEAF} />
            <Stick x={22.5} y={20} length={28} color={side < 0 ? AZURE : LEAF} turn={-32} />
            <Stick x={37.5} y={20} length={28} color={side < 0 ? AZURE : LEAF} turn={32} />
          </g>
        ));
      const [length, spots] = STICKS[i];
      return spots.map(([x, y, color]) => <Stick key={`${x},${y}`} x={x} y={y} length={length} color={paint(color)} />);
    }
    default: {
      const honor = kind - 27;
      if (honor === 4)
        return <rect x="9" y="11" width="42" height="58" rx="5" fill="none" stroke={AZURE} strokeWidth="4" strokeDasharray="10 3" />;
      return text(59, 52, honor === 5 ? LEAF : honor === 6 ? SCARLET : INK, "東南西北白發中"[honor]);
    }
  }
}

/** Draws every face once; the tiles on screen only point at them. */
export function TileSheet() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        {Array.from({ length: KINDS }, (_, kind) => (
          <symbol key={kind} id={`k${kind}`} viewBox="0 0 60 80">
            {drawing(kind, false)}
          </symbol>
        ))}
        {[4, 13, 22].map((kind) => (
          <symbol key={kind} id={`r${kind}`} viewBox="0 0 60 80">
            {drawing(kind, true)}
          </symbol>
        ))}
      </defs>
    </svg>
  );
}

/** `numbered` adds a plain digit for those who cannot count bamboo at a glance. */
export function TileFace({
  tile,
  numbered = false,
  turned = false,
  glow = false,
}: {
  tile: Tile;
  numbered?: boolean;
  turned?: boolean;
  glow?: boolean;
}) {
  const kind = kindOf(tile);
  return (
    <span className="tile" role="img" aria-label={tileName(tile)} data-red={isRed(tile)} data-turned={turned} data-glow={glow}>
      <svg viewBox="0 0 60 80" aria-hidden="true">
        <use href={`#${isRed(tile) ? "r" : "k"}${kind}`} />
      </svg>
      {numbered && !isHonor(kind) && <i>{rankOf(kind)}</i>}
    </span>
  );
}

export const TileBack = () => <span className="tile tile-back" aria-hidden="true" />;

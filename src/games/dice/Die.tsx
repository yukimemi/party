import type { CSSProperties } from "react";

const PIPS: Record<number, readonly (readonly [x: number, y: number])[]> = {
  1: [[30, 30]],
  2: [[17, 17], [43, 43]],
  3: [[16, 16], [30, 30], [44, 44]],
  4: [[17, 17], [43, 17], [17, 43], [43, 43]],
  5: [[16, 16], [44, 16], [30, 30], [16, 44], [44, 44]],
  6: [[18, 14], [42, 14], [18, 30], [42, 30], [18, 46], [42, 46]],
};

const STAR = Array.from({ length: 10 }, (_, i) => {
  const angle = (i * Math.PI) / 5 - Math.PI / 2;
  const reach = i % 2 ? 9 : 21;
  return `${30 + reach * Math.cos(angle)},${31 + reach * Math.sin(angle)}`;
}).join(" ");

/** Carries its own paint, since it also shows up where no game's styles do. */
export function Die({ face, joker, hit, style }: { face: number; joker: boolean; hit?: boolean; style?: CSSProperties }) {
  const wild = joker && face === 1;
  return (
    <svg className="die" viewBox="0 0 60 60" role="img" aria-label={wild ? "ジョーカー" : String(face)} data-hit={hit} style={style}>
      <rect x="1" y="4" width="58" height="55" rx="13" fill="#b9a5d8" />
      <rect x="1" y="1" width="58" height="55" rx="13" fill={wild ? "#ffe9a8" : "#fffaf0"} />
      <g transform="translate(0 -1.5)">
        {wild ? (
          <polygon points={STAR} fill="#e8303f" />
        ) : (
          PIPS[face]?.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={face === 1 ? 11 : 6} fill={face === 1 ? "#e8303f" : "#2a1a47"} />)
        )}
      </g>
    </svg>
  );
}

import type { CSSProperties } from "react";
import { playTap } from "../../audio/effects.ts";
import { getAudio } from "../../audio/engine.ts";
import { type Kind, kindOf, type Tile, tileName } from "./tiles.ts";
import { TileFace } from "./Tile.tsx";

const PER_ROW = 7;

export function Hand({
  tiles,
  drawn,
  picked,
  usable,
  numbered,
  dora,
  deal,
  onTap,
}: {
  tiles: readonly Tile[];
  drawn: Tile | null;
  picked: Tile | null;
  /** Tiles that may be thrown; null when it is not the time. */
  usable: ReadonlySet<Tile> | null;
  numbered: boolean;
  /** Kinds worth marking. */
  dora: readonly Kind[];
  /** Changes with every hand dealt. */
  deal: string;
  onTap: (tile: Tile) => void;
}) {
  const all = drawn === null ? tiles : [...tiles, drawn];
  // A short hand, after a few calls, fits in one line.
  const split = all.length > PER_ROW + 1 ? PER_ROW : all.length;
  const rows = [all.slice(0, split), all.slice(split)].filter((row) => row.length);
  return (
    <div className="hand" data-rows={rows.length}>
      {rows.map((row, r) => (
        <div className="hand-row" key={r}>
          {row.map((tile, i) => (
            <button
              type="button"
              key={`${deal}:${tile}`}
              className="hand-tile"
              aria-label={tileName(tile)}
              aria-pressed={picked === tile}
              data-tile={tile}
              data-dim={usable !== null && !usable.has(tile)}
              data-drawn={tile === drawn}
              data-dora={dora.includes(kindOf(tile))}
              style={{ "--i": r * split + i } as CSSProperties}
              onClick={() => {
                const audio = getAudio();
                if (audio) playTap(audio);
                onTap(tile);
              }}
            >
              <TileFace tile={tile} numbered={numbered} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

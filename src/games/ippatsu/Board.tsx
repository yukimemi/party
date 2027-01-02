import { awayNote } from "../../game/away.ts";
import { memo } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import type { IppatsuView, SeatView } from "./rules.ts";
import { TileBack, TileFace } from "./Tile.tsx";
import { EAST, handTitle, type Kind, kindOf, WINDS } from "./tiles.ts";
import type { Meld } from "./yaku.ts";

const ROW = 6;
const INDICATORS = 5;
/** Which side of the board each seat after yours sits at, going round to the right. */
const SIDES: Record<number, readonly number[]> = { 3: [0, 1, 3], 4: [0, 1, 2, 3] };

export function Board({
  view,
  table,
  waitingFor,
  spotlight,
}: {
  view: RoomView;
  table: IppatsuView;
  waitingFor: readonly string[];
  spotlight: Kind | null;
}) {
  const { seats } = table;
  const mine = Math.max(0, seats.findIndex((s) => s.id === view.you));
  const placed = seats.map((seat, i) => ({
    seat,
    side: SIDES[seats.length][(i - mine + seats.length) % seats.length],
    player: view.players.find((p) => p.id === seat.id),
    active: waitingFor.includes(seat.id),
  }));
  return (
    <div className="board-wrap">
      <div className="board">
        {placed.map(({ seat, side, active }) => (
          <River key={seat.id} seat={seat} side={side} active={active} latest={table.latest === seat.id} spotlight={spotlight} />
        ))}
        <div id="core" className="core">
          <p className="core-round">{handTitle(table.wind, seats.findIndex((s) => s.id === table.dealer) + 1)}</p>
          <p className="core-note">
            {table.honba > 0 && <span>{table.honba}本場</span>}
            {table.sticks > 0 && <span>供託 {table.sticks}</span>}
          </p>
          <div className="core-dora" aria-label="ドラ表示牌">
            {Array.from({ length: INDICATORS }, (_, i) =>
              i < table.indicators.length ? <TileFace key={i} tile={table.indicators[i]} /> : <TileBack key={i} />,
            )}
          </div>
          <p className="core-left">
            残り <b>{table.left}</b>
          </p>
        </div>
        {placed.map(({ seat, side, player, active }) => (
          <Plate key={seat.id} seat={seat} side={side} player={player} active={active} dealer={table.dealer === seat.id} />
        ))}
      </div>
    </div>
  );
}

const River = memo(function River({
  seat,
  side,
  active,
  latest,
  spotlight,
}: {
  seat: SeatView;
  side: number;
  active: boolean;
  latest: boolean;
  spotlight: Kind | null;
}) {
  const shown = seat.river.filter((d) => !d.taken);
  // The sideways tile moves on to the next one when the riichi tile is called.
  const declared = seat.river.findIndex((d) => d.riichi);
  const sideways = declared < 0 ? undefined : seat.river.slice(declared).find((d) => !d.taken);
  const rows = [shown.slice(0, ROW), shown.slice(ROW, ROW * 2), shown.slice(ROW * 2)];
  return (
    <div className="side" data-side={side} data-active={active}>
      <span className="side-edge" />
      {seat.riichi && <span className="stick" />}
      <div className="river">
        {rows.map((row, r) => (
          <div key={r} className="river-row">
            {row.map((d) => (
              <span
                key={d.tile}
                className="river-tile"
                data-latest={latest && d === shown.at(-1)}
                data-drawn={d.drawn}
                data-turned={d === sideways}
              >
                <TileFace tile={d.tile} glow={spotlight === kindOf(d.tile)} />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});

function Plate({
  seat,
  side,
  player,
  active,
  dealer,
}: {
  seat: SeatView;
  side: number;
  player: PlayerView | undefined;
  active: boolean;
  dealer: boolean;
}) {
  const offline = player !== undefined && !player.bot && !player.connected;
  return (
    <div className="plate" data-side={side} data-seat={seat.id} data-active={active}>
      <p className="plate-who">
        <span className="plate-face">{player?.avatar}</span>
        <b>{offline ? awayNote(player) : player?.name}</b>
      </p>
      <p className="plate-score">
        <span className="wind" data-dealer={dealer}>
          {WINDS[seat.wind - EAST]}
        </span>
        {seat.score.toLocaleString()}
      </p>
      <div className="plate-melds">
        {seat.norths.length > 0 && (
          <span className="meld">
            <TileFace tile={seat.norths[0]} />
            <small>×{seat.norths.length}</small>
          </span>
        )}
        {seat.melds.map((meld) => (
          <MeldTiles key={meld.tiles[0]} meld={meld} />
        ))}
      </div>
    </div>
  );
}

export function MeldTiles({ meld }: { meld: Meld }) {
  const tiles = meld.type === "chi" ? [...meld.tiles].sort((a, b) => kindOf(a) - kindOf(b)) : meld.tiles;
  const claimed = meld.type === "closedKan" ? null : meld.tiles[0];
  return (
    <span className="meld">
      {tiles.map((tile, i) =>
        meld.type === "closedKan" && (i === 0 || i === 3) ? <TileBack key={tile} /> : <TileFace key={tile} tile={tile} turned={tile === claimed} />,
      )}
    </span>
  );
}

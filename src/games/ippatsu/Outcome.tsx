import type { CSSProperties } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { MeldTiles } from "./Board.tsx";
import type { Win } from "./engine.ts";
import type { IppatsuView } from "./rules.ts";
import { TileFace } from "./Tile.tsx";

type Shown = NonNullable<IppatsuView["outcome"]>;

export function OutcomeSheet({
  view,
  table,
  outcome,
  onNext,
}: {
  view: RoomView;
  table: IppatsuView;
  outcome: Shown;
  onNext: () => void;
}) {
  const { players, you } = view;
  const { seats } = table;
  const find = (id: string | null) => players.find((p) => p.id === id);
  const people = players.filter((p) => !p.bot && p.connected && seats.some((s) => s.id === p.id));
  const seated = seats.some((s) => s.id === you);
  const seen = outcome.done.includes(you);
  return (
    <div className="outcome" role="dialog" aria-label="この局の結果">
      {outcome.draw && <h2 className="outcome-title">{outcome.draw}</h2>}
      {outcome.wins.map((win) => (
        <WinCard key={win.by} win={win} winner={find(win.by)} loser={find(win.from)} outcome={outcome} />
      ))}
      {outcome.draw && outcome.ready.length > 0 && (
        <ul className="ready">
          {outcome.ready.map(({ id, hand, melds, waits }) => (
            <li key={id}>
              <p>
                {find(id)?.avatar} {find(id)?.name} <small>テンパイ</small>
                <span className="waits">
                  {waits.map((kind) => (
                    <TileFace key={kind} tile={kind * 4 + 1} />
                  ))}
                </span>
              </p>
              <span className="shown">
                {hand.map((tile) => (
                  <TileFace key={tile} tile={tile} />
                ))}
                {melds.map((meld) => (
                  <MeldTiles key={meld.tiles[0]} meld={meld} />
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      {outcome.draw === "流局" && !outcome.ready.length && <p className="prompt">全員ノーテン</p>}

      <ol className="scores">
        {seats.map(({ id, score }, i) => {
          const delta = outcome.deltas[i];
          return (
            <li key={id} data-me={id === you}>
              <span>{find(id)?.avatar}</span>
              <b>{find(id)?.name}</b>
              <span className="delta" data-sign={Math.sign(delta)}>
                {delta > 0 ? "+" : ""}
                {delta ? delta.toLocaleString() : ""}
              </span>
              <span className="score">{score.toLocaleString()}</span>
            </li>
          );
        })}
      </ol>
      <div className="dock">
        {seated ? (
          <button type="button" className="btn btn-go" disabled={seen} onClick={onNext}>
            {seen ? `みんなを待っています(${outcome.done.length}/${people.length})` : "次へ"}
          </button>
        ) : (
          <p className="prompt prompt-quiet">みんなが見終わるのを待っています…</p>
        )}
      </div>
    </div>
  );
}

function WinCard({
  win,
  winner,
  loser,
  outcome,
}: {
  win: Win;
  winner: PlayerView | undefined;
  loser: PlayerView | undefined;
  outcome: Shown;
}) {
  const { value, limit, points, hand, melds, tile } = win;
  const riichi = value.yaku.some((y) => y.name.endsWith("リーチ"));
  return (
    <section className="win" data-limit={limit !== null}>
      <h2>
        <span>{winner?.avatar}</span> {winner?.name}
        <small>{loser ? `ロン ← ${loser.name}` : "ツモ"}</small>
      </h2>
      <div className="shown">
        {hand.map((t) => (
          <TileFace key={t} tile={t} />
        ))}
        <span className="won">
          <TileFace tile={tile} />
        </span>
        {melds.map((meld) => (
          <MeldTiles key={meld.tiles[0]} meld={meld} />
        ))}
      </div>
      <p className="win-dora">
        ドラ表示
        {outcome.indicators.map((t) => (
          <TileFace key={t} tile={t} />
        ))}
        {riichi && outcome.hidden.length > 0 && (
          <>
            裏
            {outcome.hidden.map((t) => (
              <TileFace key={t} tile={t} />
            ))}
          </>
        )}
      </p>
      <ul className="win-yaku">
        {value.yaku.map(({ name, han }, i) => (
          <li key={name} style={{ "--i": i } as CSSProperties}>
            {name}
            <b>{han === null ? "役満" : `${han}翻`}</b>
          </li>
        ))}
      </ul>
      <p className="win-total">
        {value.yakuman === 0 && (
          <span>
            {value.han}翻 {value.fu}符
          </span>
        )}
        {limit && <span className="win-limit">{limit}</span>}
        <strong>{points.toLocaleString()}点</strong>
      </p>
      {outcome.pot > 0 && outcome.wins[0] === win && (
        <p className="win-pot">リーチ棒 +{outcome.pot.toLocaleString()}点</p>
      )}
    </section>
  );
}

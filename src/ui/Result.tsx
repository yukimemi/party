import type { CSSProperties } from "react";
import type { RoomView } from "../game/protocol.ts";
import { type GameId, gameOf } from "../games/registry.ts";
import { type GameScreen, SCREENS } from "../games/screens.ts";
import type { RoomClient } from "../net/roomClient.ts";

export function Result({ client, view }: { client: RoomClient; view: RoomView }) {
  const ranked = view.players
    .filter((p) => p.place !== null)
    .sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const isHost = view.host === view.you;
  const {
    score = (points: number) => `${points}点`,
    placeName = (place: number) => `${place}位`,
    Recap,
  } = SCREENS[view.game] as GameScreen<GameId>;
  return (
    <div className="result">
      <h1>{gameOf(view.game).name} 結果</h1>
      {Recap && view.table && <Recap view={view} table={view.table} />}
      <ol>
        {ranked.map((p, i) => (
          <li
            key={p.id}
            data-me={p.id === view.you}
            data-first={i === 0}
            // Bottom of the table first, the crown last.
            style={{ "--i": ranked.length - 1 - i } as CSSProperties}
          >
            <span className="result-title">{placeName(p.place!, view.table!)}</span>
            <span className="result-face">{p.avatar}</span>
            <span className="result-name">{p.name}</span>
            <span className="result-points">
              <small>{p.earned > 0 && !score(p.earned).startsWith("+") && "+"}{score(p.earned)}</small>
              {score(p.points)}
            </span>
          </li>
        ))}
      </ol>
      <div className="dock">
        {isHost ? (
          <>
            <button type="button" className="btn btn-pass" onClick={() => client.send({ t: "lobby" })}>
              ゲームを選ぶ
            </button>
            <button type="button" className="btn btn-go" onClick={() => client.send({ t: "start" })}>
              もう1回!
            </button>
          </>
        ) : (
          <p className="prompt">親が次のゲームを選んでいます…</p>
        )}
      </div>
    </div>
  );
}

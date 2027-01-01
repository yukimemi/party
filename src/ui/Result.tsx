import type { CSSProperties } from "react";
import type { RoomView } from "../game/protocol.ts";
import { gameOf } from "../games/registry.ts";
import { SCREENS } from "../games/screens.ts";
import type { RoomClient } from "../net/roomClient.ts";

export function Result({ client, view }: { client: RoomClient; view: RoomView }) {
  const ranked = view.players
    .filter((p) => p.place !== null)
    .sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const isHost = view.host === view.you;
  const score = SCREENS[view.game].score ?? ((points: number) => `${points}点`);
  return (
    <div className="result">
      <h1>{gameOf(view.game).name} 結果</h1>
      <ol>
        {ranked.map((p, i) => (
          <li
            key={p.id}
            data-me={p.id === view.you}
            data-first={i === 0}
            // Bottom of the table first, the crown last.
            style={{ "--i": ranked.length - 1 - i } as CSSProperties}
          >
            <span className="result-title">{p.place}位</span>
            <span className="result-face">{p.avatar}</span>
            <span className="result-name">{p.name}</span>
            <span className="result-points">
              <small>{p.earned > 0 && "+"}{score(p.earned)}</small>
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

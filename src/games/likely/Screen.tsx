import { type CSSProperties, useState } from "react";
import { playTap } from "../../audio/effects.ts";
import { getAudio } from "../../audio/engine.ts";
import type { RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { questionOf, titleOf } from "./prompts.ts";
import { type LikelyMove, type Outcome, STEP_MS, stepsOf } from "./rules.ts";
import { nameOf } from "./stage.ts";
import "./style.css";

type Props = ScreenProps<"likely">;

const faceOf = (view: RoomView, id: string) => view.players.find((p) => p.id === id)?.avatar ?? "👤";

export function LikelyScreen({ client, snapshot, view, table }: Props) {
  const { phase, number, count, prompt, outcome } = table;
  const seated = view.players.some((p) => p.id === view.you && !p.waiting);
  return (
    <div className="likely" data-phase={phase}>
      {phase === "vote" && view.deadline !== null && !snapshot.busy && (
        <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} urgentMs={5000} />
      )}
      {!seated && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}
      <section className="likely-card" data-crowned={phase === "show"}>
        <p>
          {`お題 ${number}`}
          <small>{` / ${count}`}</small>
        </p>
        <h2>{phase === "show" ? titleOf(prompt) : questionOf(prompt)}</h2>
        {outcome && <Crown view={view} outcome={outcome} hidden={phase === "bars"} />}
      </section>
      {phase === "vote" ? (
        // A pick, or a hand on the 締め切る button, belongs to one prompt only.
        <Vote key={`${view.round}:${number}`} client={client} snapshot={snapshot} view={view} table={table} seated={seated} />
      ) : (
        outcome && <Bars view={view} outcome={outcome} hidden={phase === "bars"} />
      )}
      {phase === "show" && (
        <p className="hint">{number === count ? "まもなく話題の人を発表します" : "まもなくつぎのお題に進みます"}</p>
      )}
    </div>
  );
}

function Vote({ client, snapshot, view, table, seated }: Props & { seated: boolean }) {
  const { number, voted, canClose } = table;
  const [picked, setPicked] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const send = (move: LikelyMove) => client.send({ t: "move", move });
  const done = voted.includes(view.you);
  const open = seated && !done && !snapshot.busy;
  const players = view.players.filter((p) => !p.waiting);

  return (
    <>
      <p className="likely-progress">
        {open && "ぴったりな人を選んで投票 "}
        <b>{`✓ ${voted.length}/${players.length}人`}</b>
      </p>
      <ul className="likely-ballot" role="radiogroup" aria-label="投票先">
        {players.map((p) => (
          <li key={p.id} data-away={!p.connected || p.auto}>
            <button
              type="button"
              role="radio"
              // Once it is handed in, whoever looks over your shoulder is too late.
              aria-checked={open && picked === p.id}
              disabled={!open}
              onClick={() => {
                const audio = getAudio();
                if (audio) playTap(audio);
                setPicked(p.id);
              }}
            >
              <span>
                {p.avatar}
                {voted.includes(p.id) && <i aria-label="投票ずみ">✓</i>}
              </span>
              <b>{p.name}</b>
              {p.id === view.you && <em>自分</em>}
            </button>
          </li>
        ))}
      </ul>
      {seated &&
        (snapshot.busy ? (
          <p className="likely-wait">集計中…</p>
        ) : done ? (
          <p className="likely-wait">投票しました! みんなを待っています…</p>
        ) : (
          <button
            type="button"
            className="btn btn-go btn-wide"
            disabled={!open || picked === null}
            onClick={() => send({ t: "vote", round: number, who: picked! })}
          >
            {picked === null ? "だれか選んで" : picked === view.you ? "自分に投票!" : `${nameOf(view, picked)} に投票!`}
          </button>
        ))}
      {canClose &&
        !snapshot.busy &&
        (closing ? (
          <div className="likely-close">
            <p className="hint">まだの人は棄権になります。締め切りますか?</p>
            <div className="buttons">
              <button type="button" className="btn" onClick={() => setClosing(false)}>
                待つ
              </button>
              <button type="button" className="btn btn-go" onClick={() => send({ t: "close", round: number })}>
                締め切る
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-small" onClick={() => setClosing(true)}>
            待たずに締め切る
          </button>
        ))}
    </>
  );
}

function Crown({ view, outcome: { winners }, hidden }: { view: RoomView; outcome: Outcome; hidden: boolean }) {
  return (
    <ul className="likely-crown">
      {hidden ? (
        <li>👑 ？？？</li>
      ) : winners.length > 2 ? (
        // The bars right below name them all.
        <li>{`👑 ${winners.length}人が同票!`}</li>
      ) : (
        winners.map((id) => (
          <li key={id}>
            <span>{faceOf(view, id)}</span>
            <b>{nameOf(view, id)}</b>
          </li>
        ))
      )}
    </ul>
  );
}

/** Everyone who voted for `id`, in a game that shows it. */
function Voters({ view, votes, id }: { view: RoomView; votes: Record<string, string>; id: string }) {
  return Object.keys(votes)
    .filter((voter) => votes[voter] === id)
    .map((voter) => <span key={voter}>{nameOf(view, voter)}</span>);
}

/** The ranking of one round. While `hidden`, it grows from the bottom and keeps the top to itself. */
function Bars({ view, outcome: { tally, winners, votes }, hidden }: { view: RoomView; outcome: Outcome; hidden: boolean }) {
  const steps = stepsOf(tally);
  const most = tally[0].votes;
  return (
    <ol className="likely-bars" data-hidden={hidden}>
      {tally.map(({ id, votes: got }) => {
        const top = winners.includes(id);
        const secret = hidden && top;
        return (
          <li
            key={id}
            data-top={top}
            data-secret={secret}
            data-none={got === 0}
            data-me={id === view.you && !secret}
            style={{ "--delay": `${top ? 0 : steps.indexOf(got) * STEP_MS}ms`, "--share": got / most } as CSSProperties}
          >
            <i>{secret ? "❓" : faceOf(view, id)}</i>
            <b>{secret ? "？？？" : nameOf(view, id)}</b>
            <div>
              <div />
            </div>
            <em>{secret ? "?票" : `${got}票`}</em>
            {!secret && votes && got > 0 && (
              <small>
                ← <Voters view={view} votes={votes} id={id} />
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Everybody's titles, and every prompt to look back on. */
export function LikelyRecap({ view, table: { review } }: Pick<Props, "view" | "table">) {
  if (!review) return null;
  const holders = review[0].tally
    .map(({ id }) => ({ id, titles: review.filter(({ winners }) => winners.includes(id)) }))
    .filter(({ titles }) => titles.length)
    .sort((a, b) => b.titles.length - a.titles.length);
  return (
    <section className="recap-likely">
      {holders.length > 0 && (
        <>
          <h2>獲得した称号</h2>
          <ul className="likely-holders">
            {holders.map(({ id, titles }) => (
              <li key={id}>
                <p>
                  <span>{faceOf(view, id)}</span>
                  <b>{nameOf(view, id)}</b>
                  <small>{`👑 ${titles.length}`}</small>
                </p>
                <ul>
                  {titles.map(({ prompt }) => (
                    <li key={prompt}>{titleOf(prompt)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
      <details>
        <summary>お題をふりかえる</summary>
        <ol className="likely-review">
          {review.map(({ prompt, tally, winners, votes }) => (
            <li key={prompt}>
              <p>{questionOf(prompt)}</p>
              <b>{winners.length ? `👑 ${winners.map((id) => nameOf(view, id)).join("・")}（${tally[0].votes}票）` : "投票なし"}</b>
              {votes &&
                tally
                  .filter((row) => row.votes > 0)
                  .map(({ id }) => (
                    <small key={id}>
                      <em>{nameOf(view, id)}</em> ← <Voters view={view} votes={votes} id={id} />
                    </small>
                  ))}
            </li>
          ))}
        </ol>
      </details>
      <h2>
        話題の人ランキング <small>集めた票の合計</small>
      </h2>
    </section>
  );
}

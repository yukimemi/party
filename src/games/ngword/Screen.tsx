import { useState } from "react";
import type { PlayerView } from "../../game/protocol.ts";
import { Countdown } from "../../ui/Countdown.tsx";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { GUESS_LENGTH, type NgwordMove, type OutReason, type PlayerStatus } from "./rules.ts";
import "./style.css";
import { HINTS } from "./words.ts";

const OUT_LABELS: Record<OutReason, string> = {
  ng: "NGワード",
  wrong: "はずれ",
  left: "離席",
  quit: "降参",
};

export function NgwordScreen({ client, snapshot, view, table }: ScreenProps<"ngword">) {
  const { phase, words, status, outReason, solved, done, marks } = table;
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const send = (move: NgwordMove) => client.send({ t: "move", move });

  const seated = view.players.filter((p) => !p.waiting);
  const me = seated.find((p) => p.id === view.you) ?? null;
  const myStatus: PlayerStatus | null = me ? (status[me.id] ?? null) : null;
  const myWord = me ? (words[me.id] ?? null) : null;
  const aliveCount = seated.filter((p) => status[p.id] === "alive").length;
  const canAct = !snapshot.busy;
  const activeSeated = seated.filter((p) => p.connected && !p.auto);
  const thresholdFor = (targetId: string) =>
    Math.min(2, Math.max(1, activeSeated.filter((p) => p.id !== targetId).length));
  // Only marks from players who are here count, exactly as the server counts them.
  const countedMarks = (targetId: string) =>
    (marks[targetId] ?? []).filter((m) => activeSeated.some((p) => p.id === m)).length;

  const others = seated.filter((p) => p.id !== view.you);
  const target =
    phase === "talk" && me && confirmId && status[confirmId] === "alive" && confirmId !== view.you
      ? seated.find((p) => p.id === confirmId) ?? null
      : null;

  return (
    <div className="ngword" data-phase={phase}>
      {phase === "word" && view.deadline !== null && !snapshot.busy && (
        <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />
      )}
      {!me && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}

      {phase === "word" && (
        <>
          <h2>みんなのNGワード</h2>
          <p className="hint">
            ほかの人のワードを覚えよう。自分のワードは見えません。画面をのぞかれないように気をつけて!
          </p>
          <ul className="cards">
            {me && (
              <li className="card" data-me="true">
                <div className="card-who">
                  <span>{me.avatar}</span>
                  <b>{me.name}</b>
                  <em className="badge">あなた</em>
                </div>
                <p className="card-word card-secret">？？？</p>
              </li>
            )}
            {others.map((p) => (
              <li key={p.id} className="card" data-away={!p.connected}>
                <div className="card-who">
                  <span>{p.avatar}</span>
                  <b>{p.name}</b>
                </div>
                <p className="card-word">{words[p.id] ?? "？？？"}</p>
              </li>
            ))}
          </ul>
          <Faces players={seated} done={done} />
          {me && (
            <button
              type="button"
              className="btn btn-go btn-wide"
              disabled={!canAct || done.includes(view.you)}
              onClick={() => send({ t: "done", phase: "word" })}
            >
              {done.includes(view.you) ? "みんなを待っています…" : "覚えた!"}
            </button>
          )}
        </>
      )}

      {phase === "talk" && (
        <>
          <div className="talk-head">
            {view.deadline !== null && !snapshot.busy ? (
              <Countdown client={client} deadline={view.deadline} />
            ) : (
              <p className="countdown">話し合い</p>
            )}
            <p className="remain">残り {aliveCount}人</p>
          </div>

          {me && myStatus !== "alive" && (
            <div className="my-result" data-status={myStatus}>
              <small>
                {myStatus === "guessed"
                  ? solved[0] === me.id
                    ? "👑 1位正解! (+4点)"
                    : "🎉 正解! (+3点)"
                  : `💀 アウト (${outReason[me.id] ? OUT_LABELS[outReason[me.id]!] : "脱落"})`}
              </small>
              <b>あなたのワード:「{myWord ?? ""}」</b>
              <p className="hint">引き続き、ほかの人がNGワードを言ったら指摘できます。</p>
            </div>
          )}

          <section className="section">
            <h2>
              みんなのNGワード
              {me && <small>（言った人をタップで指摘）</small>}
            </h2>
            <ul className="cards">
              {others.map((p) => {
                const st = status[p.id] ?? "alive";
                const word = words[p.id];
                const list = marks[p.id] ?? [];
                const markedByMe = list.includes(view.you);
                const needed = thresholdFor(p.id);
                const clickable = Boolean(me && st === "alive" && canAct);
                const selected = target?.id === p.id;
                return (
                  <li key={p.id} className="card" data-status={st} data-marked={markedByMe} data-selected={selected} data-away={!p.connected}>
                    {clickable ? (
                      <button
                        type="button"
                        className="card-btn"
                        aria-pressed={markedByMe}
                        onClick={() => setConfirmId(selected ? null : p.id)}
                      >
                        <CardBody
                          player={p}
                          word={word}
                          status={st}
                          reason={outReason[p.id]}
                          first={solved[0] === p.id}
                          markCount={countedMarks(p.id)}
                          needed={needed}
                          markedByMe={markedByMe}
                        />
                      </button>
                    ) : (
                      <div className="card-btn">
                        <CardBody
                          player={p}
                          word={word}
                          status={st}
                          reason={outReason[p.id]}
                          first={solved[0] === p.id}
                          markCount={countedMarks(p.id)}
                          needed={needed}
                          markedByMe={false}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {target && (
              <div className="confirm-bar" role="region" aria-label="指摘の確認">
                {marks[target.id]?.includes(view.you) ? (
                  <>
                    <p>
                      <b>{target.name}</b> への指摘を取り消しますか?
                    </p>
                    <div className="buttons">
                      <button type="button" className="btn" onClick={() => setConfirmId(null)}>
                        そのまま
                      </button>
                      <button
                        type="button"
                        className="btn btn-go"
                        disabled={!canAct}
                        onClick={() => {
                          send({ t: "mark", who: target.id });
                          setConfirmId(null);
                        }}
                      >
                        取り消す
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>
                      <b>{target.name}</b> が「<b>{words[target.id]}</b>」を言った?
                      <small>
                        {thresholdFor(target.id) > 1
                          ? `（2人そろうとアウト・現在 ${countedMarks(target.id)}/${thresholdFor(target.id)}）`
                          : "（押すとアウト確定）"}
                      </small>
                    </p>
                    <div className="buttons">
                      <button type="button" className="btn" onClick={() => setConfirmId(null)}>
                        やめる
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={!canAct}
                        onClick={() => {
                          send({ t: "mark", who: target.id });
                          setConfirmId(null);
                        }}
                      >
                        アウト!
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </section>

          {me && myStatus === "alive" && (
            <GuessBox disabled={!canAct} onGuess={(text) => send({ t: "guess", text })} />
          )}

          {me && myStatus === "alive" && <QuitBox disabled={!canAct} onQuit={() => send({ t: "quit" })} />}

          <HintBox />
        </>
      )}
    </div>
  );
}

function CardBody({
  player,
  word,
  status,
  reason,
  first,
  markCount,
  needed,
  markedByMe,
}: {
  player: PlayerView;
  word: string | null;
  status: PlayerStatus;
  reason?: OutReason;
  first: boolean;
  markCount: number;
  needed: number;
  markedByMe: boolean;
}) {
  return (
    <>
      <div className="card-who">
        <span>{player.avatar}</span>
        <b>{player.name}</b>
        {status === "guessed" && <em className="badge badge-win">{first ? "👑 1位正解" : "🎉 正解"}</em>}
        {status === "out" && <em className="badge badge-out">{reason ? OUT_LABELS[reason] : "アウト"}</em>}
        {status === "alive" && markCount > 0 && (
          <em className="badge badge-mark">
            {markedByMe ? "指摘中" : "指摘"} {markCount}/{needed}
          </em>
        )}
      </div>
      <p className="card-word">{word ?? "？？？"}</p>
    </>
  );
}

function GuessBox({ disabled, onGuess }: { disabled: boolean; onGuess: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="guess-box"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim() || disabled) return;
        onGuess(text);
        setText("");
      }}
    >
      <h2>自分のワードを当てる</h2>
      <p className="hint">チャンスは1回だけ! はずれるとアウト。漢字でもかなでもOK。</p>
      <div className="guess-row">
        <input
          value={text}
          maxLength={GUESS_LENGTH}
          autoComplete="off"
          enterKeyHint="done"
          aria-label="自分のワード"
          placeholder="自分のワードは…"
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-go" disabled={disabled || !text.trim()}>
          これだ!
        </button>
      </div>
    </form>
  );
}

/** Giving up takes two taps, with a way back, since it cannot be undone. */
function QuitBox({ disabled, onQuit }: { disabled: boolean; onQuit: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <div className="quit">
        <button type="button" className="btn btn-small" disabled={disabled} onClick={() => setAsking(true)}>
          降参する
        </button>
      </div>
    );
  }
  return (
    <div className="confirm-bar" role="region" aria-label="降参の確認">
      <p>
        本当に降参しますか?
        <small>自分のワードが見られるようになり、このゲームは0点です。</small>
      </p>
      <div className="buttons">
        <button type="button" className="btn" onClick={() => setAsking(false)}>
          やめる
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={disabled}
          onClick={() => {
            onQuit();
            setAsking(false);
          }}
        >
          降参する
        </button>
      </div>
    </div>
  );
}

function HintBox() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * HINTS.length));
  return (
    <button
      type="button"
      className="topic"
      onClick={() => setIndex((index + 1 + Math.floor(Math.random() * (HINTS.length - 1))) % HINTS.length)}
    >
      <small>質問にこまったら</small>
      <b>{HINTS[index]}</b>
      <small>タップで別の質問</small>
    </button>
  );
}

function Faces({ players, done }: { players: PlayerView[]; done: string[] }) {
  return (
    <ul className="faces">
      {players.map((p) => (
        <li key={p.id} data-done={done.includes(p.id)} data-away={!p.connected}>
          <span>{p.avatar}</span>
          <small>{p.name}</small>
        </li>
      ))}
    </ul>
  );
}

/** Everyone's words and outcomes, shown above the standings. */
export function NgwordRecap({ view, table: { truth } }: Pick<ScreenProps<"ngword">, "view" | "table">) {
  if (!truth) return null;
  const { words, status, outReason, guesses, solved } = truth;
  const seated = view.players.filter((p) => p.id in words);
  return (
    <section className="recap-ngword">
      <ul>
        {seated.map((p) => {
          const st = status[p.id];
          const reason = outReason[p.id];
          const outcome =
            st === "guessed"
              ? solved[0] === p.id
                ? "👑 1位正解"
                : "🎉 正解"
              : st === "alive"
                ? "✨ 生存"
                : reason === "wrong"
                  ? `❌ はずれ${guesses[p.id] ? `「${guesses[p.id]}」` : ""}`
                  : reason === "left"
                    ? "🚪 離席"
                    : reason === "quit"
                      ? "🏳️ 降参"
                      : "🤐 アウト";
          return (
            <li key={p.id} data-status={st}>
              <span className="recap-face">{p.avatar}</span>
              <span className="recap-who">
                <b>{p.name}</b>
                <small>{outcome}</small>
              </span>
              <strong className="recap-word">{words[p.id]}</strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

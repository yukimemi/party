import { useEffect, useState } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Countdown } from "../../ui/Countdown.tsx";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { GUESS_LENGTH, type WolfMove } from "./rules.ts";
import "./style.css";
import { TOPICS } from "./words.ts";

export function WolfScreen({ client, snapshot, view, table }: ScreenProps<"wolf">) {
  const { phase, word, done, vote, accused } = table;
  const send = (move: WolfMove) => client.send({ t: "move", move });
  const waited = view.waitingFor.includes(view.you) && !snapshot.busy;
  const seated = view.players.filter((p) => !p.waiting);
  const ready = (label: string, stage: "word" | "talk") => (
    <button type="button" className="btn btn-go btn-wide" disabled={!waited} onClick={() => send({ t: "done", phase: stage })}>
      {done.includes(view.you) ? "みんなを待っています…" : label}
    </button>
  );

  return (
    <div className="wolf" data-phase={phase}>
      {phase !== "talk" && view.deadline !== null && !snapshot.busy && (
        <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />
      )}
      {word === null && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}

      {phase === "word" && (
        <>
          <h2>あなたのお題</h2>
          {word !== null && <Secret word={word} />}
          <p className="hint">ほかの人に見せないで。1人だけ違うお題の人がいます。それは、あなたかもしれません。</p>
          <Faces players={seated} done={done} />
          {word !== null && ready("覚えた!", "word")}
        </>
      )}

      {phase === "talk" && (
        <>
          <h2>仲間はずれはだれ?</h2>
          {view.deadline !== null && !snapshot.busy ? <Countdown client={client} deadline={view.deadline} /> : <p className="countdown">話し合い</p>}
          <Topic />
          {word !== null && <Secret word={word} small />}
          <Faces players={seated} done={done} />
          {word !== null && ready("もう投票していい", "talk")}
          <p className="hint">全員が押すか、時間がくると投票に進みます。</p>
        </>
      )}

      {phase === "vote" && (
        <>
          <h2>仲間はずれだと思う人に投票</h2>
          <Ballot view={view} players={seated} vote={vote} waited={waited} onVote={(who) => send({ t: "vote", who })} />
          {word !== null && <Secret word={word} small />}
        </>
      )}

      {phase === "guess" &&
        (accused === view.you ? (
          <Guess disabled={!waited} onGuess={(text) => send({ t: "guess", text })} />
        ) : (
          <div className="wolf-hold">
            <p className="wolf-face">🐺</p>
            <h2>{nameOf(view, accused)} の最後のチャンス</h2>
            <p className="hint">みんなのお題を言い当てたら逆転。声に出さないで!</p>
          </div>
        ))}
    </div>
  );
}

const nameOf = (view: RoomView, id: string | null) => view.players.find((p) => p.id === id)?.name ?? "";

/** Shows itself for a moment when tapped, since everybody sits close by. */
function Secret({ word, small = false }: { word: string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), 3000);
    return () => clearTimeout(timer);
  }, [open]);
  return (
    <button type="button" className="secret" data-small={small} data-open={open} aria-live="polite" onClick={() => setOpen(!open)}>
      {open ? word : small ? "自分のお題を見る" : "タップして見る"}
    </button>
  );
}

function Topic() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * TOPICS.length));
  return (
    <button type="button" className="topic" onClick={() => setIndex((index + 1 + Math.floor(Math.random() * (TOPICS.length - 1))) % TOPICS.length)}>
      <small>話題にこまったら</small>
      <b>{TOPICS[index]}</b>
      <small>タップで別の話題</small>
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

function Ballot({
  view,
  players,
  vote,
  waited,
  onVote,
}: {
  view: RoomView;
  players: PlayerView[];
  vote: string | null;
  waited: boolean;
  onVote: (who: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = vote ?? picked;
  return (
    <>
      <ul className="ballot" role="radiogroup" aria-label="投票先">
        {players
          .filter((p) => p.id !== view.you)
          .map((p) => (
            <li key={p.id}>
              <button type="button" role="radio" aria-checked={chosen === p.id} disabled={!waited} onClick={() => setPicked(p.id)}>
                <span>{p.avatar}</span>
                <b>{p.name}</b>
              </button>
            </li>
          ))}
      </ul>
      <button type="button" className="btn btn-go btn-wide" disabled={!waited || picked === null} onClick={() => onVote(picked!)}>
        {vote !== null ? "みんなを待っています…" : picked ? `${nameOf(view, picked)} に投票` : "だれか選んで"}
      </button>
    </>
  );
}

function Guess({ disabled, onGuess }: { disabled: boolean; onGuess: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="wolf-hold"
      onSubmit={(e) => {
        e.preventDefault();
        onGuess(text);
      }}
    >
      <p className="wolf-face">🐺</p>
      <h2>あなたがオオカミでした</h2>
      <p className="hint">みんなのお題は何だった?言い当てたら逆転勝ち。漢字でもかなでもOK。</p>
      <input
        value={text}
        maxLength={GUESS_LENGTH}
        autoComplete="off"
        enterKeyHint="done"
        aria-label="みんなのお題"
        placeholder="みんなのお題は…"
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn-go btn-wide" disabled={disabled || !text.trim()}>
        これだ!
      </button>
    </form>
  );
}

/** The whole truth, above the standings. */
export function WolfRecap({ view, table: { truth } }: Pick<ScreenProps<"wolf">, "view" | "table">) {
  if (!truth) return null;
  const { people, odd, wolves, votes, guess } = truth;
  return (
    <section className="recap-wolf">
      <div>
        <p>
          <small>みんなのお題</small>
          <b>{people}</b>
        </p>
        <p data-odd="true">
          <small>オオカミのお題</small>
          <b>{odd}</b>
        </p>
      </div>
      <p>🐺 {wolves.map((id) => nameOf(view, id)).join("・")}{guess && `(答え「${guess}」)`}</p>
      <ul>
        {Object.entries(votes).map(([from, to]) => (
          <li key={from}>
            {nameOf(view, from)} → {nameOf(view, to) || "棄権"}
          </li>
        ))}
      </ul>
    </section>
  );
}

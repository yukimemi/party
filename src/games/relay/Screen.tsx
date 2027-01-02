import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RoomView } from "../../game/protocol.ts";
import type { ServerClock } from "../../net/clock.ts";
import type { RoomClient } from "../../net/roomClient.ts";
import type { Stroke } from "../../sketch/art.ts";
import { Art } from "../../sketch/Art.tsx";
import { Sketch } from "../../sketch/Sketch.tsx";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { type GuessEntry, type RelayMove, STROKE_REPLAY_MS, TEXT_LENGTH } from "./rules.ts";
import "./style.css";

/**
 * How long past the deadline an unfinished drawing waits to be handed in. A wrong
 * guess at the last moment puts the deadline off, and news of it takes a while to
 * arrive. Well within the grace the server gives.
 */
const LATE_NEWS_MS = 600;

type Props = ScreenProps<"relay">;
type Table = Props["table"];
type Send = (move: RelayMove) => void;

const playerOf = (view: RoomView, id: string | null) => view.players.find((p) => p.id === id);
const nameOf = (view: RoomView, id: string | null) => playerOf(view, id)?.name ?? "";

export function RelayScreen({ client, snapshot, view, table }: Props) {
  const send: Send = (move) => client.send({ t: "move", move });
  const { phase, picture, total, step, steps, guesser, drawer, word, strokes, lastFrom, budget, guesses, guessed, teamPoints } =
    table;
  const isGuesser = guesser === view.you;
  const isDrawing = phase === "draw" && drawer === view.you;
  const spectator = !isGuesser && word === null && phase !== "reveal";
  const online = snapshot.status === "online";

  const replay =
    view.turnAt !== null && lastFrom < strokes.length && (phase === "draw" || phase === "final")
      ? { at: view.turnAt, clock: client.clock, ms: STROKE_REPLAY_MS, from: lastFrom }
      : undefined;

  return (
    <div className="relay" data-phase={phase}>
      {view.deadline !== null && !snapshot.busy && <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />}

      <header className="relay-head">
        <span className="relay-pill">{`${picture + 1} / ${total}枚目`}</span>
        <span className="relay-progress">
          {phase === "draw" ? `手番 ${step + 1} / ${steps}` : phase === "final" ? "ラストチャンス!" : "答え合わせ"}
        </span>
        <span className="relay-score">{`チーム ${teamPoints}点`}</span>
      </header>

      <Roster view={view} table={table} />

      {phase === "reveal" ? (
        <Reveal view={view} table={table} clock={client.clock} busy={snapshot.busy} send={send} />
      ) : isDrawing ? (
        <DrawDesk
          // The prompt tells a new match from an abandoned one.
          key={`${word}:${picture}:${step}`}
          client={client}
          deadline={view.deadline}
          picture={picture}
          step={step}
          steps={steps}
          word={word ?? ""}
          base={strokes}
          budget={budget}
          latestMiss={guesses.at(-1)}
          busy={snapshot.busy || !online || view.paused !== null}
          online={online}
          paused={view.paused !== null}
          send={send}
        />
      ) : (
        <div className="relay-board">
          <h2 className="brief">
            {phase === "final" ? (
              isGuesser ? (
                "ラストチャンス! これ、なに?"
              ) : word ? (
                <>
                  お題「<b>{word}</b>」
                  <small>{`${nameOf(view, guesser)} が最後の答えを考えています…`}</small>
                </>
              ) : (
                <>
                  つぎのゲームから参加できます
                  <small>{`${nameOf(view, guesser)} が最後の答えを考えています…`}</small>
                </>
              )
            ) : isGuesser ? (
              <>
                これ、なに?
                <small>{`${nameOf(view, drawer)} が描き足しています…`}</small>
              </>
            ) : spectator ? (
              <>
                つぎのゲームから参加できます
                <small>{`${nameOf(view, drawer)} が描いています…（当てる人: ${nameOf(view, guesser)}）`}</small>
              </>
            ) : (
              <>
                お題「<b>{word}</b>」
                <small>
                  {`${nameOf(view, drawer)} が描いています…`}
                  {table.drawers[(step + 1) % table.drawers.length] === view.you && step + 1 < steps ? "（つぎはあなたの番!）" : ""}
                </small>
              </>
            )}
          </h2>

          <Art strokes={strokes} replay={replay} />

          {guesses.length > 0 && <GuessChips guesses={guesses} />}

          {isGuesser && (
            <GuessDesk
              key={`${picture}:${step}:${phase}`}
              client={client}
              deadline={phase === "final" ? view.deadline : null}
              picture={picture}
              step={step}
              final={phase === "final"}
              guessed={guessed}
              potential={steps - step + 1}
              busy={snapshot.busy || !online || view.paused !== null}
              online={online}
              paused={view.paused !== null}
              send={send}
            />
          )}
        </div>
      )}
    </div>
  );
}

function Roster({ view, table }: { view: RoomView; table: Table }) {
  const { guesser, drawers, drawer, phase } = table;
  const order = [...drawers, guesser];
  return (
    <ul className="relay-roster" aria-label="参加メンバー">
      {order.map((id) => {
        const p = playerOf(view, id);
        if (!p) return null;
        const active = phase === "draw" ? id === drawer : id === guesser;
        const isGuesser = id === guesser;
        return (
          <li
            key={id}
            data-me={id === view.you}
            data-active={active}
            data-guesser={isGuesser}
            data-away={!p.connected}
          >
            <span>{p.avatar}</span>
            <b>{p.name}</b>
            {isGuesser && <i aria-label="当てる人">🔍</i>}
          </li>
        );
      })}
    </ul>
  );
}

function DrawDesk({
  client,
  deadline,
  picture,
  step,
  steps,
  word,
  base,
  budget,
  latestMiss,
  busy,
  online,
  paused,
  send,
}: {
  client: RoomClient;
  deadline: number | null;
  picture: number;
  step: number;
  steps: number;
  word: string;
  base: readonly Stroke[];
  budget: number;
  latestMiss?: GuessEntry;
  busy: boolean;
  online: boolean;
  paused: boolean;
  send: Send;
}) {
  const art = useRef<Stroke[]>([]);
  const sent = useRef(false);
  const [done, setDone] = useState(false);

  // A pause or a dropped connection may have swallowed the hand-in: allow it again.
  const stalled = paused || !online;
  if (stalled && done) setDone(false);
  useEffect(() => {
    if (stalled) sent.current = false;
  }, [stalled]);

  const handIn = () => {
    if (sent.current || !online || paused) return;
    sent.current = true;
    setDone(true);
    send({ t: "art", picture, step, art: art.current });
  };

  // Time is up: hand in whatever strokes have been added so far. While events play
  // out, the deadline shown may be one the server has already pushed back.
  const expire = useEffectEvent(handIn);
  useEffect(() => {
    if (deadline === null || busy) return;
    const timer = setTimeout(() => expire(), Math.max(0, deadline + LATE_NEWS_MS - client.clock.now()));
    return () => clearTimeout(timer);
  }, [client, deadline, busy]);

  return (
    <>
      <h2 className="brief">
        <small>あなたの手番! 描き足そう</small>
        お題「<b>{word}</b>」
      </h2>
      {latestMiss && !latestMiss.hit && <p className="relay-hint-miss">{`直前の予想: 「${latestMiss.text}」×`}</p>}
      <Sketch base={base} ink={budget} onChange={(strokes) => (art.current = strokes)} />
      <button type="button" className="btn btn-go btn-wide" disabled={done || busy} onClick={handIn}>
        {step + 1 < steps ? "できた! つぎの人へ" : "できた! ラスト回答へ"}
      </button>
    </>
  );
}

function GuessDesk({
  client,
  deadline,
  picture,
  step,
  final,
  guessed,
  potential,
  busy,
  online,
  paused,
  send,
}: {
  client: RoomClient;
  deadline: number | null;
  picture: number;
  step: number;
  final: boolean;
  guessed: boolean;
  potential: number;
  busy: boolean;
  online: boolean;
  paused: boolean;
  send: Send;
}) {
  const [text, setText] = useState("");
  const sent = useRef(false);

  const stalled = paused || !online;
  useEffect(() => {
    if (stalled) sent.current = false;
  }, [stalled]);

  const submit = () => {
    if (sent.current || !online || paused || !text.trim()) return;
    sent.current = true;
    send({ t: "guess", picture, step, text });
  };

  const expire = useEffectEvent(submit);
  useEffect(() => {
    if (deadline === null) return;
    const timer = setTimeout(() => expire(), Math.max(0, deadline - client.clock.now()));
    return () => clearTimeout(timer);
  }, [client, deadline]);

  if (step === 0) {
    return <p className="relay-guessed">まだまっしろ。最初の線を待っています…</p>;
  }

  if (guessed && !final) {
    return <p className="relay-guessed">この手番は回答済み。つぎの線を待っています…</p>;
  }

  return (
    <form
      className="relay-guess"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="answer">
        <input
          value={text}
          maxLength={TEXT_LENGTH}
          autoComplete="off"
          enterKeyHint="done"
          aria-label="答え"
          placeholder={final ? "最後の答えを入れよう" : "わかったら答えよう"}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-go" disabled={busy || !text.trim()}>
          {final ? "これだ!" : "これ!"}
        </button>
      </div>
      <p className="hint">
        {final ? "漢字・ひらがな・カタカナどれでもOK（正解で +1点）" : `この手番であと1回答えられます（今当てると +${potential}点!）`}
      </p>
    </form>
  );
}

function GuessChips({ guesses }: { guesses: readonly GuessEntry[] }) {
  return (
    <ul className="relay-chips" aria-label="これまでの予想">
      {guesses.map((g, i) => (
        <li key={i} data-hit={g.hit}>
          {g.hit ? "⭕" : "×"} {g.text}
        </li>
      ))}
    </ul>
  );
}

function Reveal({
  view,
  table,
  clock,
  busy,
  send,
}: {
  view: RoomView;
  table: Table;
  clock: ServerClock;
  busy: boolean;
  send: Send;
}) {
  const { picture, total, guesser, drawers, word, strokes, guesses, earned } = table;
  const hit = earned > 0;
  const readyAt = view.turnAt === null ? null : view.turnAt + 1000;
  return (
    <div className="relay-reveal">
      <div className="relay-verdict" data-hit={hit}>
        <small>{hit ? `正解! チーム +${earned}点` : "ざんねん… +0点"}</small>
        <h2>{`お題「${word ?? ""}」`}</h2>
      </div>
      <Art strokes={strokes} />
      {guesses.length > 0 && <GuessChips guesses={guesses} />}
      <p className="relay-credits">
        <span>{`当てる人: ${nameOf(view, guesser)}`}</span>
        <span>{`描いた人: ${drawers.map((id) => nameOf(view, id)).join(" → ")}`}</span>
      </p>
      <div className="dock">
        {guesser === view.you ? (
          <NextButton
            key={picture}
            at={readyAt}
            clock={clock}
            busy={busy}
            label={picture + 1 < total ? "つぎのお題へ" : "結果を見る"}
            onNext={() => send({ t: "next", picture })}
          />
        ) : (
          <p className="prompt prompt-quiet">{`${nameOf(view, guesser)} が進むのを待っています…`}</p>
        )}
      </div>
    </div>
  );
}

function NextButton({
  at,
  clock,
  busy,
  label,
  onNext,
}: {
  at: number | null;
  clock: ServerClock;
  busy: boolean;
  label: string;
  onNext: () => void;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (at === null) return;
    const timer = setTimeout(() => setReady(true), Math.max(0, at - clock.now()));
    return () => clearTimeout(timer);
  }, [at, clock]);
  return (
    <button type="button" className="btn btn-go" disabled={(at !== null && !ready) || busy} onClick={onNext}>
      {label}
    </button>
  );
}

/** Gallery of all cooperative drawings above the standings on the result screen. */
export function RelayRecap({ view, table: { gallery, teamPoints } }: Pick<Props, "view" | "table">) {
  if (!gallery) return null;
  const cleared = gallery.filter((g) => g.hit).length;
  return (
    <section className="recap-relay">
      <div className="recap-relay-summary">
        <p>
          <small>クリア</small>
          <b>{`${cleared} / ${gallery.length}問`}</b>
        </p>
        <p>
          <small>チーム得点</small>
          <b>{`${teamPoints}点`}</b>
        </p>
      </div>
      <ol>
        {gallery.map((entry, i) => (
          <li key={i} data-hit={entry.hit}>
            <div className="recap-relay-head">
              <b>{`${i + 1}. ${entry.word}`}</b>
              <span>{entry.hit ? `⭕ +${entry.points}点` : "❌ 0点"}</span>
            </div>
            <Art strokes={entry.strokes} />
            <small>{`当てる人: ${nameOf(view, entry.guesser)}（予想: ${entry.guesses.map((g) => g.text).join(" / ") || "なし"}）`}</small>
          </li>
        ))}
      </ol>
    </section>
  );
}

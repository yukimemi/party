import { Fragment, useEffect, useState } from "react";
import { playTap } from "../../audio/effects.ts";
import { getAudio } from "../../audio/engine.ts";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Countdown } from "../../ui/Countdown.tsx";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { type Flip, HINT_LENGTH, type ItoMove } from "./rules.ts";
import "./style.css";
import type { ThemeView } from "./themes.ts";

export function ItoScreen({ client, snapshot, view, table }: ScreenProps<"ito">) {
  const { phase, theme, number, hints, line, ready, cards } = table;
  const send = (move: ItoMove) => client.send({ t: "move", move });
  const waited = view.waitingFor.includes(view.you) && !snapshot.busy;
  const seated = view.players.filter((p) => !p.waiting);
  const showingReveal = cards !== null;

  const place = (index: number) => {
    const audio = getAudio();
    if (audio) playTap(audio);
    send({ t: "place", index });
  };

  return (
    <div className="ito" data-phase={showingReveal ? "reveal" : phase}>
      {phase === "hint" && !showingReveal && view.deadline !== null && !snapshot.busy && (
        <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />
      )}
      {number === null && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}

      <ThemeCard theme={theme} />

      {showingReveal ? (
        <RevealBoard view={view} line={line} hints={hints} cards={cards} />
      ) : phase === "hint" ? (
        <>
          {number !== null && <SecretNumber key={`${view.round}-${number}`} value={number} />}
          {number !== null &&
            (hints[view.you] === undefined ? (
              <HintForm disabled={!waited} onSubmit={(text) => send({ t: "hint", text })} />
            ) : (
              <p className="submitted">
                あなたの言葉: <b>「{hints[view.you]}」</b>
                <small>みんなを待っています…</small>
              </p>
            ))}
          <HintList players={seated} hints={hints} you={view.you} />
        </>
      ) : (
        <>
          <div className="line-head">
            <h2>小さい順に並べよう</h2>
            {view.deadline !== null && !snapshot.busy ? (
              <Countdown client={client} deadline={view.deadline} />
            ) : (
              <p className="countdown countdown-free">相談タイム</p>
            )}
          </div>
          {number !== null && <SecretNumber key={`${view.round}-${number}`} value={number} small />}
          <Unplaced players={seated} line={line} hints={hints} you={view.you} />
          <LineBoard
            view={view}
            theme={theme}
            line={line}
            hints={hints}
            ready={ready}
            canPlace={number !== null && !snapshot.busy}
            onPlace={place}
          />
          {number !== null && (
            <div className="ready-box">
              <button
                type="button"
                className="btn btn-go btn-wide"
                disabled={!waited || !line.includes(view.you)}
                onClick={() => send({ t: "ready" })}
              >
                {!line.includes(view.you)
                  ? "まず自分のカードを置こう"
                  : ready.includes(view.you)
                    ? `みんなを待っています… (${ready.length}/${seated.length})`
                    : "この順番でOK!"}
              </button>
              <p className="hint">だれかがカードを動かすとOKがリセットされます</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const playerOf = (view: RoomView, id: string) => view.players.find((p) => p.id === id);

function ThemeCard({ theme }: { theme: ThemeView }) {
  return (
    <section className="theme-card">
      <small>お題</small>
      <h2>{theme.title}</h2>
      <div className="scale-bar">
        <span>
          <b>1</b> {theme.low}
        </span>
        <span>
          <b>100</b> {theme.high}
        </span>
      </div>
    </section>
  );
}

/** Shows your secret number briefly on tap so nearby players cannot peek. */
function SecretNumber({ value, small = false }: { value: number; small?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), 3500);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <button
      type="button"
      className="secret"
      data-small={small}
      data-open={open}
      aria-live="polite"
      onClick={() => setOpen(!open)}
    >
      {open ? (
        <>
          <strong>{value}</strong>
          {!small && (
            <span className="meter" aria-hidden="true">
              <i style={{ width: `${value}%` }} />
            </span>
          )}
        </>
      ) : small ? (
        "自分の数字を見る"
      ) : (
        "タップして数字を見る"
      )}
    </button>
  );
}

function HintForm({ disabled, onSubmit }: { disabled: boolean; onSubmit: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="hint-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSubmit(text);
      }}
    >
      <input
        value={text}
        maxLength={HINT_LENGTH}
        autoComplete="off"
        enterKeyHint="done"
        aria-label="数字をたとえる言葉"
        placeholder="数字を言葉でたとえると…"
        onChange={(e) => setText(e.target.value)}
      />
      <button type="submit" className="btn btn-go btn-wide" disabled={disabled || !text.trim()}>
        これでいく!
      </button>
      <p className="hint">数字そのものは言わずに、言葉だけでたとえよう</p>
    </form>
  );
}

function HintList({ players, hints, you }: { players: PlayerView[]; hints: Record<string, string>; you: string }) {
  return (
    <ul className="hint-list">
      {players.map((p) => {
        const word = hints[p.id];
        return (
          <li key={p.id} data-done={word !== undefined} data-me={p.id === you}>
            <span className="face">{p.avatar}</span>
            <span className="name">{p.name}</span>
            <span className="word">{word !== undefined ? `「${word}」` : "考え中…"}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Unplaced({
  players,
  line,
  hints,
  you,
}: {
  players: PlayerView[];
  line: string[];
  hints: Record<string, string>;
  you: string;
}) {
  const pending = players.filter((p) => !line.includes(p.id));
  if (!pending.length) return null;
  return (
    <div className="unplaced">
      <p className="label">まだ並んでいない人</p>
      <ul>
        {pending.map((p) => (
          <li key={p.id} data-me={p.id === you}>
            <span>{p.avatar}</span>
            <b>{p.name}</b>
            <small>「{hints[p.id] ?? ""}」</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LineBoard({
  view,
  theme,
  line,
  hints,
  ready,
  canPlace,
  onPlace,
}: {
  view: RoomView;
  theme: ThemeView;
  line: string[];
  hints: Record<string, string>;
  ready: string[];
  canPlace: boolean;
  onPlace: (index: number) => void;
}) {
  const myIndex = line.indexOf(view.you);
  const placed = myIndex >= 0;

  return (
    <div className="line-board">
      <p className="edge">▲ 1 ({theme.low})</p>
      <ol className="line">
        {line.length === 0 && canPlace && (
          <li className="slot">
            <button type="button" onClick={() => onPlace(0)}>
              ＋ ここにカードを置く
            </button>
          </li>
        )}
        {line.map((id, i) => {
          const p = playerOf(view, id);
          const isMe = id === view.you;
          const isReady = ready.includes(id);
          const showSlotBefore = canPlace && (!placed || (i !== myIndex && i !== myIndex + 1));
          const targetBefore = !placed ? i : i < myIndex ? i : i - 1;
          return (
            <Fragment key={id}>
              {showSlotBefore && (
                <li className="slot" data-jump={placed}>
                  <button type="button" onClick={() => onPlace(targetBefore)}>
                    {placed ? "ここへ移動" : "＋ ここに入れる"}
                  </button>
                </li>
              )}
              <li className="card-row" data-me={isMe} data-ready={isReady}>
                <span className="pos">{i + 1}</span>
                <span className="face">{p?.avatar ?? "👤"}</span>
                <div className="card-body">
                  <span className="name">
                    {p?.name ?? id}
                    {isReady && <i className="ok-mark">OK</i>}
                  </span>
                  <b className="clue">「{hints[id] ?? ""}」</b>
                </div>
                {isMe && canPlace && (
                  <div className="nudge">
                    <button
                      type="button"
                      aria-label="小さいほうへ移動"
                      disabled={i === 0}
                      onClick={() => onPlace(i - 1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="大きいほうへ移動"
                      disabled={i === line.length - 1}
                      onClick={() => onPlace(i + 1)}
                    >
                      ↓
                    </button>
                  </div>
                )}
              </li>
            </Fragment>
          );
        })}
        {line.length > 0 && canPlace && (!placed || myIndex !== line.length - 1) && (
          <li className="slot" data-jump={placed}>
            <button type="button" onClick={() => onPlace(placed ? line.length - 1 : line.length)}>
              {placed ? "ここへ移動" : "＋ ここに入れる"}
            </button>
          </li>
        )}
      </ol>
      <p className="edge">▼ 100 ({theme.high})</p>
    </div>
  );
}

function RevealBoard({
  view,
  line,
  hints,
  cards,
}: {
  view: RoomView;
  line: string[];
  hints: Record<string, string>;
  cards: Flip[];
}) {
  const okCount = cards.filter((c) => c.ok).length;
  return (
    <div className="reveal-board">
      <p className="reveal-tally">
        成功 <b>{okCount}</b> / {line.length}
      </p>
      <ol className="line">
        {line.map((id, i) => {
          const p = playerOf(view, id);
          const flipped = cards.find((c) => c.who === id);
          return (
            <li
              key={id}
              className="card-row"
              data-me={id === view.you}
              data-flipped={flipped !== undefined}
              data-ok={flipped?.ok}
            >
              <span className="pos">{i + 1}</span>
              <span className="face">{p?.avatar ?? "👤"}</span>
              <div className="card-body">
                <span className="name">{p?.name ?? id}</span>
                <b className="clue">「{hints[id] ?? ""}」</b>
              </div>
              <span className="num-badge" data-state={flipped ? (flipped.ok ? "ok" : "ng") : "hidden"}>
                {flipped ? flipped.number : "?"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Ordered cards and final score, above the standings on the result screen. */
export function ItoRecap({ view, table }: Pick<ScreenProps<"ito">, "view" | "table">) {
  const { theme, hints, cards, score } = table;
  if (!cards || !score) return null;
  const perfect = score.ok === score.total;
  return (
    <section className="recap-ito">
      <header>
        <small>お題: {theme.title}</small>
        <p data-perfect={perfect}>
          {perfect ? `パーフェクト! ${score.total}/${score.total} 成功` : `${score.ok} / ${score.total} 成功`}
        </p>
      </header>
      <ol>
        {cards.map((card, i) => {
          const p = playerOf(view, card.who);
          return (
            <li key={card.who} data-ok={card.ok}>
              <span className="recap-pos">{i + 1}</span>
              <span className="recap-face">{p?.avatar ?? "👤"}</span>
              <span className="recap-info">
                <b>{p?.name ?? card.who}</b>
                <small>「{hints[card.who] ?? ""}」</small>
              </span>
              <span className="recap-num">{card.number}</span>
              <span className="recap-mark">{card.ok ? "OK" : "✕"}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

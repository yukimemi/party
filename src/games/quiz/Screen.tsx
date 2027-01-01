import { useEffect, useEffectEvent, useState } from "react";
import { type Audio, contextTimeAt, getAudio } from "../../audio/engine.ts";
import { playTap } from "../../audio/effects.ts";
import { buzz, CRIMSON, middleOf } from "../../fx/director.ts";
import { particles } from "../../fx/particles.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { ServerClock } from "../../net/clock.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { ANSWER_MS, CALL_MS, LETTER_MS, type QuizMove, type Settled } from "./rules.ts";
import { playLetter, playPress, playSecond } from "./stage.ts";
import "./style.css";

type Props = ScreenProps<"quiz">;
type Table = Props["table"];
type Send = (move: QuizMove) => void;

const playerOf = (view: RoomView, id: string | null) => view.players.find((p) => p.id === id);

export function QuizScreen({ client, snapshot, view, table }: Props) {
  const { phase } = table;
  const send: Send = (move) => client.send({ t: "move", move });
  const online = snapshot.status === "online";
  const startAt = (view.turnAt ?? 0) + table.leadMs;
  // A press or a pick is forgotten when the table moves on, and when it may have been lost on the way.
  const key = `${view.turn}:${online}`;
  return (
    <div className="quiz" data-phase={phase}>
      <Scores view={view} table={table} />
      {phase === "intro" ? (
        <p className="quiz-intro">⚡</p>
      ) : phase === "ask" ? (
        <Ask key={key} clock={client.clock} view={view} table={table} startAt={startAt} online={online} send={send} />
      ) : phase === "answer" ? (
        <Answer key={`${key}:${view.paused !== null}`} clock={client.clock} view={view} table={table} startAt={startAt} send={send} />
      ) : (
        table.settled && <Solution view={view} table={table} settled={table.settled} />
      )}
    </div>
  );
}

function Scores({ view, table: { scores, out, buzzer } }: { view: RoomView; table: Table }) {
  const best = Math.max(1, ...Object.values(scores));
  return (
    <ul className="quiz-scores" data-many={Object.keys(scores).length > 5}>
      {view.players
        .filter((p) => p.id in scores)
        .map((p) => (
          <li
            key={p.id}
            data-me={p.id === view.you}
            data-out={out.includes(p.id)}
            data-buzzer={p.id === buzzer}
            data-away={!p.connected}
          >
            <span>
              {p.avatar}
              {out.includes(p.id) ? <i>❌</i> : scores[p.id] === best && <i>👑</i>}
            </span>
            <b key={scores[p.id]}>{scores[p.id]}</b>
            <small>{p.name}</small>
          </li>
        ))}
    </ul>
  );
}

function Card({ table, letters }: { table: Table; letters: number }) {
  const text = [...table.text];
  return (
    <section className="quiz-card">
      <p>
        <b>{`第${table.number}問`}</b>
        <small>{`/ ${table.count}`}</small>
        <span>{table.genre}</span>
      </p>
      {/* The rest holds its place, so that no line ever moves. */}
      <h2 data-long={text.length > 34}>
        {text.slice(0, letters).join("")}
        <span aria-hidden="true">{text.slice(letters).join("")}</span>
      </h2>
    </section>
  );
}

/** True from server time `at` on, which a pause may put off. */
function useAfter(clock: ServerClock, at: number): boolean {
  const [reached, setReached] = useState(() => (clock.now() >= at ? at : null));
  useEffect(() => {
    const timer = setTimeout(() => setReached(at), Math.max(0, at - clock.now()));
    return () => clearTimeout(timer);
  }, [clock, at]);
  return reached === at;
}

/**
 * Counts steps of `stepMs` since server time `at`, up to `steps`, for as long
 * as `live`. Each one gets its sound placed a step ahead, so that every phone
 * plays it at the same instant.
 */
function useSteps(
  clock: ServerClock,
  at: number,
  stepMs: number,
  steps: number,
  live: boolean,
  play: (audio: Audio, at: number, step: number) => void,
): number {
  const [step, setStep] = useState(() => (live ? stepAt(clock, at, stepMs, steps) : 0));
  const sound = useEffectEvent(play);
  useEffect(() => {
    if (!live) return;
    let timer = 0;
    let sounded = stepAt(clock, at, stepMs, steps);
    const run = () => {
      const now = stepAt(clock, at, stepMs, steps);
      setStep(now);
      const audio = getAudio();
      if (sounded <= now && now < steps) {
        sounded = now + 1;
        if (audio) sound(audio, contextTimeAt(audio, clock.toLocal(at + sounded * stepMs)), sounded);
      }
      if (now < steps) timer = window.setTimeout(run, Math.max(4, at + (now + 1) * stepMs - clock.now()));
    };
    timer = window.setTimeout(run, Math.max(0, at - clock.now()));
    return () => clearTimeout(timer);
  }, [clock, at, stepMs, steps, live]);
  return step;
}

const stepAt = (clock: ServerClock, at: number, stepMs: number, steps: number) =>
  Math.max(0, Math.min(steps, Math.floor((clock.now() - at) / stepMs)));

function Ask({
  clock,
  view,
  table,
  startAt,
  online,
  send,
}: {
  clock: ServerClock;
  view: RoomView;
  table: Table;
  startAt: number;
  online: boolean;
  send: Send;
}) {
  const { text, from, stop, out, scores } = table;
  /** Where in the question this phone's own press stopped it. */
  const [pressed, setPressed] = useState<number | null>(null);
  // The room turns down whatever arrives while it is on hold.
  if (view.paused && pressed !== null) setPressed(null);
  const length = [...text].length;
  const zeroAt = startAt - from;
  const callAt = zeroAt + length * LETTER_MS;
  const held = stop ?? pressed;
  const started = useAfter(clock, startAt);
  const live = started && held === null && view.paused === null;
  const over = useAfter(clock, callAt + CALL_MS);
  const shown = useSteps(clock, zeroAt, LETTER_MS, length, live, playLetter);
  const seconds = useSteps(clock, callAt, 1000, CALL_MS / 1000, live, (audio, at, step) =>
    playSecond(audio, at, CALL_MS / 1000 - step),
  );
  const seated = view.you in scores;
  const mayPress = seated && !out.includes(view.you);
  const ready = mayPress && started && !over && pressed === null && online;
  const letters = held === null ? Math.max(shown, Math.floor(from / LETTER_MS)) : Math.floor(held / LETTER_MS);
  const calling = started && letters >= length && held === null;

  const press = (age: number) => {
    if (!ready) return;
    const at = clock.now() - age;
    if (at < startAt) return;
    send({ t: "buzz", at });
    setPressed(at - zeroAt);
    buzz([45]);
    const audio = getAudio();
    if (audio) playPress(audio);
    const middle = middleOf(document.querySelector(".quiz-pad"));
    if (middle) particles.ring(middle.x, middle.y, 260, CRIMSON[1], 14, 0.45);
  };

  return (
    <>
      <Card table={table} letters={Math.min(length, letters)} />
      <p className="quiz-status" data-urgent={calling} role="status">
        {pressed !== null
          ? "押した! 判定中…"
          : stop !== null
            ? "だれかが押した!"
            : calling
              ? `あと ${Math.max(1, CALL_MS / 1000 - seconds)} 秒!`
              : !seated
                ? "つぎのゲームから参加できます"
                : !mayPress
                  ? "おてつき! この問題はお休み"
                  : started
                    ? "わかったら押す!"
                    : "ボタンに指をのせて…"}
      </p>
      <div className="quiz-pad">
        {seated ? (
          <button
            type="button"
            className="buzzer"
            data-out={!mayPress}
            data-pressed={pressed !== null}
            aria-disabled={!ready}
            aria-label="早押しボタン"
            // The press counts from the touch, not from when the page got round to it.
            onPointerDown={(e) => press(Math.min(100, Math.max(0, performance.now() - e.timeStamp)))}
            onClick={(e) => e.detail === 0 && press(0)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span>{mayPress ? "押す!" : "お休み"}</span>
          </button>
        ) : (
          <p className="quiz-big">👀</p>
        )}
      </div>
    </>
  );
}

function Answer({
  clock,
  view,
  table,
  startAt,
  send,
}: {
  clock: ServerClock;
  view: RoomView;
  table: Table;
  startAt: number;
  send: Send;
}) {
  const { stop, choices, buzzer } = table;
  const [picked, setPicked] = useState<number | null>(null);
  const started = useAfter(clock, startAt);
  const who = playerOf(view, buzzer);
  return (
    <>
      {started && !view.paused && <Fuse ms={startAt + ANSWER_MS - clock.now()} urgentMs={2500} />}
      <Card table={table} letters={Math.min([...table.text].length, Math.floor((stop ?? 0) / LETTER_MS))} />
      <p className="quiz-status" data-urgent={choices !== null} role="status">
        {choices ? "答えはどれ?" : `${who?.name ?? ""} が答えています…`}
      </p>
      <div className="quiz-pad">
        {choices ? (
          <ul className="quiz-choices">
            {choices.map((choice, i) => (
              <li key={choice}>
                {/* Shut for a moment: the thumb that hit the buzzer is still there. */}
                <button
                  type="button"
                  disabled={!started || picked !== null}
                  data-picked={picked === i}
                  onClick={() => {
                    const audio = getAudio();
                    if (audio) playTap(audio);
                    setPicked(i);
                    send({ t: "answer", pick: i });
                  }}
                >
                  {choice}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="quiz-big" data-thinking="true">
            {who?.avatar}
          </p>
        )}
      </div>
    </>
  );
}

function Solution({ view, table, settled }: { view: RoomView; table: Table; settled: Settled }) {
  const { winner, heard, choices, answer, picks, note, text } = settled;
  const total = [...text].length;
  return (
    <>
      <Card table={table} letters={total} />
      <p className="quiz-status" role="status">
        {winner === null
          ? "だれも正解できず…"
          : heard < total
            ? `${playerOf(view, winner)?.name ?? ""} が ${heard} 文字で正解!`
            : `${playerOf(view, winner)?.name ?? ""} が正解!`}
      </p>
      <div className="quiz-pad quiz-solution">
        <ul className="quiz-choices">
          {choices.map((choice, i) => (
            <li key={choice} data-right={i === answer}>
              <p>
                {choice}
                <small>
                  {Object.entries(picks)
                    .filter(([, pick]) => pick === i)
                    .map(([id]) => playerOf(view, id)?.avatar)}
                </small>
              </p>
            </li>
          ))}
        </ul>
        <p className="quiz-note">
          <b>まめちしき</b>
          {note}
        </p>
      </div>
    </>
  );
}

/** Who was quickest and who was rashest, and every answer to read again. */
export function QuizRecap({ view, table: { review } }: Pick<Props, "view" | "table">) {
  if (!review) return null;
  const quickest = review
    .filter((q) => q.winner !== null)
    .reduce<Settled | null>((best, q) => (best && best.heard <= q.heard ? best : q), null);
  const slips = new Map<string, number>();
  for (const { picks, winner } of review)
    for (const id of Object.keys(picks)) if (id !== winner) slips.set(id, (slips.get(id) ?? 0) + 1);
  const most = Math.max(0, ...slips.values());
  const rash = [...slips].filter(([, n]) => n === most).map(([id]) => playerOf(view, id)?.name);
  return (
    <section className="recap-quiz">
      <ul>
        {quickest && (
          <li>
            <small>⚡ いちばんの早押し</small>
            <b>{playerOf(view, quickest.winner)?.name}</b>
            <small>{`${quickest.heard}文字で「${quickest.choices[quickest.answer]}」`}</small>
          </li>
        )}
        {most > 0 && (
          <li>
            <small>💥 おてつき王</small>
            <b>{rash.join("・")}</b>
            <small>{`${most}回`}</small>
          </li>
        )}
      </ul>
      <details>
        <summary>問題と答えをふりかえる</summary>
        <ol>
          {review.map(({ text, choices, answer, note, winner }, i) => (
            <li key={i}>
              <p>{text}</p>
              <b>{choices[answer]}</b>
              {winner !== null && <span>{playerOf(view, winner)?.avatar}</span>}
              <small>{note}</small>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

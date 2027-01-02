import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type Audio, contextTimeAt, getAudio } from "../../audio/engine.ts";
import { buzz } from "../../fx/director.ts";
import type { RoomView } from "../../game/protocol.ts";
import type { ServerClock } from "../../net/clock.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import {
  BEATS,
  beatsOf,
  COUNT_IN,
  countMash,
  GRACE_MS,
  JUST_HIDE_MS,
  type Kind,
  MAX_TAPS,
  type Round,
  type Settled,
  type TapMove,
  windowOf,
} from "./rules.ts";
import { KIND_NAMES, playBeat, playCount, playPress } from "./stage.ts";
import "./style.css";

type Props = ScreenProps<"tap">;
type Table = Props["table"];

const playerOf = (view: RoomView, id: string | null) => view.players.find((p) => p.id === id);

const seconds = (ms: number, digits: number) => (ms / 1000).toFixed(digits);

function describe({ kind, targetMs }: Round): string {
  switch (kind) {
    case "mash":
      return "5秒間、とにかく連打!";
    case "just":
      return `${seconds(targetMs, 1)}秒ぴったりで押す。とちゅうで時計が消える`;
    case "rhythm":
      return `${COUNT_IN}拍きいたら、音が消えても同じテンポで${BEATS}回押す`;
  }
}

function formatValue(kind: Kind, value: number | null): string {
  if (value === null) return "押さなかった";
  switch (kind) {
    case "mash":
      return `${value}回`;
    case "just":
      return value === 0 ? "ぴったり!" : `${value > 0 ? "+" : "−"}${seconds(Math.abs(value), 2)}秒`;
    case "rhythm":
      return `平均${seconds(value, 3)}秒ずれ`;
  }
}

export function TapScreen({ client, snapshot, view, table }: Props) {
  const { phase } = table;
  return (
    <div className="tap" data-phase={phase}>
      <Scores view={view} table={table} />
      {phase === "intro" ? (
        <p className="tap-intro">⏱️</p>
      ) : phase === "play" ? (
        // Kept across a pause and a lost connection: what was pressed still counts.
        <Play
          key={`${table.match}:${view.turn}`}
          clock={client.clock}
          view={view}
          table={table}
          online={snapshot.status === "online"}
          refused={
            snapshot.notice?.reason === "paused" || snapshot.notice?.reason === "missedHold"
              ? snapshot.notice.key
              : null
          }
          send={(move: TapMove) => client.send({ t: "move", move })}
        />
      ) : (
        table.settled && <Outcome view={view} settled={table.settled} />
      )}
    </div>
  );
}

function Scores({ view, table: { scores } }: { view: RoomView; table: Table }) {
  const best = Math.max(1, ...Object.values(scores));
  return (
    <ul className="tap-scores" data-many={Object.keys(scores).length > 5}>
      {view.players
        .filter((p) => p.id in scores)
        .map((p) => (
          <li key={p.id} data-me={p.id === view.you} data-away={!p.connected}>
            <span>
              {p.avatar}
              {scores[p.id] === best && <i>👑</i>}
            </span>
            <b key={scores[p.id]}>{scores[p.id]}</b>
            <small>{p.name}</small>
          </li>
        ))}
    </ul>
  );
}

/** Server time, once a frame, standing still while the table is on hold. */
function useNow(clock: ServerClock, live: boolean): number {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    if (!live) return;
    let frame = 0;
    const run = () => {
      setNow(clock.now());
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [clock, live]);
  return now;
}

function Play({
  clock,
  view,
  table,
  online,
  refused,
  send,
}: {
  clock: ServerClock;
  view: RoomView;
  table: Table;
  online: boolean;
  /** The latest move this phone had turned down for a hold, current or missed. */
  refused: number | null;
  send: (move: TapMove) => void;
}) {
  const round = table.round!;
  const { kind, beatMs, targetMs } = round;
  const startAt = (view.turnAt ?? 0) + table.leadMs;
  const windowMs = windowOf(round);
  const seated = view.you in table.scores;
  const paused = view.paused !== null;
  /** Server time of each press, in the order pressed. */
  const [stamps, setStamps] = useState<number[]>([]);
  /** Milliseconds from the start of the round, with the time on hold left out. */
  const taps = sinceStart(stamps, startAt, view.holds);
  /** A "just" round takes one press. */
  const pressedOut = kind === "just" && taps.length > 0;
  /**
   * The end of the round this phone saw go by. A pause it had not heard of
   * in time puts the end off, and so gives back the time that was left.
   */
  const [passedEnd, setPassedEnd] = useState<number | null>(null);
  const endAt = startAt + windowMs;
  /** Nothing more to press: the round is over for this phone. */
  const final = pressedOut || passedEnd === endAt;
  const now = useNow(clock, !paused);
  const elapsed = now - startAt;
  const started = elapsed >= 0;
  const live = seated && started && !final && !paused && !table.done;

  // The end of the round, which a pause puts off. The synced clock may have
  // moved while the timer ran, so it is asked again when the timer fires.
  useEffect(() => {
    if (paused || final) return;
    let timer = 0;
    const check = () => {
      const left = endAt - clock.now();
      if (left <= 0) setPassedEnd(endAt);
      else timer = window.setTimeout(check, left);
    };
    timer = window.setTimeout(check, Math.max(0, endAt - clock.now()));
    return () => clearTimeout(timer);
  }, [clock, endAt, paused, final]);

  // Handed in once; again only if the connection may have lost it, or the
  // room turned it down while on hold, and only while the server still waits for it.
  const sentRef = useRef(false);
  const refusedRef = useRef(refused);
  const handIn = useEffectEvent(() => {
    if (sentRef.current || clock.now() >= startAt + windowMs + GRACE_MS) return;
    sentRef.current = true;
    send({ t: "taps", match: table.match, round: table.number, ms: taps, holds: view.holds.length });
  });
  useEffect(() => {
    if (!online || refused !== refusedRef.current) {
      refusedRef.current = refused;
      sentRef.current = false;
    }
    if (online && final && seated && !paused && !table.done) handIn();
  }, [final, seated, online, paused, table.done, refused]);

  // The 3, 2, 1 before the start, then the start itself or a rhythm round's
  // count-in. Placed from the start as it stands, which a pause puts off, and
  // a little ahead, so that every phone sounds together.
  useEffect(() => {
    if (paused) return;
    const cues: [at: number, play: (audio: Audio, at: number) => void][] = [3, 2, 1].map((n) => [
      startAt - n * 1000,
      (audio, at) => playCount(audio, at, false),
    ]);
    if (kind === "rhythm")
      for (let i = 0; i < COUNT_IN; i++) cues.push([startAt + i * beatMs, (audio, at) => playBeat(audio, at, i === 0)]);
    else cues.push([startAt, (audio, at) => playCount(audio, at, true)]);
    const timers = cues.map(([at, play]) => {
      if (at <= clock.now()) return 0;
      return window.setTimeout(() => {
        const audio = getAudio();
        if (audio) play(audio, contextTimeAt(audio, clock.toLocal(at)));
      }, Math.max(0, at - clock.now() - 200));
    });
    return () => timers.forEach(clearTimeout);
  }, [clock, kind, startAt, beatMs, paused]);

  const press = (age: number) => {
    if (!live) return;
    const stamp = clock.now() - age;
    const at = stamp - startAt;
    if (at < 0 || at > windowMs) return;
    setStamps((before) =>
      before.length >= MAX_TAPS ? before : [...before, Math.max(before.at(-1) ?? stamp, stamp)],
    );
    buzz([15]);
    const audio = getAudio();
    if (audio) playPress(audio);
  };

  const countdown = Math.ceil(-elapsed / 1000);
  const status = !seated
    ? "つぎのゲームから参加できます"
    : table.done || final
      ? "おしまい! 結果を待っています…"
      : !started
        ? countdown <= 3
          ? `${countdown}…`
          : "ボタンに指をのせて…"
        : kind === "mash"
          ? "連打! 連打!"
          : kind === "just"
            ? `${seconds(targetMs, 1)}秒で押す!`
            : elapsed < COUNT_IN * beatMs
              ? "よく聞いて…"
              : `音が消えても、同じテンポで${BEATS}回!`;

  return (
    <>
      {kind === "mash" && started && !final && !paused && (
        <Fuse key={startAt} ms={startAt + windowMs - clock.now()} urgentMs={1500} />
      )}
      <section className="tap-card">
        <p>
          <b>{`第${table.number}回`}</b>
          <small>{`/ ${table.count}`}</small>
          <span>{KIND_NAMES[kind]}</span>
        </p>
        <h2>{describe(round)}</h2>
        <Gauge round={round} taps={taps} elapsed={elapsed} final={final} />
      </section>
      <p className="tap-status" data-urgent={live} role="status">
        {status}
      </p>
      <div className="tap-pad">
        {seated ? (
          <button
            type="button"
            className="tap-button"
            data-kind={kind}
            aria-disabled={!live}
            aria-label="押す"
            // The press counts from the touch, not from when the page got round to it.
            onPointerDown={(e) => press(Math.min(100, Math.max(0, performance.now() - e.timeStamp)))}
            onClick={(e) => e.detail === 0 && press(0)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span key={taps.length}>{kind === "mash" ? "連打!" : kind === "just" ? "押す!" : "トン!"}</span>
          </button>
        ) : (
          <p className="tap-big">👀</p>
        )}
      </div>
    </>
  );
}

/**
 * Presses as the round counts them. A press made while the room was on hold,
 * which a phone that was offline or slow to hear of the hold can make, never
 * happened, nor did one that a hold before the start turns into a press
 * before it; one made after a hold is as far in as the time that ran.
 */
function sinceStart(stamps: number[], startAt: number, holds: RoomView["holds"]): number[] {
  const taps: number[] = [];
  for (const stamp of stamps) {
    if (holds.some(({ at, ms }) => stamp >= at && stamp < at + ms)) continue;
    const later = holds.reduce((sum, { at, ms }) => (at > stamp ? sum + ms : sum), 0);
    const since = Math.round(stamp - startAt + later);
    if (since >= 0) taps.push(since);
  }
  return taps;
}

/** What the round looks like so far. */
function Gauge({ round, taps, elapsed, final }: { round: Round; taps: number[]; elapsed: number; final: boolean }) {
  const { kind, beatMs } = round;
  if (kind === "mash") return <p className="tap-gauge">{`${countMash(taps)}回`}</p>;
  if (kind === "just") {
    const shown = elapsed < 0 ? "0.0" : elapsed < JUST_HIDE_MS && !final ? seconds(elapsed, 1) : "?.?";
    return <p className="tap-gauge">{`${shown}秒`}</p>;
  }
  const beat = Math.floor(elapsed / beatMs);
  const first = beatsOf(round)[0] - beatMs / 2;
  const pressed = taps.filter((t) => t >= first).length;
  return (
    <ol className="tap-beats">
      {Array.from({ length: COUNT_IN + BEATS }, (_, i) => (
        <li
          key={i}
          data-count={i < COUNT_IN}
          data-now={i < COUNT_IN && beat === i}
          data-pressed={i >= COUNT_IN && i - COUNT_IN < pressed}
        />
      ))}
    </ol>
  );
}

function Outcome({ view, settled }: { view: RoomView; settled: Settled }) {
  const { kind, values, places, gained, targetMs } = settled;
  const order = Object.keys(places).sort((a, b) => places[a] - places[b]);
  return (
    <>
      <section className="tap-card">
        <p>
          <b>結果</b>
          <span>{KIND_NAMES[kind]}</span>
        </p>
        <h2>{kind === "just" ? `ねらいは ${seconds(targetMs, 1)}秒` : describe(settled)}</h2>
      </section>
      <ol className="tap-outcome">
        {order.map((id) => {
          const player = playerOf(view, id);
          return (
            <li key={id} data-me={id === view.you} data-top={values[id] !== null && places[id] === 1}>
              <b>{values[id] === null ? "−" : `${places[id]}位`}</b>
              <span>
                {player?.avatar} {player?.name}
              </span>
              <small>{formatValue(kind, values[id])}</small>
              <i>{`+${gained[id]}`}</i>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The best single round of each kind, over the whole game. */
function highlights(review: Settled[]) {
  const best = (title: string, kind: Kind, goodness: (value: number) => number) => {
    let top: { id: string; value: number } | null = null;
    for (const round of review)
      if (round.kind === kind)
        for (const [id, value] of Object.entries(round.values))
          if (value !== null && (!top || goodness(value) > goodness(top.value))) top = { id, value };
    return top ? [{ title, kind, ...top }] : [];
  };
  return [
    ...best("🔥 最多連打", "mash", (v) => v),
    ...best("🎯 神タイミング", "just", (v) => -Math.abs(v)),
    ...best("🎵 リズム王", "rhythm", (v) => -v),
  ];
}

/** Who won each round, and with what. */
export function TapRecap({ view, table: { review } }: Pick<Props, "view" | "table">) {
  if (!review) return null;
  const shown = highlights(review);
  return (
    <section className="recap-tap">
      {shown.length > 0 && (
        <ul>
          {shown.map(({ title, kind, id, value }) => (
            <li key={title}>
              <small>{title}</small>
              <b>{playerOf(view, id)?.name}</b>
              <small>{formatValue(kind, value)}</small>
            </li>
          ))}
        </ul>
      )}
      <ol>
        {review.map(({ kind, values, places }, i) => {
          const winners = Object.keys(places).filter((id) => values[id] !== null && places[id] === 1);
          return (
            <li key={i}>
              <small>{`第${i + 1}回 ${KIND_NAMES[kind]}`}</small>
              <b>{winners.length ? winners.map((id) => playerOf(view, id)?.name).join("・") : "だれも押さず"}</b>
              {winners.length > 0 && <small>{formatValue(kind, values[winners[0]])}</small>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

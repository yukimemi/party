import { type CSSProperties, type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { type Audio, contextTimeAt, getAudio } from "../../audio/engine.ts";
import { buzz } from "../../fx/director.ts";
import type { PlayerView } from "../../game/protocol.ts";
import type { ServerClock } from "../../net/clock.ts";
import { Countdown } from "../../ui/Countdown.tsx";
import type { ScreenProps } from "../screens.ts";
import { readDare } from "./dares.ts";
import { boldest, type Dare, type DareMove, pointsOf, SKIP_AFTER_MS } from "./rules.ts";
import { cheer, CHEERS, playHop, playLanding, playOpening, showLanding } from "./stage.ts";
import "./style.css";
import { hopsTo, SPIN_MS } from "./wheel.ts";

type Props = ScreenProps<"dare">;

export function DareScreen(props: Props) {
  const { view, table } = props;
  // An abandoned match gives its number back, so the dare tells a new one apart.
  return table.dare && <Round key={`${view.round}:${table.round}:${table.dare.who}:${table.dare.text}`} {...props} dare={table.dare} />;
}

/** A phone that slept through a moment does not act it out afterwards. */
const STALE_MS = 300;
/** How far ahead a sound is placed. A pause cannot take it back, so no further than it has to be. */
const AHEAD_MS = 200;

/**
 * How many of `marks`, in ms since server time `at`, have gone by. Each one gets
 * its sound placed ahead, so that every phone plays it at the same instant.
 * Stands still while not `live`; whoever pauses the room moves `at` along.
 */
function useMarks(
  clock: ServerClock,
  at: number,
  marks: readonly number[],
  live: boolean,
  play: (audio: Audio, at: number, mark: number) => void,
  reach: (mark: number) => void,
): number {
  const [passed, setPassed] = useState(() => (live ? passedAt(clock, at, marks) : 0));
  const sound = useEffectEvent(play);
  const reached = useEffectEvent(reach);
  useEffect(() => {
    if (!live) return;
    let seen = passedAt(clock, at, marks);
    let sounded = seen;
    let timer = 0;
    const run = () => {
      const now = passedAt(clock, at, marks);
      setPassed(now);
      if (now > seen && clock.now() - at - marks[now - 1] < STALE_MS) reached(now);
      seen = now;
      if (now === marks.length) return;
      const left = at + marks[now] - clock.now();
      if (sounded <= now && left > AHEAD_MS) {
        timer = window.setTimeout(run, left - AHEAD_MS);
        return;
      }
      if (sounded <= now) {
        sounded = now + 1;
        const audio = getAudio();
        if (audio) sound(audio, contextTimeAt(audio, clock.toLocal(at + marks[now])), sounded);
      }
      timer = window.setTimeout(run, Math.max(4, left));
    };
    timer = window.setTimeout(run, 0);
    return () => clearTimeout(timer);
  }, [clock, at, marks, live]);
  return passed;
}

function passedAt(clock: ServerClock, at: number, marks: readonly number[]): number {
  const age = clock.now() - at;
  const next = marks.findIndex((mark) => mark > age);
  return next < 0 ? marks.length : next;
}

/** One spin and its dare. Everything it shows follows from the clock and the table. */
function Round({ client, snapshot, view, table, dare }: Props & { dare: Dare }) {
  const { ids, round, rounds, log } = table;
  const { you, deadline } = view;
  const [hops] = useState(() => hopsTo(ids.indexOf(dare.who), ids.length));
  const [marks] = useState(() => [...hops, SPIN_MS, SPIN_MS + SKIP_AFTER_MS]);
  const hub = useRef<HTMLDivElement>(null);
  const last = hops.length;
  const chosen = dare.who === you;

  const passed = useMarks(
    client.clock,
    view.turnAt ?? 0,
    marks,
    view.paused === null,
    (audio, at, mark) => {
      if (mark < last) playHop(audio, at, mark / last);
      else if (mark === last) playLanding(audio, at);
      else if (mark === last + 1) playOpening(audio, at);
    },
    (mark) => {
      if (mark === last) showLanding(hub.current, chosen);
      else if (mark === last + 1 && chosen) buzz([35]);
    },
  );

  const seated = ids.flatMap((id) => view.players.find((p) => p.id === id) ?? []);
  const nameOf = (id: string) => seated.find((p) => p.id === id)?.name ?? "";
  const inGame = ids.includes(you);
  const ready = !snapshot.busy && snapshot.status === "online";
  const send = (t: DareMove["t"]) => client.send({ t: "move", move: { t, round } satisfies DareMove });
  const open = passed > last;

  return (
    <div className="dare">
      <div className="dare-head">
        <p className="dare-round">
          <b>{round}</b> / {rounds}回目
        </p>
        {open && deadline !== null && !snapshot.busy && <Countdown client={client} deadline={deadline} />}
      </div>
      {!inGame && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}

      {!open ? (
        <Wheel seated={seated} lit={passed ? passed % ids.length : null} landed={passed === last} you={you} hub={hub} />
      ) : (
        <>
          <section className="dare-card" data-mine={chosen} aria-live="polite">
            <p className="dare-who">
              <span>{seated.find((p) => p.id === dare.who)?.avatar}</span>
              {chosen ? (
                <b>あなたのお題</b>
              ) : (
                <>
                  <b>{nameOf(dare.who)}</b>
                  <small>さんのお題</small>
                </>
              )}
            </p>
            <h2>
              <DareText text={dare.text} partner={dare.partner ? nameOf(dare.partner) : ""} />
            </h2>
          </section>

          {chosen ? (
            <div className="dare-answer">
              <button type="button" className="btn btn-go btn-wide" disabled={!ready} onClick={() => send("done")}>
                やった!
              </button>
              <button type="button" className="btn btn-wide" disabled={!ready} onClick={() => send("pass")}>
                パス
              </button>
              <p className="hint">パスしても大丈夫。気軽にどうぞ!</p>
            </div>
          ) : (
            <div className="dare-cheer">
              <p className="prompt">
                {dare.partner === you ? "あなたも出番! いっしょに楽しもう" : "みんなで応援しよう!"}
              </p>
              {inGame && (
                <div className="dare-cheers">
                  {CHEERS.map(({ face, label }) => (
                    <button key={face} type="button" aria-label={label} onClick={(e) => cheer(face, e.currentTarget, getAudio())}>
                      {face}
                    </button>
                  ))}
                </div>
              )}
              {inGame && view.options.seconds === 0 && passed === marks.length && (
                <div className="dare-skip">
                  <p className="hint">動きがないときは、先に進められます</p>
                  <button type="button" className="btn btn-wide" disabled={!ready} onClick={() => send("skip")}>
                    つぎへ
                  </button>
                </div>
              )}
            </div>
          )}

          <ul className="dare-faces">
            {pointsOf(ids, log).map(({ id, points }) => {
              const player = seated.find((p) => p.id === id);
              return (
                player && (
                  <li key={id} data-on={id === dare.who} data-away={!player.connected}>
                    <span>{player.avatar}</span>
                    <small>{player.name}</small>
                    <b aria-label={`${points}点`}>⭐{points}</b>
                  </li>
                )
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function Wheel({
  seated,
  lit,
  landed,
  you,
  hub,
}: {
  seated: readonly PlayerView[];
  lit: number | null;
  landed: boolean;
  you: string;
  hub: RefObject<HTMLDivElement | null>;
}) {
  const player = lit === null ? null : seated[lit];
  return (
    <div className="wheel" data-landed={landed}>
      <ul>
        {seated.map((p, i) => (
          <li key={p.id} data-on={i === lit} data-away={!p.connected} style={{ "--turn": i / seated.length } as CSSProperties}>
            <span>{p.avatar}</span>
            <small>{p.name}</small>
          </li>
        ))}
      </ul>
      <div className="wheel-hub" ref={hub} role="status" aria-hidden={!landed}>
        <span>{player?.avatar ?? "🎡"}</span>
        <b>{player?.name}</b>
        <small>{landed && (player?.id === you ? "あなたです!" : "さんに決まり!")}</small>
      </div>
    </div>
  );
}

function DareText({ text, partner }: { text: string; partner: string }) {
  return readDare(text, partner).map((part, i) => (i === 1 ? <em key={i}>{part}</em> : part));
}

/** Every dare of the game, shown above the standings. */
export function DareRecap({ view, table: { ids, log } }: Pick<Props, "view" | "table">) {
  // Whoever left for good is gone from the room by now.
  const playerOf = (id: string) => view.players.find((p) => p.id === id);
  const best = boldest(ids, log).flatMap((id) => playerOf(id) ?? []);
  return (
    <section className="recap-dare">
      {best.length > 0 && (
        <div className="recap-best">
          <small>👑 いちばんのチャレンジャー</small>
          <p>
            {best.map((p) => (
              <b key={p.id}>
                {p.avatar} {p.name}
              </b>
            ))}
          </p>
        </div>
      )}
      <ul>
        {log.map(({ who, partner, text, done }, i) => {
          const player = playerOf(who);
          return (
            <li key={i} className="recap-tried" data-done={done}>
              <span className="recap-face">{player?.avatar ?? "👋"}</span>
              <span className="recap-what">
                <small>{player?.name ?? "退出した人"}</small>
                <b>
                  <DareText text={text} partner={(partner && playerOf(partner)?.name) ?? "だれか"} />
                </b>
              </span>
              <em className="recap-outcome">{done ? "⭐ やった!" : "パス"}</em>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import { awayNote } from "../../game/away.ts";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { RoomView } from "../../game/protocol.ts";
import type { ServerClock } from "../../net/clock.ts";
import type { RoomClient } from "../../net/roomClient.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { REPLAY_MS, type Stroke } from "../../sketch/art.ts";
import { Art } from "../../sketch/Art.tsx";
import { Sketch } from "../../sketch/Sketch.tsx";
import { type DrawMove, type Page, type Show, type Task, TEXT_LENGTH } from "./rules.ts";
import "./style.css";

type Send = (move: DrawMove) => void;

export function DrawScreen({ client, snapshot, view, table }: ScreenProps<"draw">) {
  const send: Send = (move) => client.send({ t: "move", move });
  const { task, show, step, steps } = table;
  if (show) return <Reveal key={`${view.round}:${show.book}`} view={view} show={show} clock={client.clock} busy={snapshot.busy} send={send} />;
  return (
    <div className="draw">
      {view.deadline !== null && !snapshot.busy && <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />}
      {task ? (
        <Desk key={step} client={client} deadline={view.deadline} step={step} steps={steps} task={task} send={send} />
      ) : (
        <Waiting view={view} />
      )}
    </div>
  );
}

/** Whatever you owe the book in front of you. */
function Desk({
  client,
  deadline,
  step,
  steps,
  task,
  send,
}: {
  client: RoomClient;
  deadline: number | null;
  step: number;
  steps: number;
  task: Task;
  send: Send;
}) {
  const [text, setText] = useState("");
  const art = useRef<Stroke[]>([]);
  const handIn = () => {
    if (task.kind === "art") send({ t: "art", step, art: art.current });
    else if (text.trim()) send({ t: "text", step, text });
  };
  // Time is up: hand in whatever there is.
  const expire = useEffectEvent(handIn);
  useEffect(() => {
    if (deadline === null) return;
    const timer = setTimeout(() => expire(), Math.max(0, deadline - client.clock.now()));
    return () => clearTimeout(timer);
  }, [client, deadline]);

  const count = <small>{`${step + 1} / ${steps}`}</small>;
  if (task.kind === "art")
    return (
      <>
        <h2 className="brief">
          {count}「<b>{task.prompt}</b>」を描こう
        </h2>
        <Sketch onChange={(strokes) => (art.current = strokes)} />
        <button type="button" className="btn btn-go btn-wide" onClick={handIn}>
          できた!
        </button>
      </>
    );
  return (
    <form
      className="guess"
      onSubmit={(e) => {
        e.preventDefault();
        handIn();
      }}
    >
      <h2 className="brief">
        {count}
        {task.kind === "word" ? "お題を決めよう" : "これ、なに?"}
      </h2>
      {task.kind === "text" ? (
        <Art strokes={task.art} />
      ) : (
        <div className="ideas">
          {task.suggestions.map((word) => (
            <button type="button" key={word} className="btn" onClick={() => send({ t: "text", step, text: word })}>
              {word}
            </button>
          ))}
          <button type="button" className="ideas-more" onClick={() => send({ t: "reroll" })}>
            ほかのお題を見る
          </button>
        </div>
      )}
      <div className="answer">
        <input
          value={text}
          maxLength={TEXT_LENGTH}
          autoComplete="off"
          enterKeyHint="done"
          aria-label={task.kind === "word" ? "自分で考えたお題" : "答え"}
          placeholder={task.kind === "word" ? "自分で考えてもOK" : "何に見える?"}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn btn-go" disabled={!text.trim()}>
          これ!
        </button>
      </div>
    </form>
  );
}

function Waiting({ view }: { view: RoomView }) {
  const seated = view.players.filter((p) => !p.waiting);
  const mine = seated.some((p) => p.id === view.you);
  return (
    <div className="idle">
      <h2>{mine ? "できた!" : "つぎのゲームから参加できます"}</h2>
      <p className="prompt prompt-quiet">みんなを待っています…</p>
      <ul>
        {seated.map((p) => {
          const working = view.waitingFor.includes(p.id);
          return (
            <li key={p.id} data-done={!working}>
              <span>{p.avatar}</span>
              <b>{p.name}</b>
              <small>{!working ? "✓" : p.connected ? "作業中" : awayNote(p)}</small>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One book, page by page. */
function Reveal({ view, show, clock, busy, send }: { view: RoomView; show: Show; clock: ServerClock; busy: boolean; send: Send }) {
  const end = useRef<HTMLDivElement>(null);
  const { pages, owner, book, books, length } = show;
  const latest = pages.at(-1);
  const turnAt = view.turnAt;
  const readyAt = turnAt === null ? null : turnAt + (latest?.kind === "art" ? REPLAY_MS : 900);
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a cleanup.
    void end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [pages.length]);
  return (
    <div className="reveal">
      <h2 className="brief">
        <small>{`${book + 1} / ${books}冊目`}</small>
        <b>{name(owner)}</b> の本
      </h2>
      <ol>
        {pages.map((page, i) => (
          <Leaf key={i} page={page} first={i === 0} replay={page === latest && page.kind === "art" && turnAt !== null ? { at: turnAt, clock, ms: REPLAY_MS } : undefined} by={name(page.by)} you={view.you} onHeart={() => send({ t: "heart", book, page: i })} />
        ))}
      </ol>
      <div className="dock" ref={end}>
        {owner === view.you ? (
          <Turn key={pages.length} at={readyAt} clock={clock} busy={busy} label={pages.length < length ? "めくる" : book + 1 < books ? "つぎの本へ" : "結果を見る"} onTurn={() => send({ t: "next", book, open: pages.length })} />
        ) : (
          <p className="prompt prompt-quiet">{name(owner)} がめくるのを待っています…</p>
        )}
      </div>
    </div>
  );
}

/** Stays shut until the page has been seen. */
function Turn({ at, clock, busy, label, onTurn }: { at: number | null; clock: ServerClock; busy: boolean; label: string; onTurn: () => void }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (at === null) return;
    const timer = setTimeout(() => setReady(true), Math.max(0, at - clock.now()));
    return () => clearTimeout(timer);
  }, [at, clock]);
  return (
    <button type="button" className="btn btn-go" disabled={(at !== null && !ready) || busy} onClick={onTurn}>
      {label}
    </button>
  );
}

function Leaf({
  page,
  first,
  replay,
  by,
  you,
  onHeart,
}: {
  page: Page;
  first: boolean;
  replay?: { at: number; clock: ServerClock; ms?: number };
  by: string;
  you: string;
  onHeart: () => void;
}) {
  const { hearts } = page;
  const liked = hearts.includes(you);
  return (
    <li className="leaf" data-kind={page.kind}>
      <div className="leaf-by">
        {first ? `${by} のお題` : page.kind === "art" ? `${by} の絵` : `${by} の答え`}
        {(page.by !== you || hearts.length > 0) && (
          <button
            type="button"
            className="heart"
            aria-pressed={liked}
            aria-label={`いいね ${hearts.length}`}
            disabled={page.by === you}
            onClick={onHeart}
          >
            <span key={hearts.length}>{liked || page.by === you ? "❤️" : "🤍"}</span> {hearts.length || ""}
          </button>
        )}
      </div>
      {page.kind === "art" ? <Art strokes={page.art} replay={replay} /> : <p className="leaf-text">{page.text}</p>}
    </li>
  );
}

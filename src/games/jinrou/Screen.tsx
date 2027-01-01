import { type ReactNode, useState } from "react";
import type { PlayerView, RoomView, TableOf } from "../../game/protocol.ts";
import type { RoomClient } from "../../net/roomClient.ts";
import { Countdown } from "../../ui/Countdown.tsx";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { PrivateCard } from "./Card.tsx";
import { Chronicle } from "./Chronicle.tsx";
import { Cast, Picker, Roster, Sky, Tally } from "./parts.tsx";
import { usePeek } from "./peek.ts";
import { ROLE_INFO } from "./roles.ts";
import type { JinrouMove, Self, Truth } from "./rules.ts";
import { nameOf } from "./story.ts";
import "./style.css";

type Table = TableOf<"jinrou">;

interface PageProps {
  client: RoomClient;
  view: RoomView;
  table: Table;
  seated: PlayerView[];
  busy: boolean;
  send: (move: JinrouMove) => void;
}
type LivingProps = PageProps & { self: Self };

const SKIES: Record<Table["phase"], "night" | "day" | "dusk"> = {
  role: "night",
  dawn: "day",
  talk: "day",
  vote: "dusk",
  verdict: "dusk",
  night: "night",
  finale: "night",
  over: "night",
};

export function JinrouScreen({ client, snapshot, view, table }: ScreenProps<"jinrou">) {
  const { phase, self, truth, winner, alive, cast } = table;
  const { busy } = snapshot;
  const sky = phase === "finale" && winner === "village" ? "day" : SKIES[phase];
  const page: PageProps = {
    client,
    view,
    table,
    busy,
    seated: view.players.filter((p) => !p.waiting),
    send: (move) => client.send({ t: "move", move }),
  };
  return (
    <div className="jinrou" data-phase={phase} data-sky={sky} data-winner={winner ?? undefined}>
      <Sky sky={sky} houses={cast.length} lit={alive.length} />
      {phase !== "talk" && view.deadline !== null && !busy && <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} />}
      <Scene key={`${view.turn}-${phase}`} {...page} self={self} truth={truth} />
    </div>
  );
}

/** Keyed by turn, so that no card stays open and no choice stays picked into the next one. */
function Scene({ self, truth, ...page }: PageProps & { self: Self | null; truth: Truth | null }) {
  const { view, table } = page;
  switch (table.phase) {
    case "dawn":
      return <Dawn {...page} />;
    case "finale":
      return <Finale table={table} />;
  }
  if (table.counting) return <Count view={view} table={table} />;
  if (!self) return truth ? <Spirits {...page} truth={truth} /> : <Audience {...page} />;
  switch (table.phase) {
    case "role":
      return <Reading {...page} self={self} />;
    case "talk":
      return <Talk {...page} self={self} />;
    case "vote":
      return <Vote {...page} self={self} />;
    case "verdict":
      return <Verdict {...page} self={self} />;
    case "night":
      return <Night {...page} self={self} />;
    case "over":
      return null;
  }
}

/** Scrolls above, and keeps the button where the thumb is. */
function Page({ children, aside, foot }: { children: ReactNode; aside?: ReactNode; foot: ReactNode }) {
  return (
    <>
      <div className="scroll">
        <div className="column">{children}</div>
        {aside && <div className="column">{aside}</div>}
      </div>
      <div className="foot">{foot}</div>
    </>
  );
}

const WAITING = "みんなを待っています…";

function Reading({ view, table, self, busy, send }: LivingProps) {
  const peek = usePeek();
  const done = table.done.includes(view.you);
  return (
    <Page
      aside={
        <>
          <p className="hint">この村にいるのは</p>
          <Cast cast={table.cast} />
          <p className="hint">だれがどの役目かは、ひみつ。うそを言ってもいい</p>
        </>
      }
      foot={
        <button type="button" className="btn btn-go btn-wide" disabled={busy || done || !peek.seen} onClick={() => send({ t: "done", phase: "role" })}>
          {done ? WAITING : peek.seen ? "覚えた!" : "まずカードをタップ"}
        </button>
      }
    >
      <h2>あなたの正体</h2>
      <PrivateCard view={view} table={table} self={self} peek={peek} label="🌙 自分のカード" />
    </Page>
  );
}

function Night({ view, table, seated, self, busy, send }: LivingProps) {
  const peek = usePeek();
  const done = table.done.includes(view.you);
  const [tapped, setTapped] = useState<string | null>(null);
  const isBarred = (who: string) => who === self.barred || self.mates.includes(who);
  // With the card shut, whoever is tapped lights up, or the neighbours could
  // tell a wolf by the taps that do nothing. The open card shows what counts.
  const chosen = peek.open ? table.pick : (tapped ?? table.pick);
  const pick = (who: string) => {
    setTapped(who);
    if (!isBarred(who)) send({ t: "aim", who });
  };
  const settle = () => {
    if (chosen && isBarred(chosen)) setTapped(null);
    else send({ t: "settle" });
  };
  return (
    <Page
      aside={
        <>
          <Picker
            label="今夜選ぶ人"
            players={seated.filter((p) => p.id !== view.you && table.alive.includes(p.id))}
            chosen={chosen}
            disabled={busy}
            self={peek.open ? self : undefined}
            onPick={pick}
          />
          <p className="hint">なんのために選ぶかは、カードを見て。選べない人がいるときも、カードに書いてあります。</p>
        </>
      }
      foot={
        <button type="button" className="btn btn-go btn-wide" disabled={busy || done || !chosen} onClick={settle}>
          {done ? "夜明けを待っています…" : chosen ? "この人に決定" : "1人選んで"}
        </button>
      }
    >
      <h2>{table.day}日目の夜</h2>
      <p className="ask">{done ? "夜が明けるまでは、選び直せます" : "しずかに、1人選ぼう"}</p>
      <PrivateCard view={view} table={table} self={self} peek={peek} label="🌙 今夜の役目を見る" />
    </Page>
  );
}

const TOPICS = [
  "占い師は、名乗り出たほうがいい?",
  "いちばん静かなのは、だれ?",
  "いつもとようすが違う人は?",
  "いちばん信じている人は、だれ?",
  "その人をあやしむ理由は?",
  "さっき、だれに投票した? どうして?",
  "うそをつくのが上手なのは、だれ?",
  "すぐ目をそらすのは、だれ?",
  "急におしゃべりになった人は?",
  "きょう追放するなら、だれ?",
  "ひとりずつ「わたしは人狼じゃない」と言ってみよう",
  "2人が同じ役目を名乗ったら、どっちを信じる?",
];

function Topic() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * TOPICS.length));
  return (
    <button type="button" className="topic" onClick={() => setIndex((index + 1 + Math.floor(Math.random() * (TOPICS.length - 1))) % TOPICS.length)}>
      <small>話にこまったら(タップで次)</small>
      <b>{TOPICS[index]}</b>
    </button>
  );
}

function LastNight({ view, table: { day, fallen } }: { view: RoomView; table: Table }) {
  if (day === 1) return <p className="ask">まだ、だれもおそわれていない</p>;
  const victim = fallen.find((f) => f.how === "attacked" && f.day === day - 1);
  return <p className="ask">{victim ? `ゆうべ、${nameOf(view, victim.id)} がおそわれた` : "ゆうべは、だれもおそわれなかった"}</p>;
}

function Talk({ client, view, table, seated, self, busy, send }: LivingProps) {
  const peek = usePeek();
  const done = table.done.includes(view.you);
  return (
    <Page
      aside={
        <>
          <Roster players={seated} fallen={table.fallen} done={table.done} />
          <Topic />
        </>
      }
      foot={
        <button type="button" className="btn btn-go btn-wide" disabled={busy || done} onClick={() => send({ t: "done", phase: "talk" })}>
          {done ? `みんなを待っています… ${table.done.length}/${table.alive.length}` : "もう投票していい"}
        </button>
      }
    >
      <h2>{table.day}日目の昼</h2>
      <LastNight view={view} table={table} />
      {view.deadline !== null && !busy ? <Countdown client={client} deadline={view.deadline} /> : <p className="countdown">話し合い</p>}
      <PrivateCard view={view} table={table} self={self} peek={peek} label={table.day > 1 ? "☀️ ゆうべの知らせを見る" : "☀️ 自分のカードを見る"} />
    </Page>
  );
}

function Vote({ view, table, seated, self, busy, send }: LivingProps) {
  const peek = usePeek();
  const [picked, setPicked] = useState<string | null>(null);
  const { runoff, alive, done, pick, ballots } = table;
  const voted = done.includes(view.you);
  const chosen = pick ?? picked;
  return (
    <Page
      aside={
        <>
          <Picker
            label="投票先"
            players={seated.filter((p) => p.id !== view.you && (runoff ?? alive).includes(p.id))}
            chosen={chosen}
            disabled={busy || voted}
            self={peek.open ? self : undefined}
            onPick={setPicked}
          />
          {runoff && ballots.length > 0 && <Tally view={view} votes={ballots[0]} />}
        </>
      }
      foot={
        <button
          type="button"
          className="btn btn-go btn-wide"
          disabled={busy || voted || !picked}
          onClick={() => send({ t: "vote", who: picked!, runoff: runoff !== null })}
        >
          {voted ? `みんなを待っています… ${done.length}/${alive.length}` : picked ? `${nameOf(view, picked)} に投票` : "1人選んで"}
        </button>
      }
    >
      <h2>{runoff ? "決選投票" : "追放する人に投票"}</h2>
      <p className="ask">{runoff ? "また同じ票なら、だれも追放されない" : "全員の投票がすんだら、票をひらく"}</p>
      <PrivateCard view={view} table={table} self={self} peek={peek} label="自分のカードを見る" />
    </Page>
  );
}

function Outcome({ view, table: { fallen, day } }: { view: RoomView; table: Table }) {
  const exiled = view.players.find((p) => fallen.some((f) => f.id === p.id && f.how === "exiled" && f.day === day));
  return (
    <div className="outcome">
      <span data-gone={exiled !== undefined}>{exiled?.avatar ?? "🤝"}</span>
      <p>{exiled ? `${exiled.name} が追放された` : "だれも追放されなかった"}</p>
    </div>
  );
}

function Verdict({ view, table, self, busy, send }: LivingProps) {
  const peek = usePeek();
  const done = table.done.includes(view.you);
  const votes = table.ballots.at(-1);
  return (
    <Page
      aside={votes && <Tally view={view} votes={votes} />}
      foot={
        <button type="button" className="btn btn-go btn-wide" disabled={busy || done} onClick={() => send({ t: "done", phase: "verdict" })}>
          {done ? `みんなを待っています… ${table.done.length}/${table.alive.length}` : "夜をむかえる"}
        </button>
      }
    >
      <h2>{table.day}日目の夕方</h2>
      <Outcome view={view} table={table} />
      <p className="ask">正体は、さいごまでひみつ</p>
      <PrivateCard view={view} table={table} self={self} peek={peek} label="自分のカードを見る" />
    </Page>
  );
}

function Count({ view, table: { ballots } }: { view: RoomView; table: Table }) {
  return (
    <div className="scene">
      <h2>{ballots.length > 1 ? "決選投票の結果" : "投票の結果"}</h2>
      <Tally view={view} votes={ballots.at(-1)!} drum />
    </div>
  );
}

function Dawn({ view, table: { day, news } }: PageProps) {
  const victim = view.players.find((p) => p.id === news);
  return (
    <div className="scene">
      <h2>{day}日目の朝</h2>
      {news === undefined ? (
        <p className="scene-face">🐓</p>
      ) : victim ? (
        <>
          <p className="scene-face" data-gone="true">{victim.avatar}</p>
          <p className="scene-text">{victim.name} がおそわれた</p>
          <p className="ask">{victim.id === view.you ? "ここからは、霊界で見守ろう" : "あとは、残ったみんなにたくされた"}</p>
        </>
      ) : (
        <>
          <p className="scene-face">🌼</p>
          <p className="scene-text">だれもおそわれなかった!</p>
        </>
      )}
    </div>
  );
}

function Finale({ table: { winner } }: { table: Table }) {
  return (
    <div className="scene">
      <p className="scene-face">{winner === "village" ? "🏡" : "🐺"}</p>
      <p className="scene-text">{winner === "village" ? "村に、平和がもどった" : "アオーーーン!"}</p>
    </div>
  );
}

const MOMENTS: Partial<Record<Table["phase"], (day: number) => string>> = {
  role: () => "はじめての夜",
  talk: (day) => `${day}日目の昼`,
  vote: (day) => `${day}日目の投票`,
  verdict: (day) => `${day}日目の夕方`,
  night: (day) => `${day}日目の夜`,
};

const SIGHTS: Partial<Record<Table["phase"], string>> = {
  role: "みんなが、自分の正体をたしかめている",
  vote: "追放する人を決めている",
  night: "村は、しずかにねむっている",
};

/** What anybody looking over from outside the village could see. */
function Audience({ view, table, seated }: PageProps) {
  const { phase, day, cast, fallen, done, ballots } = table;
  const votes = ballots.at(-1);
  return (
    <Page
      aside={
        <>
          <Roster players={seated} fallen={fallen} done={done} />
          {votes && (phase === "vote" || phase === "verdict") && <Tally view={view} votes={votes} />}
        </>
      }
      foot={<p className="hush">👀 観戦中。つぎから入れます</p>}
    >
      <h2>{MOMENTS[phase]?.(day)}</h2>
      {phase === "talk" ? <LastNight view={view} table={table} /> : phase === "verdict" ? <Outcome view={view} table={table} /> : <p className="ask">{SIGHTS[phase]}</p>}
      <p className="hint">この村にいるのは</p>
      <Cast cast={cast} />
    </Page>
  );
}

/** Everything, for those who can no longer do anything with it. */
function Spirits({ view, table, seated, truth }: PageProps & { truth: Truth }) {
  const { phase, day, fallen, ballots } = table;
  return (
    <Page
      aside={<Chronicle view={view} truth={truth} />}
      foot={<p className="hush">🤫 見えたことは、ひみつ。声にも顔にも出さないで</p>}
    >
      <h2>👻 霊界</h2>
      <p className="ask">あなたは村を出た。みんなの正体が見える</p>
      <h3 className="moment">{MOMENTS[phase]?.(day)}</h3>
      <ul className="souls">
        {seated.map((p) => {
          const { icon, name } = ROLE_INFO[truth.roles[p.id]];
          const gone = fallen.some((f) => f.id === p.id);
          const aim = truth.aims[p.id];
          return (
            <li key={p.id} data-gone={gone} data-wolf={truth.roles[p.id] === "wolf"} data-done={truth.settled.includes(p.id)}>
              <span>{p.avatar}</span>
              <p>
                <b>{p.name}</b>
                <small>
                  {icon} {name}
                </small>
                {phase === "night" && !gone && <small>{aim ? `→ ${nameOf(view, aim)}` : "考え中…"}</small>}
              </p>
            </li>
          );
        })}
      </ul>
      {phase === "verdict" && ballots.length > 0 && <Outcome view={view} table={table} />}
    </Page>
  );
}

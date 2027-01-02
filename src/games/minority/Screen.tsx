import type { CSSProperties } from "react";
import { playTap } from "../../audio/effects.ts";
import { getAudio } from "../../audio/engine.ts";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { type MinorityMove, type Picks, type Settled, type Side, smallerSide, tally } from "./rules.ts";
import "./style.css";

type Table = ScreenProps<"minority">["table"];

const SIDES: readonly Side[] = [0, 1];

export function MinorityScreen({ client, snapshot, view, table }: ScreenProps<"minority">) {
  const { phase, goal, number, count, question, mine, picks, verdict, scores } = table;
  const seated = view.players.filter((p) => p.id in scores);
  const open = phase === "pick" && view.waitingFor.includes(view.you) && !snapshot.busy;
  const missed = picks ? seated.filter((p) => picks[p.id] === null) : [];

  const pick = (side: Side) => {
    const audio = getAudio();
    if (audio) playTap(audio);
    client.send({ t: "move", move: { t: "pick", number, side } satisfies MinorityMove });
  };

  return (
    <div className="minority" data-phase={phase}>
      {open && view.deadline !== null && (
        <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} urgentMs={4000} />
      )}
      {!(view.you in scores) && <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>}
      <Scores you={view.you} players={seated} table={table} />
      <section className="ask">
        <p>
          <b>{`第${number}問`}</b>
          <small>{`/ ${count}`}</small>
          <span>{goal === "minority" ? "少ないほうが得点" : "多いほうが得点"}</span>
        </p>
        <h2>{question.text}</h2>
      </section>
      <p className="minority-status" role="status">
        {statusOf(table, view.you, seated.length)}
      </p>
      <ul className="sides">
        {SIDES.map((side) => {
          const answer = question.answers[side];
          const face = {
            "data-side": side,
            "data-mine": mine === side,
            style: { "--chars": [...answer].length } as CSSProperties,
          };
          return (
            <li key={side}>
              {phase === "pick" ? (
                <button
                  type="button"
                  className="side"
                  {...face}
                  data-other={mine !== null && mine !== side}
                  aria-pressed={mine === side}
                  disabled={!open}
                  onClick={() => pick(side)}
                >
                  <b>{answer}</b>
                  {mine === side && <small>これにした!</small>}
                </button>
              ) : (
                <div className="side" {...face} data-won={verdict && verdict.side !== null ? verdict.side === side : undefined}>
                  <b>{answer}</b>
                  {/* A new key, so that the number lands with a thump. */}
                  <strong key={String(picks !== null)}>{picks ? tally(picks)[side] : "?"}</strong>
                  {picks && <Voters you={view.you} players={seated.filter((p) => picks[p.id] === side)} />}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {missed.length > 0 && <p className="minority-missed">{`時間切れ: ${missed.map((p) => p.name).join("・")}`}</p>}
    </div>
  );
}

function statusOf({ phase, goal, mine, done, picks, verdict, scores }: Table, you: string, seats: number): string {
  const fewer = goal === "minority";
  if (phase === "pick") {
    if (mine === null && you in scores) return fewer ? "少なくなりそうなのは、どっち?" : "多くなりそうなのは、どっち?";
    return `みんなを待っています… (${done.length}/${seats})`;
  }
  if (!verdict) return phase === "count" ? "結果は…" : fewer ? "少ないほうは…" : "多いほうは…";
  if (verdict.kind === "tie") return "同じ人数! だれも点が入らない";
  if (verdict.kind === "unanimous") return "全員いっしょ! だれも点が入らない";
  if (verdict.kind === "nobody") return "だれもえらばなかった…";
  if (verdict.winners.includes(you)) return `${verdict.kind === "lone" ? "あなただけ!" : "やった!"} +${verdict.points}点`;
  if (!(you in scores)) return fewer ? "少なかったほうに点が入る!" : "多かったほうに点が入る!";
  if (picks?.[you] == null) return "時間切れ… つぎは急ごう!";
  return fewer ? "多いほうだった… つぎこそ!" : "少ないほうだった… つぎこそ!";
}

function Scores({ you, players, table: { phase, done, verdict, scores } }: { you: string; players: PlayerView[]; table: Table }) {
  return (
    <ul className="minority-scores" data-many={players.length > 5}>
      {players.map((p) => {
        const won = verdict?.winners.includes(p.id) ?? false;
        const picked = phase === "pick" && done.includes(p.id);
        return (
          <li key={p.id} data-me={p.id === you} data-done={picked} data-won={won} data-away={!p.connected && !p.bot}>
            <span>
              {p.avatar}
              {picked && <i role="img" aria-label="えらんだ">✔</i>}
            </span>
            <b key={scores[p.id]}>{scores[p.id]}</b>
            <small>{p.name}</small>
          </li>
        );
      })}
    </ul>
  );
}

function Voters({ you, players }: { you: string; players: PlayerView[] }) {
  return (
    <ul className="voters">
      {players.map((p) => (
        <li key={p.id} data-me={p.id === you}>
          <span>{p.avatar}</span>
          <small>{p.name}</small>
        </li>
      ))}
    </ul>
  );
}

/** Who stands out the most, and every question with how the table split. */
export function MinorityRecap({ view, table: { review } }: { view: RoomView; table: Table }) {
  if (!review) return null;
  const often = (fewer: boolean) => {
    const times = (id: string) =>
      review.filter(({ picks }) => {
        const smaller = smallerSide(picks);
        return smaller !== null && picks[id] != null && (picks[id] === smaller) === fewer;
      }).length;
    const counted = view.players.map((p) => ({ name: p.name, n: times(p.id) }));
    const most = Math.max(0, ...counted.map(({ n }) => n));
    return { most, names: counted.filter(({ n }) => n === most).map(({ name }) => name) };
  };
  return (
    <section className="recap-minority">
      <ul>
        <Highlight title="🦓 いちばん少数派" {...often(true)} />
        <Highlight title="🐑 いちばん多数派" {...often(false)} />
      </ul>
      <details>
        <summary>問題をふりかえる</summary>
        <ol>
          {review.map((settled, i) => (
            <Split key={i} view={view} {...settled} />
          ))}
        </ol>
      </details>
    </section>
  );
}

function Highlight({ title, most, names }: { title: string; most: number; names: string[] }) {
  if (!most) return null;
  return (
    <li>
      <small>{title}</small>
      <b>{names.slice(0, 2).join("・")}</b>
      <small>{`${names.length > 2 ? `ほか${names.length - 2}人 ` : ""}${most}回`}</small>
    </li>
  );
}

function Split({ view, question, picks, verdict }: { view: RoomView } & Settled) {
  const counts = tally(picks);
  const alone = aloneIn(picks);
  // Somebody who left has taken their name along.
  const loner = alone === null ? null : (view.players.find((p) => p.id === alone) ?? { avatar: "🍃", name: "抜けた人" });
  return (
    <li>
      <p>{question.text}</p>
      <div>
        {SIDES.map((side) => (
          <span key={side} data-won={verdict.side === side}>
            {question.answers[side]}
            <b>{counts[side]}</b>
          </span>
        ))}
      </div>
      {loner && (
        <small>
          1人だけ: {loner.avatar} {loner.name}
        </small>
      )}
    </li>
  );
}

function aloneIn(picks: Picks): string | null {
  const smaller = smallerSide(picks);
  if (smaller === null || tally(picks)[smaller] !== 1) return null;
  return Object.keys(picks).find((id) => picks[id] === smaller) ?? null;
}

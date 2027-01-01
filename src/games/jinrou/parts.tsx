import type { CSSProperties } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { ROLE_INFO, type Role, tallyRoles } from "./roles.ts";
import type { Fallen, Self, Votes } from "./rules.ts";
import { countVotes, nameOf } from "./story.ts";

/** Night, day and dusk over the village. A window goes dark for everyone who is gone. */
export function Sky({ sky, houses, lit }: { sky: "night" | "day" | "dusk"; houses: number; lit: number }) {
  return (
    <div className="sky" data-sky={sky} aria-hidden="true">
      <div className="sky-dusk" />
      <div className="sky-day" />
      <div className="stars" />
      <div className="moon" />
      <div className="sun" />
      <svg viewBox="0 0 400 150" preserveAspectRatio="xMidYMax slice">
        <path className="hill" d="M0 70 Q90 30 200 58 T400 46 V150 H0Z" />
        {Array.from({ length: houses }, (_, i) => {
          // Narrow phones only show the middle of the picture.
          const room = 230 / houses;
          const x = 85 + room * (i + 0.5);
          const half = Math.min(15, room / 2 - 1);
          const y = 74 + ((i * 7) % 5) * 3;
          return (
            <g key={i}>
              <path className="house" d={`M${x - half} ${y} L${x} ${y - half} L${x + half} ${y} V150 H${x - half}Z`} />
              <rect className="window" data-lit={i < lit} x={x - 3.5} y={y + 3} width="7" height="8" rx="1" />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Marks that only show while the card is open, and only ever on the phone they belong to. */
function markOf(id: string, { mates, mateAims, findings, barred }: Self): string {
  const found = findings.find((f) => f.who === id);
  return [
    mates.includes(id) || found?.wolf ? "🐺" : found ? "⭕" : "",
    Object.values(mateAims).includes(id) ? "🐾" : "",
    barred === id ? "🚫" : "",
  ].join("");
}

export function Picker({
  players,
  chosen,
  disabled,
  label,
  self,
  onPick,
}: {
  players: PlayerView[];
  chosen: string | null;
  disabled: boolean;
  label: string;
  /** Left out while the card is shut. */
  self?: Self;
  onPick: (id: string) => void;
}) {
  return (
    <ul className="picker" role="radiogroup" aria-label={label}>
      {players.map((p) => (
        <li key={p.id}>
          <button type="button" role="radio" aria-checked={chosen === p.id} disabled={disabled} onClick={() => onPick(p.id)}>
            <span>{p.avatar}</span>
            <b>{p.name}</b>
            {self && <i>{markOf(p.id, self)}</i>}
          </button>
        </li>
      ))}
    </ul>
  );
}

const FATES: Record<Fallen["how"], string> = { attacked: "おそわれた", exiled: "追放" };

export function Roster({ players, fallen, done }: { players: PlayerView[]; fallen: Fallen[]; done: string[] }) {
  return (
    <ul className="roster">
      {players.map((p) => {
        const end = fallen.find((f) => f.id === p.id);
        return (
          <li key={p.id} data-done={done.includes(p.id)} data-gone={end !== undefined} data-away={!p.connected}>
            <span>{p.avatar}</span>
            <small>{p.name}</small>
            {end && <em>{FATES[end.how]}</em>}
          </li>
        );
      })}
    </ul>
  );
}

/** Fewest votes first when `drum` is on, so that the biggest lands last. */
export function Tally({ view, votes, drum = false }: { view: RoomView; votes: Votes; drum?: boolean }) {
  const rows = countVotes(votes);
  return (
    <ol className="tally" data-drum={drum}>
      {rows.map(({ who, from }, i) => (
        <li key={who} data-top={i === 0 && who !== null} style={{ "--i": rows.length - 1 - i } as CSSProperties}>
          <span>{who ? view.players.find((p) => p.id === who)?.avatar : "💤"}</span>
          <p>
            <b>{who ? nameOf(view, who) : "棄権"}</b>
            <small>← {from.map((id) => nameOf(view, id)).join("、")}</small>
          </p>
          <strong>{from.length}票</strong>
        </li>
      ))}
    </ol>
  );
}

export function Cast({ cast }: { cast: readonly Role[] }) {
  return (
    <ul className="cast" aria-label="この村にいる人">
      {tallyRoles(cast).map(({ role, count }) => (
        <li key={role}>
          {ROLE_INFO[role].icon} {ROLE_INFO[role].name}
          {count > 1 && <b>×{count}</b>}
        </li>
      ))}
    </ul>
  );
}

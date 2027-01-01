import { type CSSProperties, useEffect, useState } from "react";
import type { RoomView } from "../../game/protocol.ts";
import type { ScreenProps } from "../screens.ts";
import { isHit } from "./bids.ts";
import { Die } from "./Die.tsx";
import { type DiceView, HIT_MS, LIFT_MS, roundFrom, type Showdown } from "./rules.ts";

/** All cups on the table, coming up one after another. */
export function ShowdownBoard({ view, table, show }: { view: RoomView; table: DiceView; show: Showdown }) {
  const { bid, hands, count } = show;
  const joker = view.options.joker === 1;
  const { seats } = table;
  const rows = roundFrom(seats, seats.findIndex((s) => s.id === bid.by)).filter((s) => s.dice > 0 || hands.some((h) => h.id === s.id));
  const latest = hands.at(-1)?.dice.filter((die) => isHit(die, bid.face, joker)).length ?? 0;
  return (
    <div className="dice showdown">
      <div className="claim">
        <p>
          <Die face={bid.face} joker={joker} />が<b>{bid.count}</b>個以上?
        </p>
        <Tally key={hands.length} from={count - latest} to={count} need={bid.count} />
      </div>
      <ul className="cups" data-many={rows.length > 4}>
        {rows.map((seat) => {
          const hand = hands.find((h) => h.id === seat.id);
          const player = view.players.find((p) => p.id === seat.id)!;
          let lit = 0;
          return (
            <li key={seat.id} data-seat={seat.id} data-me={seat.id === view.you} data-open={hand !== undefined}>
              <p>
                <span>{player.avatar}</span>
                <b>{player.name}</b>
                <small key={seat.dice}>{seat.dice}個</small>
              </p>
              <div className="cup-spot" style={{ "--dice": hand?.dice.length ?? seat.dice } as CSSProperties}>
                {hand?.dice.map((die, i) => {
                  const hit = isHit(die, bid.face, joker);
                  return <Die key={i} face={die} joker={joker} hit={hit} style={{ animationDelay: `${LIFT_MS + (hit ? lit++ * HIT_MS : 0)}ms` }} />;
                })}
                <i className="cup" />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Climbs in step with the dice lighting up, and with the notes in `stage.ts`. */
function Tally({ from, to, need }: { from: number; to: number; need: number }) {
  const [count, setCount] = useState(from);
  useEffect(() => {
    const timers = Array.from({ length: to - from }, (_, i) => setTimeout(() => setCount(from + i + 1), LIFT_MS + i * HIT_MS));
    return () => timers.forEach(clearTimeout);
  }, [from, to]);
  const there = count >= need;
  return (
    <p className="tally" id="tally" data-there={there} role="status">
      <b key={count}>{count}</b>
      <small>{there ? "とどいた!" : `あと${need - count}個`}</small>
    </p>
  );
}

/** The bid that decided it, above the standings. */
export function DiceRecap({ view, table: { show } }: Pick<ScreenProps<"dice">, "view" | "table">) {
  if (!show) return null;
  const { bid, hands, count } = show;
  const joker = view.options.joker === 1;
  const nameOf = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  return (
    <section className="recap-dice">
      <h2>最後の勝負</h2>
      <p>
        {nameOf(bid.by)}の予想は <Die face={bid.face} joker={joker} /> が{bid.count}個以上。ほんとうは<b>{count}個</b>
      </p>
      <ul>
        {hands.map(({ id, dice }) => (
          <li key={id}>
            <small>{nameOf(id)}</small>
            {dice.map((die, i) => (
              <Die key={i} face={die} joker={joker} hit={isHit(die, bid.face, joker)} />
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

import { awayNote } from "../../game/away.ts";
import { type CSSProperties, useEffect, useState } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { type Bid, chance, FACES, isRaise, leastCount, lowestFace, smallestRaise } from "./bids.ts";
import type { Choice } from "./bot.ts";
import { Die } from "./Die.tsx";
import { DARING, type DiceMove, roundFrom, type SeatView, type Spoken } from "./rules.ts";
import { ShowdownBoard } from "./Showdown.tsx";
import "./style.css";

/** As long as the rattle in `stage.ts`. */
const SHAKE_MS = 1150;
/** A tap may be lost to a pause or a dropped line; offer the buttons again. */
const RETRY_MS = 1500;

type Props = ScreenProps<"dice">;

/** Nothing on the table outlives its game. */
export function DiceScreen(props: Props) {
  return <Table key={props.view.round} {...props} />;
}

/** Who sits on the left, across and on the right, for each number of others. */
const SIDES: readonly (readonly [left: number, across: number])[] = [[0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [2, 1], [2, 2], [2, 3]];

function Table({ client, snapshot, view, table }: Props) {
  const [hidden, setHidden] = useState(false);
  const { seats, bids, show, hand, round } = table;
  const { you, options, waitingFor, deadline, turn } = view;
  if (show) return <ShowdownBoard view={view} table={table} show={show} />;

  const mine = seats.find((s) => s.id === you);
  const at = seats.findIndex((s) => s.id === you);
  const others = roundFrom(seats, at).filter((s) => s.id !== you);
  const [left, across] = SIDES[others.length] ?? [3, 2];
  const sides = { left: others.slice(0, left), across: others.slice(left, left + across), right: others.slice(left + across) };
  const total = seats.reduce((sum, s) => sum + s.dice, 0);
  const acting = waitingFor.includes(you) && !snapshot.busy;
  const waited = view.players.find((p) => waitingFor.includes(p.id));

  return (
    <div className="dice">
      <div className="felt">
        {Object.entries(sides).map(([side, sitting]) => (
          <ul key={side} className={`seats seats-${side}`}>
            {sitting.map((seat) => (
              <Seat
                key={seat.id}
                seat={seat}
                full={options.dice}
                joker={options.joker === 1}
                player={view.players.find((p) => p.id === seat.id)!}
                active={waitingFor.includes(seat.id)}
                said={bids.findLast((b) => b.by === seat.id)}
              />
            ))}
          </ul>
        ))}
        <Standing key={turn} view={view} last={bids.at(-1)} total={total} waited={waited} />
      </div>
      <section className="mine" data-active={acting} data-seat={you}>
        {acting && deadline !== null && <Fuse key={deadline} ms={deadline - client.clock.now()} urgentMs={6000} />}
        {mine && mine.place === null ? (
          <>
            <Hand key={round} dice={hand} joker={options.joker === 1} hidden={hidden} onToggle={() => setHidden(!hidden)} />
            <Picker
              key={turn}
              view={view}
              last={bids.at(-1) ?? null}
              total={total}
              acting={acting}
              prompt={waited && waited.id !== you ? `${waited.name} が考え中…` : ""}
              mayCutIn={options.anyone === 1 && !snapshot.busy}
              onMove={(move) => client.send({ t: "move", move: { ...move, turn } satisfies DiceMove })}
            />
          </>
        ) : (
          <p className="prompt prompt-quiet">{mine ? `${mine.place}位でした。勝負のゆくえを見届けよう` : "つぎのゲームから参加できます"}</p>
        )}
      </section>
    </div>
  );
}

function Seat({
  seat: { id, dice, place },
  full,
  joker,
  player,
  active,
  said,
}: {
  seat: SeatView;
  full: number;
  joker: boolean;
  player: PlayerView;
  active: boolean;
  said?: Spoken;
}) {
  return (
    <li className="seat" data-seat={id} data-active={active} data-out={place !== null}>
      <span className="seat-face">
        {player.avatar}
        {said && (
          <span className="said" key={`${said.count}-${said.face}`}>
            <Die face={said.face} joker={joker} />
            {said.count}
          </span>
        )}
      </span>
      <b>{player.name}</b>
      {place !== null ? (
        <small>{place}位</small>
      ) : !player.bot && !player.connected ? (
        <small>{awayNote(player)}</small>
      ) : (
        <span className="pips" role="img" aria-label={`サイコロ${dice}個`}>
          {Array.from({ length: full }, (_, i) => (
            <i key={i} data-gone={i >= dice} />
          ))}
        </span>
      )}
    </li>
  );
}

/** The bid to beat, as big as it gets. */
function Standing({ view, last, total, waited }: { view: RoomView; last?: Spoken; total: number; waited?: PlayerView }) {
  const joker = view.options.joker === 1;
  const bidder = view.players.find((p) => p.id === last?.by);
  return (
    <div className="standing">
      {last ? (
        <>
          <p className="standing-by">
            {bidder?.avatar} {last.by === view.you ? "あなた" : bidder?.name}の予想
          </p>
          <p className="standing-bid" id="bid" data-daring={chance(last, total, joker) < DARING}>
            <Die face={last.face} joker={joker} />
            <b>{last.count}</b>
          </p>
          <p className="standing-note">
            全{total}個のうち<wbr />
            {last.count}個以上
          </p>
        </>
      ) : (
        <>
          <p className="standing-open">{waited?.id === view.you ? "あなたから!" : `${waited?.name ?? ""} から`}</p>
          <p className="standing-note">サイコロは全部で{total}個</p>
        </>
      )}
    </div>
  );
}

/** Neighbours sit close, so a tap puts the cup back over the dice. */
function Hand({ dice, joker, hidden, onToggle }: { dice: number[]; joker: boolean; hidden: boolean; onToggle: () => void }) {
  const [rolling, setRolling] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setRolling(false), SHAKE_MS);
    return () => clearTimeout(timer);
  }, []);
  const covered = rolling || hidden;
  const hint = joker && dice.includes(1) ? "★はどの目にもなる・タップで隠す" : "タップで隠す";
  return (
    <button type="button" className="hand" style={{ "--dice": dice.length } as CSSProperties} data-rolling={rolling} data-covered={covered} aria-pressed={hidden} aria-label="自分のサイコロを隠す" onClick={onToggle}>
      <span className="hand-dice">{!covered && dice.map((die, i) => <Die key={i} face={die} joker={joker} />)}</span>
      <i className="cup" />
      <small>{rolling ? "" : hidden ? "タップで見る" : hint}</small>
    </button>
  );
}

function Picker({
  view,
  last,
  total,
  acting,
  prompt,
  mayCutIn,
  onMove,
}: {
  view: RoomView;
  last: Spoken | null;
  total: number;
  acting: boolean;
  prompt: string;
  mayCutIn: boolean;
  onMove: (move: Choice) => void;
}) {
  const joker = view.options.joker === 1;
  const lowest = lowestFace(joker);
  const first = smallestRaise(last, total, joker);
  const [face, setFace] = useState(first?.face ?? FACES);
  /** The number asked for. A lower face may take more. An opening bid of one would only waste taps. */
  const [wanted, setWanted] = useState(last && first ? first.count : Math.ceil(total / 8));
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent) return;
    const timer = setTimeout(() => setSent(false), RETRY_MS);
    return () => clearTimeout(timer);
  }, [sent]);

  const pick: Bid = { face, count: Math.max(wanted, leastCount(face, last)) };
  const may = (bid: Bid) => acting && !sent && isRaise(bid, last, total, joker);
  const move = (choice: Choice) => {
    setSent(true);
    onMove(choice);
  };
  const step = (by: 1 | -1) => (
    <button type="button" aria-label={by > 0 ? "ふやす" : "へらす"} disabled={!may({ ...pick, count: pick.count + by })} onClick={() => setWanted(pick.count + by)}>
      {by > 0 ? "+" : "−"}
    </button>
  );

  return (
    <div className="picker" data-acting={acting}>
      {acting && first ? (
        <>
          <div className="faces" role="radiogroup" aria-label="目">
            {Array.from({ length: FACES + 1 - lowest }, (_, i) => lowest + i).map((f) => (
              <button
                type="button"
                key={f}
                role="radio"
                aria-checked={f === face}
                disabled={!may({ face: f, count: Math.max(wanted, leastCount(f, last)) })}
                onClick={() => setFace(f)}
              >
                <Die face={f} joker={joker} />
              </button>
            ))}
          </div>
          <div className="stepper">
            {step(-1)}
            <p>
              <b>{pick.count}</b>個以上
            </p>
            {step(1)}
          </div>
        </>
      ) : (
        <p className="prompt" data-quiet={!acting}>
          {acting ? "これより上は言えない! 勝負するしかない" : prompt}
        </p>
      )}
      <div className="buttons">
        {last && (
          <button
            type="button"
            className="btn btn-doubt"
            disabled={sent || !(acting || (mayCutIn && last.by !== view.you))}
            onClick={() => move({ t: "doubt" })}
          >
            ダウト!
          </button>
        )}
        {last && view.options.exact === 1 && (
          <button type="button" className="btn btn-exact" disabled={sent || !acting} onClick={() => move({ t: "exact" })}>
            ぴったり
          </button>
        )}
        <button type="button" className="btn btn-go" disabled={!may(pick)} onClick={() => move({ t: "bid", ...pick })}>
          {acting && first ? (
            <>
              <Die face={face} joker={joker} />が{pick.count}個!
            </>
          ) : (
            "予想する"
          )}
        </button>
      </div>
    </div>
  );
}

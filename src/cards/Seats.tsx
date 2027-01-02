import type { ReactNode } from "react";
import type { RoomView } from "../game/protocol.ts";

export interface SeatInfo {
  cards: number;
  out: boolean;
  note: ReactNode;
  /** Somebody else is after them. */
  target?: boolean;
}

/** Everybody else, in the order the turn reaches them after you. */
export function Seats({
  view: { players, you, waitingFor },
  seats,
}: {
  view: RoomView;
  seats: Record<string, SeatInfo>;
}) {
  const seated = players.filter((p) => p.id in seats);
  const mine = seated.findIndex((p) => p.id === you);
  return (
    <ul className="seats">
      {[...seated.slice(mine + 1), ...seated.slice(0, Math.max(0, mine))].map(({ id, avatar, name, bot, connected, auto }) => {
        const { cards, out, note, target } = seats[id];
        return (
          <li key={id} className="seat" data-seat={id} data-active={waitingFor.includes(id)} data-target={target} data-out={out}>
            <span className="seat-face">
              {avatar}
              {!out && (
                <b className="seat-count" data-low={cards <= 2}>
                  {cards}
                </b>
              )}
            </span>
            <span className="seat-name">{name}</span>
            <span className="seat-note">{!bot && !connected ? (auto ? "CPU代行中" : "通信中…") : note}</span>
          </li>
        );
      })}
    </ul>
  );
}

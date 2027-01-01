import { useState } from "react";
import { type Card, cardMark, isJoker, rankLabel, rankOf, SUIT_MARKS, suitOf } from "../../cards/cards.ts";
import { Hand } from "../../cards/Hand.tsx";
import { Seats } from "../../cards/Seats.tsx";
import "../../cards/table.css";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { Board } from "./Board.tsx";
import { type SeatView, sevens, type SevensMove, type SevensView } from "./rules.ts";
import "./style.css";

export function SevensScreen({ client, snapshot, view, table }: ScreenProps<"sevens">) {
  const [picked, setPicked] = useState<Card | null>(null);
  const [target, setTarget] = useState<Card | null>(null);
  const { you, waitingFor, deadline, turn, turnAt } = view;
  const { seats, hand, rows, spots, fresh } = table;
  const mine: SeatView | undefined = seats[you];
  const waited = waitingFor.includes(you);
  const acting = waited && !snapshot.busy;

  const chosen = picked !== null && hand.includes(picked) ? picked : null;
  const joker = chosen !== null && isJoker(chosen);
  const own = spots.filter((c) => hand.includes(c));
  const others = spots.filter((c) => !hand.includes(c));
  const aim = joker ? (target !== null && others.includes(target) ? target : null) : chosen !== null && own.includes(chosen) ? chosen : null;
  const playable = new Set(hand.filter((c) => own.includes(c) || (isJoker(c) && others.length > 0)));
  const stuck = acting && playable.size === 0;

  const submit = (move: SevensMove) => {
    client.send({ t: "move", move });
    setPicked(null);
    setTarget(null);
  };

  return (
    <div className="table">
      <Seats
        view={view}
        seats={Object.fromEntries(
          Object.entries(seats).map(([id, { cards, passes, place, fallen }]) => [
            id,
            { cards, out: place !== null, note: fallen ? "脱落" : place !== null ? `${place}位` : <Passes left={passes} of={view.options.passes} /> },
          ]),
        )}
      />

      <div className="center">
        <Board
          rows={rows}
          spots={spots}
          fresh={fresh}
          mine={new Set(acting ? (joker ? others : own) : [])}
          aim={aim}
          // The first four wait until the deal is over.
          after={turn === 0 ? Math.max(0, (turnAt ?? 0) + sevens.eventMs({ type: "deal" }) - client.clock.now()) : 0}
          onPick={joker ? setTarget : setPicked}
        />
      </div>

      <section className="mine" data-seat={mine && you} data-active={acting}>
        {deadline !== null && waited && <Fuse key={deadline} ms={deadline - client.clock.now()} urgentMs={6000} />}
        <p className="prompt">
          {!mine
            ? "次の勝負から参加できます"
            : mine.fallen
              ? "脱落… 残りの勝負を見届けよう"
              : mine.place !== null
                ? `${mine.place}位であがり! みんなの勝負を見届けよう`
                : !acting
                  ? `${view.players.find((p) => p.id === waitingFor[0])?.name ?? ""} の番`
                  : stuck
                    ? mine.passes > 0
                      ? "出せるカードがない… パスしよう"
                      : "パスも、出せるカードもない…"
                    : adviceOn(chosen, aim, table)}
        </p>
        <Hand
          cards={hand}
          selected={new Set(chosen === null ? [] : [chosen])}
          usable={acting ? playable : null}
          round={view.round}
          onToggle={(card) => setPicked(card === chosen ? null : card)}
        />
        <div className="buttons">
          {mine?.place === null && (
            <>
              <button
                type="button"
                className="btn btn-pass"
                data-stuck={stuck}
                disabled={!acting || (mine.passes === 0 && !stuck)}
                onClick={() => submit({ t: "pass" })}
              >
                {mine.passes > 0 ? `パス(あと${mine.passes}回)` : stuck ? "脱落する…" : "パスは終わり"}
              </button>
              <button type="button" className="btn btn-go" disabled={!acting || aim === null} onClick={() => submit({ t: joker ? "joker" : "lay", card: aim! })}>
                出す!
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function adviceOn(chosen: Card | null, aim: Card | null, { spots }: SevensView): string {
  if (chosen === null) return "あなたの番! 明るいカードが出せるよ";
  if (isJoker(chosen)) return aim === null ? "光っている場所をタップ" : `${cardMark(aim)} を持っている人が引き取る`;
  if (aim !== null) return `${cardMark(aim)} を出す?`;
  const next = spots.filter((c) => suitOf(c) === suitOf(chosen)).map((c) => rankLabel(rankOf(c)));
  return `まだ出せない。${SUIT_MARKS[suitOf(chosen)]} のつぎは ${next.join(" か ")}`;
}

function Passes({ left, of }: { left: number; of: number }) {
  return (
    <span className="passes" role="img" aria-label={`パスあと${left}回`}>
      {Array.from({ length: of }, (_, i) => (
        <i key={i} data-used={i >= left} />
      ))}
    </span>
  );
}

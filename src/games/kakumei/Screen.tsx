import { awayNote } from "../../game/away.ts";
import { useState } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import { type Card, SUIT_MARKS } from "../../cards/cards.ts";
import { Hand } from "../../cards/Hand.tsx";
import type { ScreenProps } from "../screens.ts";
import { isFoulFinish, isReversed } from "./engine.ts";
import { rulesOf } from "./options.ts";
import { Pile } from "./Pile.tsx";
import { type Field, type Illegal, legalMoves, resolvePlay } from "./plays.ts";
import type { KakumeiMove, KakumeiView, SeatView } from "./rules.ts";
import "./style.css";

const WHY: Record<Illegal, string> = {
  shape: "この組み合わせは出せない",
  kind: "場と同じ出し方で",
  count: "枚数を合わせて",
  weak: "もっと強いカードで",
  suitLock: "しばり中! マークを合わせて",
  numberLock: "数しばり中! 連番で",
};

/** Cards somebody just handed you, until the next play. */
function useGifts({ hand, laid }: KakumeiView): readonly Card[] {
  const [seen, setSeen] = useState({ hand, laid, gifts: [] as readonly Card[] });
  if (seen.hand !== hand || seen.laid !== laid) {
    const fresh = seen.hand.length ? hand.filter((c) => !seen.hand.includes(c)) : [];
    setSeen({ hand, laid, gifts: fresh.length ? fresh : seen.laid === laid ? seen.gifts : [] });
  }
  return seen.gifts;
}

export function KakumeiScreen({ client, snapshot, view, table }: ScreenProps<"kakumei">) {
  const [picked, setPicked] = useState<ReadonlySet<Card>>(new Set());
  const gifts = useGifts(table);
  const { players, you, waitingFor, deadline } = view;
  const { seats } = table;
  const me = players.find((p) => p.id === you);
  const mine: SeatView | undefined = seats[you];
  const rules = rulesOf(view.options);
  const seated = players.filter((p) => p.id in seats);
  const mySeat = seated.findIndex((p) => p.id === you);
  const others = [...seated.slice(mySeat + 1), ...seated.slice(0, Math.max(0, mySeat))];
  const chosen = table.hand.filter((c) => picked.has(c));
  const reversed = isReversed(table);

  const toggle = (card: Card) => {
    const next = new Set(chosen);
    if (!next.delete(card)) next.add(card);
    setPicked(next);
  };
  const submit = (move: KakumeiMove) => {
    client.send({ t: "move", move });
    setPicked(new Set());
  };

  const acting = !snapshot.busy && waitingFor.includes(you);
  const field: Field = {
    rules,
    top: table.trick.at(-1) ?? null,
    reversed,
    suitLock: table.suitLock,
    numberLock: table.numberLock,
  };
  const choosing = table.owes !== null || table.pending?.by === you;
  const moves = acting && !choosing ? legalMoves(table.hand, field) : null;
  const usable = moves && new Set(moves.flatMap((m) => m.cards));

  return (
    <div className="table" data-revolution={table.revolution}>
      <ul className="seats" data-count={others.length} data-dir={table.dir}>
        {others.map((p) => (
          <Seat key={p.id} player={p} seat={seats[p.id]} active={waitingFor.includes(p.id)} />
        ))}
      </ul>

      <div className="center">
        <div className="signs">
          {table.revolution && <span className="sign sign-crimson">革命中</span>}
          {table.elevenBack && <span className="sign sign-violet">11バック</span>}
          {table.suitLock && (
            <span className="sign sign-steel">
              しばり {table.suitLock.map((s) => SUIT_MARKS[s]).join("")}
            </span>
          )}
          {table.numberLock && <span className="sign sign-steel">数しばり</span>}
          {rules.nineReverse && (
            <span className="sign sign-plain">{table.dir === 1 ? "↻ 右回り" : "↺ 左回り"}</span>
          )}
        </div>
        <Pile plays={table.trick} laid={table.laid} />
        <p className="order">
          {reversed ? "3 が最強" : "2 が最強"}
          <span>{reversed ? "2 ‹ A ‹ K … 4 ‹ 3" : "3 ‹ 4 … K ‹ A ‹ 2"}</span>
        </p>
      </div>

      <section className="mine" data-active={acting}>
        {deadline !== null && acting && (
          <Fuse key={deadline} ms={deadline - client.clock.now()} urgentMs={6000} />
        )}
        <Actions
          view={view}
          table={table}
          field={field}
          mine={mine}
          chosen={chosen}
          acting={acting}
          stuck={moves?.length === 0}
          onSubmit={submit}
        />
        <Hand
          cards={table.hand}
          selected={new Set(chosen)}
          usable={usable}
          gifts={gifts}
          round={view.round}
          onToggle={toggle}
        />
        {me && mine && <MyPlate player={me} seat={mine} />}
      </section>
    </div>
  );
}

function Seat({ player, seat, active }: { player: PlayerView; seat: SeatView; active: boolean }) {
  const { cards, passed, title, place, fallen } = seat;
  const offline = !player.bot && !player.connected;
  return (
    <li
      className="seat"
      data-seat={player.id}
      data-active={active}
      data-out={place !== null || fallen}
      data-passed={passed}
    >
      <span className="seat-face">
        {player.avatar}
        {place === null && !fallen && (
          <b className="seat-count" data-low={cards <= 3}>
            {cards}
          </b>
        )}
      </span>
      <span className="seat-name">{player.name}</span>
      <span className="seat-note">
        {fallen
          ? "最下位"
          : place !== null
            ? `${place}位`
            : passed
              ? "パス"
              : offline
                ? awayNote(player)
                : (title ?? "")}
      </span>
    </li>
  );
}

function MyPlate({ player, seat }: { player: PlayerView; seat: SeatView }) {
  return (
    <div className="plate" data-seat={player.id}>
      <span>{player.avatar}</span>
      <b>{player.name}</b>
      {seat.title && <span className="plate-title">{seat.title}</span>}
      <span className="plate-count">残り {seat.cards}枚</span>
    </div>
  );
}

function Actions({
  view,
  table,
  field,
  mine,
  chosen,
  acting,
  stuck,
  onSubmit,
}: {
  view: RoomView;
  table: KakumeiView;
  field: Field;
  mine: SeatView | undefined;
  chosen: Card[];
  acting: boolean;
  stuck: boolean;
  onSubmit: (move: KakumeiMove) => void;
}) {
  const nameOf = (id: string | undefined) => view.players.find((p) => p.id === id)?.name ?? "";

  if (!mine) return <p className="prompt">次の勝負から参加できます</p>;
  if (mine.fallen) return <p className="prompt">次こそ下剋上!</p>;
  if (mine.place) return <p className="prompt">{mine.place}位で上がり! みんなの勝負を見届けよう</p>;
  if (!acting) {
    const waiting = view.waitingFor.filter((id) => id !== view.you).map(nameOf);
    return (
      <p className="prompt prompt-quiet">
        {waiting.length
          ? `${waiting.join("・")} ${table.phase === "exchange" ? "がカードを選択中…" : "の番"}`
          : "…"}
      </p>
    );
  }

  if (table.owes) {
    const { to, count } = table.owes;
    return (
      <>
        <p className="prompt">
          {nameOf(to)} に渡すカードを{count}枚えらぶ
        </p>
        <div className="buttons">
          <button
            type="button"
            className="btn btn-go"
            disabled={chosen.length !== count}
            onClick={() => onSubmit({ t: "choose", cards: chosen })}
          >
            渡す({chosen.length}/{count})
          </button>
        </div>
      </>
    );
  }

  if (table.pending) {
    const { kind, to, max } = table.pending;
    const give = kind === "give";
    return (
      <>
        <p className="prompt">
          {give ? `7渡し! ${nameOf(to)} に` : "10捨て! "}
          {max}枚まで{give ? "渡せる" : "捨てられる"}
        </p>
        <div className="buttons">
          <button
            type="button"
            className="btn btn-go"
            disabled={chosen.length > max}
            onClick={() => onSubmit({ t: "choose", cards: chosen })}
          >
            {chosen.length === 0
              ? give
                ? "渡さない"
                : "捨てない"
              : `${chosen.length}枚 ${give ? "渡す" : "捨てる"}`}
          </button>
        </div>
      </>
    );
  }

  const play = chosen.length ? resolvePlay(chosen, field) : null;
  const refused = typeof play === "string" ? WHY[play] : null;
  const foul =
    play !== null &&
    typeof play !== "string" &&
    chosen.length === table.hand.length &&
    isFoulFinish(play, field.rules, field.reversed);
  return (
    <>
      <p className="prompt" data-warn={foul || refused !== null}>
        {foul
          ? "反則上がりで最下位になるよ!"
          : (refused ??
            (stuck ? "出せるカードがない…" : field.top ? "あなたの番!" : "あなたの番! 好きなカードを出そう"))}
      </p>
      <div className="buttons">
        <button
          type="button"
          className="btn btn-pass"
          data-stuck={stuck}
          disabled={!field.top}
          onClick={() => onSubmit({ t: "pass" })}
        >
          パス
        </button>
        <button
          type="button"
          className="btn btn-go"
          disabled={play === null || typeof play === "string"}
          onClick={() => onSubmit({ t: "play", cards: chosen })}
        >
          出す!
        </button>
      </div>
    </>
  );
}

import type { ReactNode } from "react";
import { CardFace } from "../../cards/CardFace.tsx";
import { type Card, cardName } from "../../cards/cards.ts";
import { Seats } from "../../cards/Seats.tsx";
import "../../cards/table.css";
import type { RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { scoreOf } from "./hand.ts";
import { BETS, type BlackjackMove, type BlackjackView, type Outcome, type SeatView, START_CHIPS } from "./rules.ts";
import { signed } from "./stage.ts";
import "./style.css";

const OUTCOME_NAMES: Record<Outcome, string> = {
  blackjack: "BJ!",
  win: "勝ち",
  push: "引き分け",
  lose: "負け",
  bust: "バースト",
};

/** What a hand adds up to, as a player would say it. */
function totalOf(hand: readonly Card[]): string {
  if (!hand.length) return "";
  if (hand.length === 2 && scoreOf(hand).total === 21) return "BJ";
  const { total, soft } = scoreOf(hand);
  if (total > 21) return "バースト";
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}

/** How the latest hand went, left on the table until the next deal. */
const resultOf = ({ outcome, net }: SeatView) => (outcome && net !== null ? `${OUTCOME_NAMES[outcome]} ${signed(net)}` : null);

function noteOn(seat: SeatView, phase: BlackjackView["phase"]): ReactNode {
  if (phase === "bet") return seat.bet ? `${seat.bet}賭け` : seat.chips < BETS[0] ? "チップ切れ" : (resultOf(seat) ?? "考え中…");
  const result = resultOf(seat);
  if (result) return result;
  if (seat.hand.length) return `${totalOf(seat.hand)} ・${seat.bet}`;
  return "お休み";
}

export function BlackjackScreen({ client, snapshot, view, table }: ScreenProps<"blackjack">) {
  const { you, waitingFor, deadline } = view;
  const { seats, dealer, phase, hand, hands, at, bets, canDouble } = table;
  const mine: SeatView | undefined = seats[you];
  const waited = waitingFor.includes(you);
  const acting = waited && !snapshot.busy;
  const name = (id: string) => view.players.find((p) => p.id === id)?.name ?? "";
  const shown = dealer.filter((c): c is Card => c !== null);
  const watched = at !== null && at !== you ? at : null;

  const submit = (move: BlackjackMove) => client.send({ t: "move", move });

  return (
    <div className="table">
      <Seats
        view={view}
        seats={Object.fromEntries(
          Object.entries(seats).map(([id, seat]) => [
            id,
            {
              cards: seat.chips,
              out: seat.chips + seat.bet < BETS[0] && (phase !== "play" || !seat.hand.length),
              note: noteOn(seat, phase),
            },
          ]),
        )}
      />

      <div className="center">
        <p className="bj-round">
          {hand}/{hands}回戦
        </p>
        <div className="dealer">
          <span className="bj-label">ディーラー {shown.length > 0 && <b>{dealer.includes(null) ? `${totalOf(shown)} + ?` : totalOf(shown)}</b>}</span>
          <Cards cards={dealer} />
        </div>
        {watched !== null && (
          <div className="bj-watched">
            <span className="bj-label">
              {name(watched)} <b>{totalOf(seats[watched].hand)}</b>
            </span>
            <Cards cards={seats[watched].hand} small />
          </div>
        )}
      </div>

      <section className="mine" data-seat={mine && you} data-active={acting}>
        {deadline !== null && waited && <Fuse key={deadline} ms={deadline - client.clock.now()} urgentMs={6000} />}
        <p className="prompt">{promptFor(view, table, acting, name)}</p>
        <div className="bj-mine">
          <span className="bj-label">
            {mine && (
              <>
                チップ <b>{mine.chips}</b>
                {mine.bet > 0 && <> ・ 賭け <b>{mine.bet}</b></>}
                {mine.hand.length > 0 && <> ・ <b className="bj-total">{totalOf(mine.hand)}</b></>}
                {mine.net !== null && <> ・ <b className="bj-net" data-sign={Math.sign(mine.net)}>{signed(mine.net)}</b></>}
              </>
            )}
          </span>
          <Cards cards={mine?.hand ?? []} />
        </div>
        <div className="buttons">
          {phase === "bet" && bets.length > 0 &&
            BETS.map((amount) => (
              <button
                key={amount}
                type="button"
                className="btn btn-go"
                disabled={!acting || !bets.includes(amount)}
                onClick={() => submit({ t: "bet", amount })}
              >
                {amount}
              </button>
            ))}
          {phase === "play" && at === you && (
            <>
              <button type="button" className="btn" disabled={!acting || !canDouble} onClick={() => submit({ t: "double" })}>
                ダブル
              </button>
              <button type="button" className="btn" disabled={!acting} onClick={() => submit({ t: "stand" })}>
                スタンド
              </button>
              <button type="button" className="btn btn-go" disabled={!acting} onClick={() => submit({ t: "hit" })}>
                ヒット
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function promptFor(view: RoomView, table: BlackjackView, acting: boolean, name: (id: string) => string): string {
  const mine = table.seats[view.you];
  if (!mine) return "次のゲームから参加できます";
  if (table.phase !== "bet" && mine.outcome) return OUTCOME_NAMES[mine.outcome];
  if (table.phase === "over") return "決着!";
  if (table.phase === "bet") {
    if (table.bets.length) return acting ? `いくら賭ける? ${table.hand}/${table.hands}回戦` : "配る準備をしています…";
    if (mine.bet) return "みんなが賭けるのを待っています…";
    return "チップ切れ… 残りの勝負を見届けよう";
  }
  if (table.at === view.you) return acting ? "ヒット? スタンド?" : "…";
  if (!mine.hand.length) return "この回はお休み";
  return table.at ? `${name(table.at)} の番` : "ディーラーの番";
}

function Cards({ cards, small = false }: { cards: readonly (Card | null)[]; small?: boolean }) {
  return (
    <div className="bj-cards" data-small={small}>
      {cards.map((card, i) =>
        card === null ? (
          <span key={i} className="card card-back" aria-label="伏せたカード" />
        ) : (
          <span key={i} className="bj-card" aria-label={cardName(card)}>
            <CardFace card={card} />
          </span>
        ),
      )}
    </div>
  );
}

export function BlackjackRecap({ view, table }: Pick<ScreenProps<"blackjack">, "view" | "table">) {
  const rows = view.players
    .filter((p) => p.id in table.seats)
    .map((p) => ({ ...p, chips: table.seats[p.id].chips }))
    .sort((a, b) => b.chips - a.chips);
  return (
    <ul className="recap-blackjack">
      {rows.map(({ id, avatar, name, chips }) => (
        <li key={id} data-you={id === view.you}>
          <span>
            {avatar} {name}
          </span>
          <b>
            {chips}チップ <small>({signed(chips - START_CHIPS)})</small>
          </b>
        </li>
      ))}
    </ul>
  );
}

import { awayNote } from "../../game/away.ts";
import { useState } from "react";
import type { PlayerView, RoomView } from "../../game/protocol.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { type Card, COLOR_MARKS, COLOR_NAMES, COLORS, isWild, valueOf } from "./cards.ts";
import { Hand } from "./Hand.tsx";
import { rulesOf } from "./options.ts";
import { Pile } from "./Pile.tsx";
import { type Field, type Illegal, resolvePlay, usableCards } from "./plays.ts";
import type { RasuichiMove, RasuichiView, SeatView } from "./rules.ts";
import "./style.css";

const WHY: Record<Illegal, string> = {
  single: "1枚ずつ出そう",
  mixed: "同じ数字でそろえて",
  drawnOnly: "出せるのは、いま引いたカードだけ",
  penalty: "ドローカードを重ねるか、引くか",
  noMatch: "色か数字を合わせて",
  symbolFinish: "記号ではあがれない! 1枚引こう",
  jumpIn: "割り込めるのは、場とまったく同じカードだけ",
};

/** What this player can do right now. */
type Mode = "watch" | "turn" | "jumpIn";

type Props = ScreenProps<"rasuichi">;

/** Nothing on the table outlives its round. */
export function RasuichiScreen(props: Props) {
  return <Table key={props.view.round} {...props} />;
}

/** Cards that joined the hand since the last play. */
function useGifts(hand: readonly Card[], lastPlay: number): readonly Card[] {
  const [seen, setSeen] = useState<{ hand: readonly Card[]; lastPlay: number; gifts: readonly Card[] }>({
    hand,
    lastPlay,
    gifts: [],
  });
  if (hand === seen.hand && lastPlay === seen.lastPlay) return seen.gifts;
  // Only additions count: after a trade the whole hand is new.
  const grew = seen.hand.length > 0 && seen.hand.every((c) => hand.includes(c));
  const fresh = grew ? hand.filter((c) => !seen.hand.includes(c)) : [];
  const gifts = fresh.length || lastPlay !== seen.lastPlay ? fresh : seen.gifts;
  setSeen({ hand, lastPlay, gifts });
  return gifts;
}

function Table({ client, snapshot, view, table }: Props) {
  const [picked, setPicked] = useState<readonly Card[]>([]);
  const [armed, setArmed] = useState(false);
  const [choosingColor, setChoosingColor] = useState(false);
  /** Whose forgotten call this player has already shouted about. */
  const [shoutedAt, setShoutedAt] = useState<string | null>(null);
  const gifts = useGifts(table.hand, table.pile.at(-1)!.key);
  const { busy, status } = snapshot;
  const { players, you } = view;
  const { seats } = table;
  const rules = rulesOf(view.options);
  const playerOf = (id: string) => players.find((p) => p.id === id)!;
  const at = seats.findIndex((s) => s.id === you);
  const mySeat = seats.find((s) => s.id === you);
  const others = [...seats.slice(at + 1), ...seats.slice(0, Math.max(0, at))];
  // Tap order matters: the last card of a set decides the colour.
  const chosen = picked.filter((c) => table.hand.includes(c));

  const myTurn = view.waitingFor.includes(you);
  const acting = !busy && myTurn;
  // The turn can slip away (a jump-in, the clock) with the colours still open.
  if (choosingColor && !myTurn) setChoosingColor(false);
  // A shout may be lost to a pause or a dropped line; offer the button again.
  if (shoutedAt !== null && (shoutedAt !== table.uncalled || view.paused || status !== "online"))
    setShoutedAt(null);
  const field: Field = {
    rules,
    top: table.top,
    color: table.color,
    penalty: table.penalty?.kind ?? null,
    drawn: table.drawn,
    jumping: !myTurn,
  };
  const mayPlay =
    !busy && !table.swapper && (myTurn || (rules.jumpIn && !table.penalty));
  const playable = mayPlay ? usableCards(table.hand, field) : null;
  const mode: Mode = acting ? "turn" : playable?.size ? "jumpIn" : "watch";
  const usable = mode === "watch" ? null : playable;

  const send = (move: RasuichiMove) => {
    client.send({ t: "move", move });
    setPicked([]);
    setArmed(false);
    setChoosingColor(false);
  };
  const toggle = (card: Card) => {
    setChoosingColor(false);
    if (chosen.includes(card)) return setPicked(chosen.filter((c) => c !== card));
    // A card that cannot join the set starts a new one.
    const joins = rules.multi && chosen.length > 0 && valueOf(chosen[0]) === valueOf(card);
    setPicked(joins ? [...chosen, card] : [card]);
  };
  const shout = (move: RasuichiMove) => {
    client.send({ t: "move", move });
    setShoutedAt(table.uncalled);
  };
  const mayShout = table.uncalled !== null && shoutedAt !== table.uncalled;
  const draw = () => send({ t: "draw" });
  const canDraw = acting && !table.swapper && table.drawn === null;

  return (
    <div className="table" data-color={table.color}>
      <ul className="seats" data-count={others.length}>
        {others.map((s) => (
          <Seat key={s.id} seat={s} player={playerOf(s.id)} active={view.waitingFor.includes(s.id)} />
        ))}
      </ul>

      <div className="center">
        <svg className="orbit" data-dir={table.dir} viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="92" />
          <path d="m100 0 14 8-14 8zM100 200l-14-8 14-8z" />
        </svg>
        <button
          type="button"
          id="deck"
          className="deck"
          aria-label="山札から引く"
          data-ready={canDraw && usable?.size === 0}
          disabled={!canDraw}
          onClick={draw}
        >
          <span className="card-back" />
        </button>
        <Pile plays={table.pile} color={table.color} />
        <p className="current" data-color={table.color}>
          <span>{COLOR_MARKS[table.color]}</span>
          {COLOR_NAMES[table.color]}
        </p>
        {table.penalty && <p className="owed">+{table.penalty.count}</p>}
        {mayShout && !busy && table.uncalled !== you && mySeat && (
          <button type="button" className="shout shout-catch" onClick={() => shout({ t: "catch" })}>
            言ってない!
          </button>
        )}
        {mayShout && table.uncalled === you && (
          <button type="button" className="shout" onClick={() => shout({ t: "call" })}>
            ラスイチ!
          </button>
        )}
      </div>

      <section className="mine" data-active={acting}>
        {view.deadline !== null && acting && (
          <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} urgentMs={6000} />
        )}
        <Actions
          view={view}
          table={table}
          field={field}
          mySeat={mySeat}
          chosen={chosen}
          mode={mode}
          stuck={usable?.size === 0}
          armed={armed}
          choosingColor={choosingColor}
          onArm={setArmed}
          onChooseColor={setChoosingColor}
          onSend={send}
        />
        <Hand
          cards={table.hand}
          selected={chosen}
          usable={usable}
          gifts={gifts}
          onToggle={toggle}
        />
        <MyPlate player={playerOf(you)} cards={table.hand.length} />
      </section>
      <div id="flights" className="flights" />
    </div>
  );
}

function Seat({ seat, player, active }: { seat: SeatView; player: PlayerView; active: boolean }) {
  const offline = !player.bot && !player.connected;
  const { place, cards } = seat;
  const { points } = player;
  return (
    <li className="seat" data-seat={player.id} data-active={active} data-out={place !== null}>
      <span className="seat-face">
        {player.avatar}
        {place === null && (
          <b key={cards} className="seat-count" data-low={cards === 1}>
            {cards}
          </b>
        )}
      </span>
      <span className="seat-name">{player.name}</span>
      <span className="seat-note">
        {place !== null ? `${place}位` : offline ? awayNote(player) : points ? `${points}点` : ""}
      </span>
    </li>
  );
}

function MyPlate({ player, cards }: { player: PlayerView; cards: number }) {
  return (
    <div className="plate" data-seat={player.id}>
      <span>{player.avatar}</span>
      <b>{player.name}</b>
      {player.points > 0 && <span className="plate-points">{player.points}点</span>}
      <span className="plate-count">残り {cards}枚</span>
    </div>
  );
}

function Actions({
  view,
  table,
  field,
  mySeat,
  chosen,
  mode,
  stuck,
  armed,
  choosingColor,
  onArm,
  onChooseColor,
  onSend,
}: {
  view: RoomView;
  table: RasuichiView;
  field: Field;
  mySeat: SeatView | undefined;
  chosen: readonly Card[];
  mode: Mode;
  stuck: boolean;
  armed: boolean;
  choosingColor: boolean;
  onArm: (on: boolean) => void;
  onChooseColor: (on: boolean) => void;
  onSend: (move: RasuichiMove) => void;
}) {
  const playerOf = (id: string) => view.players.find((p) => p.id === id)!;

  if (!mySeat) return <p className="prompt">次の勝負から参加できます</p>;
  if (mySeat.place) return <p className="prompt">{mySeat.place}位であがり! みんなの勝負を見届けよう</p>;
  if (mode === "watch") {
    const waiting = view.waitingFor.filter((id) => id !== view.you).map((id) => playerOf(id).name);
    return (
      <p className="prompt prompt-quiet">
        {waiting.length ? `${waiting.join("・")} ${table.swapper ? "が交換相手を選択中…" : "の番"}` : "…"}
      </p>
    );
  }

  if (table.swapper === view.you)
    return (
      <>
        <p className="prompt">7で交換! 誰の手札とかえる?</p>
        <div className="trades">
          {table.seats
            .filter((s) => s.id !== view.you && s.place === null)
            .map(({ id, cards }) => (
              <button type="button" key={id} className="btn" onClick={() => onSend({ t: "swap", to: id })}>
                {playerOf(id).avatar} {playerOf(id).name} <small>{cards}枚</small>
              </button>
            ))}
        </div>
      </>
    );

  const play = chosen.length ? resolvePlay(chosen, field, table.hand.length) : null;
  const legal = Array.isArray(play);
  const left = table.hand.length - chosen.length;
  const submit = (color?: (typeof COLORS)[number]) =>
    onSend({ t: "play", cards: [...chosen], color, call: armed });

  if (choosingColor && legal)
    return (
      <>
        <p className="prompt">何色にする?</p>
        <div className="colors">
          {COLORS.map((c) => (
            <button
              type="button"
              key={c}
              data-color={c}
              aria-label={COLOR_NAMES[c]}
              onClick={() => submit(c)}
            >
              <span>{COLOR_MARKS[c]}</span>
              {COLOR_NAMES[c]}
            </button>
          ))}
        </div>
      </>
    );

  const { penalty, drawn } = table;
  const refused = typeof play === "string" ? WHY[play] : null;
  const prompt =
    refused ??
    (mode === "jumpIn"
      ? "同じカードを持ってる! 割り込める"
      : penalty
        ? stuck
          ? `+${penalty.count} をくらった…`
          : `+${penalty.count}! 重ねて次へ回せる`
        : drawn !== null
          ? "引いたカードが出せる!"
          : stuck
            ? "出せるカードがない… 1枚引こう"
            : "あなたの番!");
  // The last card needs no colour, so do not hold up the finish.
  const needsColor = legal && isWild(chosen[0]) && left > 0;
  const trading = field.rules.sevenZero && legal && (valueOf(chosen[0]) === 7 || valueOf(chosen[0]) === 0);
  return (
    <>
      <p className="prompt" data-warn={refused !== null}>
        {prompt}
      </p>
      {field.rules.call && legal && left === 1 && !trading && (
        <button type="button" className="arm" aria-pressed={armed} onClick={() => onArm(!armed)}>
          {armed ? "「ラスイチ!」と言って出す" : "「ラスイチ!」を言う?"}
        </button>
      )}
      <div className="buttons">
        {mode === "turn" &&
          (drawn !== null ? (
            <button type="button" className="btn btn-pass" onClick={() => onSend({ t: "pass" })}>
              出さない
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-pass"
              data-stuck={stuck}
              onClick={() => onSend({ t: "draw" })}
            >
              {penalty ? `${penalty.count}枚引く` : "引く"}
            </button>
          ))}
        {mode === "turn" && penalty?.challengeable && (
          <button type="button" className="btn btn-dare" onClick={() => onSend({ t: "challenge" })}>
            チャレンジ!
          </button>
        )}
        <button
          type="button"
          className="btn btn-go"
          disabled={!legal}
          onClick={() => (needsColor ? onChooseColor(true) : submit())}
        >
          {mode === "jumpIn" ? "割り込む!" : chosen.length > 1 ? `${chosen.length}枚 出す!` : "出す!"}
        </button>
      </div>
    </>
  );
}

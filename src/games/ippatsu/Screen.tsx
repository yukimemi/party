import { useState } from "react";
import { usePrefs } from "../../prefs.ts";
import { Fuse } from "../../ui/Fuse.tsx";
import type { ScreenProps } from "../screens.ts";
import { Board } from "./Board.tsx";
import { Hand } from "./Hand.tsx";
import { rulesFrom } from "./options.ts";
import { OutcomeSheet } from "./Outcome.tsx";
import { type Outlook, outlookOf } from "./outlook.ts";
import type { ClaimView, IppatsuMove, IppatsuView, SeatView } from "./rules.ts";
import { countKinds, shantenOf, waitsOf } from "./shape.ts";
import "./style.css";
import { TileFace, TileSheet } from "./Tile.tsx";
import { doraOf, EAST, type Kind, kindName, kindOf, type Tile } from "./tiles.ts";
import { isConcealed } from "./yaku.ts";

type Send = (move: IppatsuMove) => void;

/** From here on the time limit is worth a fright. */
const URGENT_MS = 6000;

export function IppatsuScreen({ client, snapshot, view, table }: ScreenProps<"ippatsu">) {
  const { assist, showYaku } = usePrefs();
  const [chosen, setPicked] = useState<Tile | null>(null);
  const [declaring, setDeclaring] = useState(false);
  const { busy } = snapshot;
  // Whoever threw the newest tile is done, even if the next turn has yet to show.
  const waitingFor = view.waitingFor.filter((id) => id !== table.latest);
  const { hand, drawn, options, claim } = table;
  const held = drawn === null ? hand : [...hand, drawn];
  const picked = chosen !== null && held.includes(chosen) ? chosen : null;
  const acting = !busy && options !== null;
  const me = table.seats.find((s) => s.id === view.you);
  const canDeclare = acting && options.riichi.length > 0;
  if (declaring && !canDeclare) setDeclaring(false);

  const usable = acting
    ? new Set(
        me?.riichi ? [drawn!] : declaring ? options.riichi : held.filter((t) => !options.barred.includes(kindOf(t))),
      )
    : null;

  const tell: Send = (move) => client.send({ t: "move", move });
  const send: Send = (move) => {
    tell(move);
    setPicked(null);
    setDeclaring(false);
  };
  const tap = (tile: Tile) => {
    if (!usable?.has(tile)) return setPicked(picked === tile ? null : tile);
    if (picked !== tile) return setPicked(tile);
    send({ t: "discard", tile, riichi: declaring });
  };
  const dora = table.indicators.map((t) => doraOf(t, table.seats.length));

  // The hand as it stands, or as it would be once the picked tile is gone.
  const full = held.length % 3 === 2;
  const gone = full ? (me?.riichi ? drawn : picked) : null;
  const rest = gone === null ? hand : held.filter((t) => t !== gone);
  const waits = me && rest.length % 3 === 1 ? waitsOf(rest, me.melds.length, me.melds.flatMap((m) => m.tiles)) : [];
  const won = options?.tsumo && (gone === null || me?.riichi) ? drawn : null;
  const outlook =
    me &&
    outlookOf({
      hand: won !== null || (gone === null && !waits.length) ? held : rest,
      melds: me.melds,
      waits,
      won,
      seatWind: me.wind,
      roundWind: EAST + table.wind,
      riichi: me.riichi,
      dora,
      norths: me.norths.length,
      rules: rulesFrom(view.options),
    });
  const deal = `${view.round}:${table.wind}:${table.dealer}:${table.honba}`;

  return (
    <div className="table">
      <TileSheet />
      <Board view={view} table={table} waitingFor={waitingFor} spotlight={picked === null ? null : kindOf(picked)} />
      <section className="mine" data-active={!busy && (acting || claim !== null)}>
        {view.deadline !== null && !busy && (
          <Fuse key={view.deadline} ms={view.deadline - client.clock.now()} urgentMs={URGENT_MS} />
        )}
        {assist && me && (
          <Hint table={table} me={me} held={held} gone={gone} waits={waits} yakuless={outlook?.yakuless ?? false} />
        )}
        {showYaku && outlook && <YakuSoFar outlook={outlook} />}
        <div className="actions">
          {claim && !busy ? (
            <Claims key={claim.tile} claim={claim} onSend={send} />
          ) : acting && declaring ? (
            <>
              <p className="prompt">リーチ! 光っている牌を捨てよう</p>
              <button type="button" className="btn btn-pass" onClick={() => setDeclaring(false)}>
                やめる
              </button>
            </>
          ) : acting ? (
            <Turn table={table} picked={picked !== null && (usable?.has(picked) ?? false)} riichi={me?.riichi ?? false} onDeclare={() => setDeclaring(true)} onSend={send} />
          ) : me ? (
            <Waiting waitingFor={waitingFor} busy={busy} names={new Map(view.players.map((p) => [p.id, p.name]))} you={view.you} />
          ) : (
            <p className="prompt prompt-quiet">つぎのゲームから参加できます</p>
          )}
        </div>
        {me && (
          <>
            <Hand tiles={hand} drawn={drawn} picked={picked} usable={usable} numbered={assist} dora={assist ? dora : []} deal={deal} onTap={tap} />
            <button
              type="button"
              className="quiet"
              aria-pressed={table.quiet}
              onClick={() => tell({ t: "quiet", on: !table.quiet })}
            >
              {table.quiet ? "鳴きなし(ロンだけ聞く)" : "鳴きあり"}
            </button>
          </>
        )}
      </section>
      {table.outcome && !busy && <OutcomeSheet view={view} table={table} outcome={table.outcome} onNext={() => tell({ t: "next" })} />}
    </div>
  );
}

function Waiting({
  waitingFor,
  busy,
  names,
  you,
}: {
  waitingFor: readonly string[];
  busy: boolean;
  names: Map<string, string>;
  you: string;
}) {
  const [other] = waitingFor.filter((id) => id !== you);
  return <p className="prompt prompt-quiet">{other ? `${names.get(other)} の番` : waitingFor.length || busy ? "…" : "だれかが考え中…"}</p>;
}

function Turn({
  table: { options, drawn },
  picked,
  riichi,
  onDeclare,
  onSend,
}: {
  table: IppatsuView;
  /** A tile is up and one more tap throws it. */
  picked: boolean;
  riichi: boolean;
  onDeclare: () => void;
  onSend: Send;
}) {
  if (!options) return null;
  const { tsumo, kans, north, nine } = options;
  const canRiichi = options.riichi.length > 0;
  return (
    <>
      {tsumo && (
        <button type="button" className="btn btn-go btn-win" onClick={() => onSend({ t: "tsumo" })}>
          ツモ!
        </button>
      )}
      {canRiichi && (
        <button type="button" className="btn btn-riichi" onClick={onDeclare}>
          リーチ!
        </button>
      )}
      {kans.map((kind) => (
        <button type="button" key={kind} className="btn" onClick={() => onSend({ t: "kan", kind })}>
          カン {kans.length > 1 && kindName(kind)}
        </button>
      ))}
      {north && (
        <button type="button" className="btn" onClick={() => onSend({ t: "north" })}>
          北を抜く
        </button>
      )}
      {nine && (
        <button type="button" className="btn" onClick={() => onSend({ t: "nine" })}>
          九種九牌
        </button>
      )}
      {riichi ? (
        <button type="button" className="btn btn-pass" onClick={() => onSend({ t: "discard", tile: drawn! })}>
          そのまま捨てる
        </button>
      ) : (
        !tsumo &&
        !canRiichi &&
        !kans.length &&
        !north &&
        !nine && <p className="prompt">{picked ? "もう一度タップで捨てる" : "あなたの番! 1枚捨てよう"}</p>
      )}
    </>
  );
}

function Claims({ claim, onSend }: { claim: ClaimView; onSend: Send }) {
  const [choosing, setChoosing] = useState<"pon" | "chi" | null>(null);
  const pick = (type: "pon" | "chi") => {
    const [first, ...others] = claim[type];
    if (others.length) setChoosing(type);
    else onSend({ t: "answer", type, tiles: first });
  };
  if (choosing)
    return (
      <>
        {claim[choosing].map((pair) => (
          <button
            type="button"
            key={pair.join()}
            className="btn btn-pair"
            aria-label={pair.map((t) => kindName(kindOf(t))).join("と")}
            onClick={() => onSend({ t: "answer", type: choosing, tiles: pair })}
          >
            {pair.map((tile) => (
              <TileFace key={tile} tile={tile} />
            ))}
          </button>
        ))}
        <button type="button" className="btn btn-pass" onClick={() => setChoosing(null)}>
          戻る
        </button>
      </>
    );
  return (
    <>
      <span className="offered">
        <TileFace tile={claim.tile} />
      </span>
      {claim.ron && (
        <button type="button" className="btn btn-go btn-win" onClick={() => onSend({ t: "answer", type: "ron" })}>
          ロン!
        </button>
      )}
      {claim.pon.length > 0 && (
        <button type="button" className="btn btn-call" onClick={() => pick("pon")}>
          ポン
        </button>
      )}
      {claim.chi.length > 0 && (
        <button type="button" className="btn btn-call" onClick={() => pick("chi")}>
          チー
        </button>
      )}
      {claim.kan && (
        <button type="button" className="btn btn-call" onClick={() => onSend({ t: "answer", type: "kan" })}>
          カン
        </button>
      )}
      <button type="button" className="btn btn-pass" onClick={() => onSend({ t: "answer", type: "pass" })}>
        スルー
      </button>
    </>
  );
}

/** The yaku in the hand so far. Always one line, so the hand never jumps under a thumb. */
function YakuSoFar({ outlook: { sure, maybe, bonus } }: { outlook: Outlook }) {
  return (
    <p className="yaku-line">
      <b>今の役</b>
      {!sure.length && !maybe.length && <small>まだなし</small>}
      {sure.map(({ name, han }) => (
        <span key={name} className="yaku-chip">
          {name} <small>{han === null ? "役満" : `${han}翻`}</small>
        </span>
      ))}
      {maybe.map(({ name }) => (
        <span key={name} className="yaku-chip" data-maybe="true">
          {name}?
        </span>
      ))}
      {bonus.map(({ name, han }) => (
        <span key={name} className="yaku-bonus">
          {name}
          {han}
        </span>
      ))}
    </p>
  );
}

/** What the hand is waiting for, or would be once the picked tile is gone. */
function Hint({
  table,
  me,
  held,
  gone,
  waits,
  yakuless,
}: {
  table: IppatsuView;
  me: SeatView;
  held: readonly Tile[];
  gone: Tile | null;
  waits: readonly Kind[];
  yakuless: boolean;
}) {
  const { seats, indicators } = table;
  if (!waits.length) {
    const shanten = shantenOf(countKinds(held), me.melds.length);
    return (
      <p className="hint-line">
        {shanten > 0 ? `あと${shanten}枚でテンパイ` : shanten < 0 ? "あがりの形!" : gone === null ? "テンパイ!" : "これを捨てるとテンパイがくずれる"}
      </p>
    );
  }

  const seen = countKinds([
    ...held,
    ...indicators,
    ...seats.flatMap((s) => [
      ...s.norths,
      ...s.melds.flatMap((m) => m.tiles),
      ...s.river.filter((d) => !d.taken).map((d) => d.tile),
    ]),
  ]);
  const spoiled =
    held.length % 3 === 2 && !me.riichi
      ? [...me.river.map((d) => d.tile), ...(gone === null ? [] : [gone])].some((t) => waits.includes(kindOf(t)))
      : table.furiten;
  return (
    <p className="hint-line">
      <b>{gone !== null && !me.riichi ? "捨てると待ち" : "待ち"}</b>
      {waits.map((kind) => (
        <span key={kind} className="hint-wait">
          <TileFace tile={kind * 4 + 1} />
          <small>{Math.max(0, 4 - seen[kind])}枚</small>
        </span>
      ))}
      {spoiled && <em>フリテン</em>}
      {yakuless && <em>{isConcealed(me.melds) ? "役なし(リーチかツモで)" : "役なし"}</em>}
    </p>
  );
}

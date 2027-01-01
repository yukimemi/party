import { useEffect, useRef, useState } from "react";
import { playTap } from "../../audio/effects.ts";
import { getAudio } from "../../audio/engine.ts";
import { type Card, cardMark, isJoker, rankOf } from "../../cards/cards.ts";
import { CardFace } from "../../cards/CardFace.tsx";
import { Hand } from "../../cards/Hand.tsx";
import { Seats } from "../../cards/Seats.tsx";
import "../../cards/table.css";
import { Fuse } from "../../ui/Fuse.tsx";
import type { RoomClient } from "../../net/roomClient.ts";
import type { ScreenProps } from "../screens.ts";
import { Fan } from "./Fan.tsx";
import { Heap } from "./Heap.tsx";
import { type BabaMove, type BabaView, pairUp } from "./rules.ts";
import "./style.css";

/** A finger slides faster than anybody needs to hear about. */
const TOUCH_MS = 130;
/** How long after a draw it is still worth showing. */
const FRESH_MS = 1500;

/** The card under your finger, and a way to tell the room now and then. */
function useTouch(client: RoomClient, hand: string, only: boolean) {
  const [touch, setTouch] = useState<{ hand: string; nth: number } | null>(null);
  const timer = useRef(0);
  const sentAt = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), [hand]);
  // A hand that has moved on, or been mixed up, needs a fresh choice.
  const nth = touch?.hand === hand ? touch.nth : only ? 0 : null;
  const slide = (to: number) => {
    if (to === nth) return;
    setTouch({ hand, nth: to });
    const audio = getAudio();
    if (audio) playTap(audio);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => {
        sentAt.current = performance.now();
        client.send({ t: "move", move: { t: "touch", nth: to } satisfies BabaMove });
      },
      Math.max(0, sentAt.current + TOUCH_MS - performance.now()),
    );
  };
  return [nth, slide] as const;
}

export function BabaScreen({ client, snapshot, view, table }: ScreenProps<"baba">) {
  const { you, waitingFor, deadline, turn, turnAt } = view;
  const { phase, seats, hand, heap, picker, victim, touch, bait, mix, shuffles, swap, pulled, truth } = table;
  const mine = seats[you];
  const name = (id: string | null) => view.players.find((p) => p.id === id)?.name ?? "";
  const face = (id: string | null) => view.players.find((p) => p.id === id)?.avatar ?? "";
  const send = (move: BabaMove) => client.send({ t: "move", move });

  const backs = victim === null ? 0 : seats[victim].cards;
  const [choice, slide] = useTouch(client, `${turn}:${mix}`, backs === 1);
  const waited = waitingFor.includes(you);
  const acting = waited && !snapshot.busy;
  const choosing = phase === "pick" && !truth;
  const picking = choosing && picker === you;
  const hunted = choosing && victim === you;

  return (
    <div className="table" data-phase={phase}>
      <Seats
        view={view}
        seats={Object.fromEntries(
          Object.entries(seats).map(([id, { cards, thrown, place }]) => [
            id,
            {
              cards,
              out: place !== null,
              target: id === victim,
              note:
                place !== null ? `${place}位` : phase === "throw" ? thrown && "OK" : id === picker ? "引く番" : id === victim && "🎯",
            },
          ]),
        )}
      />

      <div className="center" id="pile">
        <Heap heap={heap} />
        {truth ? (
          <div className="unmasked">
            <CardFace card={truth.card} />
          </div>
        ) : hunted ? (
          <div className="hunter">
            <span>{face(picker)}</span>
            <p>{moodOf(table)}</p>
          </div>
        ) : (
          phase === "pick" && (
            <>
              {!picking && (
                <p className="prompt">
                  {face(picker)}{name(picker)} → {face(victim)}{name(victim)}
                </p>
              )}
              <Fan
                key={`${turn}:${mix}`}
                label={`${name(victim)}の手札`}
                cards={backs}
                touch={picking ? choice : touch}
                bait={bait}
                pulled={pulled}
                onSlide={picking && !pulled ? slide : undefined}
              />
            </>
          )
        )}
      </div>

      <section className="mine" data-seat={mine && you} data-active={acting}>
        {deadline !== null && waited && <Fuse key={deadline} ms={deadline - client.clock.now()} urgentMs={6000} />}
        {!mine ? (
          <p className="prompt">次の勝負から参加できます</p>
        ) : phase === "throw" ? (
          <Throwing hand={hand} thrown={mine.thrown} round={view.round} ready={acting || (waited && turn === 0)} onThrow={() => send({ t: "throw" })} />
        ) : (
          <>
            <p className="prompt">
              {truth
                ? truth.loser === you
                  ? "最後まで残ってしまった…"
                  : "勝負あり!"
                : mine.place !== null
                  ? `${mine.place}位であがり! ${table.jiji ? "ジジ" : "ババ"}のゆくえを見届けよう`
                  : picking
                    ? choice === null
                      ? `${name(victim)} の手札を指でなぞって…`
                      : "このカードでいい?"
                    : hunted
                      ? `${name(picker)} がねらっている! タップで1枚飛び出させよう`
                      : `${name(picker)} が引く番`}
            </p>
            {hand.length ? (
              <Fan
                label="あなたの手札"
                cards={hand}
                touch={hunted ? touch : null}
                bait={hunted ? bait : null}
                pulled={hunted ? pulled : undefined}
                onTap={hunted && !pulled ? (nth) => send({ t: "bait", nth: bait === nth ? null : nth }) : undefined}
              />
            ) : (
              <p className="finished">{mine.place === 1 ? "🏆" : "🎉"}</p>
            )}
            <div className="buttons">
              {picking && mine.place === null && (
                <button type="button" className="btn btn-go" disabled={!acting || choice === null} onClick={() => send({ t: "pick", nth: choice!, mix })}>
                  これを引く!
                </button>
              )}
              {hunted && (
                <button type="button" className="btn" disabled={snapshot.busy || shuffles === 0 || hand.length < 2} onClick={() => send({ t: "shuffle" })}>
                  シャッフル(あと{shuffles}回)
                </button>
              )}
            </div>
          </>
        )}
      </section>

      {swap && <Swapped key={turn} swap={swap} kept={hand.includes(swap.card)} you={you} age={client.clock.now() - (turnAt ?? 0)} />}
    </div>
  );
}

/** What the picker's finger does to you. Only ever on the victim's own phone. */
function moodOf({ hand, touch }: BabaView): string {
  if (touch === null) return "どれにしようかな…";
  if (hand[touch] !== undefined && isJoker(hand[touch])) return "😏 そう、それそれ!";
  return hand.some(isJoker) ? "😌 そっちじゃないんだけど…" : "😐 お好きなのをどうぞ";
}

function Throwing({
  hand,
  thrown,
  round,
  ready,
  onThrow,
}: {
  hand: readonly Card[];
  thrown: boolean;
  round: number;
  ready: boolean;
  onThrow: () => void;
}) {
  const sorted = [...hand].sort((a, b) => rankOf(a) - rankOf(b) || a - b);
  const pairs = new Set(pairUp(sorted).pairs.flat());
  return (
    <>
      <p className="prompt">
        {thrown ? "みんながペアを捨てるのを待っています…" : pairs.size ? `ペアが${pairs.size / 2}組! まとめて捨てよう` : "ペアはなし。このまま勝負!"}
      </p>
      <Hand cards={sorted} selected={new Set()} usable={thrown ? null : pairs} round={round} onToggle={() => ready && onThrow()} />
      <div className="buttons">
        {!thrown && (
          <button type="button" className="btn btn-go" disabled={!ready} onClick={onThrow}>
            {pairs.size ? "ペアを捨てる!" : "準備OK!"}
          </button>
        )}
      </div>
    </>
  );
}

/** The card that just changed hands, for the two it concerns. Looks much the same from across the table whatever it is. */
function Swapped({ swap: { by, card }, kept, you, age }: { swap: NonNullable<BabaView["swap"]>; kept: boolean; you: string; age: number }) {
  const [fresh] = useState(age < FRESH_MS);
  const taken = by === you;
  // A pair already had its moment on the way out.
  if (!fresh || (taken && !kept)) return null;
  const joker = isJoker(card);
  return (
    <div className="swapped" data-joker={joker && taken} role="status">
      <CardFace card={card} />
      <p>
        <b>{taken ? (joker ? "ババを引いた…" : `${cardMark(card)} を引いた`) : joker ? "ババが出ていった!" : `${cardMark(card)} を取られた`}</b>
        <small>{taken ? (joker ? "顔に出さないで!" : "ペアはできなかった") : joker ? "ほかのみんなにはないしょ" : "まだまだこれから"}</small>
      </p>
    </div>
  );
}

/** What everybody was so afraid of. */
export function BabaRecap({ view, table: { truth, jiji } }: Pick<ScreenProps<"baba">, "view" | "table">) {
  if (!truth) return null;
  const { loser, card, aside } = truth;
  return (
    <section className="recap-baba">
      <div>
        <CardFace card={card} />
        {aside !== null && <CardFace card={aside} />}
      </div>
      <p>
        {jiji
          ? `ジジは ${cardMark(card)}。相方の ${cardMark(aside!)} は、はじめからいなかった`
          : `ババは ${view.players.find((p) => p.id === loser)?.name ?? "だれか"} の手に残った`}
      </p>
    </section>
  );
}

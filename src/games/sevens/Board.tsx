import { useLayoutEffect, useRef, useState } from "react";
import { type Card, cardName, rankLabel, rankOf, SUIT_MARKS, suitOf } from "../../cards/cards.ts";
import { fly } from "../../cards/fly.ts";
import { cardAt, type Rows, SUITS } from "./rows.ts";

/** Four rows from A to K, each card in its place. */
export function Board({
  rows,
  spots,
  fresh,
  mine,
  aim,
  after,
  onPick,
}: {
  rows: Rows;
  /** Cards that could go down now. */
  spots: readonly Card[];
  fresh: readonly Card[];
  /** Spots you can fill at the moment. */
  mine: ReadonlySet<Card>;
  /** The spot you are about to fill. */
  aim: Card | null;
  /** How long fresh cards wait before they come flying, in ms. */
  after: number;
  onPick: (card: Card) => void;
}) {
  return (
    <div className="rows" id="pile">
      {SUITS.flatMap((suit) =>
        rows[suit].map((by, i) => {
          const card = cardAt(suit, i + 1);
          if (by !== null) {
            const nth = fresh.indexOf(card);
            return <Laid key={card} card={card} by={by} delay={nth < 0 ? null : after + nth * 110} />;
          }
          const spot = spots.includes(card);
          const gap = <i>{rankLabel(rankOf(card))}</i>;
          return spot && mine.has(card) ? (
            <button
              type="button"
              key={card}
              className={`slot suit-${suit}`}
              data-slot={card}
              data-spot="mine"
              aria-label={`${cardName(card)}の場所`}
              aria-pressed={aim === card}
              onClick={() => onPick(card)}
            >
              {gap}
            </button>
          ) : (
            <span key={card} className={`slot suit-${suit}`} data-slot={card} data-spot={spot && "open"}>
              {gap}
            </span>
          );
        }),
      )}
    </div>
  );
}

function Laid({ card, by, delay }: { card: Card; by: string; delay: number | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  // Only what goes down while we watch flies in.
  const [wait] = useState(delay);
  useLayoutEffect(() => {
    if (wait !== null) return fly(ref.current, by, { delay: wait, spin: 60 });
  }, [by, wait]);
  const suit = suitOf(card);
  return (
    <span ref={ref} className={`slot laid card-suit-${suit}`} data-slot={card} data-fresh={wait !== null} aria-label={cardName(card)} role="img">
      <b>{rankLabel(rankOf(card))}</b>
      <i>{SUIT_MARKS[suit]}</i>
    </span>
  );
}

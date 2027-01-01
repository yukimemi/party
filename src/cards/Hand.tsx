import type { CSSProperties } from "react";
import { playTap } from "../audio/effects.ts";
import { getAudio } from "../audio/engine.ts";
import { CardFace } from "./CardFace.tsx";
import { type Card, cardName } from "./cards.ts";

/** More than this per row and a thumb starts hitting the neighbour. */
const PER_ROW = 9;

export function Hand({
  cards,
  selected,
  usable,
  gifts = [],
  round,
  onToggle,
}: {
  cards: readonly Card[];
  selected: ReadonlySet<Card>;
  /** Cards worth tapping right now; null when it is nobody's business yet. */
  usable: ReadonlySet<Card> | null;
  /** Fresh from somebody else. */
  gifts?: readonly Card[];
  round: number;
  onToggle: (card: Card) => void;
}) {
  const rowCount = Math.max(1, Math.ceil(cards.length / PER_ROW));
  const perRow = Math.ceil(cards.length / rowCount);
  return (
    <div className="hand" data-rows={rowCount}>
      {Array.from({ length: rowCount }, (_, row) => (
        <div className="hand-row" key={row}>
          {cards.slice(row * perRow, (row + 1) * perRow).map((card, i) => (
            <button
              type="button"
              key={`${round}:${card}`}
              className="hand-card"
              aria-label={cardName(card)}
              aria-pressed={selected.has(card)}
              data-dim={usable !== null && !usable.has(card) && !selected.has(card)}
              data-gift={gifts.includes(card)}
              style={{ "--i": row * perRow + i } as CSSProperties}
              onClick={() => {
                const audio = getAudio();
                if (audio) playTap(audio);
                onToggle(card);
              }}
            >
              <CardFace card={card} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

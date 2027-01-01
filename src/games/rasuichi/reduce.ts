import { colorOf } from "./cards.ts";
import { RECENT } from "./engine.ts";
import type { RasuichiEvent, RasuichiView } from "./rules.ts";

type TimedRasuichi = RasuichiEvent & { at: number };

/** Moves a play from its player's hand to the pile, ahead of the new state. */
export function reduceRasuichi<Table extends RasuichiView>(table: Table, event: TimedRasuichi, you: string): Table {
  if (event.type === "wild") return { ...table, color: event.color };
  if (event.type !== "play") return table;
  const { by, cards } = event;
  return {
    ...table,
    color: colorOf(cards[cards.length - 1]) ?? table.color,
    hand: by === you ? table.hand.filter((c) => !cards.includes(c)) : table.hand,
    seats: table.seats.map((s) => (s.id === by ? { ...s, cards: s.cards - cards.length } : s)),
    // The same key the server gives it, so that the card is thrown only once.
    pile: [...table.pile, { key: table.pile.at(-1)!.key + 1, by, cards }].slice(-RECENT),
  };
}

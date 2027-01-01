import { isJoker, JOKER, suitOf } from "../../cards/cards.ts";
import type { TableOf, TimedEvent } from "../../game/protocol.ts";
import { numberOf } from "./rows.ts";

/** Cards land with their event, long before the rest of the chain is over. */
export function reduceSevens(table: TableOf<"sevens">, event: TimedEvent<"sevens">, you: string): TableOf<"sevens"> {
  if (event.type !== "lay" && event.type !== "joker" && event.type !== "drop") return table;
  const cards = event.type === "drop" ? event.cards : [event.card];
  const by = event.type === "joker" ? event.from : event.by;
  const gone = event.type === "drop" ? table.seats[by].cards : 1;
  const rows = table.rows.map((row) => [...row]);
  for (const card of cards) rows[suitOf(card)][numberOf(card) - 1] = by;
  const mine = event.by === you;
  return {
    ...table,
    rows,
    spots: [],
    fresh: cards,
    seats: { ...table.seats, [event.by]: { ...table.seats[event.by], cards: table.seats[event.by].cards - gone } },
    hand:
      event.type === "joker"
        ? table.hand.filter((c) => !(mine && isJoker(c))).map((c) => (by === you && c === event.card ? JOKER : c))
        : mine
          ? table.hand.filter((c) => event.type === "lay" && c !== event.card)
          : table.hand,
  };
}

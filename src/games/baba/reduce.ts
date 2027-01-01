import type { TableOf, TimedEvent } from "../../game/protocol.ts";

/** Pairs and drawn cards move with their event, before the rest of the chain is over. */
export function reduceBaba(table: TableOf<"baba">, event: TimedEvent<"baba">, you: string): TableOf<"baba"> {
  const { seats, hand, heap } = table;
  const give = (id: string, cards: number) => ({ [id]: { ...seats[id], cards: seats[id].cards + cards } });
  switch (event.type) {
    case "pairs": {
      const gone = event.pairs.flatMap((p) => p.cards);
      return {
        ...table,
        seats: { ...seats, [event.by]: { ...seats[event.by], cards: seats[event.by].cards - gone.length, thrown: true } },
        hand: event.by === you ? hand.filter((c) => !gone.includes(c)) : hand,
        heap: [...heap, ...event.pairs],
      };
    }
    case "draw":
      return { ...table, pulled: { by: event.by, from: event.from, nth: event.nth } };
    case "pair":
    case "keep": {
      const { pulled } = table;
      if (!pulled) return table;
      const { by, from, nth } = pulled;
      const pair = event.type === "pair" ? event.pair : null;
      return {
        ...table,
        pulled: undefined,
        touch: null,
        bait: null,
        seats: { ...seats, ...give(from, -1), ...give(by, pair ? -1 : 1) },
        hand: from === you ? hand.filter((_, i) => i !== nth) : pair && by === you ? hand.filter((c) => !pair.cards.includes(c)) : hand,
        heap: pair ? [...heap, pair] : heap,
      };
    }
    case "out":
      return { ...table, seats: { ...seats, [event.by]: { ...seats[event.by], place: event.place } } };
    case "end":
      return { ...table, truth: { loser: event.loser, card: event.card, aside: event.aside } };
    default:
      return table;
  }
}

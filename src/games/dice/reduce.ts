import type { DiceEvent, DiceView } from "./rules.ts";

/** Lifts the cups one by one, and takes the lost die off the table, ahead of the new round. */
export function reduceDice<Table extends DiceView>(table: Table, event: DiceEvent): Table {
  switch (event.type) {
    case "call":
      return { ...table, show: { call: event.call, by: event.by, bid: event.bid, hands: [], count: 0 } };
    case "lift": {
      const { call, by, bid, id, dice, to } = event;
      return { ...table, show: { call, by, bid, hands: [...(table.show?.hands ?? []), { id, dice }], count: to } };
    }
    case "verdict":
      return { ...table, show: event.show };
    case "dice":
      return { ...table, seats: table.seats.map((s) => (s.id === event.id ? { ...s, dice: event.left } : s)) };
    default:
      return table;
  }
}

import type { ItoEvent, ItoView } from "./rules.ts";

/** Opens revealed cards one by one on stage ahead of the result screen. */
export function reduceIto<Table extends ItoView>(table: Table, event: ItoEvent): Table {
  switch (event.type) {
    case "reveal":
      return { ...table, line: [...event.line], cards: [] };
    case "flip": {
      const { who, number, ok } = event;
      return { ...table, cards: [...(table.cards ?? []), { who, number, ok }] };
    }
    case "end":
      return { ...table, score: { ok: event.score, total: event.total } };
    default:
      return table;
  }
}

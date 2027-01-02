import type { ItoEvent, ItoView } from "./rules.ts";

/** Opens revealed cards one by one on stage ahead of the result screen. */
export function reduceIto<Table extends ItoView>(table: Table, event: ItoEvent): Table {
  switch (event.type) {
    case "reveal":
      return { ...table, line: [...event.line], cards: [] };
    case "flip": {
      const { who, number, ok } = event;
      // A phone that rejoined mid-reveal may have missed `reveal` and earlier flips.
      const line = table.line.includes(who) ? table.line : [...table.line, who];
      return { ...table, line, cards: [...(table.cards ?? []), { who, number, ok }] };
    }
    case "end":
      return { ...table, score: { ok: event.score, total: event.total } };
    default:
      return table;
  }
}

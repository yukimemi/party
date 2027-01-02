import type { MinorityEvent, MinorityView } from "./rules.ts";

/** Walks the reveal through its steps; the verdict arrives with the new state. */
export function reduceMinority<Table extends MinorityView>(table: Table, event: MinorityEvent): Table {
  // A phone back from a long absence may still have an older question on it.
  if ((event.type !== "close" && event.type !== "split") || event.number !== table.number) return table;
  return event.type === "close" ? { ...table, phase: "count" } : { ...table, phase: "split", picks: event.picks };
}

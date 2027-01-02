import type { TableOf, TimedEvent } from "../../game/protocol.ts";
import type { SeatView } from "./rules.ts";

/** Cards land with their event, long before the dealer is done and the new state arrives. */
export function reduceBlackjack(
  table: TableOf<"blackjack">,
  event: TimedEvent<"blackjack">,
  you: string,
): TableOf<"blackjack"> {
  const change = (id: string, patch: (seat: SeatView) => Partial<SeatView>) => ({
    ...table,
    seats: { ...table.seats, [id]: { ...table.seats[id], ...patch(table.seats[id]) } },
  });
  switch (event.type) {
    case "bet": {
      const changed = change(event.by, (s) => ({ bet: event.amount, chips: s.chips - event.amount }));
      return event.by === you ? { ...changed, bets: [] } : changed;
    }
    case "deal":
      return {
        ...table,
        phase: "play",
        dealer: [event.up, null],
        seats: Object.fromEntries(
          Object.entries(table.seats).map(([id, seat]) => [id, { ...seat, hand: event.cards[id] ?? [] }]),
        ),
      };
    case "hit":
      return change(event.by, (s) => ({ hand: [...s.hand, event.card] }));
    case "double":
      return change(event.by, (s) => ({ hand: [...s.hand, event.card], chips: s.chips - s.bet, bet: s.bet * 2 }));
    case "reveal":
      return { ...table, dealer: [table.dealer[0], event.card], at: null, canDouble: false };
    case "draw":
      return { ...table, dealer: [...table.dealer, event.card] };
    case "settle":
      return {
        ...table,
        seats: Object.fromEntries(
          Object.entries(table.seats).map(([id, seat]) => {
            const result = event.results[id];
            return [id, result ? { ...seat, chips: result.chips, outcome: result.outcome } : seat];
          }),
        ),
      };
    case "next":
      return {
        ...table,
        phase: "bet",
        hand: event.hand,
        dealer: [],
        seats: Object.fromEntries(
          Object.entries(table.seats).map(([id, seat]) => [id, { ...seat, bet: 0, hand: [], done: false, outcome: null }]),
        ),
      };
    default:
      return table;
  }
}

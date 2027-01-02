import type { TableOf, TimedEvent } from "../../game/protocol.ts";
import { scoreOf } from "./hand.ts";
import type { SeatView } from "./rules.ts";

/** Cards land with their event, long before the dealer is done and the new state arrives. */
export function reduceBlackjack(
  table: TableOf<"blackjack">,
  event: TimedEvent<"blackjack">,
  you: string,
): TableOf<"blackjack"> {
  // A phone that rejoined may still hold the table of an earlier round, without this seat.
  const change = (id: string, patch: (seat: SeatView) => Partial<SeatView>) =>
    table.seats[id]
      ? { ...table, seats: { ...table.seats, [id]: { ...table.seats[id], ...patch(table.seats[id]) } } }
      : table;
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
          Object.entries(table.seats).map(([id, seat]) => [
            id,
            { ...seat, hand: event.cards[id] ?? [], outcome: null, net: null },
          ]),
        ),
      };
    case "natural":
    case "stand":
    case "bust":
      return change(event.by, () => ({ done: true }));
    case "hit":
      return change(event.by, (s) => {
        const hand = [...s.hand, event.card];
        return { hand, done: scoreOf(hand).total >= 21 };
      });
    case "double":
      return change(event.by, (s) => ({ hand: [...s.hand, event.card], chips: s.chips - s.bet, bet: s.bet * 2, done: true }));
    case "reveal": {
      // Nobody in the hand has a choice left, even when a dealer's natural cut it short.
      return {
        ...table,
        dealer: [table.dealer[0], event.card],
        at: null,
        canDouble: false,
        seats: Object.fromEntries(Object.entries(table.seats).map(([id, seat]) => [id, seat.bet ? { ...seat, done: true } : seat])),
      };
    }
    case "draw":
      return { ...table, dealer: [...table.dealer, event.card] };
    case "settle":
      return {
        ...table,
        seats: Object.fromEntries(
          Object.entries(table.seats).map(([id, seat]) => {
            const result = event.results[id];
            return [id, result ? { ...seat, chips: result.chips, outcome: result.outcome, net: result.net } : seat];
          }),
        ),
      };
    case "next":
      return {
        ...table,
        phase: "bet",
        hand: event.hand,
        seats: Object.fromEntries(Object.entries(table.seats).map(([id, seat]) => [id, { ...seat, bet: 0, done: false }])),
      };
    default:
      return table;
  }
}

import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Card, JOKER } from "../../cards/cards.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { ClientMessage, TableOf, TimedEvent } from "../../game/protocol.ts";
import { choose } from "./bot.ts";
import { reduceSevens } from "./reduce.ts";
import { cardAt, type Rows, spotsIn, SUITS } from "./rows.ts";
import { sevens, type SevensEvent, type SevensMove } from "./rules.ts";

const company: Company = { rng: Math.random, isCpu: () => false, isAway: () => false, now: 0, openedAt: 0, holds: 0 };
const [SPADE, HEART, DIAMOND, CLUB] = SUITS;

/** Rows where only the given cards are missing; everything else is down. */
const rowsWithout = (...missing: Card[]): Rows =>
  SUITS.map((suit) => Array.from({ length: 13 }, (_, i) => (missing.includes(cardAt(suit, i + 1)) ? null : "x")));
const run = (suit: (typeof SUITS)[number], ...numbers: number[]) => numbers.map((n) => cardAt(suit, n));

function begin(hands: Card[][], options: Options = {}) {
  const ids = hands.map((_, i) => `p${i}`);
  const { state } = sevens.start(ids, { ...defaultsOf(sevens.options), ...options }, company, null);
  state.rows = rowsWithout(...hands.flat());
  state.seats.forEach((seat, i) => (seat.hand = [...hands[i]]));
  state.at = 0;
  const move = (id: string, m: SevensMove): SevensEvent[] => {
    const events = sevens.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  return { ids, state, move, view: (id: string) => sevens.view(state, id) };
}

describe("the start", () => {
  it("puts all sevens down, and whoever had ♦7 opens", () => {
    for (const joker of [0, 1]) {
      const { state, events } = sevens.start(["a", "b", "c"], { ...defaultsOf(sevens.options), joker }, company, null);
      const held = state.seats.flatMap((s) => s.hand);
      expect(held).toHaveLength(48 + joker);
      expect(held.includes(JOKER)).toBe(joker === 1);
      expect(sevens.view(state, "a").spots).toEqual(SUITS.flatMap((s) => [cardAt(s, 6), cardAt(s, 8)]));
      expect(sevens.waiting(state)).toEqual([state.rows[DIAMOND][6]]);
      expect(events.at(-1)).toEqual({ type: "sevens", first: state.rows[DIAMOND][6] });
    }
  });

  it("shows nobody another player's hand", () => {
    const { state } = sevens.start(["a", "b", "c"], defaultsOf(sevens.options), company, null);
    const [a, b] = state.seats;
    expect(sevens.view(state, "a").hand).toHaveLength(a.hand.length);
    expect(sevens.view(state, "stranger").hand).toEqual([]);
    const before = JSON.stringify(sevens.view(state, "a"));
    b.hand.reverse();
    b.hand[0] = 99;
    expect(JSON.stringify(sevens.view(state, "a"))).toBe(before);
  });
});

describe("laying cards", () => {
  it("takes only the next card of a row", () => {
    const { move, state } = begin([[cardAt(SPADE, 5), cardAt(SPADE, 4), cardAt(CLUB, 1)], [cardAt(HEART, 9)], [cardAt(HEART, 10)]]);
    expect(sevens.move(state, "p0", { t: "lay", card: cardAt(SPADE, 4) }, company)).toBe("badMove");
    expect(sevens.move(state, "p0", { t: "lay", card: cardAt(HEART, 9) }, company)).toBe("badMove");
    expect(move("p0", { t: "lay", card: cardAt(SPADE, 5) })).toEqual([{ type: "lay", by: "p0", card: cardAt(SPADE, 5) }]);
    expect(sevens.view(state, "p0").spots).toContain(cardAt(SPADE, 4));
    expect(sevens.waiting(state)).toEqual(["p1"]);
  });

  it("goes through the tunnel only when it is open", () => {
    const rows = rowsWithout(...run(SPADE, 8, 9, 12, 13), ...run(HEART, 1, 2, 6));
    expect(spotsIn(rows, false)).toEqual([cardAt(SPADE, 8), cardAt(HEART, 6)]);
    expect(spotsIn(rows, true)).toEqual([cardAt(SPADE, 13), cardAt(HEART, 1)]);
    const { move } = begin([[cardAt(CLUB, 1), cardAt(CLUB, 9)], [cardAt(CLUB, 10)], [cardAt(CLUB, 13)]], { tunnel: 1 });
    expect(move("p0", { t: "lay", card: cardAt(CLUB, 1) })).toContainEqual({ type: "tunnel", spot: cardAt(CLUB, 13) });
  });

  it("makes the holder of the real card lay it and take the joker", () => {
    const { move, state, view } = begin([[JOKER, cardAt(SPADE, 4)], [cardAt(HEART, 9)], [cardAt(SPADE, 5), cardAt(CLUB, 2)]]);
    expect(sevens.move(state, "p0", { t: "joker", card: cardAt(SPADE, 4) }, company)).toBe("badMove");
    const events = move("p0", { t: "joker", card: cardAt(SPADE, 5) });
    expect(events[0]).toEqual({ type: "joker", by: "p0", card: cardAt(SPADE, 5), from: "p2" });
    expect(view("p2").hand).toEqual([cardAt(CLUB, 2), JOKER]);
    expect(view("p0").hand).toEqual([cardAt(SPADE, 4)]);
    expect(view("p0").spots).toContain(cardAt(SPADE, 4));
  });
});

describe("passing", () => {
  it("is fine as long as there are passes, and never by accident after that", () => {
    const { move, state } = begin([[cardAt(SPADE, 5), cardAt(CLUB, 1)], [cardAt(HEART, 9)], [cardAt(HEART, 10)]]);
    expect(move("p0", { t: "pass" })).toEqual([{ type: "pass", by: "p0", left: 2 }]);
    Object.assign(state, { at: 0 });
    state.seats[0].passes = 0;
    expect(sevens.move(state, "p0", { t: "pass" }, company)).toBe("mustLay");
  });

  it("without any left puts the hand where it belongs, behind whoever fell later", () => {
    const { move, state, view } = begin([
      [cardAt(SPADE, 1)],
      [cardAt(SPADE, 5), cardAt(SPADE, 2)],
      [cardAt(SPADE, 3), cardAt(HEART, 1)],
      [cardAt(SPADE, 4), cardAt(HEART, 2)],
    ]);
    state.seats[0].passes = 0;
    expect(move("p0", { t: "pass" })[0]).toEqual({ type: "drop", by: "p0", cards: [cardAt(SPADE, 1)], joker: false });
    expect(view("p1").rows[SPADE][0]).toBe("p0");
    expect(view("p1").seats.p0).toMatchObject({ place: 4, fallen: true, cards: 0 });
    // The ace is down, but the row still has to get there.
    expect(view("p1").spots).toContain(cardAt(SPADE, 5));
    move("p1", { t: "lay", card: cardAt(SPADE, 5) });
    state.seats[2].passes = 0;
    move("p2", { t: "pass" });
    move("p3", { t: "lay", card: cardAt(SPADE, 4) });
    // ♠2 follows right on ♠4, with ♠3 down since the last fall.
    expect(move("p1", { t: "lay", card: cardAt(SPADE, 2) }).map((e) => e.type)).toEqual(["lay", "row", "finish", "over"]);
    expect(sevens.result(state)!.map((s) => [s.id, s.points])).toEqual([["p1", 3], ["p3", 2], ["p2", 1], ["p0", 0]]);
  });
});

it("holds back what would only help the others, until the passes run out", () => {
  const rows = rowsWithout(...run(SPADE, 1, 2, 3, 4, 5), ...run(HEART, 9, 10, 11, 12, 13));
  const blocker = cardAt(SPADE, 5);
  const hand = [blocker, cardAt(CLUB, 1), cardAt(CLUB, 2), cardAt(CLUB, 3)];
  const picks = (passes: number, cards = hand) => new Set(Array.from({ length: 60 }, () => choose({ hand: cards, passes }, rows, false, Math.random).card));
  expect(picks(3)).toContain(null);
  expect(picks(1)).toEqual(new Set([blocker]));
  // A card that leads to its own is no sacrifice, and the best one goes first.
  expect(picks(3, [blocker, cardAt(HEART, 9), cardAt(HEART, 10), cardAt(HEART, 11)])).toEqual(new Set([cardAt(HEART, 9)]));
});

it("refuses junk and other people's moves, and leaves the round as it was", () => {
  const { state } = begin([[JOKER, cardAt(SPADE, 5)], [cardAt(HEART, 9)], [cardAt(HEART, 10)]]);
  const before = JSON.stringify(state);
  const junk = [
    null, 7, "pass", {}, { t: "lay" }, { t: "lay", card: "18" }, { t: "lay", card: JOKER }, { t: "lay", card: -1 }, { t: "lay", card: cardAt(HEART, 9) },
    { t: "joker" }, { t: "joker", card: JOKER }, { t: "joker", card: cardAt(HEART, 10) }, { t: "joker", card: cardAt(SPADE, 7) }, { t: "joker", card: 1e9 },
  ];
  for (const move of junk) expect(sevens.move(state, "p0", move, company), JSON.stringify(move)).toBeTypeOf("string");
  for (const id of ["p1", "stranger"]) expect(sevens.move(state, id, { t: "pass" }, company)).toBe("notYourTurn");
  expect(JSON.stringify(state)).toBe(before);
});

/* ---------- through the real room ---------- */

function must(room: RoomState, id: string, message: ClientMessage, now: number) {
  const update = handle(room, id, message, now, Math.random);
  if (typeof update === "string") throw new Error(update);
  return update;
}
/** As it arrives on the phone: a copy. */
const tableOf = (room: RoomState, id: string) => structuredClone(viewFor(room, id).table) as TableOf<"sevens">;

describe("in the room", () => {
  it("fills up to three seats with CPUs", () => {
    const room = createRoom("1234", 0);
    const player = join(room, "token-of-somebody-0", "a", "🦁");
    if (typeof player === "string") throw new Error(player);
    must(room, player.id, { t: "settings", game: "sevens" }, 0);
    must(room, player.id, { t: "start" }, 0);
    expect(Object.keys(tableOf(room, player.id).seats)).toHaveLength(3);
  });

  it("plays to the end with any number of seats and every rule, phones moving along", () => {
    for (let seats = 3; seats <= 8; seats++)
      for (const [joker, tunnel, passes] of [[0, 0, 3], [1, 0, 5], [0, 1, 3], [1, 1, 3]]) {
        const room = createRoom("1234", 0);
        const ids = Array.from({ length: 1 + (seats % 3) }, (_, i) => {
          const player = join(room, `token-of-player-${i}-0000`, `p${i}`, "🦁");
          if (typeof player === "string") throw new Error(player);
          return player.id;
        });
        while (room.players.length < seats) must(room, ids[0], { t: "addBot" }, 0);
        must(room, ids[0], { t: "settings", game: "sevens", options: { joker, tunnel, passes, seconds: seats % 2 ? 15 : 0 } }, 0);
        must(room, ids[0], { t: "start" }, 0);
        for (let steps = 0; viewFor(room, ids[0]).phase === "play"; steps++) {
          expect(steps).toBeLessThan(3000);
          const now = room.busyUntil + 400;
          const before = ids.map((id) => tableOf(room, id));
          const [actor] = viewFor(room, ids[0]).waitingFor;
          const { hand, spots } = tableOf(room, actor);
          const fits = hand.find((c) => spots.includes(c));
          if (ids.length > 1 && Math.random() < 0.1) drop(room, ids[1], now);
          const mine = ids.includes(actor) && (!nextAction(room) || Math.random() < 0.8);
          const update = mine
            ? must(room, actor, { t: "move", move: fits !== undefined ? { t: "lay", card: fits } : hand.includes(JOKER) ? { t: "joker", card: spots[0] } : { t: "pass" } }, now)
            : tick(room, nextAction(room)!.at, Math.random)!;
          ids.forEach((id, i) => {
            const after = update.events.reduce((table, event) => reduceSevens(table, event as TimedEvent<"sevens">, id), before[i]);
            const table = tableOf(room, id);
            expect(after.rows).toEqual(table.rows);
            expect([...after.hand].sort()).toEqual([...table.hand].sort());
            expect(Object.values(after.seats).map((s) => s.cards)).toEqual(Object.values(table.seats).map((s) => s.cards));
          });
        }
        const places = viewFor(room, ids[0]).players.filter((p) => p.place !== null).sort((a, b) => a.place! - b.place!);
        expect(places.map((p) => p.earned)).toEqual(Array.from({ length: seats }, (_, i) => seats - 1 - i));
      }
  });
});

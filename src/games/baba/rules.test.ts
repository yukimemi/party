import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Card, JOKER, makeCard, rankOf } from "../../cards/cards.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { ClientMessage, TableOf, TimedEvent } from "../../game/protocol.ts";
import { reduceBaba } from "./reduce.ts";
import { baba, type BabaEvent, type BabaMove, SHUFFLES } from "./rules.ts";

const people: Company = { rng: Math.random, isCpu: () => false, isAway: () => false, now: 0, openedAt: 0, holds: 0 };
const plain = (rank: number, suit: 0 | 1 | 2 | 3 = 0) => makeCard(suit, rank);

/** A round where everybody has thrown their pairs, holding just what the test needs. */
function begin(hands: Card[][], { options = {}, company = people, picker = 0 }: { options?: Options; company?: Company; picker?: number } = {}) {
  const ids = hands.map((_, i) => `p${i}`);
  const { state } = baba.start(ids, { ...defaultsOf(baba.options), ...options }, company, null);
  for (const id of ids) move(id, { t: "throw" });
  state.seats.forEach((seat, i) => (seat.hand = [...hands[i]]));
  Object.assign(state, { phase: "pick", picker, touch: null, bait: null, heap: [], out: [] });
  function move(id: string, m: BabaMove): BabaEvent[] {
    const events = baba.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  }
  return { ids, state, move, view: (id: string) => baba.view(state, id) };
}

describe("dealing", () => {
  it("throws every pair, and leaves exactly one rank odd", () => {
    for (const jiji of [0, 1]) {
      const ids = ["a", "b", "c", "d"];
      const { state } = baba.start(ids, { jiji, seconds: 0 }, people, null);
      const dealt = state.seats.flatMap((s) => s.hand);
      expect(new Set(dealt).size).toBe(jiji ? 51 : 53);
      expect(dealt.includes(JOKER)).toBe(!jiji);
      for (const id of ids) baba.move(state, id, { t: "throw" }, people);
      for (const { hand } of state.seats) expect(new Set(hand.map(rankOf)).size).toBe(hand.length);
      const odd = new Set<number>();
      for (const rank of state.seats.flatMap((s) => s.hand.map(rankOf))) if (!odd.delete(rank)) odd.add(rank);
      expect(odd.size).toBe(1);
    }
  });

  it("keeps the card taken out for ジジ抜き to itself until the end", () => {
    const { state, move, view } = begin([[plain(5)], [plain(5, 1), plain(9)], []], { options: { jiji: 1 } });
    state.out = ["p2"];
    state.aside = plain(9, 1);
    for (const id of ["p0", "p1", "p2", "stranger"]) expect(view(id)).toMatchObject({ jiji: true, truth: null });
    const events = move("p0", { t: "pick", nth: 0, mix: state.mix });
    expect(events.at(-1)).toEqual({ type: "end", loser: "p1", card: plain(9), aside: plain(9, 1) });
    expect(view("stranger").truth).toEqual({ loser: "p1", card: plain(9), aside: plain(9, 1) });
  });
});

describe("a draw", () => {
  it("looks the same to everybody else, joker or not", () => {
    const outside = [JOKER, plain(8)].map((card) => {
      const { move, state, view } = begin([[plain(5), plain(6)], [card, card], [plain(5, 1)], [plain(6, 1)]], { company: { ...people, rng: () => 0.3 } });
      const events = move("p0", { t: "pick", nth: 0, mix: state.mix });
      expect(view("p0").swap).toEqual({ by: "p0", from: "p1", card });
      expect(view("p1").swap).toEqual({ by: "p0", from: "p1", card });
      return JSON.stringify([events, view("p2"), view("p3"), view("stranger"), baba.track(state), events.map(baba.eventMs)]);
    });
    expect(outside[0]).toBe(outside[1]);
  });

  it("shows the picker nothing that tells one back from another", () => {
    const hand = [JOKER, plain(8), plain(9)];
    const seen = [hand, hand.toReversed()].map((cards) => JSON.stringify(begin([[plain(4)], cards]).view("p0")));
    expect(seen[0]).toBe(seen[1]);
  });

  it("loses the new card somewhere in the hand, and mixes up what it came from", () => {
    const where = new Set<number>();
    const left = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const { move, state } = begin([[plain(4), plain(5), plain(6)], [JOKER, plain(7), plain(8), plain(9)]]);
      move("p0", { t: "pick", nth: 0, mix: state.mix });
      where.add(state.seats[0].hand.indexOf(JOKER));
      left.add(String(state.seats[1].hand));
    }
    expect(where).toEqual(new Set([0, 1, 2, 3]));
    expect(left.size).toBe(6);
  });

  it("throws a pair at once, and lets out the one who ran dry before the one who drew", () => {
    const { move, state } = begin([[plain(4)], [plain(4, 1)], [JOKER, plain(8)], [plain(8, 1)]]);
    const events = move("p0", { t: "pick", nth: 0, mix: state.mix });
    expect(events.map((e) => e.type)).toEqual(["draw", "pair", "out", "out", "duel"]);
    expect(state.out).toEqual(["p1", "p0"]);
    expect(baba.waiting(state)).toEqual(["p2"]);
    expect(baba.view(state, "p0")).toMatchObject({ picker: "p2", victim: "p3" });
  });

  it("leaves the joker's holder last, with a point for everybody they let past", () => {
    const { move, state, ids } = begin([[plain(4)], [JOKER, plain(4, 1)], []]);
    state.out = [ids[2]];
    move("p0", { t: "pick", nth: 1, mix: state.mix });
    expect(baba.result(state)).toEqual([
      { id: "p2", points: 2, place: 1 },
      { id: "p0", points: 1, place: 2 },
      { id: "p1", points: 0, place: 3 },
    ]);
    expect(baba.waiting(state)).toEqual([]);
  });
});

describe("the one being drawn from", () => {
  it("may mix the cards up a few times, which takes back a choice made before", () => {
    const { move, state } = begin([[plain(4)], [JOKER, plain(5), plain(6)], [plain(4, 1)]]);
    const { mix, turn } = state;
    move("p0", { t: "touch", nth: 2 });
    move("p1", { t: "bait", nth: 1 });
    expect(move("p1", { t: "shuffle" })).toEqual([{ type: "shuffle", by: "p1" }]);
    expect(baba.view(state, "p0")).toMatchObject({ touch: null, bait: null, shuffles: SHUFFLES - 1 });
    expect(baba.turn(state)).toBe(turn);
    expect(baba.move(state, "p0", { t: "pick", nth: 2, mix }, people)).toBe("mixed");
    for (let i = 1; i < SHUFFLES; i++) move("p1", { t: "shuffle" });
    expect(baba.move(state, "p1", { t: "shuffle" }, people)).toBe("tooLate");
  });

  it("is never given away by a CPU's bait", () => {
    const baits = { joker: 0, other: 0 };
    for (let i = 0; i < 3000; i++) {
      const cpus = { ...people, isCpu: () => true };
      const { move, state } = begin([[plain(4), plain(7)], [plain(5), plain(6)], [JOKER, plain(9)]], { company: cpus });
      move("p0", { t: "pick", nth: 0, mix: state.mix });
      if (state.bait !== null) baits[state.seats[2].hand[state.bait] === JOKER ? "joker" : "other"]++;
    }
    expect(baits.joker / (baits.joker + baits.other)).toBeGreaterThan(0.4);
    expect(baits.joker / (baits.joker + baits.other)).toBeLessThan(0.6);
  });
});

it("refuses junk and other people's moves, and leaves the round as it was", () => {
  const { state } = begin([[plain(4)], [JOKER, plain(5)], [plain(4, 1)]]);
  const before = JSON.stringify(state);
  const junk: [string, unknown][] = [
    ...[null, 7, "pick", {}, { t: "throw" }, { t: "pick" }, { t: "pick", nth: 2, mix: state.mix }, { t: "pick", nth: -1, mix: state.mix }].map((m): [string, unknown] => ["p0", m]),
    ...[{ t: "touch", nth: 0.5 }, { t: "touch", nth: "0" }, { t: "touch", nth: null }, { t: "shuffle" }, { t: "bait", nth: 0 }].map((m): [string, unknown] => ["p0", m]),
    ["p1", { t: "touch", nth: 0 }], ["p1", { t: "pick", nth: 0, mix: state.mix }], ["p1", { t: "bait", nth: 9 }], ["p1", { t: "bait" }],
    ["p2", { t: "shuffle" }], ["p2", { t: "bait", nth: 0 }], ["stranger", { t: "pick", nth: 0, mix: state.mix }],
  ];
  for (const [id, move] of junk) expect(baba.move(state, id, move, people), JSON.stringify(move)).toBeTypeOf("string");
  expect(JSON.stringify(state)).toBe(before);
});

/* ---------- through the real room ---------- */

function must(room: RoomState, id: string, message: ClientMessage, now: number) {
  const update = handle(room, id, message, now, Math.random);
  if (typeof update === "string") throw new Error(update);
  return update;
}

function roomOf(persons: number, bots: number, options: Options = {}) {
  const room = createRoom("1234", 0);
  const ids = Array.from({ length: persons }, (_, i) => {
    const player = join(room, `token-of-player-${i}-0000`, `p${i}`, "🦁");
    if (typeof player === "string") throw new Error(player);
    return player.id;
  });
  for (let i = 0; i < bots; i++) must(room, ids[0], { t: "addBot" }, 0);
  must(room, ids[0], { t: "settings", game: "baba", options }, 0);
  const { events } = must(room, ids[0], { t: "start" }, 0);
  return { room, ids, events };
}
/** As it arrives on the phone: a copy. */
const tableOf = (room: RoomState, id: string) => structuredClone(viewFor(room, id).table) as TableOf<"baba">;

describe("in the room", () => {
  it("shows a sliding finger on every phone without new time for the picker, and keeps it for when time runs out", () => {
    const { room, ids } = roomOf(3, 0, { seconds: 15 });
    for (const id of ids) must(room, id, { t: "move", move: { t: "throw" } }, room.busyUntil);
    const { picker, victim } = tableOf(room, ids[0]);
    const now = room.busyUntil + 9000;
    const due = nextAction(room)!.at;
    const { turn } = viewFor(room, ids[0]);
    expect(must(room, picker!, { t: "move", move: { t: "touch", nth: 1 } }, now)).toEqual({ events: [], applyAt: now });
    expect(tableOf(room, victim!).touch).toBe(1);
    expect(nextAction(room)!.at).toBe(due);
    expect(viewFor(room, ids[0]).turn).toBe(turn);
    // Out of time, the card under the finger it is.
    const { events } = tick(room, due, Math.random)!;
    expect(events[0]).toMatchObject({ type: "draw", by: picker, from: victim, nth: 1 });
    expect(must(room, tableOf(room, ids[0]).victim!, { t: "move", move: { t: "bait", nth: 0 } }, room.busyUntil).fleeting).toBeFalsy();
  });

  it("moves cards on the phone just as the server does", () => {
    for (let round = 0; round < 20; round++) {
      const { room, ids } = roomOf(3, 0);
      for (const p of room.players) p.auto = true;
      for (let action = nextAction(room); action; action = nextAction(room)) {
        const before = ids.map((id) => tableOf(room, id));
        const { events } = tick(room, action.at, Math.random)!;
        ids.forEach((id, i) => {
          const after = events.reduce((table, event) => reduceBaba(table, event as TimedEvent<"baba">, id), before[i]);
          const { heap, seats } = tableOf(room, id);
          expect(after.heap).toEqual(heap);
          expect(Object.values(after.seats).map((s) => s.cards)).toEqual(Object.values(seats).map((s) => s.cards));
          // A card that was kept is only known once the server shows it, and the order never is.
          const sorted = (cards: Card[]) => [...cards].sort((a, b) => a - b);
          const kept = tableOf(room, id).swap?.by === id && events.some((e) => e.type === "keep") ? [tableOf(room, id).swap!.card] : [];
          expect(sorted([...after.hand, ...kept])).toEqual(sorted(tableOf(room, id).hand));
        });
      }
    }
  });

  it("plays to the end with any number of seats, people coming and going", () => {
    for (let seats = 2; seats <= 8; seats++)
      for (const jiji of [0, 1])
        for (const seconds of [0, 15]) {
          const persons = 1 + (seats % 4);
          const { room, ids, events } = roomOf(Math.min(persons, seats), Math.max(0, seats - persons), { jiji, seconds });
          let last = events.at(-1)!.at;
          let steps = 0;
          while (viewFor(room, ids[0]).phase === "play") {
            expect(++steps).toBeLessThan(5000);
            const now = Math.max(room.busyUntil, last) + 400;
            const actor = viewFor(room, ids[0]).waitingFor.find((id) => ids.includes(id));
            const table = tableOf(room, ids[0]);
            if (Math.random() < 0.05) drop(room, ids[0], now);
            else if (Math.random() < 0.3) join(room, "token-of-player-0-0000", "p0", "🦁");
            if (table.victim && ids.includes(table.victim) && Math.random() < 0.3)
              handle(room, table.victim, { t: "move", move: { t: Math.random() < 0.5 ? "shuffle" : "bait", nth: 0 } }, now, Math.random);
            const acted =
              actor && Math.random() < 0.8
                ? handle(room, actor, { t: "move", move: table.phase === "throw" ? { t: "throw" } : { t: "pick", nth: 0, mix: tableOf(room, actor).mix } }, now, Math.random)
                : null;
            const action = nextAction(room);
            const update = acted && typeof acted !== "string" ? acted : action && tick(room, action.at, Math.random);
            for (const event of update?.events ?? []) {
              expect(event.at).toBeGreaterThanOrEqual(last);
              last = event.at;
            }
            if (!room.players.some((p) => p.connected)) join(room, "token-of-player-0-0000", "p0", "🦁");
          }
          const { truth } = tableOf(room, ids[0]);
          expect(jiji ? rankOf(truth!.card) : truth!.card).toBe(jiji ? rankOf(truth!.aside!) : JOKER);
          const places = viewFor(room, ids[0]).players.filter((p) => p.place !== null).sort((a, b) => a.place! - b.place!);
          expect(places.map((p) => p.earned)).toEqual(Array.from({ length: seats }, (_, i) => seats - 1 - i));
          expect(places.at(-1)!.id).toBe(truth!.loser);
        }
  });
});

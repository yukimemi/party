import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Card, makeCard } from "../../cards/cards.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { ClientMessage, TableOf, TimedEvent } from "../../game/protocol.ts";
import { choosePlay } from "./bot.ts";
import { scoreOf } from "./hand.ts";
import { reduceBlackjack } from "./reduce.ts";
import { blackjack, type BlackjackEvent, type BlackjackMove } from "./rules.ts";

const company: Company = { rng: Math.random, isCpu: () => false, isAway: () => false, now: 0, openedAt: 0, holds: 0 };
const [J, Q, K, A, TWO] = [11, 12, 13, 14, 15];
const card = (rank: number): Card => makeCard(0, rank);
const cards = (...ranks: number[]) => ranks.map(card);

/**
 * Seats `hands.length` players, stacks the shoe so that they and the dealer get
 * what is asked for, with `after` to come next, and has everybody bet 10.
 */
function table(hands: number[][], dealer: number[], after: number[] = [], options: Options = {}) {
  const ids = hands.map((_, i) => `p${i}`);
  const { state } = blackjack.start(ids, { ...defaultsOf(blackjack.options), ...options }, company, null);
  const order = [0, 1].flatMap((round) => [...hands.map((h) => h[round]), dealer[round]]);
  state.shoe = [...Array.from({ length: 100 }, () => card(5)), ...cards(...order, ...after).reverse()];
  const move = (id: string, m: BlackjackMove): BlackjackEvent[] => {
    const events = blackjack.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const dealt = ids.flatMap((id) => move(id, { t: "bet", amount: 10 }));
  return { ids, state, move, dealt, view: (id: string) => blackjack.view(state, id) };
}

const settled = (events: readonly BlackjackEvent[]) => events.find((e) => e.type === "settle")?.results;

describe("counting", () => {
  it("lets aces fall back to 1 one by one", () => {
    expect(scoreOf(cards(A, A, 9))).toEqual({ total: 21, soft: true });
    expect(scoreOf(cards(A, A, A, K, 8))).toEqual({ total: 21, soft: false });
    expect(scoreOf(cards(A, 6))).toEqual({ total: 17, soft: true });
    expect(scoreOf(cards(J, Q, TWO))).toEqual({ total: 22, soft: false });
  });
});

describe("the deal", () => {
  it("keeps the dealer's second card off every view and every event", () => {
    const first = table([[10, 7], [9, 8]], [10, 6]);
    const second = table([[10, 7], [9, 8]], [10, 9]);
    expect(first.dealt.map((e) => e.type)).toEqual(["bet", "bet", "deal"]);
    expect(JSON.stringify(first.dealt)).toBe(JSON.stringify(second.dealt));
    for (const id of [...first.ids, "stranger"]) {
      expect(first.view(id).dealer).toEqual([card(10), null]);
      expect(JSON.stringify(first.view(id))).toBe(JSON.stringify(second.view(id)));
    }
    expect(blackjack.waiting(first.state)).toEqual(["p0"]);
  });

  it("waits for every bet, without restarting anybody's clock", () => {
    const { state } = blackjack.start(["a", "b", "c"], defaultsOf(blackjack.options), company, null);
    const turn = blackjack.turn(state);
    expect(blackjack.waiting(state)).toEqual(["a", "b", "c"]);
    expect(blackjack.move(state, "b", { t: "bet", amount: 20 }, company)).toEqual([{ type: "bet", by: "b", amount: 20 }]);
    expect(blackjack.turn(state)).toBe(turn);
    expect(blackjack.waiting(state)).toEqual(["a", "c"]);
    expect(blackjack.view(state, "b")).toMatchObject({ bets: [], seats: { b: { bet: 20, chips: 80 } } });
  });

  it("ends the hand at once on a dealer's natural", () => {
    const { state, dealt, view } = table([[10, 9], [A, K]], [A, K]);
    expect(dealt.map((e) => e.type)).toEqual(["bet", "bet", "deal", "natural", "reveal", "settle", "next"]);
    expect(settled(dealt)).toMatchObject({ p0: { outcome: "lose", net: -10 }, p1: { outcome: "push", net: 0 } });
    expect(view("p0")).toMatchObject({ phase: "bet", hand: 2, seats: { p0: { chips: 90 }, p1: { chips: 100 } } });
    expect(blackjack.waiting(state)).toEqual(["p0", "p1"]);
  });

  it("leaves the finished hand and what it made on the table until the next deal", () => {
    const { move, view } = table([[10, 8], [10, 6]], [K, 7], [9]);
    move("p0", { t: "stand" });
    move("p1", { t: "hit" });
    expect(view("p1")).toMatchObject({
      phase: "bet",
      dealer: [card(K), card(7)],
      seats: {
        p0: { hand: cards(10, 8), outcome: "win", net: 10, bet: 0 },
        p1: { hand: cards(10, 6, 9), outcome: "bust", net: -10, bet: 0 },
      },
    });
    move("p0", { t: "bet", amount: 100 });
    expect(view("p1").seats.p0).toMatchObject({ bet: 100, chips: 10, outcome: "win" });
    move("p1", { t: "bet", amount: 10 });
    const next = view("p1");
    expect(next.dealer).toEqual([card(5), null]);
    expect(next.seats.p0).toMatchObject({ hand: cards(5, 5), outcome: null, net: null });
  });
});

describe("settling", () => {
  it("pays a natural 3:2, and it beats a 21 of three cards", () => {
    const { move, view, state } = table([[A, K], [7, 4]], [9, 7], [K, 5]);
    expect(blackjack.waiting(state)).toEqual(["p1"]);
    const events = move("p1", { t: "hit" });
    expect(events.map((e) => e.type)).toEqual(["hit", "reveal", "draw", "settle", "next"]);
    expect(settled(events)).toEqual({
      p0: { outcome: "blackjack", net: 15, chips: 115 },
      p1: { outcome: "push", net: 0, chips: 100 },
    });
    expect(view("p0").seats.p0.chips).toBe(115);
  });

  it("gives back a tie, and takes a bust even when the dealer busts too", () => {
    const { move } = table([[10, 8], [10, 6]], [K, 8], [9]);
    move("p0", { t: "stand" });
    const events = move("p1", { t: "hit" });
    expect(events.map((e) => e.type)).toEqual(["hit", "bust", "reveal", "settle", "next"]);
    expect(settled(events)).toMatchObject({ p0: { outcome: "push", net: 0 }, p1: { outcome: "bust", net: -10 } });
    const bust = table([[10, 2], [10, 6]], [10, 6], [9, K]);
    bust.move("p0", { t: "stand" });
    expect(settled(bust.move("p1", { t: "hit" }))).toMatchObject({ p0: { outcome: "win", net: 10 }, p1: { outcome: "bust" } });
  });

  it("leaves the dealer alone once nobody is left to beat", () => {
    const { move } = table([[10, 6]], [10, 5], [9]);
    expect(move("p0", { t: "hit" }).map((e) => e.type)).toEqual(["hit", "bust", "reveal", "settle", "next"]);
  });

  it("has the dealer stand on a soft 17", () => {
    const { move } = table([[10, 8]], [A, 6], [5]);
    const events = move("p0", { t: "stand" });
    expect(events.some((e) => e.type === "draw")).toBe(false);
    expect(events.find((e) => e.type === "settle")).toMatchObject({ dealer: 17, results: { p0: { outcome: "win" } } });
  });

  it("doubles the bet for one card only", () => {
    const { move, view, state } = table([[6, 5], [10, 7]], [10, 7], [9]);
    expect(view("p0").canDouble).toBe(true);
    expect(move("p0", { t: "double" })).toEqual([{ type: "double", by: "p0", card: card(9) }]);
    expect(view("p0").seats.p0).toMatchObject({ bet: 20, chips: 80, done: true });
    expect(blackjack.waiting(state)).toEqual(["p1"]);
    expect(settled(move("p1", { t: "stand" }))).toMatchObject({ p0: { outcome: "win", net: 20, chips: 120 } });
  });

  it("asks again after every card drawn", () => {
    const { move, state } = table([[2, 3], [10, 7]], [10, 7], [4, 5]);
    const turn = blackjack.turn(state);
    move("p0", { t: "hit" });
    expect(blackjack.turn(state)).toBe(turn + 1);
    expect(blackjack.waiting(state)).toEqual(["p0"]);
    expect(blackjack.view(state, "p0").canDouble).toBe(false);
  });

  it("ends the game when nobody can afford a bet any more", () => {
    const { move, state } = table([[10, 6], [10, 6]], [10, 9], [], { hands: 8 });
    for (const seat of state.seats) seat.chips = 0;
    move("p0", { t: "stand" });
    expect(move("p1", { t: "stand" }).at(-1)).toEqual({ type: "over" });
    expect(blackjack.waiting(state)).toEqual([]);
    expect(blackjack.result(state)).toEqual([
      { id: "p0", points: 1, place: 1 },
      { id: "p1", points: 1, place: 1 },
    ]);
  });
});

it("refuses junk and other people's moves, and leaves the round as it was", () => {
  const { state } = blackjack.start(["a", "b"], defaultsOf(blackjack.options), company, null);
  state.seats[1].chips = 15;
  const betting = JSON.stringify(state);
  for (const move of [null, 7, "bet", {}, { t: "bet" }, { t: "bet", amount: "10" }, { t: "bet", amount: 15 }, { t: "hit" }])
    expect(blackjack.move(state, "a", move, company), JSON.stringify(move)).toBeTypeOf("string");
  expect(blackjack.move(state, "b", { t: "bet", amount: 20 }, company)).toBe("badMove");
  expect(blackjack.move(state, "stranger", { t: "bet", amount: 10 }, company)).toBe("notYourTurn");
  expect(JSON.stringify(state)).toBe(betting);

  const dealt = table([[2, 3], [10, 7]], [10, 7], [4]);
  dealt.move("p0", { t: "hit" });
  const playing = JSON.stringify(dealt.state);
  for (const move of [null, { t: "double" }, { t: "bet", amount: 10 }, { t: "split" }])
    expect(blackjack.move(dealt.state, "p0", move, company), JSON.stringify(move)).toBe("badMove");
  expect(blackjack.move(dealt.state, "p1", { t: "stand" }, company)).toBe("notYourTurn");
  expect(JSON.stringify(dealt.state)).toBe(playing);
});

it("lets a phone holding an older table skip events for seats it never saw", () => {
  const { state } = blackjack.start(["a"], defaultsOf(blackjack.options), company, null);
  const old = { game: "blackjack" as const, ...blackjack.view(state, "a") };
  for (const event of [{ type: "bet", by: "c", amount: 10 }, { type: "hit", by: "c", card: card(5) }, { type: "double", by: "c", card: card(5) }] as const)
    expect(reduceBlackjack(old, { ...event, at: 0 }, "a")).toBe(old);
});

it("shows the dealer's whole hand to a phone that came back after the deal", () => {
  const { state } = blackjack.start(["p0"], defaultsOf(blackjack.options), company, null);
  const missed = { game: "blackjack" as const, ...blackjack.view(state, "p0") };
  const { move } = table([[10, 8]], [10, 6], [2]);
  const shown = move("p0", { t: "stand" })
    .filter((e) => e.type === "reveal" || e.type === "draw")
    .reduce((t, event) => reduceBlackjack(t, { ...event, at: 0 }, "p0"), missed);
  expect(shown.dealer).toEqual(cards(10, 6, 2));
});

it("plays by the book", () => {
  expect(choosePlay(cards(10, 6), card(5), true)).toBe("stand");
  expect(choosePlay(cards(10, 6), card(10), true)).toBe("hit");
  expect(choosePlay(cards(6, 5), card(A), true)).toBe("double");
  expect(choosePlay(cards(6, 5), card(A), false)).toBe("hit");
  expect(choosePlay(cards(A, 6), card(5), true)).toBe("hit");
  expect(choosePlay(cards(A, 7), card(5), true)).toBe("stand");
  expect(choosePlay(cards(10, 7), card(A), true)).toBe("stand");
});

/* ---------- through the real room ---------- */

function must(room: RoomState, id: string, message: ClientMessage, now: number) {
  const update = handle(room, id, message, now, Math.random);
  if (typeof update === "string") throw new Error(update);
  return update;
}
/** As it arrives on the phone: a copy. */
const tableOf = (room: RoomState, id: string) => structuredClone(viewFor(room, id).table) as TableOf<"blackjack">;
const person = (room: RoomState, i: number) => {
  const player = join(room, `token-of-player-${i}-0000`, `p${i}`, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
};

describe("in the room", () => {
  it("fills a lone player's table with a CPU", () => {
    const room = createRoom("1234", 0);
    const id = person(room, 0);
    must(room, id, { t: "settings", game: "blackjack" }, 0);
    must(room, id, { t: "start" }, 0);
    expect(Object.keys(tableOf(room, id).seats)).toHaveLength(2);
  });

  it("plays to the end with any number of seats, phones moving along", () => {
    for (let seats = 2; seats <= 8; seats++)
      for (const [hands, seconds] of [[3, 0], [8, 15]]) {
        const room = createRoom("1234", 0);
        const ids = Array.from({ length: 1 + (seats % 3) }, (_, i) => person(room, i));
        while (room.players.length < seats) must(room, ids[0], { t: "addBot" }, 0);
        must(room, ids[0], { t: "settings", game: "blackjack", options: { hands, seconds } }, 0);
        must(room, ids[0], { t: "start" }, 0);
        for (let steps = 0; viewFor(room, ids[0]).phase === "play"; steps++) {
          expect(steps).toBeLessThan(3000);
          const now = room.busyUntil + 400;
          const before = ids.map((id) => tableOf(room, id));
          const actor = viewFor(room, ids[0]).waitingFor.find((id) => ids.includes(id));
          if (ids.length > 1 && Math.random() < 0.1) drop(room, ids[1], now);
          const due = nextAction(room);
          // Whatever the server has to do first, it does before anybody else gets a word in.
          const mine = actor !== undefined && (!due || (due.at > now && Math.random() < 0.8));
          let update;
          if (mine) {
            const { bets, seats: all } = tableOf(room, actor);
            const move: BlackjackMove = bets.length
              ? { t: "bet", amount: bets[0] }
              : { t: scoreOf(all[actor].hand).total < 15 ? "hit" : "stand" };
            update = must(room, actor, { t: "move", move }, now);
          } else update = tick(room, due!.at, Math.random)!;
          ids.forEach((id, i) => {
            const after = update.events.reduce((t, event) => reduceBlackjack(t, event as TimedEvent<"blackjack">, id), before[i]);
            const real = tableOf(room, id);
            expect(after.dealer).toEqual(real.dealer);
            expect(after.seats).toEqual(real.seats);
          });
        }
        const { players, table: final } = viewFor(room, ids[0]);
        expect(final?.game === "blackjack" && final.phase).toBe("over");
        const placed = players.filter((p) => p.place !== null);
        expect(placed).toHaveLength(Math.max(seats, ids.length));
        for (const p of placed) {
          expect(p.earned).toBe(placed.length - p.place!);
          expect(p.points).toBe(p.earned);
        }
      }
  });

  it("does not sit a latecomer down where the chips have run out", () => {
    const room = createRoom("1234", 0);
    const host = person(room, 0);
    for (let i = 0; i < 2; i++) must(room, host, { t: "addBot" }, 0);
    must(room, host, { t: "settings", game: "blackjack" }, 0);
    must(room, host, { t: "start" }, 0);
    const [broke, rich] = room.players.filter((p) => p.token === null).map((p) => p.id);
    const { seats } = room.play!.state as { seats: { id: string; chips: number }[] };
    seats.find((s) => s.id === broke)!.chips = 5;
    expect(person(room, 1)).toBe(rich);
    const waiting = person(room, 2);
    expect(viewFor(room, waiting).players.find((p) => p.id === waiting)).toMatchObject({ waiting: true });
  });

  it("lets a latecomer take over a CPU, cards and chips and all, but not the hole card", () => {
    const room = createRoom("1234", 0);
    const host = person(room, 0);
    must(room, host, { t: "addBot" }, 0);
    must(room, host, { t: "settings", game: "blackjack" }, 0);
    must(room, host, { t: "start" }, 0);
    const cpu = room.players.find((p) => p.token === null)!.id;
    must(room, host, { t: "move", move: { t: "bet", amount: 10 } }, room.busyUntil);
    while (viewFor(room, host).waitingFor.includes(cpu)) tick(room, nextAction(room)!.at, Math.random);
    const chips = tableOf(room, host).seats[cpu].chips;
    expect(person(room, 1)).toBe(cpu);
    const seen = tableOf(room, cpu);
    expect(seen.seats[cpu].chips).toBe(chips);
    if (seen.phase === "play") expect(seen.dealer[1]).toBeNull();
    expect(viewFor(room, cpu).players.find((p) => p.id === cpu)).toMatchObject({ bot: false });
  });
});

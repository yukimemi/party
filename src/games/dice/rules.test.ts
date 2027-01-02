import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { TableOf } from "../../game/protocol.ts";
import { chance } from "./bids.ts";
import { type Choice, choose } from "./bot.ts";
import { reduceDice } from "./reduce.ts";
import { dice, type DiceEvent, type DiceState } from "./rules.ts";

const company: Company = { rng: Math.random, isCpu: () => false, isAway: () => false, now: 0, openedAt: 0, holds: 0 };
/** Anything would do, so the tests can name their own dice. */
type Hands = Record<string, number[]>;

function begin(hands: Hands, options: Options = {}) {
  const ids = Object.keys(hands);
  const { state } = dice.start(ids, { ...defaultsOf(dice.options), ...options }, company, [ids[0]]);
  for (const id of ids) state.dice[id] = [...hands[id]];
  const attempt = (id: string, choice: Choice) => dice.move(state, id, { ...choice, turn: state.turn }, company);
  const move = (id: string, choice: Choice) => {
    const events = attempt(id, choice);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const bid = (id: string, count: number, face: number) => move(id, { t: "bid", count, face });
  const left = () => ids.map((id) => state.dice[id].length);
  return { ids, state, attempt, move, bid, left };
}

const find = <Type extends DiceEvent["type"]>(events: DiceEvent[], type: Type) =>
  events.find((e): e is Extract<DiceEvent, { type: Type }> => e.type === type);

describe("bidding", () => {
  it("only ever goes up: more dice, or a higher face", () => {
    const { bid, attempt } = begin({ a: [1, 2, 3], b: [4, 5, 6] });
    bid("a", 2, 4);
    for (const [count, face] of [[2, 4], [2, 3], [1, 6], [7, 2], [3, 7], [3, 1]])
      expect(attempt("b", { t: "bid", count, face })).toBe("badMove");
    bid("b", 2, 5);
    bid("a", 3, 2);
  });

  it("allows ones only when they are not jokers", () => {
    expect(begin({ a: [1], b: [1] }).attempt("a", { t: "bid", count: 1, face: 1 })).toBe("badMove");
    expect(begin({ a: [1], b: [1] }, { joker: 0 }).attempt("a", { t: "bid", count: 1, face: 1 })).toBeInstanceOf(Array);
  });

  it("leaves nothing but a doubt once all dice are on sixes", () => {
    const { state, bid } = begin({ a: [6], b: [2] });
    bid("a", 2, 6);
    expect(dice.act(state, "b", company, true)[0]).toMatchObject({ type: "call", call: "doubt" });
  });
});

describe("a doubt", () => {
  it("costs the doubter a die when the bid holds, jokers counted", () => {
    const { state, bid, move, left } = begin({ a: [1, 5, 2], b: [5, 1, 3], c: [6, 6, 6] });
    bid("a", 4, 5);
    const events = move("b", { t: "doubt" });
    expect(find(events, "verdict")).toMatchObject({ right: false, loser: "b", show: { count: 4 } });
    expect(left()).toEqual([3, 2, 3]);
    expect(dice.waiting(state)).toEqual(["b"]);
  });

  it("costs the bidder one when it does not, and without jokers a one is just a one", () => {
    const { state, bid, move, left } = begin({ a: [1, 5, 2], b: [5, 1, 3], c: [6, 6, 6] }, { joker: 0 });
    bid("a", 3, 5);
    const events = move("b", { t: "doubt" });
    expect(find(events, "verdict")).toMatchObject({ right: true, loser: "a", show: { count: 2 } });
    expect(left()).toEqual([2, 3, 3]);
    expect(dice.waiting(state)).toEqual(["a"]);
  });

  it("opens the cups round the table, the bidder's last, counting up", () => {
    const { bid, move } = begin({ a: [1, 2], b: [5, 5], c: [2, 5] });
    bid("a", 3, 5);
    const lifts = move("b", { t: "doubt" }).filter((e) => e.type === "lift");
    expect(lifts.map(({ id, from, to }) => [id, from, to])).toEqual([["b", 0, 2], ["c", 2, 3], ["a", 3, 4]]);
  });

  it("puts out whoever loses the last die, and skips them from then on", () => {
    const { state, ids, bid, move } = begin({ a: [2, 2], b: [3], c: [4, 4] });
    bid("a", 2, 2);
    const events = move("b", { t: "doubt" });
    expect(find(events, "dice")).toMatchObject({ id: "b", left: 0, place: 3 });
    expect(dice.waiting(state)).toEqual(["c"]);
    bid("c", 1, 2);
    bid("a", 1, 3);
    expect(dice.waiting(state)).toEqual(["c"]);
    expect(dice.view(state, "b").seats.map((s) => s.place)).toEqual([null, 3, null]);
    expect(dice.move(state, "b", { t: "doubt", turn: state.turn }, company)).toBe("notYourTurn");
    expect(ids).toHaveLength(3);
  });

  it("pays by finishing order", () => {
    const { state, bid, move } = begin({ a: [2], b: [3], c: [4] });
    bid("a", 3, 6);
    move("b", { t: "doubt" });
    state.dice.b = [3];
    state.dice.c = [4];
    bid("b", 1, 3);
    expect(dice.result(state)).toBeNull();
    expect(move("c", { t: "doubt" }).at(-1)).toEqual({ type: "win", id: "b" });
    expect(dice.result(state)).toEqual([
      { id: "b", place: 1, points: 2 },
      { id: "c", place: 2, points: 1 },
      { id: "a", place: 3, points: 0 },
    ]);
    expect(dice.waiting(state)).toEqual([]);
  });
});

describe("the optional calls", () => {
  it("gives a die back for an exact call, but never more than at the start", () => {
    const hands = { a: [2, 2, 3, 4, 5], b: [3, 2, 5, 6] };
    const { bid, move, left, state } = begin(hands, { exact: 1 });
    bid("a", 3, 2);
    expect(find(move("b", { t: "exact" }), "verdict")).toMatchObject({ right: true, loser: null });
    expect(left()).toEqual([5, 5]);
    Object.assign(state.dice, { a: [2, 2, 3, 4, 5], b: [3, 2, 5, 6, 6] });
    bid("b", 3, 2);
    expect(find(move("a", { t: "exact" }), "dice")).toBeUndefined();
    expect(left()).toEqual([5, 5]);
  });

  it("takes one for an exact call that is a die off", () => {
    const { bid, move, left } = begin({ a: [2, 2, 2], b: [3, 2, 5] }, { exact: 1 });
    bid("a", 3, 2);
    move("b", { t: "exact" });
    expect(left()).toEqual([3, 2]);
  });

  it("lets others cut in only when the room plays that way, and never the bidder", () => {
    const hands = { a: [2, 3], b: [3, 3], c: [4, 4] };
    const closed = begin(hands);
    closed.bid("a", 4, 6);
    expect(closed.attempt("c", { t: "doubt" })).toBe("notYourTurn");
    expect(closed.attempt("b", { t: "exact" })).toBe("badMove");

    const open = begin(hands, { anyone: 1, exact: 1 });
    open.bid("a", 4, 6);
    expect(open.attempt("a", { t: "doubt" })).toBe("badMove");
    expect(open.attempt("c", { t: "exact" })).toBe("notYourTurn");
    open.move("c", { t: "doubt" });
    expect(open.left()).toEqual([1, 2, 2]);
  });

  it("refuses a doubt that was meant for the bid before", () => {
    const { state, bid } = begin({ a: [2, 3], b: [3, 3], c: [4, 4] }, { anyone: 1 });
    bid("a", 1, 2);
    const { turn } = state;
    bid("b", 1, 3);
    expect(dice.move(state, "c", { t: "doubt", turn }, company)).toBe("tooLate");
  });
});

describe("secrets", () => {
  it("shows nobody another cup, before, during or after a round", () => {
    const { state, bid } = begin({ a: [2, 2, 2], b: [3, 3, 3], c: [4, 4, 4] });
    expect(dice.view(state, "a").hand).toEqual([2, 2, 2]);
    expect(dice.view(state, "stranger").hand).toEqual([]);
    for (const id of ["a", "stranger"]) expect(JSON.stringify(dice.view(state, id))).not.toContain("[3,3,3]");
    const quiet = bid("a", 6, 3);
    expect(JSON.stringify(quiet)).not.toContain("[2,2,2]");
    // The next round is all fives, and none of it may ride along with this one.
    const events = dice.move(state, "b", { t: "doubt", turn: state.turn }, { ...company, rng: () => 0.7 });
    expect(dice.view(state, "b").hand).toEqual([5, 5, 5]);
    expect(JSON.stringify(events)).toContain("[3,3,3]");
    expect(JSON.stringify(events)).not.toContain("5,5");
    expect(dice.view(state, "c").show).toBeNull();
  });

  it("leaves no trace of the dice in what somebody out of time does", () => {
    for (const hand of [[3, 3, 3], [5, 6, 6]]) {
      const { state, bid } = begin({ a: [2, 2, 2], b: hand });
      bid("a", 2, 2);
      expect(dice.act(state, "b", company, true)).toMatchObject([{ type: "bid", count: 2, face: 3 }]);
      const hopeless = begin({ a: [2, 2, 2], b: hand });
      hopeless.bid("a", 6, 3);
      expect(dice.act(hopeless.state, "b", company, true)[0].type).toBe("call");
    }
  });
});

describe("untrusted moves", () => {
  it("leaves the round as it was", () => {
    const { state, bid } = begin({ a: [2, 2], b: [3, 3] }, { exact: 1 });
    const { turn } = state;
    const junk = [
      null, 7, "doubt", {}, { t: "bid" }, { t: "doubt", turn }, { t: "exact", turn }, { t: "bid", count: 1, face: 2 },
      { t: "bid", turn, count: "1", face: 2 }, { t: "bid", turn, count: 1.5, face: 2 }, { t: "bid", turn, count: NaN, face: 2 },
      { t: "bid", turn, count: 0, face: 2 }, { t: "bid", turn, count: -1, face: 9 }, { t: "roll", turn },
    ];
    const before = JSON.stringify(state);
    for (const move of junk) expect(dice.move(state, "a", move, company)).toBeTypeOf("string");
    expect(dice.move(state, "b", { t: "bid", turn, count: 1, face: 2 }, company)).toBe("notYourTurn");
    for (const id of ["stranger", "__proto__"]) expect(dice.move(state, id, { t: "doubt", turn }, company)).toBe("notYourTurn");
    expect(JSON.stringify(state)).toBe(before);
    bid("a", 1, 2);
  });
});

describe("the CPU", () => {
  const situation = { named: new Set<number>(), joker: true, exact: false, short: false };

  it("does not doubt what its own dice prove, nor swallow the impossible", () => {
    for (let i = 0; i < 200; i++) {
      expect(choose({ ...situation, hand: [1, 4, 4], last: { count: 3, face: 4 }, total: 9 }, Math.random).t).toBe("bid");
      expect(choose({ ...situation, hand: [2, 3, 5], last: { count: 8, face: 6 }, total: 9 }, Math.random).t).toBe("doubt");
    }
  });

  it("does not open the same way every time", () => {
    const openings = Array.from({ length: 60 }, () => JSON.stringify(choose({ ...situation, hand: [2, 3, 4, 5, 6], last: null, total: 20 }, Math.random)));
    expect(new Set(openings).size).toBeGreaterThan(4);
  });

  it("weighs a bid like the dice do", () => {
    expect(chance({ count: 1, face: 3 }, 2, false)).toBeCloseTo(11 / 36);
    expect(chance({ count: 2, face: 3 }, 2, true)).toBeCloseTo(1 / 9);
    expect(chance({ count: 3, face: 3 }, 2, true, 1)).toBeCloseTo(1 / 9);
    expect(chance({ count: 4, face: 3 }, 2, true, 1)).toBe(0);
  });
});

/* ---------- in a real room ---------- */

const rng = Math.random;

function seat(room: RoomState, name: string): string {
  const player = join(room, `token-of-${name}-000000`, name, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
}

function open(names: string[], options: Options = {}, bots = 0) {
  const room = createRoom("1234", 0);
  const ids = names.map((name) => seat(room, name));
  const host = ids[0];
  for (let i = 0; i < bots; i++) handle(room, host, { t: "addBot" }, 0, rng);
  handle(room, host, { t: "settings", game: "dice", options }, 0, rng);
  const started = handle(room, host, { t: "start" }, 0, rng);
  if (typeof started === "string") throw new Error(started);
  return { room, ids, started };
}

const tableOf = (room: RoomState, id: string) => viewFor(room, id).table as TableOf<"dice">;
const stateOf = (room: RoomState) => room.play!.state as DiceState;

describe("in the room", () => {
  it("leaves people time to cut in on a bid before a CPU moves", () => {
    const pace = (anyone: number) => {
      const { room, ids: [a] } = open(["a"], { anyone }, 2);
      stateOf(room).next = a;
      const bid = { t: "bid", count: 1, face: 2, turn: viewFor(room, a).turn };
      handle(room, a, { t: "move", move: bid }, room.busyUntil, rng);
      // Nobody can cut in on the only person's own bid.
      const own = nextAction(room)!.at - room.busyUntil;
      tick(room, nextAction(room)!.at, () => 0);
      return [own, nextAction(room)!.at - room.busyUntil];
    };
    expect(Math.max(...pace(0))).toBeLessThan(2000);
    const [own, theirs] = pace(1);
    expect(own).toBeLessThan(2000);
    expect(theirs).toBeGreaterThan(2500);
  });

  it("plays on for somebody who drops or dawdles", () => {
    const { room, ids: [a, b] } = open(["a", "b"], { limit: 15 });
    stateOf(room).next = a;
    const due = nextAction(room)!;
    expect(due).toMatchObject({ id: a, why: "late" });
    tick(room, due.at, rng);
    expect(viewFor(room, a).waitingFor).toEqual([b]);
    drop(room, b, due.at);
    expect(tick(room, nextAction(room)!.at, rng)).not.toBeNull();
  });

  it("moves the table on the phone to where the server has it", () => {
    for (let game = 0; game < 20; game++) {
      const { room, ids } = open(["a", "b", "c"], { exact: 1, dice: 3 });
      for (const player of room.players) player.auto = true;
      for (let action = nextAction(room); action; action = nextAction(room)) {
        const before = tableOf(room, ids[0]);
        const { events } = tick(room, action.at, rng)!;
        const after = events.reduce((table, event) => reduceDice(table, event as DiceEvent), before);
        expect(after.seats.map((s) => s.dice)).toEqual(tableOf(room, ids[0]).seats.map((s) => s.dice));
        if (viewFor(room, ids[0]).phase === "result") expect(after.show).toEqual(tableOf(room, ids[0]).show);
      }
    }
  });

  it.each([2, 3, 4, 5, 6, 7, 8])("reaches an end with %i players, whatever the rules", (players) => {
    for (let game = 0; game < 24; game++) {
      const flag = (bit: number) => (game >> bit) & 1;
      const { room, ids } = open(["a"], { dice: flag(0) ? 3 : 5, joker: flag(1), exact: flag(2), anyone: flag(3), limit: 15 }, players - 1);
      // Half the time the person never touches the phone.
      const asleep = flag(1) === 1;
      if (!asleep) room.players[0].auto = true;
      let last = 0;
      let steps = 0;
      for (let action = nextAction(room); action; action = nextAction(room)) {
        expect(++steps).toBeLessThan(5000);
        const { events } = tick(room, action.at, rng)!;
        for (const event of events) {
          expect(event.at).toBeGreaterThan(last);
          last = event.at;
        }
        const { seats, hand } = tableOf(room, ids[0]);
        expect(hand).toHaveLength(seats[0].dice);
        expect(Math.max(...seats.map((s) => s.dice))).toBeLessThanOrEqual(stateOf(room).full);
      }
      const { players: shown, phase } = viewFor(room, ids[0]);
      expect(phase).toBe("result");
      expect(shown.map((p) => p.earned).sort((p, q) => q - p)).toEqual(Array.from({ length: players }, (_, i) => players - 1 - i));
      expect(shown.map((p) => p.place! + p.earned)).toEqual(Array(players).fill(players));
    }
  });
});

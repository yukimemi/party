import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import type { Options } from "../../game/module.ts";
import type { TableOf } from "../../game/protocol.ts";
import type { Claim, Game } from "./engine.ts";
import type { IppatsuMove } from "./rules.ts";
import { parseKinds, type Tile } from "./tiles.ts";

const rng = Math.random;

function seat(room: RoomState, name: string): string {
  const player = join(room, `token-of-${name}-000000`, name, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
}

/** A game under way, hosted by the first of `names`. */
function begin(names: string[], options: Options = {}) {
  const room = createRoom("1234", 0);
  const ids = names.map((name) => seat(room, name));
  const send = (id: string, message: Parameters<typeof handle>[2], now = 0) => {
    const update = handle(room, id, message, now, rng);
    if (typeof update === "string") throw new Error(update);
    return update;
  };
  send(ids[0], { t: "settings", game: "ippatsu", options });
  const first = send(ids[0], { t: "start" });
  const { game } = room.play!.state as { game: Game };
  const move = (id: string, move: IppatsuMove, now = room.busyUntil) => send(id, { t: "move", move }, now);
  const seatOf = (id: string) => game.seats.findIndex((s) => s.id === id);
  /** Makes it `id`'s turn with a tile in hand, from now on. */
  const giveTurn = (id: string) => {
    Object.assign(game, { phase: "turn", turn: seatOf(id), claims: [], offer: null });
    game.drawn ??= game.wall.pop()!;
    room.play!.openedAt = room.busyUntil;
  };
  /** Has `by` offer a tile to whoever is listed in `claims`. */
  const offer = (by: string, tile: Tile, claims: (Partial<Claim> & { id: string })[]) => {
    giveTurn(by);
    Object.assign(game, {
      phase: "claim",
      drawn: null,
      offer: { tile, by: seatOf(by), kan: false },
      claims: claims.map(({ id, ...claim }) => ({ seat: seatOf(id), ron: false, pon: [], chi: [], kan: false, answer: null, ...claim })),
    });
  };
  return { room, ids, send, first, game, move, giveTurn, offer, seatOf };
}

const tableOf = (room: RoomState, id: string) => viewFor(room, id).table as TableOf<"ippatsu">;

/** Lets the clock run, and the CPUs and timeouts with it, until `done`. */
function runUntil(room: RoomState, done: () => boolean) {
  let now = room.busyUntil;
  for (let i = 0; i < 20_000 && !done(); i++) {
    const action = nextAction(room);
    if (!action) throw new Error("nobody is due");
    now = Math.max(now, action.at);
    tick(room, now, rng);
  }
  expect(done()).toBe(true);
  return now;
}

/** Plays on by CPU until a hand is finished, then gives the phones back. */
function finishHand({ room, game }: ReturnType<typeof begin>, names: string[]) {
  for (const player of room.players) player.auto = true;
  const now = runUntil(room, () => game.phase === "scored");
  for (const name of names) seat(room, name);
  return now;
}

/** Tiles for a shorthand hand, each used once. */
const tilesOf = (text: string) => parseKinds(text).map((kind, i, kinds) => kind * 4 + i - kinds.indexOf(kind));
const READY = tilesOf("234m345p22s67888s");
const [EAST_TILE] = tilesOf("1z");

describe("who sits at the table", () => {
  it("fills up with CPUs and never shows a player anyone else's tiles", () => {
    const { room, ids: [a, b], game, giveTurn } = begin(["a", "b"]);
    expect(room.play!.ids).toHaveLength(4);
    giveTurn(a);
    expect(tableOf(room, a)).toMatchObject({ drawn: game.drawn, options: { tsumo: expect.any(Boolean) } });
    expect(tableOf(room, b)).toMatchObject({ drawn: null, options: null, outcome: null });
    const seen = JSON.stringify(viewFor(room, b));
    for (const secret of ["token-of", '"wall"', '"hidden"', "waits"]) expect(seen).not.toContain(secret);
    for (const s of game.seats) (s.id === b ? expect(seen) : expect(seen).not).toContain(JSON.stringify(s.hand));
  });

  it("seats three under the rules they asked for, and lets the rest sit out in turn", () => {
    const { room, ids, send, game } = begin(["a", "b", "c", "d"], { seats: 3, length: 0, red: 0 });
    expect(game.rules).toMatchObject({ seats: 3, length: "single", red: false, openTanyao: true, wheels: false });
    const d = ids[3];
    expect(room.play!.ids).toEqual(ids.slice(0, 3));
    expect(tableOf(room, d)).toMatchObject({ hand: [], drawn: null, options: null, claim: null });
    expect(handle(room, d, { t: "move", move: { t: "quiet", on: true } }, 0, rng)).toBe("notYourTurn");
    send(ids[0], { t: "lobby" });
    send(ids[0], { t: "start" });
    expect(room.play!.ids).toContain(d);
  });

  it("gives a latecomer the seat of a CPU, tiles and all", () => {
    const { room, ids: [a], game, giveTurn, move } = begin(["a"]);
    const cpus = room.players.filter((p) => p.token === null).map((p) => p.id);
    const late = seat(room, "late");
    expect(cpus).toContain(late);
    expect(room.players).toHaveLength(4);
    expect(tableOf(room, late).hand).toEqual(game.seats.find((s) => s.id === late)!.hand);
    expect(viewFor(room, a).players.find((p) => p.id === late)).toMatchObject({ name: "late", bot: false, waiting: false });
    giveTurn(late);
    expect(nextAction(room)).toBeNull();
    expect(move(late, { t: "discard", tile: game.drawn! }).events[0]).toMatchObject({ type: "discard", by: late });
    seat(room, "c");
    seat(room, "d");
    // No CPU left to replace, so the next one watches.
    const e = seat(room, "e");
    expect(viewFor(room, a).players.find((p) => p.id === e)?.waiting).toBe(true);
  });

  it("plays on for a leaver, then clears the seat and books the points", () => {
    const { room, ids: [a, b], send, game } = begin(["a", "b"], { length: 0 });
    send(b, { t: "leave" });
    room.players.find((p) => p.id === a)!.auto = true;
    runUntil(room, () => game.phase === "over");
    const { phase, players } = viewFor(room, a);
    expect(phase).toBe("result");
    expect(players.map((p) => p.id)).not.toContain(b);
    for (const p of players) expect(p.place).toBe(game.order!.indexOf(p.id) + 1);
    for (const p of players) expect(p.points).toBe(p.earned);
    expect(room.orders.ippatsu).toEqual(game.order);
  });
});

describe("moves", () => {
  it("survives messages no client would send", () => {
    const { room, ids: [a], giveTurn } = begin(["a"]);
    giveTurn(a);
    const before = JSON.stringify(room.play!.state);
    for (const move of [
      null, "x", {}, { t: "discard" }, { t: "discard", tile: "x" }, { t: "kan", kind: 99 }, { t: "answer" },
      { t: "answer", type: "pon", tiles: [null] }, { t: "answer", type: "chi", tiles: "ab" }, { t: "nonsense" }, { t: "north" },
    ])
      expect(typeof handle(room, a, { t: "move", move }, 0, rng), JSON.stringify(move)).toBe("string");
    expect(JSON.stringify(room.play!.state)).toBe(before);
  });

  it("does not tell the table who is thinking about a call", () => {
    const { room, ids: [a, b], game, offer, move } = begin(["a", "b"], { limit: 30 });
    offer(a, EAST_TILE, [{ id: b, pon: [[1, 2]] }]);
    expect(viewFor(room, b)).toMatchObject({ waitingFor: [b], table: { claim: { pon: [[1, 2]], tile: EAST_TILE } } });
    expect(viewFor(room, a)).toMatchObject({ waitingFor: [], deadline: null, table: { claim: null } });
    move(b, { t: "quiet", on: true });
    expect(game.phase).toBe("turn");
    expect(tableOf(room, b).quiet).toBe(true);
  });

  it("has CPUs with no use for a tile pass on it at once, and asks people", () => {
    const { room, ids: [a, b], game, giveTurn, move, seatOf } = begin(["a", "b"]);
    const cpu = room.players.find((p) => p.token === null)!.id;
    // South round, and `a` deals: nobody else gets anything for a triplet of east.
    Object.assign(game, { wind: 1, dealer: seatOf(a) });
    for (const holder of [cpu, b]) {
      for (const s of game.seats) Object.assign(s, { hand: tilesOf("147m258p369s2345z"), waits: [] });
      game.seats[seatOf(holder)].hand = tilesOf("234m345p678s1156z");
      giveTurn(a);
      game.drawn = EAST_TILE + 3;
      const { events } = move(a, { t: "discard", tile: game.drawn });
      expect(events.map((e) => e.type)).toEqual(holder === cpu ? ["discard", "draw"] : ["discard"]);
      expect(viewFor(room, b).waitingFor).toEqual(holder === cpu ? [game.seats[game.turn].id] : [b]);
    }
  });
});

describe("the clock", () => {
  it("throws the drawn tile for a player who ran out of time", () => {
    const { room, ids: [a], game, giveTurn, seatOf } = begin(["a"], { limit: 15 });
    giveTurn(a);
    Object.assign(game.seats[seatOf(a)], { hand: tilesOf("147m258p369s1234z") });
    const drawn = (game.drawn = tilesOf("5z")[0]);
    const due = nextAction(room)!;
    expect(due).toEqual({ id: a, at: room.play!.openedAt + 15_000, why: "late" });
    expect(viewFor(room, a).deadline).toBe(due.at);
    expect(tick(room, due.at - 1, rng)).toBeNull();
    expect(tick(room, due.at, rng)!.events[0]).toMatchObject({ type: "discard", by: a, tile: drawn });
    expect(room.players[0].auto).toBe(false);
  });

  it.each([[0, null], [15, 10_000], [30, 10_000]])("with a limit of %i s, leaves %s ms to answer a discard", (limit, ms) => {
    const { room, ids: [a, b], game, offer } = begin(["a", "b"], { limit });
    offer(a, EAST_TILE, [{ id: b, pon: [[1, 2]] }]);
    const { openedAt } = room.play!;
    expect(viewFor(room, b).deadline).toBe(ms && openedAt + ms);
    if (!ms) return expect(nextAction(room)).toBeNull();
    // Whoever is out of time lets it go by.
    expect(tick(room, openedAt + ms, rng)!.events[0].type).toBe("draw");
    expect(game.seats.every((s) => !s.melds.length)).toBe(true);
  });

  it("throws a useless tile by itself after a riichi, without a countdown", () => {
    for (const limit of [0, 15]) {
      const { room, ids: [a], game, giveTurn, seatOf } = begin(["a"], { limit });
      giveTurn(a);
      Object.assign(game.seats[seatOf(a)], { hand: READY, riichi: "riichi" });
      game.drawn = EAST_TILE;
      const { openedAt } = room.play!;
      expect(nextAction(room)).toEqual({ id: a, at: openedAt + 650, why: "late" });
      expect(viewFor(room, a).deadline).toBeNull();
      expect(tick(room, openedAt + 650, rng)!.events[0]).toMatchObject({ type: "discard", by: a, tile: EAST_TILE });
    }
    // A win is a choice again.
    const { room, ids: [a], game, giveTurn, seatOf } = begin(["a"]);
    giveTurn(a);
    Object.assign(game.seats[seatOf(a)], { hand: READY, riichi: "riichi" });
    [game.drawn] = tilesOf("5s");
    expect(nextAction(room)).toBeNull();
  });

  it("gives everybody a fresh clock when the table moves on, not when one of them answers", () => {
    const { room, ids: [a, b, c], offer, move } = begin(["a", "b", "c", "d"], { limit: 15 });
    offer(a, EAST_TILE, [{ id: b, chi: [[1, 2]] }, { id: c, pon: [[3, 4]] }]);
    const before = viewFor(room, c);
    expect(move(b, { t: "answer", type: "pass" }, room.busyUntil + 4000).events).toEqual([]);
    expect(viewFor(room, c)).toMatchObject({ turn: before.turn, deadline: before.deadline, waitingFor: [c] });
    expect(viewFor(room, b)).toMatchObject({ waitingFor: [], deadline: null });
    move(c, { t: "answer", type: "pass" }, room.busyUntil + 5000);
    const after = viewFor(room, c);
    expect(after.turn).toBe(before.turn + 1);
    expect(viewFor(room, after.waitingFor[0]).deadline).toBe(room.busyUntil + 15_000);
  });

  it.each(["turn", "claim"] as const)("takes over a timed seat a minute after it dropped, not at its first %s timeout", (phase) => {
    const { room, ids: [a, b], game, giveTurn, offer, seatOf } = begin(["a", "b"], { limit: 15 });
    giveTurn(b);
    Object.assign(game.seats[seatOf(b)], { hand: READY, waits: [] });
    game.drawn = EAST_TILE;
    if (phase === "claim") {
      const by = game.seats[(seatOf(b) + 3) % 4].id;
      offer(by, READY.at(-1)! + 1, [{ id: b, pon: [READY.slice(-2)], kan: true }]);
    }
    const droppedAt = room.play!.openedAt;
    drop(room, b, droppedAt);
    const isAuto = () => viewFor(room, a).players.find((p) => p.id === b)?.auto;
    const timeout = droppedAt + (phase === "turn" ? 15_000 : 10_000);
    expect(nextAction(room)).toEqual({ id: b, at: timeout, why: "late" });
    expect(tick(room, timeout, rng)?.events[0]).toMatchObject(
      phase === "turn" ? { type: "discard", by: b, tile: EAST_TILE } : { type: "draw", by: b },
    );
    expect(isAuto()).toBe(false);

    giveTurn(b);
    Object.assign(game.seats[seatOf(b)], { hand: READY });
    game.drawn = EAST_TILE;
    room.play!.openedAt = droppedAt + 59_000;
    const due = nextAction(room)!;
    expect(due).toMatchObject({ id: b, why: "dropped" });
    expect(due.at).toBeGreaterThanOrEqual(droppedAt + 60_000);
    expect(tick(room, due.at - 1, () => 0)).toBeNull();
    expect(tick(room, due.at, () => 0)?.events[0]).toMatchObject({ type: "riichi", by: b });
    expect(isAuto()).toBe(true);
    seat(room, "b");
    expect(isAuto()).toBe(false);
  });

  it("puts events on the clock in order, never on top of each other", () => {
    const { room, first, game } = begin(["a"], { length: 0 });
    let last = first.events.at(-1)!.at;
    room.players[0].auto = true;
    while (game.phase !== "over")
      for (const event of tick(room, nextAction(room)!.at, rng)!.events) {
        expect(event.at).toBeGreaterThan(last);
        last = event.at;
      }
  });
});

describe("a finished hand", () => {
  it("stays until every person has seen it, without calling anybody to act", () => {
    const begun = begin(["a", "b"]);
    const { room, ids: [a, b], game, move } = begun;
    const now = finishHand(begun, ["a", "b"]);
    const { turn } = viewFor(room, b);
    expect(viewFor(room, b)).toMatchObject({ waitingFor: [], deadline: null, bgm: { track: "ippatsu.battle" } });
    const { deals } = game;
    expect(move(a, { t: "next" }, now).events).toEqual([]);
    expect(viewFor(room, b)).toMatchObject({ turn, table: { outcome: { done: [a] } } });
    move(b, { t: "next" }, now);
    expect(viewFor(room, b).turn).toBe(turn + 1);
    expect(game.phase === "over" || game.deals === deals + 1).toBe(true);
  });

  it("does not wait for a phone that is gone", () => {
    const begun = begin(["a", "b"]);
    const { room, ids: [a, b], game, move } = begun;
    const now = finishHand(begun, ["a", "b"]);
    drop(room, b, now);
    expect(move(a, { t: "next" }, now).events.length).toBeGreaterThan(0);
    expect(game.phase).not.toBe("scored");
  });

  it("moves on by itself after half a minute, and no sooner for the CPUs", () => {
    const begun = begin(["a", "b"]);
    const { room, ids: [a], game, move } = begun;
    finishHand(begun, ["a", "b"]);
    const { openedAt } = room.play!;
    expect(nextAction(room)?.at).toBe(openedAt + 30_000);
    move(a, { t: "next" }, openedAt + 1000);
    expect(nextAction(room)?.at).toBe(openedAt + 30_000);
    expect(tick(room, openedAt + 29_999, rng)).toBeNull();
    expect(tick(room, openedAt + 30_000, rng)!.events.length).toBeGreaterThan(0);
    expect(game.phase).not.toBe("scored");
  });

  it("holds the sums back until the fanfare is over", () => {
    const { room, ids: [a], game, giveTurn, move, seatOf } = begin(["a"]);
    giveTurn(a);
    Object.assign(game.seats[seatOf(a)], { hand: READY, riichi: "riichi" });
    [game.drawn] = tilesOf("5s");
    const { events, applyAt } = move(a, { t: "tsumo" });
    expect(events.map((e) => e.type)).toEqual(["win", "value"]);
    expect(applyAt).toBe(room.busyUntil);
    expect(applyAt).toBeGreaterThan(events[1].at);
  });
});

it("switches to the chase with the riichi and back with the fanfare", () => {
  const { room, ids: [a, b], game, giveTurn, move, seatOf } = begin(["a", "b"]);
  giveTurn(a);
  Object.assign(game.seats[seatOf(a)], { hand: READY, riichi: "riichi" });
  game.drawn = EAST_TILE;
  move(a, { t: "discard", tile: EAST_TILE });
  expect(viewFor(room, b).bgm.track).toBe("ippatsu.pinch");
  giveTurn(a);
  [game.drawn] = tilesOf("5s");
  const { events } = move(a, { t: "tsumo" });
  expect(viewFor(room, b).bgm).toEqual({ track: "ippatsu.battle", startAt: events[1].at });
});

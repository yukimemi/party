import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import type { Options } from "../../game/module.ts";
import type { ClientMessage, TableOf, TimedEvent } from "../../game/protocol.ts";
import { makeCard, makeWild } from "./cards.ts";
import { RECENT } from "./engine.ts";
import { reduceRasuichi } from "./reduce.ts";
import type { RasuichiEvent, RasuichiMove, RasuichiState } from "./rules.ts";

const rng = Math.random;

function seat(room: RoomState, name: string): string {
  const player = join(room, `token-of-${name}-000000`, name, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
}

function must(room: RoomState, id: string, message: ClientMessage, now = 0) {
  const update = handle(room, id, message, now, rng);
  if (typeof update === "string") throw new Error(update);
  return update;
}

/** Two people, some CPUs, and the cards on the table. */
function deal({ bots = 0, options = {} }: { bots?: number; options?: Options } = {}) {
  const room = createRoom("1234", 0);
  const a = seat(room, "a");
  const b = seat(room, "b");
  for (let i = 0; i < bots; i++) must(room, a, { t: "addBot" });
  must(room, a, { t: "settings", game: "rasuichi", options });
  must(room, a, { t: "start" });
  const play = room.play!;
  const { game } = play.state as RasuichiState;
  const move = (id: string, move: RasuichiMove, now = 0) => must(room, id, { t: "move", move }, now);
  return { room, a, b, play, game, move };
}

function tableOf(room: RoomState, id: string): TableOf<"rasuichi"> {
  const { table } = viewFor(room, id);
  if (table?.game !== "rasuichi") throw new Error("not dealt");
  return table;
}

describe("the table", () => {
  it("never shows a player anyone else's cards", () => {
    const { room, a, b } = deal();
    const theirs = tableOf(room, b).hand;
    expect(tableOf(room, a).hand).toHaveLength(7);
    expect(tableOf(room, a).hand).not.toEqual(theirs);
    expect(JSON.stringify(viewFor(room, a))).not.toContain(JSON.stringify(theirs));
    expect(JSON.stringify(viewFor(room, a))).not.toContain("token-of");
    expect(tableOf(room, seat(room, "late")).hand).toEqual([]);
  });

  it("keeps a drawn card and a bluffed +4 secret", () => {
    const { room, a, b, game, move } = deal({ options: { challenge: 1 } });
    game.turn = 0;
    game.drawn = game.seats[0].hand[0];
    expect(tableOf(room, a).drawn).toBe(game.drawn);
    expect(tableOf(room, b).drawn).toBeNull();
    game.drawn = null;
    const four = makeWild(true);
    game.seats[0].hand[0] = four;
    move(a, { t: "play", cards: [four], color: 2 });
    expect(tableOf(room, b).penalty).toEqual({ count: 4, kind: "wild4", challengeable: true });
    expect(JSON.stringify(viewFor(room, b))).not.toContain("bluff");
  });

  it("refuses junk off the wire, and leaves the round as it was", () => {
    const { room, a, play, game } = deal();
    game.turn = 0;
    const before = JSON.stringify(play);
    const junk = [
      null, 7, {}, { t: "play" }, { t: "play", cards: "x" }, { t: "play", cards: [1.5] }, { t: "play", cards: [-1] },
      { t: "swap", to: null }, { t: "catch" }, { t: "pass" },
    ];
    for (const move of junk) expect(handle(room, a, { t: "move", move }, 0, rng)).toBeTypeOf("string");
    expect(JSON.stringify(play)).toBe(before);
  });

  it("moves a play on the phone just as the server does, buried cards and all", () => {
    const { room, a, b, game, move } = deal();
    const card = (i: number) => makeCard(0, 1 + (i % 9), i < 9 ? 0 : 1);
    game.seats.forEach((s, i) => (s.hand = Array.from({ length: 6 }, (_, n) => card(n * 2 + i))));
    Object.assign(game, { turn: 0, color: 0 });
    for (let i = 0; i <= RECENT; i++) {
      const before = [a, b].map((id) => tableOf(room, id));
      const { events } = move(i % 2 ? b : a, { t: "play", cards: [card(i)], call: true });
      const after = events.reduce(
        (tables, event) => tables.map((t, n) => reduceRasuichi(t, event as TimedEvent & RasuichiEvent, [a, b][n])),
        before,
      );
      [a, b].forEach((id, n) => {
        const { hand, seats, pile, color } = tableOf(room, id);
        expect(after[n]).toMatchObject({ hand, seats, pile, color });
      });
    }
    expect(tableOf(room, a).pile).toHaveLength(RECENT);
  });
});

describe("the last card", () => {
  it("gives people time to catch a forgotten call, without a fresh turn", () => {
    const { room, b, game, move } = deal({ bots: 1 });
    game.turn = 2;
    const usual = nextAction(room)!.at;
    const { turn } = viewFor(room, b);
    game.uncalled = 0;
    expect(nextAction(room)!.at).toBeGreaterThan(usual + 2000);
    const caught = move(b, { t: "catch" }, usual);
    expect(caught.events.map((e) => e.type)).toEqual(["caught", "draw"]);
    expect(game.seats[0].hand).toHaveLength(9);
    expect(game.turn).toBe(2);
    expect(viewFor(room, b).turn).toBe(turn);
    expect(handle(room, b, { t: "move", move: { t: "catch" } }, usual, rng)).toBe("tooLate");
  });

  it("leaves the player to act only the time they had when somebody calls", () => {
    const { room, a, b, play, game, move } = deal({ options: { limit: 15 } });
    game.turn = 1;
    game.uncalled = 0;
    const now = nextAction(room)!.at - 100;
    move(a, { t: "call" }, now);
    expect(nextAction(room)!.at).toBe(room.busyUntil + 100);
    // Before the turn has even opened, the whole of it is still to come.
    game.uncalled = 0;
    play.openedAt = room.busyUntil;
    move(b, { t: "catch" }, room.busyUntil - 500);
    expect(nextAction(room)!.at).toBe(room.busyUntil + 15_000);
  });

  it("does not take over a dropped player's turn during a call's show", () => {
    const { room, a, b, play, game, move } = deal();
    game.turn = 1;
    drop(room, b, play.openedAt + 5000);
    const due = nextAction(room)!.at;
    game.uncalled = 0;
    move(a, { t: "call" }, due - 100);
    expect(nextAction(room)!.at).toBe(room.busyUntil);
    expect(tick(room, room.busyUntil - 1, rng)).toBeNull();
  });

  it("does not time out an overdue player during a call's show", () => {
    const { room, a, b, play, game, move } = deal({ options: { limit: 15 } });
    game.turn = 1;
    drop(room, b, play.openedAt + 5000);
    game.uncalled = 0;
    move(a, { t: "call" }, play.openedAt + 15_500);
    expect(nextAction(room)!.at).toBe(room.busyUntil);
    expect(tick(room, room.busyUntil - 1, rng)).toBeNull();
  });
});

describe("a round", () => {
  it("switches the music when somebody is down to one card", () => {
    const { room, a, game, move } = deal({ bots: 1, options: { call: 0 } });
    expect(room.bgm.track).toBe("battle");
    Object.assign(game, { turn: 0, color: 0 });
    game.seats[0].hand = [makeCard(0, 1), makeCard(0, 2)];
    move(a, { t: "play", cards: [makeCard(0, 1)] });
    expect(room.bgm.track).toBe("pinch");
  });

  it("pays the winner, who also opens the next round", () => {
    const { room, a } = deal({ bots: 2 });
    for (const player of room.players) player.auto = true;
    let last = 0;
    for (let action = nextAction(room); action; action = nextAction(room))
      for (const event of tick(room, action.at, rng)!.events) {
        expect(event.at).toBeGreaterThan(last);
        last = event.at;
      }
    const { phase, players } = viewFor(room, a);
    expect(phase).toBe("result");
    const [winner, ...rest] = players.toSorted((p, q) => p.place! - q.place!);
    expect(winner.points).toBeGreaterThan(0);
    expect(winner.earned).toBe(winner.points);
    expect(rest.map((p) => [p.place, p.points])).toEqual([[2, 0], [3, 0], [4, 0]]);
    must(room, a, { t: "start" }, room.busyUntil);
    expect(viewFor(room, a)).toMatchObject({ phase: "play", round: 2, waitingFor: [winner.id] });
  });
});

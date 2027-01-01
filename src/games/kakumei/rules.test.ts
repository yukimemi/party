import { describe, expect, it } from "vitest";
import {
  createRoom,
  drop,
  handle,
  join,
  nextAction,
  type RoomState,
  tick,
  type Update,
  viewFor,
} from "../../../worker/room.ts";
import type { ClientMessage, TableOf } from "../../game/protocol.ts";
import { type Card, makeCard } from "../../cards/cards.ts";
import type { Game } from "./engine.ts";
import type { KakumeiMove } from "./rules.ts";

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

function roomOf(...names: string[]) {
  const room = createRoom("1234", 0);
  const ids = names.map((name) => seat(room, name));
  must(room, ids[0], { t: "settings", game: "kakumei" });
  return { room, ids };
}

const move = (move: KakumeiMove) => ({ t: "move", move }) as const;
const tableOf = (room: RoomState, id: string) => viewFor(room, id).table as TableOf<"kakumei">;
const gameIn = (room: RoomState) => (room.play!.state as { game: Game }).game;
const titles = (room: RoomState, id: string) => Object.values(tableOf(room, id).seats).map((s) => s.title);

/** Runs CPUs and timeouts until the game wants a connected human, or ends. */
function settle(room: RoomState) {
  const updates: Update[] = [];
  let now = room.busyUntil;
  for (let action = nextAction(room); action; action = nextAction(room)) {
    now = Math.max(now, action.at);
    updates.push(tick(room, now, rng)!);
  }
  return { now, updates };
}

/** Leaves `id` to the CPU, plays the round out, and hands the seat back. */
function playOut(room: RoomState, id: string) {
  const player = room.players.find((p) => p.id === id)!;
  player.auto = true;
  const done = settle(room);
  player.auto = false;
  return done;
}

describe("kakumei at the table", () => {
  it("never shows a player anyone else's cards", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    const late = seat(room, "late");
    const hands = [a, b].map((id) => tableOf(room, id).hand);
    expect(hands[0]).toHaveLength(27);
    expect(new Set(hands.flat()).size).toBe(54);
    for (const [viewer, secrets] of [[a, [hands[1]]], [b, [hands[0]]], [late, hands]] as const)
      for (const secret of secrets)
        expect(JSON.stringify(viewFor(room, viewer))).not.toContain(JSON.stringify(secret).slice(1, -1));
    expect(tableOf(room, late).hand).toEqual([]);
    expect(tableOf(room, a).seats[b].cards).toBe(27);
  });

  it("tells only the giver and the taker which cards were given", () => {
    const { room, ids: [a, b, c] } = roomOf("a", "b", "c");
    must(room, a, { t: "settings", options: { sevenGive: 1 } });
    must(room, a, { t: "start" });
    const game = gameIn(room);
    game.turn = 0;
    game.seats[0].hand = [makeCard(0, 7), makeCard(1, 4), makeCard(2, 9)];
    must(room, a, move({ t: "play", cards: [makeCard(0, 7)] }));
    expect(tableOf(room, c).pending).toEqual({ kind: "give", by: a, to: b, max: 1 });
    expect(viewFor(room, c).waitingFor).toEqual([a]);
    const { events } = must(room, a, move({ t: "choose", cards: [makeCard(1, 4)] }));
    expect(events[0]).toEqual({ type: "give", by: a, to: b, count: 1, at: expect.any(Number) });
    expect(tableOf(room, b).hand).toContain(makeCard(1, 4));
  });

  it("offers every rule to the host alone, and keeps bad values out", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    expect(handle(room, b, { t: "settings", options: { stairs: 0 } }, 0, rng)).toBe("notHost");
    must(room, a, { t: "settings", options: { stairs: 0, jokers: 9, seconds: 40 } });
    expect(viewFor(room, a).options).toMatchObject({ stairs: 0, jokers: 2, seconds: 40 });
    must(room, a, { t: "settings", options: { jokers: 0 } });
    must(room, a, { t: "start" });
    expect(gameIn(room).rules).toMatchObject({ stairs: false, revolution: true, jokers: 0 });
    expect(tableOf(room, a).hand).toHaveLength(26);
  });

  it("refuses nonsense off the wire and leaves the table alone", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    const game = gameIn(room);
    const now = game.seats[game.turn].id;
    const other = now === a ? b : a;
    const before = JSON.stringify(room);
    const [card] = tableOf(room, now).hand;
    const tries: [string, unknown, string][] = [
      [now, null, "badCards"],
      [now, 7, "badCards"],
      [now, { t: "play", cards: "all" }, "badCards"],
      [now, { t: "play", cards: [1.5] }, "badCards"],
      [now, { t: "play", cards: [card, card] }, "badCards"],
      [now, { t: "play", cards: tableOf(room, other).hand.slice(0, 1) }, "badCards"],
      [now, { t: "steal", cards: [card] }, "badMove"],
      [now, { t: "choose", cards: [card] }, "notYourTurn"],
      [now, { t: "pass" }, "mustLead"],
      [other, { t: "pass" }, "notYourTurn"],
    ];
    for (const [id, what, why] of tries) expect(handle(room, id, { t: "move", move: what }, 0, rng)).toBe(why);
    expect(JSON.stringify(room)).toBe(before);
  });

  it("covers for someone who drops, and hands the seat back on return", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    gameIn(room).turn = 1;
    drop(room, b, room.busyUntil);
    const due = nextAction(room)!;
    expect(due).toMatchObject({ id: b, why: "dropped" });
    expect(tick(room, due.at, rng)).not.toBeNull();
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(true);
    seat(room, "b");
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(false);
  });

  it("moves for whoever lets the turn limit run out", () => {
    const { room, ids: [a] } = roomOf("a", "b");
    must(room, a, { t: "settings", options: { seconds: 20 } });
    must(room, a, { t: "start" });
    const [id] = viewFor(room, a).waitingFor;
    const deadline = room.busyUntil + 20_000;
    expect(viewFor(room, id).deadline).toBe(deadline);
    expect(tick(room, deadline - 1, rng)).toBeNull();
    expect(tick(room, deadline, rng)!.events[0]).toMatchObject({ type: "play", by: id });
  });

  it("switches the song on the revolution itself", () => {
    const { room, ids: [a] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    expect(room.bgm.track).toBe("kakumei.battle");
    const game = gameIn(room);
    const fours = [0, 1, 2, 3].map((suit) => makeCard(suit as 0, 4));
    game.turn = 0;
    game.seats[0].hand = [...fours, makeCard(0, 13), makeCard(1, 13)];
    const { events, applyAt } = must(room, a, move({ t: "play", cards: fours }), 50_000);
    const flip = events.find((e) => e.type === "revolution")!;
    expect(room.bgm).toEqual({ track: "kakumei.revolution", startAt: flip.at });
    expect(flip.at).toBe(applyAt);
    expect(tableOf(room, a).revolution).toBe(true);
    // The hand turns over with the order.
    expect(tableOf(room, a).hand).toEqual([makeCard(0, 13), makeCard(1, 13)]);
  });

  it("gives out points and titles, and opens the next round with an exchange", () => {
    const { room, ids: [a] } = roomOf("a");
    for (let i = 0; i < 3; i++) must(room, a, { t: "addBot" });
    must(room, a, { t: "start" });
    expect(titles(room, a)).toEqual([null, null, null, null]);
    const { now, updates } = playOut(room, a);
    const last = updates.at(-1)!;
    expect(last.events.at(-1)!.type).toBe("over");
    expect(last.applyAt).toBe(room.busyUntil);
    expect(room.bgm.track).toBe("result");
    const result = viewFor(room, a);
    expect(result.phase).toBe("result");
    for (const { points, earned, place } of result.players) expect([points, earned]).toEqual([4 - place!, 4 - place!]);

    must(room, a, { t: "start" }, now);
    expect(viewFor(room, a).round).toBe(2);
    expect(tableOf(room, a).phase).toBe("exchange");
    const worn = ["大富豪", "富豪", "貧民", "大貧民"];
    for (const { id, place } of result.players) expect(tableOf(room, a).seats[id].title).toBe(worn[place! - 1]);
  });

  it("leaves the clock of one rich player alone when the other hands cards back", () => {
    const { room, ids } = roomOf("a", "b", "c", "d");
    const [a] = ids;
    must(room, a, { t: "settings", options: { seconds: 40 } });
    room.orders.kakumei = ids;
    must(room, a, { t: "start" });
    const weakest = (id: string, n: number): Card[] => tableOf(room, id).hand.slice(0, n);
    expect(viewFor(room, a).waitingFor).toEqual([ids[0], ids[1]]);
    expect(tableOf(room, ids[0]).owes).toEqual({ to: ids[3], count: 2 });
    expect(tableOf(room, ids[2]).owes).toBeNull();
    const { turn, deadline } = viewFor(room, ids[1]);
    must(room, ids[0], move({ t: "choose", cards: weakest(ids[0], 2) }), room.busyUntil);
    expect(viewFor(room, ids[1]).turn).toBe(turn);
    // Only the show itself is free.
    expect(viewFor(room, ids[1]).deadline! - deadline!).toBe(900 + 280);
    must(room, ids[1], move({ t: "choose", cards: weakest(ids[1], 1) }), room.busyUntil);
    expect(tableOf(room, a).phase).toBe("play");
    expect(viewFor(room, ids[3]).turn).not.toBe(turn);
    expect(viewFor(room, ids[3])).toMatchObject({ waitingFor: [ids[3]], deadline: room.busyUntil + 40_000 });
  });

  it("drops the titles as soon as the faces change", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "addBot" });
    must(room, a, { t: "start" });
    must(room, b, { t: "leave" });
    seat(room, "late");
    const { now } = playOut(room, a);
    expect(viewFor(room, a).phase).toBe("result");
    expect(room.players.some((p) => p.id === b)).toBe(false);
    must(room, a, { t: "start" }, now);
    expect(tableOf(room, a).phase).toBe("play");
    expect(titles(room, a)).toEqual([null, null, null]);
  });

  it("numbers the plays of a round, whoever cleared the table in between", () => {
    const { room, ids: [a] } = roomOf("a");
    for (let i = 0; i < 2; i++) must(room, a, { t: "addBot" });
    must(room, a, { t: "start" });
    room.players[0].auto = true;
    let plays = 0;
    for (let action = nextAction(room); action; action = nextAction(room)) {
      plays += tick(room, action.at, rng)!.events.filter((e) => e.type === "play").length;
      expect(tableOf(room, a).laid).toBe(plays);
      expect(tableOf(room, a).trick.length).toBeLessThanOrEqual(plays);
    }
  });
});

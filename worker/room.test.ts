import { describe, expect, it, vi } from "vitest";
import type { ClientMessage, TableOf } from "../src/game/protocol.ts";
import { gameOf } from "../src/games/registry.ts";
import {
  createRoom,
  drop,
  finishTuning,
  gamesOf,
  handle,
  join,
  nextAction,
  planTuning,
  restoreRoom,
  type RoomState,
  tick,
  viewFor,
} from "./room.ts";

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

const write = (step: number, text: string) => ({ t: "move", move: { t: "text", step, text } }) as const;

function roomOf(...names: string[]) {
  const room = createRoom("1234", 0);
  return { room, ids: names.map((name) => seat(room, name)) };
}

describe("room", () => {
  it("takes a phone whose hello lists no games for one that cannot show relay", () => {
    expect(gamesOf(undefined)).not.toContain("relay");
    expect(gamesOf(undefined)).toContain("draw");
    expect(gamesOf(["draw", "relay", 3])).toEqual(["draw", "relay"]);
  });

  it("never shows a token, or what others are working on", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    must(room, a, write(0, "ひみつのお題"), room.busyUntil);
    expect(JSON.stringify(viewFor(room, a))).not.toContain("token-of");
    expect(JSON.stringify(viewFor(room, b))).not.toContain("ひみつのお題");
  });

  it("lets only the host change the game and its settings, and keeps bad values out", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    expect(handle(room, b, { t: "settings", options: { draw: 90 } }, 0, rng)).toBe("notHost");
    must(room, a, { t: "settings", options: { draw: 90, pages: 4, junk: 1 } });
    expect(viewFor(room, a).options).toEqual({ draw: 90, pages: 0 });
    must(room, a, { t: "settings", game: "nope" as never });
    expect(viewFor(room, a).game).toBe("draw");
  });

  it("passes the host's buttons on while the host is away", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    drop(room, a, 0);
    expect(viewFor(room, b).host).toBe(b);
    seat(room, "a");
    expect(viewFor(room, b).host).toBe(a);
  });

  it("does not start the clock over when one of several players is done", () => {
    const { room, ids: [a, b, c] } = roomOf("a", "b", "c");
    must(room, a, { t: "start" });
    const deadline = viewFor(room, b).deadline!;
    expect(deadline).toBe(room.busyUntil + 45_000);
    must(room, a, write(0, "犬"), room.busyUntil + 20_000);
    expect(viewFor(room, b).deadline).toBe(deadline);
    expect(viewFor(room, a).deadline).toBeNull();
    expect(viewFor(room, c).waitingFor).toEqual(expect.arrayContaining([b, c]));
    // The phone gets a moment to hand in what it has.
    expect(nextAction(room)!.at).toBeGreaterThan(deadline);
    expect(tick(room, deadline, rng)).toBeNull();
  });

  it("accepts a response during grace but refuses it at and after the CPU deadline, even without an alarm", () => {
    const { room, ids: [a, b, c] } = roomOf("a", "b", "c");
    must(room, a, { t: "start" });
    const due = nextAction(room)!.at;
    must(room, a, write(0, "犬"), due - 1);
    expect(tick(room, due - 1, rng)).toBeNull();
    const before = structuredClone(room);
    expect(handle(room, b, write(0, "猫"), due, rng)).toBe("tooLate");
    expect(handle(room, c, write(0, "鳥"), due + 1000, rng)).toBe("tooLate");
    expect(room).toEqual(before);
    expect(tick(room, due, rng)).not.toBeNull();
    expect(handle(room, b, write(0, "猫"), due, rng)).toBe("tooLate");
  });

  it("covers for someone who drops, and hands the seat back on return", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "settings", options: { draw: 0 } });
    must(room, a, { t: "start" });
    must(room, a, write(0, "犬"), room.busyUntil);
    expect(nextAction(room)).toBeNull();
    drop(room, b, room.busyUntil + 5000);
    const due = nextAction(room)!;
    expect(due).toEqual({ id: b, at: room.busyUntil + 65_000, why: "dropped" });
    expect(tick(room, due.at - 1, rng)).toBeNull();
    expect(tick(room, due.at, rng)).not.toBeNull();
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(true);
    seat(room, "b");
    expect(viewFor(room, a).players.find((p) => p.id === b)?.auto).toBe(false);
  });

  it("stands still while every phone is gone", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    drop(room, a, 0);
    drop(room, b, 0);
    expect(nextAction(room)).toBeNull();
  });

  it("finishes the round for a leaver, then clears the seat; latecomers wait", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    const late = () => viewFor(room, a).players.find((p) => p.name === "late");
    must(room, a, { t: "start" });
    must(room, b, { t: "leave" });
    const c = seat(room, "late");
    expect(late()?.waiting).toBe(true);
    expect(viewFor(room, c).table).toMatchObject({ task: null });
    expect(handle(room, c, write(0, "犬"), 0, rng)).toBe("notYourTurn");
    room.players.find((p) => p.id === a)!.auto = true;
    for (let action = nextAction(room); action; action = nextAction(room)) tick(room, action.at, rng);
    expect(viewFor(room, a).phase).toBe("result");
    expect(room.players.map((p) => p.name)).toEqual(["a", "late"]);
    must(room, a, { t: "start" }, room.busyUntil);
    expect(late()?.waiting).toBe(false);
  });

  it("puts events on the clock in order, never on top of each other", () => {
    const { room, ids: [a] } = roomOf("a", "b", "c");
    let last = must(room, a, { t: "start" }, 1000).events.at(-1)!.at;
    expect(last).toBeGreaterThan(1000);
    for (const player of room.players) player.auto = true;
    for (let action = nextAction(room); action; action = nextAction(room))
      for (const event of tick(room, action.at, rng)!.events) {
        expect(event.at).toBeGreaterThan(last);
        last = event.at;
      }
    expect(viewFor(room, a).phase).toBe("result");
  });

  it("keeps the page's stage time when a spectator returns or likes the drawing", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" }, 1000);
    for (const [step, text] of [[0, "犬"], [1, ""], [2, "猫"]] as const) {
      const move = step === 1 ? { t: "move", move: { t: "art", step, art: [] } } as const : write(step, text);
      const now = room.busyUntil;
      must(room, a, move, now);
      must(room, b, move, now);
    }
    const owner = viewFor(room, a).waitingFor[0];
    const viewer = owner === a ? b : a;
    const next = (open: number) => ({ t: "move", move: { t: "next", book: 0, open } }) as const;
    const drawing = must(room, owner, next(1), room.busyUntil);
    expect(viewFor(room, viewer).turnAt).toBe(drawing.events[0].at);
    const restored = JSON.parse(JSON.stringify(room)) as RoomState;
    drop(restored, viewer, drawing.applyAt + 1000);
    seat(restored, viewer === a ? "a" : "b");
    must(restored, viewer, { t: "move", move: { t: "heart", book: 0, page: 1 } }, drawing.applyAt + 2000);
    expect(viewFor(restored, viewer).turnAt).toBe(drawing.applyAt);
    const answer = must(restored, owner, next(2), restored.busyUntil);
    expect(viewFor(restored, viewer).turnAt).toBe(answer.applyAt);
    expect(answer.applyAt).toBeGreaterThan(drawing.applyAt);
  });

  it("continues the draw round count after restoring a room from before per-game counts", () => {
    const { room, ids: [a] } = roomOf("a", "b");
    room.round = 2;
    must(room, a, { t: "start" });
    const stored: Parameters<typeof restoreRoom>[0] = { ...room };
    delete stored.rounds;

    const restored = restoreRoom(stored);
    expect(viewFor(restored, a)).toMatchObject({ game: "draw", phase: "play", round: 3 });
    for (const player of restored.players) player.auto = true;
    for (let action = nextAction(restored); action; action = nextAction(restored)) tick(restored, action.at, rng);
    expect(viewFor(restored, a)).toMatchObject({ phase: "result", round: 3 });
    must(restored, a, { t: "start" }, restored.busyUntil);
    expect(viewFor(restored, a)).toMatchObject({ phase: "play", round: 4 });
  });

  it("keeps existing per-game counts rather than using the total when restoring", () => {
    const { room, ids: [a] } = roomOf("a", "b");
    const restored = restoreRoom({ ...room, round: 3, rounds: { draw: 1, rasuichi: 2 } });
    expect(viewFor(restored, a)).toMatchObject({ game: "draw", round: 1 });
    must(restored, a, { t: "settings", game: "rasuichi" });
    expect(viewFor(restored, a)).toMatchObject({ game: "rasuichi", round: 2 });
  });

  it("keeps the room, and a count of its own for each game, when the game changes", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    must(room, a, { t: "lobby" });
    must(room, a, { t: "start" });
    for (const player of room.players) player.auto = true;
    for (let action = nextAction(room); action; action = nextAction(room)) tick(room, action.at, rng);
    must(room, a, { t: "start" }, room.busyUntil);
    expect(viewFor(room, a)).toMatchObject({ game: "draw", round: 2 });
    must(room, a, { t: "lobby" });
    must(room, a, { t: "settings", game: "rasuichi" });
    // What is picked for next time has not been played yet.
    expect(viewFor(room, b)).toMatchObject({ phase: "lobby", game: "rasuichi", round: 0 });
    must(room, a, { t: "start" });
    expect(viewFor(room, b)).toMatchObject({ phase: "play", game: "rasuichi", round: 1, table: { game: "rasuichi" } });
  });

  it("leaves CPUs out of a game they cannot play", () => {
    const { room, ids: [a] } = roomOf("a");
    must(room, a, { t: "addBot" });
    expect(handle(room, a, { t: "start" }, 0, rng)).toBe("tooFew");
    const b = seat(room, "b");
    must(room, a, { t: "start" });
    expect([...room.play!.ids].sort()).toEqual([a, b].sort());
  });

  it("gives a person the chair of an idle CPU when the room is full", () => {
    const { room, ids: [a] } = roomOf("a");
    for (let i = 0; i < 9; i++) must(room, a, { t: "addBot" });
    expect(handle(room, a, { t: "addBot" }, 0, rng)).toBe("roomFull");
    for (let i = 0; i < 9; i++) seat(room, `guest${i}`);
    expect(room.players.every((p) => p.token !== null)).toBe(true);
    expect(join(room, "token-of-one-too-many", "x", "🦁")).toBe("roomFull");
  });

  it("holds the clock while paused and picks up where it stopped", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    const due = nextAction(room)!.at;
    must(room, b, { t: "pause" }, 5000);
    expect(nextAction(room)).toBeNull();
    expect(viewFor(room, a)).toMatchObject({ paused: { by: b }, deadline: null });
    expect(handle(room, a, write(0, "犬"), 6000, rng)).toBe("paused");
    // Everybody closes the app overnight and comes back.
    drop(room, a, 7000);
    drop(room, b, 7000);
    seat(room, "a");
    seat(room, "b");
    must(room, a, { t: "resume" }, 90_005_000);
    expect(viewFor(room, a).paused).toBeNull();
    expect(nextAction(room)!.at).toBe(due + 90_000_000);
  });

  it("tells a game how long its choice has been open, time on hold left out", () => {
    const { room, ids: [a] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    const open = room.busyUntil;
    const { turnAt } = viewFor(room, a);
    must(room, a, { t: "pause" }, open + 1000);
    must(room, a, { t: "resume" }, open + 61_000);
    expect(viewFor(room, a).turnAt).toBe(turnAt! + 60_000);
    const move = vi.spyOn(gameOf("draw"), "move");
    must(room, a, write(0, "犬"), open + 62_000);
    expect(move.mock.lastCall![3]).toMatchObject({ now: open + 62_000, openedAt: open + 60_000 });
    move.mockRestore();
  });

  it("lets only the host abandon a round, which then never counted", () => {
    const { room, ids: [a, b] } = roomOf("a", "b");
    must(room, a, { t: "start" });
    must(room, b, { t: "pause" });
    expect(handle(room, b, { t: "lobby" }, 0, rng)).toBe("notHost");
    must(room, a, { t: "lobby" });
    expect(viewFor(room, a)).toMatchObject({ phase: "lobby", paused: null, round: 0 });
    must(room, a, { t: "start" });
    expect(viewFor(room, a)).toMatchObject({ phase: "play", round: 1 });
  });

  it("passes on a move that only shows, without storing it", () => {
    const { room, ids } = roomOf("a", "b");
    must(room, ids[0], { t: "settings", game: "baba", options: { seconds: 0 } });
    must(room, ids[0], { t: "start" });
    for (const id of ids) must(room, id, { t: "move", move: { t: "throw" } }, room.busyUntil);
    const [picker] = viewFor(room, ids[0]).waitingFor;
    const now = room.busyUntil + 1000;
    const touch = { t: "move", move: { t: "touch", nth: 0 } } as const;
    expect(must(room, picker, touch, now)).toEqual({ events: [], applyAt: now, fleeting: true });
    expect(viewFor(room, ids[0]).table).toMatchObject({ touch: 0 });
    // A real choice is kept, as ever.
    const { mix } = viewFor(room, picker).table as TableOf<"baba">;
    expect(must(room, picker, { t: "move", move: { t: "pick", nth: 0, mix } }, now + 1).fleeting).toBeUndefined();
  });

  it("tunes phones one at a time, and never over a live round", () => {
    const { room, ids: [a] } = roomOf("a");
    expect(planTuning(room, a, 0)).toBe("tooFew");
    const b = seat(room, "b");
    must(room, a, { t: "addBot" });
    const plan = planTuning(room, a, 0);
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.slots.map((s) => s.id)).toEqual([a, b, a, b, a, b]);
    // One run at a time, and only its listener has a say in the outcome.
    expect(planTuning(room, b, 1)).toBe("tuning");
    expect(handle(room, a, { t: "start" }, 1, rng)).toBe("tuning");
    expect(finishTuning(room, b, { shifts: { [a]: 99 } }, plan.endsAt)).toBe("badMessage");
    const report = { shifts: { [a]: 5, [b]: "x", p9: 1 }, faults: { [a]: "x", [b]: "unheard" } };
    expect(finishTuning(room, a, report, plan.endsAt)).toEqual(
      new Map([[a, { shift: 5, fault: null }], [b, { shift: null, fault: "unheard" }]]),
    );
    expect(finishTuning(room, a, {}, plan.endsAt)).toBe("badMessage");
    must(room, a, { t: "start" });
    expect(planTuning(room, a, 0)).toBe("playing");
    must(room, a, { t: "pause" });
    expect(planTuning(room, a, 0)).not.toBe("playing");
  });
});

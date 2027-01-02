import { describe, expect, it } from "vitest";
import type { ClientMessage, TableOf } from "../../game/protocol.ts";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, type Update, viewFor } from "../../../worker/room.ts";
import { BEATS, beatsOf, COUNT_IN, GRACE_MS, MASH_MS, MAX_TAPS, type TapMove, windowOf } from "./rules.ts";

const rng = Math.random;
const KIND = { mash: 1, just: 2, rhythm: 3 } as const;

/** A room with the tap game on, played by hand against the real clock. */
function begin(players: number, options: Record<string, number> = {}) {
  const room = createRoom("1234", 0);
  const seat = (name: string) => {
    const player = join(room, `token-of-${name}-000000`, name, "🦁");
    if (typeof player === "string") throw new Error(player);
    return player.id;
  };
  const ids = Array.from({ length: players }, (_, i) => seat(`n${i}`));
  const say = (id: string, message: ClientMessage, now: number) => handle(room, id, message, now, rng);
  say(ids[0], { t: "settings", game: "tap", options }, 0);
  say(ids[0], { t: "start" }, 0);
  const move = (id: string, m: unknown, now: number) => say(id, { t: "move", move: m as TapMove }, now);
  const taps = (
    id: string,
    ms: unknown,
    now: number,
    round = table().number,
    match = table().match,
    holds = viewFor(room, ids[0]).holds.length,
  ) => move(id, { t: "taps", match, round, ms, holds }, now);
  const table = (id = ids[0]) => viewFor(room, id).table as TableOf<"tap">;
  /** Runs the clock to the next thing that happens by itself. */
  const pass = () => {
    const { at } = nextAction(room)!;
    return tick(room, at, rng)!.events.map((e) => e.type);
  };
  /** When the round on the table starts. */
  const opens = () => viewFor(room, ids[0]).turnAt! + table().leadMs;
  return { room, ids, seat, say, move, taps, table, pass, opens };
}

const types = (update: Update | string) =>
  typeof update === "string" ? update : update.events.map((e) => e.type);

describe("tap", () => {
  it("ranks by when each press was made, not by when it got through", () => {
    const { ids: [a, b, c], taps, pass, opens, table } = begin(3, { kind: KIND.just });
    expect(pass()).toEqual(["round"]);
    const at = opens();
    const { targetMs } = table().round!;
    const windowMs = windowOf(table().round!);
    // A slow phone, a quick one, and one in between.
    expect(types(taps(a, [targetMs + 50], at + windowMs + 1500))).toEqual([]);
    expect(types(taps(b, [targetMs + 200], at + targetMs + 210))).toEqual([]);
    expect(types(taps(c, [targetMs - 30], at + windowMs))).toEqual(["result"]);
    expect(table().settled).toMatchObject({
      values: { [a]: 50, [b]: 200, [c]: -30 },
      places: { [c]: 1, [a]: 2, [b]: 3 },
      gained: { [c]: 2, [a]: 1, [b]: 0 },
    });
    expect(table().scores).toEqual({ [a]: 1, [b]: 0, [c]: 2 });
  });

  it("does not believe a press from the future", () => {
    const { ids: [a, b], taps, pass, opens, table } = begin(2, { kind: KIND.just });
    pass();
    const at = opens();
    const { targetMs } = table().round!;
    taps(a, [targetMs], at + 1000);
    taps(b, [99_999], at + targetMs + 500);
    expect(table().settled!.values).toEqual({ [a]: 1000 - targetMs, [b]: 500 });
  });

  it("refuses what no phone could send, and a second hand-in, leaving the room alone", () => {
    const { room, ids: [a, b], taps, move, pass, opens, table } = begin(2, { kind: KIND.mash });
    pass();
    const at = opens();
    const before = structuredClone(room);
    for (const junk of [undefined, null, 5, "1,2", {}, [1, "2"], [NaN], [Infinity], [300, 200], Array(MAX_TAPS + 1).fill(10)])
      expect(taps(a, junk, at + 100)).toBe("badMove");
    const match = table().match;
    for (const junk of [
      null,
      7,
      "taps",
      {},
      { t: "buzz", match, round: 1, ms: [] },
      { t: "taps", match, ms: [] },
      { t: "taps", match, round: "1", ms: [] },
      { t: "taps", round: 1, ms: [] },
      { t: "taps", match: String(match), round: 1, ms: [] },
    ])
      expect(move(a, junk, at + 100)).toBe("badMove");
    // Still on the opening countdown.
    expect(taps(a, [], at - 100)).toBe("tooLate");
    expect(room).toEqual(before);
    expect(types(taps(a, [100, 200], at + 300))).toEqual([]);
    const after = structuredClone(room);
    expect(taps(a, [100, 200, 250], at + 400)).toBe("tooLate");
    expect(room).toEqual(after);
    expect(taps(b, [], at + MASH_MS + 2000)).toBe("tooLate");
  });

  it("does not take a hand-in held up from the last round as this round's", () => {
    const { room, ids: [a, b], taps, pass, opens, table } = begin(2, { kind: KIND.mash });
    pass();
    taps(a, [100], opens() + MASH_MS);
    // b's phone is slow, and the round is settled without it.
    expect(pass()).toEqual(["result"]);
    expect(pass()).toEqual(["round"]);
    const again = opens();
    const before = structuredClone(room);
    expect(taps(b, [100, 200, 300], again + 1000, 1)).toBe("tooLate");
    expect(room).toEqual(before);
    taps(b, [100, 200], again + MASH_MS);
    taps(a, [100], again + MASH_MS);
    expect(table().settled!.values).toEqual({ [a]: 1, [b]: 2 });
  });

  it("does not take a hand-in held up from an abandoned match", () => {
    const { room, ids: [a, b], say, taps, pass, opens, table } = begin(2, { kind: KIND.mash });
    pass();
    const stale = table().match;
    const at = opens();
    say(a, { t: "lobby" }, at + 1000);
    say(a, { t: "start" }, at + 5000);
    tick(room, nextAction(room)!.at, rng);
    expect(table()).toMatchObject({ phase: "play", number: 1 });
    expect(table().match).not.toBe(stale);
    const again = opens();
    const before = structuredClone(room);
    expect(taps(b, [100, 200, 300], again + 1000, 1, stale)).toBe("tooLate");
    expect(room).toEqual(before);
    taps(b, [100, 200], again + MASH_MS);
    taps(a, [100], again + MASH_MS);
    expect(table().settled!.values).toEqual({ [a]: 1, [b]: 2 });
  });

  it("counts only presses a finger could make", () => {
    const { ids: [a, b], taps, pass, opens, table } = begin(2, { kind: KIND.mash });
    pass();
    const at = opens();
    taps(a, [0, 10, 50, 60, 100, 144, 145], at + MASH_MS);
    // Past the end of the round, or still to come, they all land on its last instant.
    taps(b, [4900, 6000, 7000, 8000], at + MASH_MS + 100);
    expect(table().settled!.values).toEqual({ [a]: 4, [b]: 2 });
  });

  it("shares a place between equals, and gives nothing for pressing nothing", () => {
    const { ids: [a, b, c, d], taps, pass, opens, table } = begin(4, { kind: KIND.mash });
    pass();
    const at = opens();
    taps(a, [100, 200, 300], at + MASH_MS);
    taps(b, [150, 250, 350], at + MASH_MS);
    taps(c, [100], at + MASH_MS);
    // d's phone never answers, and the round goes on without it.
    expect(pass()).toEqual(["result"]);
    expect(table().settled).toMatchObject({
      values: { [a]: 3, [b]: 3, [c]: 1, [d]: null },
      places: { [a]: 1, [b]: 1, [c]: 3, [d]: 4 },
      gained: { [a]: 3, [b]: 3, [c]: 1, [d]: 0 },
    });
  });

  it("scores a rhythm by the silent beats, and does not pay for mashing", () => {
    const { ids: [a, b, c, d], taps, pass, opens, table } = begin(4, { kind: KIND.rhythm });
    pass();
    const at = opens();
    const round = table().round!;
    const beats = beatsOf(round);
    const end = at + windowOf(round);
    // Along with the count-in too, which is free.
    const counted = Array.from({ length: COUNT_IN }, (_, i) => i * round.beatMs);
    taps(a, [...counted, ...beats.map((t) => t + 10)], end);
    taps(b, beats.slice(0, BEATS / 2), end);
    const mash = Array.from({ length: Math.floor(windowOf(round) / 50) }, (_, i) => i * 50);
    taps(c, mash, end);
    taps(d, [], end);
    const half = round.beatMs / 2;
    const { values, places } = table().settled!;
    expect(values[a]).toBe(10);
    expect(values[b]).toBe(Math.round(half / 2));
    expect(values[c]).toBeGreaterThan(half);
    expect(values[d]).toBeNull();
    expect(places).toEqual({ [a]: 1, [b]: 2, [c]: 3, [d]: 4 });
  });

  it("shows nobody what the others pressed before the round is over", () => {
    const { room, ids: [a, b], seat, taps, pass, opens, table } = begin(3, { kind: KIND.just });
    const watcher = seat("late");
    pass();
    const at = opens();
    taps(a, [1234], at + 1300);
    for (const id of [a, b, watcher]) {
      expect(JSON.stringify(table(id))).not.toContain("1234");
      expect(viewFor(room, id).waitingFor).toEqual([]);
    }
    expect(table(a).done).toBe(true);
    expect(table(b).done).toBe(false);
    expect(taps(watcher, [1000], at + 1300)).toBe("notYourTurn");
  });

  it("keeps a round's times across a pause", () => {
    const { room, ids: [a, b], say, taps, pass, opens, table } = begin(2, { kind: KIND.just });
    pass();
    const at = opens();
    const { targetMs } = table().round!;
    const due = nextAction(room)!.at;
    say(b, { t: "pause" }, at + 600);
    expect(taps(a, [targetMs], at + targetMs)).toBe("paused");
    say(b, { t: "resume" }, at + 60_600);
    expect(opens()).toBe(at + 60_000);
    expect(nextAction(room)!.at).toBe(due + 60_000);
    // Timed by a phone that never heard of the hold: it may have been pressed during it.
    const before = structuredClone(room);
    expect(taps(a, [targetMs], at + 60_000 + targetMs + 100, undefined, undefined, 0)).toBe("missedHold");
    expect(room).toEqual(before);
    expect(taps(a, [targetMs], at + 60_000 + targetMs + 100, undefined, undefined, 2)).toBe("badMove");
    taps(a, [targetMs + 40], at + 60_000 + targetMs + 100);
    taps(b, [targetMs - 80], at + 60_000 + targetMs + 100);
    expect(table().settled!.values).toEqual({ [a]: 40, [b]: -80 });
  });

  it("lets the CPU hand in only once the round is over, and a newcomer take over its seat", () => {
    const { room, ids: [a], seat, taps, pass, opens, table } = begin(1, { kind: KIND.mash, rounds: 3 });
    const cpu = room.play!.ids.find((id) => id !== a)!;
    pass();
    const at = opens();
    expect(nextAction(room)).toMatchObject({ id: cpu, why: "auto" });
    expect(nextAction(room)!.at).toBeGreaterThanOrEqual(at + MASH_MS);
    expect(pass()).toEqual([]);
    taps(a, [100], at + MASH_MS);
    const mashed = table().settled!.values[cpu]!;
    expect(mashed).toBeGreaterThanOrEqual(25);
    expect(mashed).toBeLessThanOrEqual(50);
    pass();
    // Somebody arrives and sits where the CPU sat.
    expect(seat("newcomer")).toBe(cpu);
    const again = opens();
    taps(cpu, [100, 200], again + 1000);
    taps(a, [100], again + MASH_MS);
    expect(table().settled!.values).toEqual({ [a]: 1, [cpu]: 2 });
  });

  it("goes on without a phone that dropped or left, and gives both seats back", () => {
    const { room, ids: [a, b, c], seat, say, taps, pass, opens, table } = begin(3, { kind: KIND.mash, rounds: 3 });
    pass();
    const at = opens();
    drop(room, b, at + 100);
    say(c, { t: "leave" }, at + 200);
    expect(types(taps(a, [100, 200, 300], at + MASH_MS))).toEqual([]);
    // A CPU plays out the seat that was left; the one that dropped gets no longer than anybody.
    expect(pass()).toEqual([]);
    expect(nextAction(room)).toMatchObject({ id: b, at: at + MASH_MS + GRACE_MS, why: "late" });
    expect(pass()).toEqual(["result"]);
    const { values } = table().settled!;
    expect(values[a]).toBe(3);
    expect(values[b]).toBeNull();
    expect(values[c]).toBeGreaterThanOrEqual(25);
    // Between rounds: the dropped phone to its own seat, a newcomer to the one left behind.
    expect(seat("n1")).toBe(b);
    expect(seat("newcomer")).toBe(c);
    const watcher = seat("watcher");
    expect(pass()).toEqual(["round"]);
    const again = opens();
    expect(taps(watcher, [100], again + 500)).toBe("notYourTurn");
    taps(a, [100], again + MASH_MS);
    taps(b, [100, 200], again + MASH_MS);
    taps(c, [100, 200, 300], again + MASH_MS);
    expect(table().settled!.values).toEqual({ [a]: 1, [b]: 2, [c]: 3 });
  });

  it("settles a round that nobody handed in, with no winner and no points", () => {
    const { ids: [a, b], pass, table } = begin(2, { kind: KIND.just });
    pass();
    expect(pass()).toEqual([]);
    expect(pass()).toEqual(["result"]);
    expect(table().settled).toMatchObject({ values: { [a]: null, [b]: null }, gained: { [a]: 0, [b]: 0 } });
    expect(table().scores).toEqual({ [a]: 0, [b]: 0 });
  });

  it("shows every kind in the first three rounds, and never the same twice in a row, when mixed", () => {
    for (let game = 0; game < 20; game++) {
      const { room, ids, pass, table } = begin(2, { rounds: 8 });
      const kinds: string[] = [];
      while (viewFor(room, ids[0]).phase === "play") if (pass()[0] === "round") kinds.push(table().round!.kind);
      expect(kinds).toHaveLength(8);
      expect(new Set(kinds.slice(0, 3)).size).toBe(3);
      for (let i = 1; i < kinds.length; i++) expect(kinds[i]).not.toBe(kinds[i - 1]);
    }
  });

  it("plays to the end for any number of players, whatever they do", () => {
    for (let players = 1; players <= 10; players++) {
      const { room, ids, seat, say, taps, table, opens } = begin(players, { rounds: 3 });
      let now = 0;
      let last = 0;
      for (let steps = 0; viewFor(room, ids[0]).phase === "play"; steps++) {
        expect(steps).toBeLessThan(2000);
        const action = nextAction(room)!;
        now = Math.max(now, Math.min(action.at, now + 1 + rng() * 900));
        const id = ids[Math.floor(rng() * players)];
        const roll = rng();
        if (roll < 0.05) {
          say(id, { t: "pause" }, now);
          now += rng() * 90_000;
          say(id, { t: "resume" }, now);
        } else if (roll < 0.08 && id !== ids[0]) {
          drop(room, id, now);
        } else if (roll < 0.11 && room.players.find((p) => p.id === id)?.token) {
          // Back from a drop, or never gone.
          seat(`n${ids.indexOf(id)}`);
        } else if (roll < 0.115 && id !== ids[0]) {
          say(id, { t: "leave" }, now);
        } else if (action.at <= now) {
          for (const event of tick(room, now, rng)!.events) {
            expect(event.at).toBeGreaterThan(last);
            last = event.at;
          }
        } else if (table().phase === "play" && roll > 0.7) {
          const elapsed = now - opens();
          taps(id, Array.from({ length: Math.floor(rng() * 20) }, (_, i) => elapsed - 2000 + i * 100), now);
        }
      }
      const { review, scores } = table();
      expect(review).toHaveLength(3);
      const earned = Object.fromEntries(Object.keys(scores).map((id) => [id, 0]));
      for (const { gained } of review!) for (const [id, points] of Object.entries(gained)) earned[id] += points;
      expect(scores).toEqual(earned);
      for (const p of viewFor(room, ids[0]).players) expect(p.earned).toBe(scores[p.id]);
      expect(JSON.parse(JSON.stringify(room)) as RoomState).toEqual(room);
    }
  });
});

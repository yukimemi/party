import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { ClientMessage, TableOf } from "../../game/protocol.ts";
import { type DareCard, DARES, needsPartner, readDare } from "./dares.ts";
import { boldest, dare, type DareMove, SKIP_AFTER_MS } from "./rules.ts";
import { hopsTo, SPIN_MS } from "./wheel.ts";

/** Repeatable, so that a failure can be looked into. */
function dice(seed: number) {
  let n = seed;
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

function begin(players: number, options: Options = {}, { seed = 1, away = [] as string[] } = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const gone = new Set(away);
  const company: Company = { rng: dice(seed), now: 1000, openedAt: 1000, holds: 0, isCpu: () => false, isAway: (id) => gone.has(id) };
  const { state, events } = dare.start(ids, { ...defaultsOf(dare.options), ...options }, company, null);
  const round = () => dare.view(state, ids[0]).round;
  /** The move as it comes off the wire, whatever it is. */
  const raw = (id: string, move: unknown, patch: Partial<Company> = {}) => dare.move(state, id, move, { ...company, ...patch });
  const answer = (t: "done" | "pass") => {
    const events = raw(state.dare!.who, { t, round: round() } satisfies DareMove);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const refused = (id: string, move: unknown, reason: string, patch: Partial<Company> = {}) => {
    const before = structuredClone(state);
    expect(raw(id, move, patch)).toBe(reason);
    expect(state).toEqual(before);
  };
  const other = () => ids.find((id) => id !== state.dare!.who)!;
  return { ids, gone, company, state, events, round, raw, answer, refused, other };
}

describe("dares", () => {
  it("has plenty for each level, no two alike, and all short enough to read at a glance", () => {
    expect(DARES.length).toBeGreaterThanOrEqual(150);
    expect(new Set(DARES.map((d) => d.text)).size).toBe(DARES.length);
    for (const level of [1, 2, 3]) {
      const own = DARES.filter((d) => d.level === level);
      expect(own.length).toBeGreaterThanOrEqual(45);
      // A long game with nobody to pair up with must not run dry.
      expect(own.filter((d) => !needsPartner(d.text)).length).toBeGreaterThanOrEqual(15);
    }
    for (const { text } of DARES) expect([...readDare(text, "八文字のなまえ。").join("")].length, text).toBeLessThanOrEqual(40);
  });

  it("puts the name in, once, and leaves no placeholder behind", () => {
    for (const { text } of DARES) {
      const parts = readDare(text, "$&ママ");
      expect(parts.join("")).not.toMatch(/[{}]/);
      expect(parts.length).toBe(needsPartner(text) ? 3 : 1);
      if (needsPartner(text)) expect(parts[1]).toBe("$&ママ");
    }
  });

  it("stays clear of alcohol", () => {
    for (const { text } of DARES) expect(text).not.toMatch(/酒|ビール|ワイン|乾杯|カンパイ|酔|一気飲み|チューハイ/);
  });
});

describe("the wheel", () => {
  it("stops on the chosen seat, slowing down, before the dare opens", () => {
    for (let seats = 2; seats <= 10; seats++)
      for (let stop = 0; stop < seats; stop++) {
        const hops = hopsTo(stop, seats);
        expect(hops.length % seats).toBe(stop);
        expect(hops.at(-1)).toBeLessThan(SPIN_MS);
        const gaps = hops.slice(1).map((at, i) => at - hops[i]);
        for (const [i, gap] of gaps.slice(1).entries()) expect(gap).toBeGreaterThanOrEqual(gaps[i]);
        expect(gaps.at(-1)).toBeGreaterThan(gaps[0] * 4);
      }
  });
});

describe("dare", () => {
  it("gives a point for a dare done and none for a pass, over the rounds asked for", () => {
    const { ids, state, events, answer } = begin(3, { rounds: 5 });
    expect(events).toEqual([{ type: "spin", round: 1 }]);
    const points = Object.fromEntries(ids.map((id) => [id, 0]));
    for (let round = 1; round <= 5; round++) {
      expect(dare.result(state)).toBeNull();
      expect(dare.turn(state)).toBe(round - 1);
      const { who } = state.dare!;
      const t = round % 2 ? "done" : "pass";
      if (t === "done") points[who]++;
      const outcome = t === "done" ? { type: "done", who } : { type: "pass", who, why: "self" };
      expect(answer(t)).toEqual([outcome, round < 5 ? { type: "spin", round: round + 1 } : { type: "end" }]);
    }
    expect(dare.waiting(state)).toEqual([]);
    const standings = dare.result(state)!;
    expect(Object.fromEntries(standings.map((s) => [s.id, s.points]))).toEqual(points);
    const { log, dare: open } = dare.view(state, "p0");
    expect(open).toBeNull();
    expect(log.map((tried) => tried.done)).toEqual([true, false, true, false, true]);
  });

  it("names the most daring players, or nobody when everything was passed", () => {
    const tried = (who: string, done: boolean) => ({ who, partner: null, text: "x", done });
    const log = [tried("a", true), tried("b", false), tried("b", true), tried("c", false)];
    expect(boldest(["a", "b", "c"], log)).toEqual(["a", "b"]);
    expect(boldest(["a", "b", "c"], [...log, tried("a", true)])).toEqual(["a"]);
    expect(boldest(["a", "b"], [tried("a", false)])).toEqual([]);
  });

  it("lets only the chosen player answer", () => {
    const { state, refused, other, answer } = begin(3);
    refused(other(), { t: "done", round: 1 }, "notYourTurn");
    refused(other(), { t: "pass", round: 1 }, "notYourTurn");
    refused("stranger", { t: "done", round: 1 }, "notYourTurn");
    refused("stranger", { t: "skip", round: 1 }, "notYourTurn");
    const { who } = state.dare!;
    answer("done");
    expect(state.log).toMatchObject([{ who, done: true }]);
  });

  it("refuses an answer while the wheel is still turning", () => {
    const { state, refused } = begin(3);
    refused(state.dare!.who, { t: "done", round: 1 }, "tooEarly", { now: 999 });
  });

  it("refuses stale and malformed moves without touching the state", () => {
    const { state, refused, answer } = begin(2);
    answer("done");
    const { who } = state.dare!;
    for (const round of [1, 3, 0, -1]) refused(who, { t: "done", round }, "tooLate");
    for (const move of [
      null, undefined, 7, "done", [], {}, { t: "done" }, { round: 2 }, { t: "nope", round: 2 }, { t: "done", round: "2" },
      { t: "done", round: 2.5 }, { t: "done", round: Number.NaN }, { t: ["done"], round: 2 }, { t: "pass", round: null },
    ])
      refused(who, move, "badMove");
    while (state.dare) answer("pass");
    refused(who, { t: "done", round: 10 }, "tooLate");
    refused(who, { t: "pass", round: 11 }, "tooLate");
  });

  it("lets the others move on from an open-ended dare, but not at once, and never the chosen player", () => {
    const { state, refused, raw, other, company } = begin(3, { seconds: 0 });
    const skip = { t: "skip", round: 1 };
    const later = { now: company.openedAt + SKIP_AFTER_MS };
    expect(dare.limit(state, state.dare!.who)).toBeNull();
    refused(other(), skip, "tooEarly");
    refused(other(), skip, "tooEarly", { now: later.now - 1 });
    const { who } = state.dare!;
    refused(who, skip, "notYourTurn", later);
    expect(raw(other(), skip, later)).toEqual([{ type: "pass", who, why: "away" }, { type: "spin", round: 2 }]);
    expect(state.log).toMatchObject([{ who, done: false }]);
  });

  it("does not let the others cut a timed dare short", () => {
    const { refused, other, company } = begin(3, { seconds: 90 });
    refused(other(), { t: "skip", round: 1 }, "tooEarly", { now: company.openedAt + 89_000 });
  });

  it("counts running out of time as a pass", () => {
    const { state, company, other } = begin(3, { seconds: 60 });
    const { who } = state.dare!;
    expect(dare.limit(state, who)).toMatchObject({ ms: 60_000 });
    expect(dare.act(state, other(), company, true)).toEqual([]);
    expect(dare.act(state, who, company, true)).toEqual([{ type: "pass", who, why: "time" }, { type: "spin", round: 2 }]);
    expect(state.log).toMatchObject([{ who, done: false }]);
  });

  it("never picks anybody again while somebody else has been picked two times fewer", () => {
    for (const seed of SEEDS)
      for (const players of [2, 5, 10]) {
        const { ids, state, answer } = begin(players, { rounds: 15 }, { seed });
        const picks = new Map(ids.map((id) => [id, 0]));
        while (state.dare) {
          const { who } = state.dare;
          expect(picks.get(who)! - Math.min(...picks.values())).toBeLessThan(2);
          picks.set(who, picks.get(who)! + 1);
          answer("done");
        }
        expect([...picks.values()].reduce((a, b) => a + b)).toBe(15);
      }
  });

  it("is not predictable, even for two", () => {
    const orders = SEEDS.map((seed) => {
      const { state, answer } = begin(2, { rounds: 5 }, { seed });
      while (state.dare) answer("pass");
      return state.log.map((tried) => tried.who).join();
    });
    expect(new Set(orders).size).toBeGreaterThan(5);
  });

  it("skips players who are away, for the dare and as a partner, until they are back", () => {
    for (const seed of SEEDS) {
      const { state, gone, answer } = begin(4, { rounds: 15, level: 3 }, { seed, away: ["p1"] });
      for (let i = 0; i < 9; i++) {
        expect(state.dare!.who).not.toBe("p1");
        expect(state.dare!.partner).not.toBe("p1");
        if (i < 8) answer("done");
      }
      // Two behind everybody else by now, so the wheel makes up for it.
      gone.clear();
      answer("done");
      expect(state.dare!.who).toBe("p1");
    }
  });

  it("does not hit somebody several times in a row to make up for a long absence", () => {
    for (const seed of SEEDS) {
      const { state, gone, answer } = begin(3, { rounds: 15 }, { seed, away: ["p1"] });
      for (let i = 0; i < 9; i++) answer("done");
      gone.clear();
      while (state.dare) answer("done");
      const order = state.log.map((tried) => tried.who);
      expect(order.slice(10).filter((who, i, rest) => who === "p1" && rest[i - 1] === "p1")).toEqual([]);
      expect(order.filter((who) => who === "p1").length).toBeGreaterThanOrEqual(2);
    }
  });

  it("keeps going when every seat is away, without a partner nobody could be", () => {
    for (const seed of SEEDS) {
      const { ids, state, answer } = begin(3, { rounds: 15 }, { seed, away: ["p0", "p1", "p2"] });
      while (state.dare) {
        expect(ids).toContain(state.dare.who);
        expect(state.dare.partner).toBeNull();
        expect(needsPartner(state.dare.text)).toBe(false);
        answer("pass");
      }
    }
  });

  it("finds a partner exactly when the dare takes one: somebody else who is here", () => {
    let paired = 0;
    for (const seed of SEEDS) {
      const { ids, state, answer } = begin(4, { rounds: 15 }, { seed, away: ["p3"] });
      while (state.dare) {
        const { who, partner, text } = state.dare;
        expect(partner !== null).toBe(needsPartner(text));
        if (partner) {
          paired++;
          expect(ids).toContain(partner);
          expect([who, "p3"]).not.toContain(partner);
        }
        answer("done");
      }
    }
    expect(paired).toBeGreaterThan(0);
  });

  it("leaves out dares for two when nobody else is here", () => {
    for (const seed of SEEDS) {
      const { state, answer } = begin(2, { rounds: 15 }, { seed, away: ["p1"] });
      while (state.dare) {
        expect(state.dare).toMatchObject({ who: "p0", partner: null });
        expect(needsPartner(state.dare.text)).toBe(false);
        answer("done");
      }
    }
  });

  it("keeps to the chosen level and below, leaning towards it, and never repeats a dare", () => {
    const levels = new Map(DARES.map((d): [string, DareCard["level"]] => [d.text, d.level]));
    for (const level of [1, 2, 3]) {
      const seen = { 1: 0, 2: 0, 3: 0 };
      for (const seed of SEEDS) {
        const { state, answer } = begin(4, { rounds: 15, level }, { seed });
        while (state.dare) answer("done");
        expect(new Set(state.log.map((tried) => tried.text)).size).toBe(15);
        for (const { text } of state.log) seen[levels.get(text)!]++;
      }
      const total = SEEDS.length * 15;
      const own = seen[level as DareCard["level"]];
      expect(own).toBeGreaterThan(total / 2);
      expect(seen[1] + (level > 1 ? seen[2] : 0) + (level > 2 ? seen[3] : 0)).toBe(total);
      if (level > 1) expect(own).toBeLessThan(total);
    }
  });
});

describe("a room playing dare", () => {
  function seatAll(count: number, options: Options) {
    const rng = dice(count);
    const room = createRoom("1234", 0);
    const enter = (name: string) => {
      const player = join(room, `token-of-${name}-000000`, name, "🦁");
      if (typeof player === "string") throw new Error(player);
      return player.id;
    };
    const ids = Array.from({ length: count }, (_, i) => enter(`n${i}`));
    const say = (id: string, message: ClientMessage, now: number) => handle(room, id, message, now, rng);
    const must = (id: string, message: ClientMessage, now: number) => {
      const update = say(id, message, now);
      if (typeof update === "string") throw new Error(update);
      return update;
    };
    must(ids[0], { t: "settings", game: "dare", options }, 0);
    const started = must(ids[0], { t: "start" }, 1000);
    const table = (id = ids[0]) => viewFor(room, id).table as TableOf<"dare">;
    const move = (t: DareMove["t"]) => ({ t: "move", move: { t, round: table().round } satisfies DareMove }) as const;
    return { room, ids, rng, enter, say, must, started, table, move };
  }

  /** Lets the server do everything; returns how many steps that took. */
  function runOut(room: RoomState, rng: () => number) {
    let steps = 0;
    for (let action = nextAction(room); action; action = nextAction(room)) {
      if (++steps > 100) throw new Error("the game never ends");
      tick(room, action.at, rng);
    }
    return steps;
  }

  it("opens the dare when the wheel has stopped, which every phone times from turnAt", () => {
    const { room, ids, must, started, move, table } = seatAll(3, { rounds: 5, seconds: 90 });
    const [spin] = started.events;
    expect(spin).toMatchObject({ type: "spin", round: 1 });
    for (const id of ids) {
      const view = viewFor(room, id);
      expect(view.turnAt).toBe(spin.at);
      // The same for all, so that no phone gives the wheel away.
      expect(view.waitingFor).toEqual(ids);
      expect(view.deadline).toBe(spin.at + SPIN_MS + 90_000);
    }
    const { who } = table().dare!;
    expect(handle(room, who, move("done"), spin.at + SPIN_MS - 1, Math.random)).toBe("tooEarly");
    const { events } = must(who, move("done"), spin.at + SPIN_MS);
    expect(events.map((e) => e.type)).toEqual(["done", "spin"]);
    expect(viewFor(room, ids[0]).turnAt).toBe(events[1].at);
  });

  it("plays out a whole game for idle players, and shares what is left behind", () => {
    const { room, ids, rng, table } = seatAll(4, { rounds: 10, seconds: 60 });
    expect(nextAction(room)).toMatchObject({ why: "late" });
    expect(runOut(room, rng)).toBe(10);
    expect(viewFor(room, ids[0]).phase).toBe("result");
    expect(table().log).toHaveLength(10);
    expect(table().log.every((tried) => !tried.done)).toBe(true);
    expect(viewFor(room, ids[0]).players.every((p) => p.place === 1 && p.earned === 0)).toBe(true);
  });

  it("does not hang on somebody idle when there is no time limit, on hold or not", () => {
    const { room, ids, say, must, table, move } = seatAll(2, { rounds: 5, seconds: 0 });
    for (let round = 1; round <= 5; round++) {
      expect(table().round).toBe(round);
      expect(nextAction(room)).toBeNull();
      const { who } = table().dare!;
      const other = ids.find((id) => id !== who)!;
      const open = room.busyUntil;
      expect(say(other, move("skip"), open + 20_000)).toBe("tooEarly");
      // An hour on hold does not count.
      must(who, { t: "pause" }, open + 20_000);
      must(who, { t: "resume" }, open + 3_620_000);
      expect(say(other, move("skip"), open + 3_625_000)).toBe("tooEarly");
      expect(say(who, move("skip"), open + 3_630_000)).toBe("notYourTurn");
      must(other, move("skip"), open + 3_630_000);
    }
    expect(viewFor(room, ids[0]).phase).toBe("result");
  });

  it("goes on without a phone that dropped, and has it back when it returns", () => {
    const { room, ids, rng, enter, must, table, move } = seatAll(3, { rounds: 15, seconds: 0 });
    const { who } = table().dare!;
    drop(room, who, room.busyUntil);
    const due = nextAction(room)!;
    expect(due).toMatchObject({ id: who, why: "dropped" });
    tick(room, due.at, rng);
    for (let i = 0; i < 6; i++) {
      expect(table().dare!.who).not.toBe(who);
      must(table().dare!.who, move("done"), room.busyUntil);
    }
    enter(`n${ids.indexOf(who)}`);
    must(table().dare!.who, move("done"), room.busyUntil);
    expect(table().dare!.who).toBe(who);
    must(who, move("done"), room.busyUntil);
  });

  it("finishes after everybody but one has left, and keeps a latecomer watching", () => {
    const { room, ids, rng, enter, say, must, table, move } = seatAll(3, { rounds: 5, seconds: 90 });
    const late = enter("late");
    expect(viewFor(room, late).players.find((p) => p.id === late)?.waiting).toBe(true);
    expect(viewFor(room, late)).toMatchObject({ deadline: null, table: { ids, round: 1 } });
    for (const t of ["done", "pass", "skip"] as const) expect(say(late, move(t), room.busyUntil + 60_000)).toBe("notYourTurn");
    must(ids[1], { t: "leave" }, room.busyUntil);
    must(ids[2], { t: "leave" }, room.busyUntil);
    runOut(room, rng);
    expect(viewFor(room, late).phase).toBe("result");
    expect(table().log).toHaveLength(5);
    must(ids[0], { t: "start" }, room.busyUntil);
    expect(table(late).ids).toEqual([ids[0], late]);
  });
});

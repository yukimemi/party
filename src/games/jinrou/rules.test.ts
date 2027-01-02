import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { TableOf, TimedEvent } from "../../game/protocol.ts";
import { castOf, type Role } from "./roles.ts";
import { jinrou, type JinrouEvent, type JinrouMove, type JinrouState, MOON, NIGHT_BEAT_MS, NIGHT_MIN_MS } from "./rules.ts";

const rng = Math.random;
const company: Company = { rng, isCpu: () => false, isAway: () => false, now: 0, openedAt: 0, holds: 0 };

/** A village where `p0` has the first role given, and so on. */
function village(cast: Role[], options: Options = {}) {
  const ids = cast.map((_, i) => `p${i}`);
  const { state } = jinrou.start(ids, { ...defaultsOf(jinrou.options), ...options }, company, null);
  ids.forEach((id, i) => (state.roles[id] = cast[i]));
  state.cleared = options.cleared === 0 || !cast.includes("seer") ? null : ids[cast.indexOf("villager")];
  const move = (id: string, m: JinrouMove) => {
    const events = jinrou.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const all = (phase: "role" | "talk" | "verdict") => [...state.alive].flatMap((id) => move(id, { t: "done", phase }));
  const vote = (votes: Record<string, string>) =>
    Object.entries(votes).flatMap(([id, who]) => move(id, { t: "vote", who, runoff: state.runoff !== null }));
  /** Everybody living votes for `who`, who votes for somebody else. */
  const exile = (who: string) =>
    vote(Object.fromEntries(state.alive.map((id) => [id, id === who ? state.alive.find((other) => other !== who)! : who])));
  const settle = (aims: Record<string, string>) => {
    for (const id of [...state.alive]) {
      move(id, { t: "aim", who: aims[id] ?? state.alive.find((o) => o !== id && state.roles[o] !== "wolf")! });
      move(id, { t: "settle" });
    }
  };
  const moon = () => jinrou.act(state, MOON, company, false);
  const sleep = (aims: Record<string, string>) => {
    settle(aims);
    return moon();
  };
  const see = (id: string) => jinrou.view(state, id);
  const toVote = () => {
    all(state.phase === "role" ? "role" : "verdict");
    all("talk");
  };
  return { ids, state, move, all, vote, exile, settle, moon, sleep, see, toVote };
}

const EIGHT: Role[] = ["wolf", "wolf", "seer", "medium", "knight", "madman", "villager", "villager"];

describe("the village", () => {
  it("is never overrun, and never safe, from the start", () => {
    for (let n = 4; n <= 10; n++)
      for (const madman of [true, false]) {
        const cast = castOf(n, madman);
        const wolves = cast.filter((r) => r === "wolf").length;
        expect(cast).toHaveLength(n);
        expect(wolves).toBeGreaterThan(0);
        // At least one wasted vote short of losing outright.
        expect(Math.floor((n - 1) / 2)).toBeGreaterThanOrEqual(wolves);
        expect(cast.includes("madman") && !madman).toBe(false);
      }
  });

  it("clears somebody harmless for the seer at the start, if asked to", () => {
    for (let i = 0; i < 40; i++) {
      const { state } = jinrou.start(["a", "b", "c", "d", "e"], defaultsOf(jinrou.options), company, null);
      expect(["madman", "villager"]).toContain(state.roles[state.cleared!]);
    }
    const { see } = village(EIGHT, { cleared: 0 });
    expect(see("p2").self!.findings).toEqual([]);
  });
});

describe("the day", () => {
  it("exiles whoever got the most votes, and shows who voted for whom only then", () => {
    const { move, toVote, state, see, ids } = village(EIGHT);
    toVote();
    for (const id of ids.slice(0, 7)) move(id, { t: "vote", who: id === "p6" ? "p0" : "p6", runoff: false });
    expect(see("p1").ballots).toEqual([]);
    expect(see("p1").pick).toBe("p6");
    expect(JSON.stringify(see("p7"))).not.toContain('"pick":"p6"');
    const events = move("p7", { t: "vote", who: "p6", runoff: false });
    expect(events.map((e) => e.type)).toEqual(["count", "exile"]);
    expect(see("p1").ballots).toEqual([{ ...Object.fromEntries(ids.map((id) => [id, "p6"])), p6: "p0" }]);
    expect(state.alive).not.toContain("p6");
  });

  it("holds one runoff among the tied, and spares everybody on another tie", () => {
    const { vote, toVote, state, see } = village(["wolf", "seer", "villager", "villager"]);
    toVote();
    expect(vote({ p0: "p1", p1: "p0", p2: "p0", p3: "p1" }).map((e) => e.type)).toEqual(["count", "tie"]);
    expect(see("p2").runoff).toEqual(["p0", "p1"]);
    expect(jinrou.move(state, "p2", { t: "vote", who: "p3", runoff: true }, company)).toBe("badMove");
    // A tap meant for the first vote must not count in the second.
    expect(jinrou.move(state, "p2", { t: "vote", who: "p0", runoff: false }, company)).toBe("tooLate");
    const events = vote({ p0: "p1", p1: "p0", p2: "p0", p3: "p1" });
    expect(events).toContainEqual({ type: "exile", who: null });
    expect(state).toMatchObject({ phase: "verdict", runoff: null });
    expect(state.alive).toHaveLength(4);
  });

  it("spares everybody when nobody votes", () => {
    const { toVote, state } = village(EIGHT);
    toVote();
    expect(jinrou.act(state, "p3", company, true)).toContainEqual({ type: "exile", who: null });
  });
});

describe("the night", () => {
  it("takes the wolves' pick, unless the knight is there", () => {
    const { toVote, exile, all, sleep, state, see } = village(EIGHT);
    toVote();
    exile("p7");
    all("verdict");
    expect(sleep({ p0: "p6", p1: "p6", p4: "p6" })).toEqual([{ type: "dawn", day: 2 }, { type: "news", victim: null }]);
    expect(state.alive).toContain("p6");
    // Same again: the knight has to go elsewhere.
    expect(see("p4").self!.barred).toBeNull();
    all("talk");
    exile("p5");
    all("verdict");
    expect(see("p4").self!.barred).toBe("p6");
    expect(jinrou.move(state, "p4", { t: "aim", who: "p6" }, company)).toBe("badMove");
    expect(sleep({ p0: "p6", p1: "p6", p4: "p2" })).toContainEqual({ type: "news", victim: "p6" });
  });

  it("lets a knight stay when the room allows it", () => {
    const { toVote, exile, all, sleep, move } = village(EIGHT, { guardTwice: 1 });
    toVote();
    exile("p7");
    all("verdict");
    sleep({ p0: "p6", p1: "p6", p4: "p6" });
    all("talk");
    exile("p5");
    all("verdict");
    expect(move("p4", { t: "aim", who: "p6" })).toEqual([]);
  });

  it("tells the seer in the morning and the medium at night, and the madman counts as human", () => {
    const { toVote, exile, all, sleep, see } = village(EIGHT);
    expect(see("p2").self!.findings).toEqual([{ day: 0, who: "p6", wolf: false }]);
    toVote();
    exile("p0");
    expect(see("p3").self!.findings).toEqual([]);
    all("verdict");
    expect(see("p3").self!.findings).toEqual([{ day: 1, who: "p0", wolf: true }]);
    sleep({ p1: "p7", p2: "p5", p4: "p6" });
    expect(see("p2").self!.findings.at(-1)).toEqual({ day: 1, who: "p5", wolf: false });
  });

  it("waits for wolves who disagree, then follows one of them", () => {
    const { toVote, exile, all, settle, moon, state, move, see } = village(EIGHT);
    toVote();
    exile("p5");
    all("verdict");
    settle({ p0: "p6", p1: "p7", p4: "p2" });
    expect(see("p0").self!.mateAims).toEqual({ p1: "p7" });
    expect(moon()).toEqual([]);
    const split = structuredClone(state);
    move("p1", { t: "aim", who: "p6" });
    expect(moon()).toContainEqual({ type: "news", victim: "p6" });

    let events: JinrouEvent[] = [];
    while (!events.length) events = jinrou.act(split, MOON, company, false);
    expect(["p6", "p7"]).toContain(split.days[0].night!.attacked);
  });
});

describe("winning", () => {
  it("pays the village, dead included, once the last wolf is gone", () => {
    const { toVote, exile, state } = village(["wolf", "madman", "seer", "villager", "villager"]);
    toVote();
    expect(exile("p0").at(-1)).toEqual({ type: "end", winner: "village" });
    expect(Object.fromEntries(jinrou.result(state)!.map((s) => [s.id, s.points]))).toEqual({ p0: 0, p1: 0, p2: 2, p3: 2, p4: 2 });
  });

  it("pays the wolves and their madman once they are as many as the others", () => {
    const { toVote, exile, all, sleep, state } = village(["wolf", "madman", "seer", "villager", "villager"]);
    toVote();
    exile("p1");
    all("verdict");
    sleep({ p0: "p2" });
    expect(state.winner).toBeNull();
    all("talk");
    expect(exile("p3").at(-1)).toEqual({ type: "end", winner: "wolves" });
    expect(Object.fromEntries(jinrou.result(state)!.map((s) => [s.id, s.points]))).toEqual({ p0: 3, p1: 3, p2: 0, p3: 0, p4: 0 });
  });
});

describe("secrets", () => {
  it("looks the same to villagers whatever the others are and do", () => {
    const { toVote, exile, all, move, see } = village(EIGHT);
    toVote();
    exile("p7");
    all("verdict");
    const before = JSON.stringify(see("p6"));
    for (const [id, who] of [["p0", "p6"], ["p1", "p2"], ["p2", "p0"], ["p3", "p0"], ["p4", "p6"], ["p5", "p1"]]) {
      move(id, { t: "aim", who });
      move(id, { t: "settle" });
    }
    move("p1", { t: "aim", who: "p6" });
    expect(JSON.stringify(see("p6"))).toBe(before);
    expect(see("p6").self).toEqual({ role: "villager", mates: [], mateAims: {}, findings: [], lastAim: null, barred: null });
  });

  it("shows a wolf its mates and nobody else's role to anyone alive", () => {
    const { ids, see } = village(EIGHT);
    expect(see("p0").self!.mates).toEqual(["p1"]);
    for (const id of ids.slice(2)) expect(see(id).self!.mates).toEqual([]);
    for (const id of ids) expect(see(id).truth).toBeNull();
  });

  it("opens the other world to the dead, live", () => {
    const { toVote, exile, all, move, see } = village(EIGHT);
    toVote();
    exile("p7");
    all("verdict");
    move("p0", { t: "aim", who: "p3" });
    expect(see("p7").self).toBeNull();
    expect(see("p7").truth).toMatchObject({ roles: { p0: "wolf" }, aims: { p0: "p3" } });
  });

  it("shows somebody without a seat only what the whole room knows", () => {
    const { toVote, exile, all, move, moon, see, state } = village(EIGHT);
    const outside = () => JSON.stringify(see("stranger"));
    toVote();
    exile("p7");
    all("verdict");
    const before = outside();
    expect(see("stranger")).toMatchObject({ phase: "night", day: 1, self: null, truth: null, done: [], pick: null, fallen: [{ id: "p7" }] });
    for (const [id, who] of [["p0", "p6"], ["p1", "p6"], ["p2", "p0"], ["p3", "p0"], ["p4", "p2"], ["p5", "p1"]]) {
      move(id, { t: "aim", who });
      move(id, { t: "settle" });
    }
    expect(outside()).toBe(before);
    move("p6", { t: "aim", who: "p0" });
    move("p6", { t: "settle" });
    moon();
    // Whoever has which role, it looks no different from out there.
    const morning = outside();
    const swapped = { ...state.roles, p0: state.roles.p2, p2: state.roles.p0 };
    state.roles = swapped;
    expect(outside()).toBe(morning);
    expect(see("stranger").alive).not.toContain("p6");
    expect(see("stranger")).toMatchObject({ phase: "talk", self: null, truth: null });
  });

  it("refuses junk, the dead and forbidden picks, and leaves the village as it was", () => {
    const { toVote, exile, all, state } = village(EIGHT);
    toVote();
    exile("p7");
    all("verdict");
    const before = JSON.stringify(state);
    const junk: [string, unknown][] = [
      ["p0", null], ["p0", 7], ["p0", {}], ["p0", { t: "aim" }], ["p0", { t: "aim", who: "p0" }], ["p0", { t: "aim", who: "p1" }],
      ["p0", { t: "aim", who: "p7" }], ["p0", { t: "aim", who: "__proto__" }], ["p0", { t: "settle" }],
      ["p0", { t: "vote", who: "p6", runoff: false }], ["p0", { t: "done", phase: "night" }], ["p0", { t: "done", phase: "talk" }],
      ["p7", { t: "aim", who: "p0" }], ["p7", { t: "settle" }], [MOON, { t: "settle" }], ["stranger", { t: "aim", who: "p0" }],
    ];
    for (const [id, move] of junk) expect(jinrou.move(state, id, move, company)).toBeTypeOf("string");
    expect(JSON.stringify(state)).toBe(before);
  });
});

describe("in the room", () => {
  function roomOf(players: number, options: Options = {}) {
    const room = createRoom("1234", 0);
    const seat = (name: string) => {
      const player = join(room, `token-of-${name}-000000`, name, "🦁");
      if (typeof player === "string") throw new Error(player);
      return player.id;
    };
    const ids = Array.from({ length: players }, (_, i) => seat(`n${i}`));
    handle(room, ids[0], { t: "settings", game: "jinrou", options }, 0, rng);
    handle(room, ids[0], { t: "start" }, 0, rng);
    const state = room.play!.state as JinrouState;
    const send = (id: string, move: JinrouMove, now = room.busyUntil) => handle(room, id, { t: "move", move }, now, rng);
    return { room, ids, state, send, seat };
  }
  const tableOf = (room: RoomState, id: string) => viewFor(room, id).table as TableOf<"jinrou">;
  const toNight = ({ room, state, send }: ReturnType<typeof roomOf>) => {
    for (const phase of ["role", "talk"] as const) for (const id of state.alive) send(id, { t: "done", phase });
    tick(room, nextAction(room)!.at, rng);
    for (const id of state.alive) send(id, { t: "done", phase: "verdict" });
    expect(state.phase).toBe("night");
  };

  it("lets nobody living see who the night is waiting for", () => {
    const game = roomOf(8);
    const { room, ids, state, send } = game;
    toNight(game);
    const [early, ...rest] = ids;
    for (const id of ids) expect(viewFor(room, id).waitingFor).toEqual([id]);
    const deadlines = ids.map((id) => viewFor(room, id).deadline);
    expect(new Set(deadlines).size).toBe(1);
    send(early, { t: "aim", who: state.alive.find((id) => id !== early && state.roles[id] !== "wolf")! });
    send(early, { t: "settle" });
    expect(viewFor(room, early)).toMatchObject({ waitingFor: [], deadline: null });
    for (const id of rest) expect(viewFor(room, id)).toMatchObject({ waitingFor: [id], table: { done: [] } });
  });

  it("keeps the night to its least length and its beat, however quick everybody is", () => {
    const game = roomOf(8);
    const { room, ids, state, send } = game;
    toNight(game);
    const opened = room.play!.openedAt;
    const safe = (id: string) => state.alive.find((o) => o !== id && state.roles[o] !== "wolf")!;
    const wolves = ids.filter((id) => state.roles[id] === "wolf");
    for (const id of ids) {
      send(id, { t: "aim", who: safe(id) });
      send(id, { t: "settle" });
    }
    const other = state.alive.find((id) => state.roles[id] !== "wolf" && id !== state.aims[wolves[0]])!;
    send(wolves[1], { t: "aim", who: other });
    const first = nextAction(room)!.at;
    expect(first).toBeGreaterThanOrEqual(opened + NIGHT_MIN_MS);
    expect(tick(room, first - 1, rng)).toBeNull();
    expect(tick(room, first, rng)!.events).toEqual([]);
    // They agree at last, yet dawn does not give them away by coming at once.
    expect(send(wolves[1], { t: "aim", who: state.aims[wolves[0]] }, first + 100)).toEqual({ events: [], applyAt: first + 100 });
    expect(nextAction(room)!.at).toBe(first + NIGHT_BEAT_MS);
    expect(tick(room, first + NIGHT_BEAT_MS, rng)!.events.map((e) => e.type)).toContain("dawn");
  });

  it("breaks dawn on the beat even when somebody never chose", () => {
    const game = roomOf(8);
    toNight(game);
    const { room, state } = game;
    const first = nextAction(room)!.at;
    let at = first;
    while (state.phase === "night") {
      at = nextAction(room)!.at;
      tick(room, at, rng);
    }
    expect(Math.round(at - first) % NIGHT_BEAT_MS).toBe(0);
    expect(Math.round(at - first)).toBeLessThanOrEqual(60_000 - NIGHT_MIN_MS);
    expect(state.days.length).toBe(2);
  });

  it("does not wait for the dead, and gives a returning player back their own card", () => {
    const game = roomOf(8);
    const { room, ids, state, send, seat } = game;
    for (const phase of ["role", "talk"] as const) for (const id of ids) send(id, { t: "done", phase });
    const gone = ids.find((id) => state.roles[id] === "villager")!;
    for (const id of ids) send(id, { t: "vote", who: id === gone ? ids.find((o) => o !== gone)! : gone, runoff: false });
    expect(state.fallen).toEqual([{ id: gone, day: 1, how: "exiled" }]);
    expect(jinrou.waiting(state)).not.toContain(gone);
    const seer = ids.find((id) => state.roles[id] === "seer")!;
    const card = tableOf(room, seer);
    drop(room, seer, room.busyUntil);
    seat(`n${ids.indexOf(seer)}`);
    expect(tableOf(room, seer)).toEqual(card);
    // Leaving and coming back in is no way into the other world.
    expect(tableOf(room, gone).truth).not.toBeNull();
    handle(room, gone, { t: "leave" }, room.busyUntil, rng);
    const back = seat(`n${ids.indexOf(gone)}`);
    expect(back).not.toBe(gone);
    expect(tableOf(room, back)).toMatchObject({ self: null, truth: null });
  });

  it("keeps the talk's clock in sight of those who are ready", () => {
    const { room, ids, send } = roomOf(4, { talk: 2 });
    for (const id of ids) send(id, { t: "done", phase: "role" });
    send(ids[1], { t: "done", phase: "talk" });
    expect(viewFor(room, ids[1]).deadline).toBe(room.busyUntil + 120_000);
    expect(nextAction(room)!.at).toBe(room.busyUntil + 120_000);
  });

  it("gets to the end for any number, with people idle, gone or playing at random", () => {
    for (let players = 4; players <= 10; players++)
      for (const lot of ["idle", "gone", "random", "random", "mixed"]) {
        const { room, ids, state, send, seat } = roomOf(players);
        const spectator = players < 10 ? seat("watcher") : null;
        if (lot === "gone") for (const id of ids.slice(1)) handle(room, id, { t: "leave" }, 0, rng);
        let last = 0;
        const check = (events: readonly TimedEvent[]) => {
          for (const event of events) {
            expect(event.at).toBeGreaterThan(last);
            last = event.at;
          }
          for (const id of state.alive) if (!state.winner) expect(tableOf(room, id).truth).toBeNull();
          if (spectator && !state.winner) expect(tableOf(room, spectator)).toMatchObject({ self: null, truth: null });
        };
        for (let steps = 0; !state.winner; steps++) {
          expect(steps).toBeLessThan(3000);
          const { alive } = state;
          const id = alive[Math.floor(rng() * alive.length)];
          const who = alive[Math.floor(rng() * alive.length)];
          const moves: JinrouMove[] = [
            { t: "done", phase: state.phase as "talk" }, { t: "aim", who }, { t: "settle" }, { t: "vote", who, runoff: state.runoff !== null },
          ];
          const plays = lot === "random" || (lot === "mixed" && id !== ids[1]);
          if (plays && rng() < 0.95) {
            const update = send(id, moves[Math.floor(rng() * moves.length)]);
            if (typeof update !== "string") check(update.events);
          } else {
            const action = nextAction(room)!;
            check(tick(room, action.at, rng)!.events);
          }
        }
        expect(viewFor(room, ids[0]).phase).toBe("result");
        expect(tableOf(room, ids[0]).truth!.days.length).toBeGreaterThan(0);
      }
  });
});

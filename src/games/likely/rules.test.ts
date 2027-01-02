import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf } from "../../game/module.ts";
import type { TableOf } from "../../game/protocol.ts";
import { PROMPTS, questionOf } from "./prompts.ts";
import { likely, type LikelyEvent, type LikelyMove, stepsOf } from "./rules.ts";

/** The same prompts every time, so that two games can be compared. */
const company: Company = { rng: () => 0.5, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };

function begin(players: number, options: Record<string, number> = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state, events: started } = likely.start(ids, { ...defaultsOf(likely.options), ...options }, company, null);
  const move = (id: string, m: LikelyMove) => {
    const events = likely.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const vote = (from: string, who: string) => move(from, { t: "vote", round: state.index + 1, who });
  const refused = (id: string, m: unknown) => {
    const before = structuredClone(state);
    const reason = likely.move(state, id, m, company);
    expect(state).toEqual(before);
    return reason;
  };
  const next = () => likely.act(state, ids[0], company, true);
  return { ids, state, started, vote, move, refused, next };
}

/** Everything any phone is sent in a whole game where `ballots` are cast in every round. */
function broadcast(ballots: readonly (readonly [from: string, to: string])[], options: Record<string, number>) {
  const { ids, state, started, vote, next } = begin(ballots.length, options);
  const before: unknown[] = [started];
  const after: unknown[] = [];
  const look = () => structuredClone([...ids, "stranger"].map((id) => likely.view(state, id)));
  while (state.phase !== "over") {
    ballots.forEach(([from, to], i) => {
      const events = vote(from, to);
      (i < ballots.length - 1 ? before : after).push(events, look());
    });
    after.push(next(), look());
  }
  return { before, after };
}

describe("likely", () => {
  it("has plenty of prompts, each of them once", () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(120);
    expect(new Set(PROMPTS).size).toBe(PROMPTS.length);
    for (const prompt of PROMPTS) {
      expect(prompt).toContain("一番");
      // Three lines on the card of a small phone.
      expect([...questionOf(prompt)].length).toBeLessThanOrEqual(28);
    }
  });

  it.each([5, 8, 12])("never asks the same thing twice in %i rounds", (rounds) => {
    const { state } = likely.start(["a", "b", "c"], { ...defaultsOf(likely.options), rounds }, { ...company, rng: Math.random }, null);
    expect(new Set(state.prompts).size).toBe(rounds);
  });

  it("crowns whoever got the most votes, one's own included", () => {
    const { ids: [a, b, c, d], state, vote } = begin(4);
    vote(a, b);
    vote(b, b);
    vote(c, a);
    const events = vote(d, b);
    const outcome = {
      prompt: state.prompts[0],
      tally: [{ id: b, votes: 3 }, { id: a, votes: 1 }, { id: c, votes: 0 }, { id: d, votes: 0 }],
      winners: [b],
      votes: null,
    };
    expect(events).toEqual([{ type: "count" }, { type: "bars", outcome }, { type: "crown", who: [b], prompt: state.prompts[0] }]);
    expect(likely.view(state, a)).toMatchObject({ phase: "show", outcome, review: null });
    expect(stepsOf(outcome.tally)).toEqual([0, 1]);
  });

  it("crowns everybody on a tie", () => {
    const { ids: [a, b, c, d], vote } = begin(4);
    vote(a, c);
    vote(b, c);
    vote(c, b);
    expect(vote(d, b).at(-1)).toMatchObject({ type: "crown", who: [b, c] });
  });

  it("says so when nobody voted, and goes straight on", () => {
    const { ids, state, next } = begin(3);
    const events = next();
    expect(events).toEqual([{ type: "none" }, { type: "prompt", number: 2, last: false, prompt: state.prompts[1] }]);
    expect(likely.waiting(state)).toEqual(ids);
    while (state.phase !== "over") next();
    expect(likely.result(state)!.map(({ points, place }) => [points, place])).toEqual([[0, 1], [0, 1], [0, 1]]);
    expect(likely.view(state, ids[0]).review!.every(({ winners }) => !winners.length)).toBe(true);
  });

  it("lets those who ran late abstain, and still counts the votes for them", () => {
    const { ids: [a, b, c], vote, next } = begin(3);
    vote(a, c);
    vote(b, c);
    const bars = next().find((event) => event.type === "bars");
    expect(bars?.outcome.tally).toEqual([{ id: c, votes: 2 }, { id: a, votes: 0 }, { id: b, votes: 0 }]);
  });

  it("scores the votes received over the game", () => {
    const { ids: [a, b, c], state, vote, next } = begin(3);
    while (state.phase !== "over") {
      vote(a, b);
      vote(b, a);
      vote(c, b);
      next();
    }
    expect(likely.result(state)).toEqual([
      { id: b, points: 10, place: 1 },
      { id: a, points: 5, place: 2 },
      { id: c, points: 0, place: 3 },
    ]);
  });

  it("refuses strangers, malformed moves, stale rounds and second votes, and leaves the state alone", () => {
    const { ids: [a, b, c], state, vote, refused, next } = begin(3);
    expect(refused("stranger", { t: "vote", round: 1, who: a })).toBe("notYourTurn");
    for (const junk of [null, undefined, 7, "vote", [], {}, { t: "nope", round: 1 }, { t: "vote", who: a }, { t: "vote", round: "1", who: a }])
      expect(refused(a, junk)).toBe("badMove");
    for (const who of ["stranger", undefined, null, 3, [b], "__proto__", "constructor"])
      expect(refused(a, { t: "vote", round: 1, who })).toBe("badMove");
    expect(refused(a, { t: "vote", round: 2, who: b })).toBe("tooLate");
    vote(a, b);
    expect(refused(a, { t: "vote", round: 1, who: c })).toBe("voted");
    vote(b, b);
    vote(c, b);
    expect(state.phase).toBe("show");
    expect(refused(a, { t: "vote", round: 1, who: b })).toBe("tooLate");
    next();
    expect(refused(a, { t: "vote", round: 1, who: b })).toBe("tooLate");
    expect(refused(a, { t: "close", round: 1 })).toBe("tooLate");
    while (state.phase !== "over") next();
    expect(refused(a, { t: "vote", round: 5, who: b })).toBe("tooLate");
  });

  it("gives a fresh clock to a new prompt or a reveal, not to a vote", () => {
    const { ids: [a, b, c], state, vote, next } = begin(3);
    const first = likely.turn(state);
    vote(a, b);
    likely.act(state, b, company, false);
    expect(likely.turn(state)).toBe(first);
    vote(c, b);
    const shown = likely.turn(state);
    expect(shown).not.toBe(first);
    next();
    expect(likely.turn(state)).not.toBe(shown);
  });

  describe("closing the vote", () => {
    it("takes a vote of your own and half of the table", () => {
      const { ids: [a, b, c, d], state, vote, move, refused } = begin(5, { time: 0 });
      expect(likely.limit(state, a)).toBeNull();
      const close = { t: "close", round: 1 } as const;
      vote(a, b);
      vote(b, b);
      expect(refused(a, close)).toBe("tooSoon");
      expect(likely.view(state, a).canClose).toBe(false);
      vote(c, a);
      expect(refused(d, close)).toBe("tooSoon");
      expect(likely.view(state, d).canClose).toBe(false);
      expect(likely.view(state, "stranger").canClose).toBe(false);
      expect(likely.view(state, a).canClose).toBe(true);
      expect(move(a, close).at(-1)).toMatchObject({ type: "crown", who: [b] });
      expect(refused(a, close)).toBe("tooLate");
    });

    it("is not on offer when there is a time limit", () => {
      const { ids: [a, b], state, vote, refused } = begin(3);
      vote(a, b);
      vote(b, a);
      expect(likely.view(state, a).canClose).toBe(false);
      expect(refused(a, { t: "close", round: 1 })).toBe("tooSoon");
    });

    it("does not count seats the CPU covers, or too few could ever vote", () => {
      const { ids: [a, b, c, d], state, vote } = begin(4, { time: 0 });
      likely.act(state, c, company, false);
      likely.act(state, d, company, false);
      vote(a, d);
      expect(likely.waiting(state)).toEqual([b]);
      expect(likely.view(state, a).canClose).toBe(true);
    });
  });

  describe("secrecy", () => {
    // The same totals and the same people voting, by different hands.
    const one = [["p0", "p1"], ["p1", "p2"], ["p2", "p1"], ["p3", "p0"]] as const;
    const other = [["p0", "p0"], ["p1", "p1"], ["p2", "p2"], ["p3", "p1"]] as const;

    it("never tells one way of voting from another while the setting is off", () => {
      const game = broadcast(one, { open: 0 });
      expect(game).toEqual(broadcast(other, { open: 0 }));
      expect(game.after.length).toBeGreaterThan(0);
    });

    it("tells who voted for whom when the setting is on, but not before the reveal", () => {
      const first = broadcast(one, { open: 1 });
      const second = broadcast(other, { open: 1 });
      expect(first.before.length).toBeGreaterThan(5);
      expect(first.before).toEqual(second.before);
      expect(first.after).not.toEqual(second.after);
      const { ids, state, vote } = begin(4, { open: 1 });
      one.forEach(([from, to]) => vote(from, to));
      expect(likely.view(state, ids[3]).outcome!.votes).toEqual(Object.fromEntries(one));
    });

    it("keeps no ballots once they are counted", () => {
      const { state, vote } = begin(4);
      one.forEach(([from, to]) => vote(from, to));
      expect(state.votes).toEqual({});
      expect(state.log[0].votes).toBeNull();
    });

    it("shows others only who has voted", () => {
      const { ids: [a, b, c], state, vote } = begin(4, { open: 1 });
      expect(vote(a, c)).toEqual([]);
      expect(likely.view(state, b)).toMatchObject({ voted: [a], outcome: null, review: null });
    });
  });
});

describe("likely in a room", () => {
  const rng = Math.random;

  function seat(room: RoomState, name: string): string {
    const player = join(room, `token-of-${name}-000000`, name, "🦁");
    if (typeof player === "string") throw new Error(player);
    return player.id;
  }

  function open(people: number, options: Record<string, number> = {}) {
    const room = createRoom("1234", 0);
    const ids = Array.from({ length: people }, (_, i) => seat(room, `n${i}`));
    handle(room, ids[0], { t: "settings", game: "likely", options }, 0, rng);
    const started = handle(room, ids[0], { t: "start" }, 0, rng);
    if (typeof started === "string") throw new Error(started);
    const table = (id = ids[0]) => viewFor(room, id).table as TableOf<"likely">;
    const send = (id: string, move: LikelyMove, now = room.busyUntil) => handle(room, id, { t: "move", move }, now, rng);
    const vote = (id: string, who: string, now?: number) => send(id, { t: "vote", round: table().number, who }, now);
    return { room, ids, table, send, vote };
  }

  it("plays itself out with nobody touching their phone", () => {
    const { room, ids } = open(3);
    let steps = 0;
    const events: string[] = [];
    for (let action = nextAction(room); action; action = nextAction(room)) {
      expect(++steps).toBeLessThan(50);
      events.push(...tick(room, action.at, rng)!.events.map(({ type }) => type));
    }
    expect(viewFor(room, ids[0]).phase).toBe("result");
    expect(events.filter((type) => type === "none")).toHaveLength(5);
  });

  it("goes on from a reveal by itself, even with a phone gone for long", () => {
    const { room, ids: [a, b, c], table, vote } = open(3, { time: 0 });
    vote(a, c);
    vote(b, c);
    drop(room, c, room.busyUntil);
    const gone = nextAction(room)!;
    expect(gone).toMatchObject({ id: c, why: "dropped" });
    tick(room, gone.at, rng);
    expect(table()).toMatchObject({ phase: "show", outcome: { winners: [c] } });
    expect(viewFor(room, a).deadline).toBeNull();
    expect(viewFor(room, a).waitingFor).toEqual([]);

    // The CPU in that seat must not cut the reveal short.
    const shown = room.busyUntil;
    const on = nextAction(room)!;
    expect(on.at - shown).toBeGreaterThanOrEqual(5000);
    expect(on.at - shown).toBeLessThanOrEqual(10_000);
    tick(room, on.at, rng);
    expect(table()).toMatchObject({ phase: "vote", number: 2 });

    // From now on the CPU abstains for the empty seat in no time.
    const cpu = nextAction(room)!;
    expect(cpu).toMatchObject({ id: c, why: "auto" });
    tick(room, cpu.at, rng);
    expect(nextAction(room)).toBeNull();

    // Back again, and still in time for this prompt.
    seat(room, "n2");
    expect(table(c).voted).toEqual([]);
    expect(typeof vote(c, c, cpu.at + 1000)).toBe("object");
    vote(a, b, cpu.at + 1000);
    vote(b, b, cpu.at + 1000);
    expect(table()).toMatchObject({ phase: "show", outcome: { winners: [b] } });
  });

  it("lets the others finish an untimed game around an idle player", () => {
    const { room, ids: [a, b, c], table, send, vote } = open(3, { time: 0 });
    for (let round = 1; round <= 5; round++) {
      expect(table().number).toBe(round);
      vote(a, b);
      vote(b, c);
      expect(nextAction(room)).toBeNull();
      expect(send(c, { t: "close", round })).toBe("tooSoon");
      expect(typeof send(b, { t: "close", round })).toBe("object");
      tick(room, nextAction(room)!.at, rng);
    }
    const view = viewFor(room, a);
    expect(view.phase).toBe("result");
    expect(view.players.map(({ earned }) => earned)).toEqual([0, 5, 5]);
  });

  it("keeps one clock for everybody, and counts when it runs out", () => {
    const { room, ids: [a, b], table, vote } = open(3, { time: 15 });
    const opened = room.busyUntil;
    expect(viewFor(room, a).deadline).toBe(opened + 15_000);
    vote(a, b, opened + 9000);
    expect(viewFor(room, a).deadline).toBe(opened + 15_000);
    expect(viewFor(room, b).deadline).toBe(opened + 15_000);
    const late = nextAction(room)!;
    expect(late.why).toBe("late");
    expect(vote(b, a, late.at)).toBe("tooLate");
    tick(room, late.at, rng);
    expect(table()).toMatchObject({ phase: "show", outcome: { winners: [b] } });
  });

  it("gives a latecomer something to watch, and nothing to do", () => {
    const { room, ids: [a, b], vote, send } = open(3, { time: 0 });
    const late = seat(room, "late");
    vote(a, b);
    vote(b, b);
    const view = viewFor(room, late);
    expect(view.players.find((p) => p.id === late)!.waiting).toBe(true);
    expect(view.table).toMatchObject({ phase: "vote", voted: [a, b], canClose: false });
    expect(vote(late, a)).toBe("notYourTurn");
    expect(send(late, { t: "close", round: 1 })).toBe("notYourTurn");
    expect(vote(a, late)).toBe("badMove");
  });

  it("finishes with ten players and every event in its own time", () => {
    const { room, ids, table, vote } = open(10, { rounds: 12, open: 1 });
    let steps = 0;
    let free = 0;
    const play = (events: readonly { at: number }[]) => {
      for (const event of events) {
        expect(event.at).toBeGreaterThanOrEqual(free);
        free = event.at + likely.eventMs(event as unknown as LikelyEvent);
      }
    };
    while (viewFor(room, ids[0]).phase === "play") {
      expect(++steps).toBeLessThan(200);
      if (table().phase === "vote")
        for (const [i, id] of ids.entries()) {
          const update = vote(id, ids[(i * i) % 10]);
          if (typeof update === "string") throw new Error(update);
          play(update.events);
        }
      else {
        const action = nextAction(room)!;
        play(tick(room, action.at, rng)!.events);
      }
    }
    expect(table().review).toHaveLength(12);
    expect(viewFor(room, ids[0]).players.reduce((sum, p) => sum + p.earned, 0)).toBe(120);
    expect(JSON.stringify(room).length).toBeLessThan(20_000);
  });
});

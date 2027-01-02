import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf } from "../../game/module.ts";
import type { TableOf } from "../../game/protocol.ts";
import { ANSWER_LENGTH, QUESTIONS, TEXT_LENGTH } from "./questions.ts";
import { reduceMinority } from "./reduce.ts";
import { minority, type MinorityEvent, type Side } from "./rules.ts";

const company: Company = { rng: Math.random, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };

function begin(players: number, options = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state, events } = minority.start(ids, { ...defaultsOf(minority.options), ...options }, company, null);
  const pick = (id: string, side: Side) => {
    const result = minority.move(state, id, { t: "pick", number: state.index + 1, side }, company);
    if (typeof result === "string") throw new Error(result);
    return result;
  };
  /** Hands in "0", "1" or "-" for each player; a dash runs out of time. */
  const play = (sides: string) => {
    let last: MinorityEvent[] = [];
    [...sides].forEach((side, i) => side !== "-" && (last = pick(ids[i], Number(side) as Side)));
    if (sides.includes("-")) last = minority.act(state, ids[sides.indexOf("-")], company, true);
    return last;
  };
  const points = () => ids.map((id) => state.scores[id]);
  return { ids, state, events, pick, play, points };
}

describe("minority", () => {
  it.each([
    ["the smaller side gets a point each", 0, "00011", "minority", [0, 0, 0, 1, 1]],
    ["the only one on a side gets three", 0, "0010", "lone", [0, 0, 3, 0]],
    ["a tie gives nobody anything", 0, "0101", "tie", [0, 0, 0, 0]],
    ["nor does everybody on one side", 0, "111", "unanimous", [0, 0, 0]],
    ["whoever did not pick is on neither side", 0, "0001-", "lone", [0, 0, 0, 3, 0]],
    ["a side is not made smaller by those who did not pick", 0, "01--", "tie", [0, 0, 0, 0]],
    ["the only one to pick at all has nobody to differ from", 0, "1--", "unanimous", [0, 0, 0]],
    ["nobody picked", 0, "---", "nobody", [0, 0, 0]],
    ["the larger side gets a point each", 1, "00011", "majority", [1, 1, 1, 0, 0]],
    ["being alone is worth nothing then", 1, "0010", "majority", [1, 1, 0, 1]],
    ["nor is a tie", 1, "0011", "tie", [0, 0, 0, 0]],
    ["nor everybody on one side", 1, "000", "unanimous", [0, 0, 0]],
  ])("scores: %s (goal %i, %s)", (_, goal, sides, kind, expected) => {
    const { state, play, points } = begin(sides.length, { goal });
    const events = play(sides);
    expect(events.map((e) => e.type)).toEqual(["close", "split", "verdict"]);
    expect(events[0]).toMatchObject({ all: !sides.includes("-") });
    expect(events[2]).toMatchObject({ kind });
    expect(points()).toEqual(expected);
    expect(state.phase).toBe("show");
  });

  it("adds the points up and ranks by them", () => {
    const { state, play } = begin(3, { rounds: 5 });
    for (const sides of ["001", "010", "001", "000", "01-"]) {
      play(sides);
      expect(minority.result(state)).toBeNull();
      minority.act(state, "p0", company, true);
    }
    expect(minority.result(state)).toEqual([
      { id: "p2", points: 6, place: 1 },
      { id: "p1", points: 3, place: 2 },
      { id: "p0", points: 0, place: 3 },
    ]);
    expect(minority.waiting(state)).toEqual([]);
  });

  it("shows who has picked, but never what, until everybody is done", () => {
    const seen = (side: Side) => {
      const game = begin(4);
      game.state.questions = [{ text: "?", answers: ["a", "b"] }, ...game.state.questions.slice(1, 2)];
      const events = game.pick("p0", side);
      const others = ["p1", "p2", "p3", "stranger"].map((id) => structuredClone(minority.view(game.state, id)));
      expect(others[0]).toMatchObject({ done: ["p0"], mine: null, picks: null, verdict: null, review: null });
      expect(minority.view(game.state, "p0").mine).toBe(side);
      // What is still to come is nobody's business either.
      expect(JSON.stringify(others)).not.toContain(game.state.questions[1].text);
      return { events, others: others.map((view) => ({ ...view, count: 0 })) };
    };
    // Whichever side it was, everybody else gets the very same bytes.
    expect(seen(0)).toEqual(seen(1));
    expect(seen(0).events).toEqual([]);
  });

  it("starts the clock over for a question, not for a pick", () => {
    const { state, pick } = begin(3);
    const turn = minority.turn(state);
    pick("p0", 0);
    pick("p1", 0);
    expect(minority.turn(state)).toBe(turn);
    pick("p2", 1);
    expect(minority.turn(state)).not.toBe(turn);
  });

  it("refuses what it should and leaves the state alone", () => {
    const { state, pick, play } = begin(3);
    const refuse = (id: string, move: unknown, reason: string) => {
      const before = structuredClone(state);
      expect(minority.move(state, id, move, company)).toBe(reason);
      expect(state).toEqual(before);
    };
    for (const junk of [null, undefined, 7, "pick", [], {}, { t: "pick" }, { t: "vote", number: 1, side: 0 }])
      refuse("p0", junk, "badMove");
    for (const side of [2, -1, 0.5, "0", null, true, NaN]) refuse("p0", { t: "pick", number: 1, side }, "badMove");
    for (const number of ["1", 1.5, NaN, null]) refuse("p0", { t: "pick", number, side: 0 }, "badMove");
    refuse("stranger", { t: "pick", number: 1, side: 0 }, "badMove");
    refuse("p0", { t: "pick", number: 2, side: 0 }, "tooLate");

    pick("p0", 0);
    refuse("p0", { t: "pick", number: 1, side: 1 }, "picked");
    minority.act(state, "p1", company, true);
    refuse("p1", { t: "pick", number: 1, side: 0 }, "tooLate");
    minority.act(state, "p1", company, true);
    expect(state.index).toBe(1);
    // Handed in for the question before, and only now getting through.
    refuse("p1", { t: "pick", number: 1, side: 0 }, "tooLate");
    play("001");
    refuse("p0", { t: "pick", number: 2, side: 1 }, "tooLate");
  });

  it("takes a double tap for one, even from the last to pick", () => {
    const { state, pick } = begin(3);
    pick("p0", 1);
    const once = structuredClone(state);
    expect(pick("p0", 1)).toEqual([]);
    expect(state).toEqual(once);
    pick("p1", 0);
    expect(pick("p2", 1)).toHaveLength(3);
    const settled = structuredClone(state);
    expect(pick("p2", 1)).toEqual([]);
    expect(state).toEqual(settled);
  });

  it("walks a phone through the reveal to what the server settled on", () => {
    const { state, pick } = begin(3);
    pick("p0", 0);
    pick("p1", 0);
    const before = structuredClone(minority.view(state, "p0"));
    const [close, split] = pick("p2", 1);
    const after = minority.view(state, "p0");
    const counting = reduceMinority(before, close);
    expect(counting).toMatchObject({ phase: "count", picks: null, scores: before.scores });
    expect(reduceMinority(counting, split)).toMatchObject({ phase: "split", picks: after.picks, verdict: null });
    // Left behind on an older question.
    const stale = { ...before, number: 9 };
    expect(reduceMinority(stale, split)).toBe(stale);
  });
});

function roomWith(people: number, bots: number, options = {}) {
  const room = createRoom("1234", 0);
  const seat = (name: string) => {
    const player = join(room, `token-of-${name}-000000`, name, "🦁");
    if (typeof player === "string") throw new Error(player);
    return player.id;
  };
  const ids = Array.from({ length: people }, (_, i) => seat(`n${i}`));
  const say = (id: string, message: Parameters<typeof handle>[2], now = 0) => handle(room, id, message, now, Math.random);
  for (let i = 0; i < bots; i++) say(ids[0], { t: "addBot" });
  say(ids[0], { t: "settings", game: "minority", options });
  const started = say(ids[0], { t: "start" });
  if (typeof started === "string") throw new Error(started);
  const table = (id = ids[0]) => viewFor(room, id).table as TableOf<"minority">;
  const pick = (id: string, side: Side, now: number) =>
    say(id, { t: "move", move: { t: "pick", number: table().number, side } }, now);
  return { room, ids, seat, say, table, pick };
}

describe("minority in the room", () => {
  it.each([[3, 0], [1, 2], [1, 9], [10, 0], [2, 1]])("finishes with %i idle people and %i CPUs", (people, bots) => {
    const { room, ids, table } = roomWith(people, bots, { rounds: 5, time: 10 });
    const asked: string[] = [table().question.text];
    let last = 0;
    let steps = 0;
    for (let action = nextAction(room); action; action = nextAction(room)) {
      expect(++steps).toBeLessThan(100);
      for (const event of tick(room, action.at, Math.random)!.events) {
        expect(event.at).toBeGreaterThan(last);
        last = event.at;
        if (event.type === "question") asked.push(table().question.text);
      }
    }
    expect(viewFor(room, ids[0]).phase).toBe("result");
    expect(new Set(asked).size).toBe(5);
    const { review, scores } = table();
    expect(review).toHaveLength(5);
    for (const { picks } of review!) {
      expect(Object.keys(picks)).toHaveLength(people + bots);
      for (const id of ids) expect(picks[id]).toBeNull();
      expect(Object.values(picks).filter((side) => side !== null)).toHaveLength(bots);
    }
    for (const p of viewFor(room, ids[0]).players) expect(p.earned).toBe(scores[p.id]);
    expect(JSON.parse(JSON.stringify(room))).toEqual(room);
  });

  it("closes the picks for everybody at once, and moves on from the reveal by itself", () => {
    const { room, ids: [a, b, c], table, pick } = roomWith(3, 0, { time: 10 });
    const opened = room.busyUntil;
    expect(viewFor(room, a).deadline).toBe(opened + 10_000);
    pick(a, 0, opened + 500);
    expect(viewFor(room, b).deadline).toBe(opened + 10_000);
    expect(viewFor(room, a).waitingFor).toEqual([b, c]);
    const due = nextAction(room)!;
    expect(due.why).toBe("late");
    tick(room, due.at, Math.random);
    expect(table()).toMatchObject({ phase: "show", picks: { [a]: 0, [b]: null, [c]: null } });
    // Nobody is asked for anything, and no countdown shows.
    expect(viewFor(room, a)).toMatchObject({ waitingFor: [], deadline: null });
    const shownAt = room.busyUntil;
    drop(room, b, shownAt);
    const next = nextAction(room)!;
    expect(next.at).toBeGreaterThan(shownAt + 3000);
    tick(room, next.at, Math.random);
    expect(table()).toMatchObject({ phase: "pick", number: 2, done: [], mine: null, picks: null });
  });

  it("does not let CPUs cut the reveal short", () => {
    const { room, ids: [a], table, pick } = roomWith(1, 2);
    pick(a, 0, room.busyUntil);
    while (table().phase === "pick") tick(room, nextAction(room)!.at, Math.random);
    expect(nextAction(room)!.at).toBeGreaterThan(room.busyUntil + 3000);
  });

  it("plays on for a phone that is gone", () => {
    const { room, ids: [a, b, c], table, pick } = roomWith(3, 0, { time: 30 });
    drop(room, c, 0);
    for (let round = 1; round <= 8; round++) {
      pick(a, 0, room.busyUntil);
      pick(b, 1, room.busyUntil);
      while (table().phase === "pick") tick(room, nextAction(room)!.at, Math.random);
      tick(room, nextAction(room)!.at, Math.random);
    }
    expect(viewFor(room, a).phase).toBe("result");
    expect(table().review!.at(-1)!.picks[c]).not.toBeNull();
  });

  it("gives a CPU's seat to a late arrival, pick, points and all", () => {
    const { room, ids: [a], seat, table, pick } = roomWith(1, 2);
    pick(a, 0, room.busyUntil);
    while (table().phase === "pick") tick(room, nextAction(room)!.at, Math.random);
    tick(room, nextAction(room)!.at, Math.random);
    const cpus = room.play!.ids.slice(1);
    const scores = { ...table().scores };
    const late = seat("late");
    expect(cpus).toContain(late);
    expect(table(late)).toMatchObject({ phase: "pick", number: 2, mine: null, scores });
    expect(viewFor(room, late).waitingFor).toContain(late);
    expect(typeof pick(late, 1, room.busyUntil)).toBe("object");
    expect(table(late).mine).toBe(1);
    expect(table(a)).toMatchObject({ done: [late], mine: null, picks: null });
  });

  it("lets somebody without a seat watch, and nothing else", () => {
    const { room, ids: [a], seat, table, pick } = roomWith(3, 0);
    const watcher = seat("late");
    expect(viewFor(room, watcher).players.find((p) => p.id === watcher)?.waiting).toBe(true);
    expect(pick(watcher, 0, room.busyUntil)).toBe("notYourTurn");
    pick(a, 1, room.busyUntil);
    expect(table(watcher)).toMatchObject({ done: [a], mine: null, picks: null });
    expect(viewFor(room, watcher).deadline).toBeNull();
  });
});

describe("questions", () => {
  it("has plenty, each once, and all of them fit", () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(120);
    expect(new Set(QUESTIONS.map(([text]) => text)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map(([, left, right]) => [left, right].sort().join("/"))).size).toBeGreaterThan(QUESTIONS.length * 0.95);
    for (const [text, left, right] of QUESTIONS) {
      expect([...text].length, text).toBeLessThanOrEqual(TEXT_LENGTH);
      expect(left, text).not.toBe(right);
      for (const answer of [left, right]) {
        expect([...answer].length, text).toBeGreaterThan(0);
        expect([...answer].length, text).toBeLessThanOrEqual(ANSWER_LENGTH);
      }
    }
  });
});

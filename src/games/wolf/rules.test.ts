import { describe, expect, it } from "vitest";
import { type Company, defaultsOf } from "../../game/module.ts";
import { wolf, type WolfMove } from "./rules.ts";

const company: Company = { rng: Math.random, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };

function begin(players: number, options = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state } = wolf.start(ids, { ...defaultsOf(wolf.options), ...options }, company, null);
  const move = (id: string, m: WolfMove) => {
    const events = wolf.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events.map((e) => e.type);
  };
  const toVote = () => {
    for (const phase of ["word", "talk"] as const) for (const id of ids) move(id, { t: "done", phase });
  };
  const points = () => Object.fromEntries(wolf.result(state)!.map((s) => [s.id, s.points]));
  const people = ids.filter((id) => !state.wolves.includes(id));
  return { ids, people, state, move, toVote, points };
}

describe("word wolf", () => {
  it("tells nobody more than their own word", () => {
    const { ids, people, state, toVote } = begin(4);
    const [odd] = state.wolves;
    const views = ids.map((id) => wolf.view(state, id));
    expect(new Set(people.map((id) => wolf.view(state, id).word)).size).toBe(1);
    expect(wolf.view(state, odd).word).not.toBe(wolf.view(state, people[0]).word);
    for (const view of views) expect(Object.keys(view).sort()).toEqual(["accused", "done", "phase", "truth", "vote", "word"]);
    expect(views.every((v) => v.truth === null && v.accused === null)).toBe(true);
    expect(wolf.view(state, "stranger").word).toBeNull();
    toVote();
    expect(JSON.stringify(wolf.view(state, people[0]))).not.toContain(wolf.view(state, odd).word!);
  });

  it("gives the caught wolf one guess, by any spelling", () => {
    const { ids, state, move, toVote, points, people } = begin(3);
    const [odd] = state.wolves;
    state.words.people = ["寿司", "すし"];
    toVote();
    for (const id of ids) move(id, { t: "vote", who: id === odd ? people[0] : odd });
    expect(wolf.waiting(state)).toEqual([odd]);
    expect(wolf.view(state, people[0]).accused).toBe(odd);
    expect(wolf.move(state, people[0], { t: "guess", text: "すし" }, company)).toBe("tooLate");
    expect(move(odd, { t: "guess", text: " スシ " })).toEqual(["guess", "end"]);
    expect(points()).toEqual({ [odd]: 2, [people[0]]: 0, [people[1]]: 0 });
  });

  it("pays the people when the guess is wrong or never comes", () => {
    const { ids, state, move, toVote, points, people } = begin(3);
    const [odd] = state.wolves;
    toVote();
    for (const id of ids) move(id, { t: "vote", who: id === odd ? people[0] : odd });
    wolf.act(state, odd, company, true);
    expect(wolf.view(state, odd).truth).toMatchObject({ ending: "caught", guess: null });
    expect(points()).toEqual({ [odd]: 0, [people[0]]: 2, [people[1]]: 2 });
  });

  it("lets the wolf get away on a split vote, a wrong one, or none at all", () => {
    const split = begin(4);
    split.toVote();
    split.ids.forEach((id, i) => split.move(id, { t: "vote", who: split.ids[(i + 1) % 4] }));
    expect(split.points()[split.state.wolves[0]]).toBe(3);

    const wrong = begin(3);
    wrong.toVote();
    const [victim, other] = wrong.people;
    for (const id of wrong.ids) wrong.move(id, { t: "vote", who: id === victim ? other : victim });
    expect(wrong.state).toMatchObject({ accused: victim, ending: "escaped" });

    const silent = begin(3);
    silent.toVote();
    for (const id of silent.ids) wolf.act(silent.state, id, company, true);
    expect(silent.state).toMatchObject({ accused: null, ending: "escaped" });
  });

  it("refuses votes for yourself or a stranger, and a second one", () => {
    const { ids: [a, b], state, move, toVote } = begin(3);
    expect(wolf.move(state, a, { t: "vote", who: b }, company)).toBe("tooLate");
    toVote();
    for (const who of [a, "stranger", undefined]) expect(wolf.move(state, a, { t: "vote", who }, company)).toBe("badMove");
    move(a, { t: "vote", who: b });
    expect(wolf.move(state, a, { t: "vote", who: b }, company)).toBe("tooLate");
  });

  it("ends the talk for everybody at once when time is up", () => {
    const { ids, state, move } = begin(4);
    for (const id of ids) move(id, { t: "done", phase: "word" });
    expect(wolf.limit(state, ids[0])).toEqual({ ms: 180_000 });
    expect(wolf.act(state, ids[2], company, true)).toEqual([{ type: "vote" }]);
    // A tap meant for the talk must not count for the vote.
    expect(wolf.move(state, ids[0], { t: "done", phase: "talk" }, company)).toBe("tooLate");
    expect(wolf.waiting(state)).toEqual(ids);
  });

  it("deals two wolves the same odd word", () => {
    const { state, people, points, toVote, move, ids } = begin(6, { wolves: 2 });
    const [x, y] = state.wolves;
    expect(wolf.view(state, x).word).toBe(wolf.view(state, y).word);
    expect(people).toHaveLength(4);
    toVote();
    for (const id of ids) move(id, { t: "vote", who: id === people[0] ? people[1] : people[0] });
    expect(points()).toMatchObject({ [x]: 3, [y]: 3, [people[0]]: 0 });
  });
});

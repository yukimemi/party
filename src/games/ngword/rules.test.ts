import { describe, expect, it } from "vitest";
import { type Company, defaultsOf } from "../../game/module.ts";
import { createRoom, handle, join, tick, viewFor } from "../../../worker/room.ts";
import { ngword, type NgwordMove } from "./rules.ts";
import { WORDS } from "./words.ts";

const makeCompany = (overrides: Partial<Company> = {}): Company => ({
  rng: Math.random,
  now: 0,
  openedAt: 0,
  holds: 0,
  isCpu: () => false,
  isAway: () => false,
  ...overrides,
});

const company = makeCompany();

function begin(players: number, options: Record<string, number> = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state, events: startEvents } = ngword.start(ids, { ...defaultsOf(ngword.options), ...options }, company, null);
  const move = (id: string, m: NgwordMove, comp = company) => {
    const events = ngword.move(state, id, m, comp);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const toTalk = () => {
    for (const id of ids) move(id, { t: "done", phase: "word" });
  };
  const points = () => Object.fromEntries(ngword.result(state)!.map((s) => [s.id, s.points]));
  return { ids, state, startEvents, move, toTalk, points };
}

describe("ngword", () => {
  it("deals unique words to up to 10 players and hides each player's own word", () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(100);
    const { ids, state, startEvents } = begin(10);
    expect(startEvents).toEqual([{ type: "deal" }]);
    const dealt = ids.map((id) => state.words[id][0]);
    expect(new Set(dealt).size).toBe(10);

    for (const id of ids) {
      const view = ngword.view(state, id);
      expect(view.words[id]).toBeNull();
      // In quotes: 「月」 is part of somebody else's 「お正月」.
      expect(JSON.stringify(view)).not.toContain(JSON.stringify(state.words[id][0]));
      for (const other of ids) {
        if (other !== id) expect(view.words[other]).toBe(state.words[other][0]);
      }
      expect(view.truth).toBeNull();
    }
  });

  it("hides all words and marks from non-seated spectators until the round is over", () => {
    const { ids, state, toTalk } = begin(4);
    const strangerInWord = ngword.view(state, "stranger");
    expect(Object.values(strangerInWord.words).every((w) => w === null)).toBe(true);
    expect(strangerInWord.marks).toEqual({});
    for (const id of ids) expect(JSON.stringify(strangerInWord)).not.toContain(state.words[id][0]);

    toTalk();
    ngword.move(state, ids[1], { t: "mark", who: ids[0] }, company);
    const strangerInTalk = ngword.view(state, "stranger");
    expect(Object.values(strangerInTalk.words).every((w) => w === null)).toBe(true);
    expect(strangerInTalk.marks).toEqual({});
    for (const id of ids) expect(JSON.stringify(strangerInTalk)).not.toContain(state.words[id][0]);

    expect(ngword.move(state, "stranger", { t: "mark", who: ids[0] }, company)).toBe("notYourTurn");
  });

  it("accepts alternate spellings for guesses and reveals the word only after leaving alive", () => {
    const { ids: [a, b, c], state, move, toTalk } = begin(3);
    state.words[a] = ["寿司", "すし"];
    state.words[b] = ["りんご", "林檎"];
    state.words[c] = ["カレー", "カレーライス"];
    toTalk();
    const talkTurn = ngword.turn(state);

    // Guessing right with katakana/spacing succeeds and does not reset the talk turn.
    const events = move(a, { t: "guess", text: " スシ " });
    expect(events).toEqual([{ type: "guess", who: a, word: "寿司", order: 1 }]);
    expect(ngword.turn(state)).toBe(talkTurn);
    expect(ngword.waiting(state)).toEqual([b, c]);
    // Now `a` sees their own word, while `b` still does not see `b`'s word.
    expect(ngword.view(state, a).words[a]).toBe("寿司");
    expect(ngword.view(state, b).words[b]).toBeNull();
    expect(JSON.stringify(events)).not.toContain("りんご");

    // Wrong guess eliminates `b` immediately and reveals `b`'s word.
    const wrongEvents = move(b, { t: "guess", text: "みかん" });
    expect(wrongEvents).toEqual([{ type: "out", who: b, word: "りんご", reason: "wrong", guess: "みかん" }]);
    expect(ngword.turn(state)).toBe(talkTurn);
    expect(ngword.view(state, b).words[b]).toBe("りんご");
    expect(ngword.waiting(state)).toEqual([c]);
    expect(ngword.track(state)).toBe("pinch");

    // Already settled players cannot guess again.
    const snapshot = structuredClone(state);
    expect(ngword.move(state, a, { t: "guess", text: "すし" }, company)).toBe("tooLate");
    expect(ngword.move(state, b, { t: "guess", text: "りんご" }, company)).toBe("tooLate");
    expect(ngword.move(state, c, { t: "guess", text: "   " }, company)).toBe("badMove");
    expect(state).toEqual(snapshot);
  });

  it("requires 2 marks to eliminate an alive player, supports toggle, and hides pending marks from the target", () => {
    const { ids: [a, b, c, d], state, move, toTalk } = begin(4);
    state.words[a] = ["テレビ"];
    toTalk();
    const talkTurn = ngword.turn(state);

    // First mark does not eliminate and does not change turn.
    expect(move(b, { t: "mark", who: a })).toEqual([]);
    expect(ngword.turn(state)).toBe(talkTurn);
    // Others see the pending mark; `a` MUST NOT see it.
    expect(ngword.view(state, b).marks[a]).toEqual([b]);
    expect(ngword.view(state, c).marks[a]).toEqual([b]);
    expect(ngword.view(state, a).marks[a]).toBeUndefined();

    // Toggling off cancels the mark.
    expect(move(b, { t: "mark", who: a })).toEqual([]);
    expect(ngword.view(state, c).marks[a]).toBeUndefined();

    // Two distinct seated players agree -> eliminated.
    expect(move(b, { t: "mark", who: a })).toEqual([]);
    expect(move(c, { t: "mark", who: a })).toEqual([{ type: "out", who: a, word: "テレビ", reason: "ng" }]);
    expect(ngword.turn(state)).toBe(talkTurn);
    expect(state.status[a]).toBe("out");
    expect(ngword.view(state, a).words[a]).toBe("テレビ");
    expect(ngword.waiting(state)).toEqual([b, c, d]);

    // Already-out `a` can still participate in marking `d`.
    expect(move(a, { t: "mark", who: d })).toEqual([]);
    expect(move(b, { t: "mark", who: d })).toEqual([{ type: "out", who: d, word: state.words[d][0], reason: "ng" }]);
  });

  it("allows 1 mark to eliminate when only 1 other active seated player remains", () => {
    const { ids: [a, b, c], state, move, toTalk } = begin(3);
    state.words[a] = ["傘", "かさ"];
    toTalk();

    // `b` drops / leaves via `act`, leaving only `c` as another active seated player for `a`.
    const leftEvents = ngword.act(state, b, company, false);
    expect(leftEvents).toEqual([{ type: "out", who: b, word: state.words[b][0], reason: "left" }]);
    expect(ngword.waiting(state)).toEqual([a, c]);

    // While `b` is away, 1 mark from `c` immediately eliminates `a`.
    const bAway = makeCompany({ isAway: (id) => id === b });
    expect(move(c, { t: "mark", who: a }, bAway)).toEqual([{ type: "out", who: a, word: "傘", reason: "ng" }]);

    // Also works if the other seated player is away (`isAway`).
    const second = begin(3);
    second.toTalk();
    const awayComp = makeCompany({ isAway: (id) => id === second.ids[1] });
    expect(second.move(second.ids[2], { t: "mark", who: second.ids[0] }, awayComp)).toEqual([
      { type: "out", who: second.ids[0], word: second.state.words[second.ids[0]][0], reason: "ng" },
    ]);
  });

  it("counts a player who left and came back toward the 2-mark threshold again", () => {
    const { ids: [a, b, c], state, move, toTalk } = begin(3);
    toTalk();
    ngword.act(state, b, company, false);
    // `b` is back: out of the guessing, but present, so `a` needs two marks once more.
    expect(move(c, { t: "mark", who: a })).toEqual([]);
    expect(move(b, { t: "mark", who: a })).toEqual([{ type: "out", who: a, word: state.words[a][0], reason: "ng" }]);
  });

  it("does not count a mark from a player who is away, until they are back", () => {
    const { ids: [a, b, c, d], state, move, toTalk } = begin(4);
    toTalk();
    move(a, { t: "guess", text: state.words[a][0] });
    // `a` has solved and marks `d`, then drops off: `a` can no longer take it back.
    expect(move(a, { t: "mark", who: d })).toEqual([]);
    const aAway = makeCompany({ isAway: (id) => id === a });
    // `b` alone must not be enough while `a` is away.
    expect(move(b, { t: "mark", who: d }, aAway)).toEqual([]);
    expect(state.status[d]).toBe("alive");
    // A second present player makes it two.
    expect(move(c, { t: "mark", who: d }, aAway)).toEqual([{ type: "out", who: d, word: state.words[d][0], reason: "ng" }]);
  });

  it("lets an alive player quit, which scores 0 and can end an untimed round", () => {
    const { ids: [a, b, c], state, move, toTalk, points } = begin(3, { talk: 0 });
    const beforeTalk = structuredClone(state);
    expect(ngword.move(state, a, { t: "quit" }, company)).toBe("tooLate");
    expect(state).toEqual(beforeTalk);
    toTalk();
    const talkTurn = ngword.turn(state);

    expect(move(a, { t: "quit" })).toEqual([{ type: "out", who: a, word: state.words[a][0], reason: "quit" }]);
    expect(ngword.turn(state)).toBe(talkTurn);
    expect(ngword.view(state, a).words[a]).toBe(state.words[a][0]);
    const afterQuit = structuredClone(state);
    expect(ngword.move(state, a, { t: "quit" }, company)).toBe("tooLate");
    expect(state).toEqual(afterQuit);

    // A quitter stays at the table and can still call others out.
    expect(move(a, { t: "mark", who: b })).toEqual([]);

    move(b, { t: "guess", text: state.words[b][0] });
    expect(move(c, { t: "quit" }).map((e) => e.type)).toEqual(["out", "end"]);
    expect(ngword.view(state, a).truth?.outReason).toEqual({ [a]: "quit", [c]: "quit" });
    expect(points()).toEqual({ [b]: 4, [a]: 0, [c]: 0 });
  });

  it("refuses invalid moves and leaves state untouched", () => {
    const { ids: [a, b, c], state, move, toTalk } = begin(3);
    const beforeWord = structuredClone(state);
    expect(ngword.move(state, a, { t: "mark", who: b }, company)).toBe("tooLate");
    expect(ngword.move(state, a, { t: "guess", text: "りんご" }, company)).toBe("tooLate");
    expect(ngword.move(state, a, { t: "nope" }, company)).toBe("badMove");
    expect(state).toEqual(beforeWord);

    toTalk();
    const beforeTalk = structuredClone(state);
    expect(ngword.move(state, a, { t: "done", phase: "word" }, company)).toBe("tooLate");
    expect(ngword.move(state, a, { t: "mark", who: a }, company)).toBe("badMove");
    expect(ngword.move(state, a, { t: "mark", who: "stranger" }, company)).toBe("badMove");
    expect(ngword.move(state, a, { t: "mark", who: 123 }, company)).toBe("badMove");
    expect(state).toEqual(beforeTalk);

    // Eliminate `b` and verify further marks on `b` are refused without changing state.
    move(a, { t: "mark", who: b });
    move(c, { t: "mark", who: b });
    const afterOut = structuredClone(state);
    expect(ngword.move(state, a, { t: "mark", who: b }, company)).toBe("badMove");
    expect(state).toEqual(afterOut);
  });

  it("ends on timeout or when all players finish, and scores first solver / solvers / survivors / out", () => {
    const { ids: [a, b, c, d], state, move, toTalk, points } = begin(4, { talk: 5 });
    expect(ngword.limit(state, a)).toEqual({ ms: 40_000, graceMs: 1500 });
    toTalk();
    expect(ngword.limit(state, a)).toEqual({ ms: 300_000 });
    expect(ngword.result(state)).toBeNull();

    // `a` guesses 1st (4 pts), `b` guesses 2nd (3 pts), `c` gets NG out (0 pts), `d` survives until time up (1 pt).
    move(a, { t: "guess", text: state.words[a][0] });
    move(b, { t: "guess", text: state.words[b][0] });
    move(a, { t: "mark", who: c });
    move(b, { t: "mark", who: c });

    const endEvents = ngword.act(state, d, company, true);
    expect(endEvents).toEqual([{ type: "end", reason: "time" }]);
    expect(state.phase).toBe("over");
    expect(ngword.waiting(state)).toEqual([]);
    expect(points()).toEqual({ [a]: 4, [b]: 3, [d]: 1, [c]: 0 });
    expect(ngword.result(state)).toEqual([
      { id: a, points: 4, place: 1 },
      { id: b, points: 3, place: 2 },
      { id: d, points: 1, place: 3 },
      { id: c, points: 0, place: 4 },
    ]);
    // Once over, truth reveals all words.
    expect(ngword.view(state, "stranger").truth?.words[d]).toBe(state.words[d][0]);
  });

  it("finishes automatically when disconnected players are eliminated via act and supports no-limit option", () => {
    const { ids: [a, b, c], state } = begin(3, { talk: 0 });
    // Word phase advances even when players disconnect.
    expect(ngword.act(state, a, company, false)).toEqual([]);
    expect(ngword.act(state, b, company, false)).toEqual([]);
    expect(ngword.act(state, c, company, false)).toEqual([{ type: "talk" }]);
    expect(ngword.limit(state, a)).toBeNull();

    // Disconnecting all remaining players in talk ends the round with reason "all".
    expect(ngword.act(state, a, company, false).map((e) => e.type)).toEqual(["out"]);
    expect(ngword.act(state, b, company, false).map((e) => e.type)).toEqual(["out"]);
    expect(ngword.act(state, c, company, false).map((e) => e.type)).toEqual(["out", "end"]);
    expect(state.phase).toBe("over");
    expect(ngword.result(state)!.every((s) => s.points === 0 && s.place === 1)).toBe(true);
  });

  it("integrates with room sync: excludes CPUs, seats 3+, and keeps latecomers waiting with no words", () => {
    const room = createRoom("9999", 0);
    const p1 = join(room, "t1-000000", "アリス", "🦁");
    const p2 = join(room, "t2-000000", "ボブ", "🐯");
    if (typeof p1 === "string" || typeof p2 === "string") throw new Error("join failed");

    handle(room, p1.id, { t: "settings", game: "ngword" }, 0, Math.random);
    handle(room, p1.id, { t: "addBot" }, 0, Math.random);
    // Still only 2 humans -> tooFew because bots: false.
    expect(handle(room, p1.id, { t: "start" }, 0, Math.random)).toBe("tooFew");

    const p3 = join(room, "t3-000000", "キャロル", "🐼");
    if (typeof p3 === "string") throw new Error("join failed");
    const started = handle(room, p1.id, { t: "start" }, 0, Math.random);
    expect(typeof started).not.toBe("string");

    // Latecomer joins mid-game and waits until next round without seeing any secret word.
    const late = join(room, "t4-000000", "デイブ", "🦊");
    if (typeof late === "string") throw new Error("join failed");
    const lateView = viewFor(room, late.id);
    expect(lateView.players.find((p) => p.id === late.id)?.waiting).toBe(true);
    expect(lateView.table?.game).toBe("ngword");
    if (lateView.table?.game === "ngword") {
      expect(Object.values(lateView.table.words).every((w) => w === null)).toBe(true);
    }

    // Timeout in word phase advances via room tick.
    const wordDeadline = viewFor(room, p1.id).deadline!;
    const afterWord = tick(room, wordDeadline + 2000, Math.random);
    expect(afterWord?.events.map((e) => e.type)).toEqual(["talk"]);
  });
});

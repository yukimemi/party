import { describe, expect, it } from "vitest";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf, type Options } from "../../game/module.ts";
import type { ClientMessage } from "../../game/protocol.ts";
import { INK, inkOf, type Stroke } from "../../sketch/art.ts";
import { FINAL_GUESS_MS, relay, type RelayEvent, type RelayMove, REVEAL_MS, turnBudget } from "./rules.ts";

const company: Company = { rng: () => 0.5, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };
const LINE: Stroke[] = [[1, 0, 10, 10, 20, 20]];

function begin(players: number, overrides: Options = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const options = { ...defaultsOf(relay.options), ...overrides };
  const { state, events } = relay.start(ids, options, company, null);
  const move = (id: string, m: RelayMove): RelayEvent[] => {
    const out = relay.move(state, id, m, company);
    if (typeof out === "string") throw new Error(out);
    return out;
  };
  const view = (id: string) => relay.view(state, id);
  return { ids, state, events, move, view };
}

function makeStrokeOfInk(numbers: number): Stroke {
  // Always even and >= 4: [color, width, x0, y0, ...]
  const len = Math.max(4, numbers - (numbers % 2));
  return [1, 0, ...Array.from({ length: len - 2 }, (_, i) => (i * 3) % 600)];
}

describe("secrecy and events", () => {
  it("shows the prompt only to seated drawers until reveal, never to the guesser or spectators", () => {
    const { state, events, move, view } = begin(4, { rounds: 3, laps: 1 });
    const guesserView = view(view("p0").guesser);
    const drawerId = guesserView.drawer!;
    const drawerView = view(drawerId);
    const otherDrawerView = view(guesserView.drawers.find((id) => id !== drawerId)!);
    const spectatorView = view("latecomer");

    expect(drawerView.word).toBeTruthy();
    expect(otherDrawerView.word).toBe(drawerView.word);
    expect(guesserView.word).toBeNull();
    expect(spectatorView.word).toBeNull();
    expect(drawerView.gallery).toBeNull();

    // Start event never leaks the prompt.
    expect(JSON.stringify(events)).not.toContain(drawerView.word!);

    // Stroke and miss events carry no prompt or stroke coordinates.
    const strokeEvents = move(drawerId, { t: "art", picture: 0, step: 0, art: LINE });
    expect(strokeEvents).toEqual([{ type: "stroke", by: drawerId, from: 0, count: 1 }]);
    expect(JSON.stringify(strokeEvents)).not.toContain(drawerView.word!);

    const missEvents = move(guesserView.guesser, { t: "guess", picture: 0, step: 1, text: "ぜんぜんちがうもの" });
    expect(missEvents).toEqual([{ type: "miss", by: guesserView.guesser, text: "ぜんぜんちがうもの" }]);
    expect(JSON.stringify(missEvents)).not.toContain(drawerView.word!);

    // Even in the final phase, the guesser and spectators still do not see the prompt.
    while (view(drawerId).phase === "draw") {
      const v = view(drawerId);
      move(v.drawer!, { t: "art", picture: v.picture, step: v.step, art: LINE });
    }
    expect(view(guesserView.guesser).phase).toBe("final");
    expect(view(guesserView.guesser).word).toBeNull();
    expect(view("latecomer").word).toBeNull();
    expect(view(drawerId).word).toBe(drawerView.word);

    // Reveal event finally reveals the prompt to everyone.
    const revealEvents = move(guesserView.guesser, { t: "guess", picture: 0, step: view(drawerId).step, text: "はずれ" });
    expect(revealEvents).toEqual([
      { type: "reveal", word: drawerView.word!, hit: false, guess: "はずれ", points: 0 },
    ]);
    expect(view(guesserView.guesser).word).toBe(drawerView.word);
    expect(view("latecomer").word).toBe(drawerView.word);
    expect(relay.result(state)).toBeNull();
  });
});

describe("validation and ink budgets", () => {
  it("refuses over-budget strokes, malformed strokes, and out-of-turn moves without mutating state", () => {
    const { state, view } = begin(4, { rounds: 3, laps: 1 });
    const v0 = view("p0");
    const drawer = v0.drawer!;
    const guesser = v0.guesser;
    const otherDrawer = v0.drawers.find((id) => id !== drawer)!;
    const budget = v0.budget;
    expect(budget).toBe(turnBudget(0, v0.steps));

    const overBudget = [makeStrokeOfInk(budget + 2)];
    const badMoves: [string, unknown, string][] = [
      [drawer, { t: "art", picture: 0, step: 0, art: overBudget }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 0, art: "not-art" }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 0, art: [[1, 0, 10]] }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 0, art: [[1, 0, 10, 601]] }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 0, art: [[99, 0, 10, 10]] }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 0, art: [[1, 9, 10, 10]] }, "badMove"],
      [drawer, { t: "art", picture: 0, step: 1, art: LINE }, "tooLate"],
      [drawer, { t: "art", picture: 1, step: 0, art: LINE }, "tooLate"],
      [otherDrawer, { t: "art", picture: 0, step: 0, art: LINE }, "notYourTurn"],
      [guesser, { t: "art", picture: 0, step: 0, art: LINE }, "notYourTurn"],
      [drawer, { t: "guess", picture: 0, step: 0, text: "パンダ" }, "notYourTurn"],
      [guesser, { t: "guess", picture: 0, step: 0, text: "   " }, "badMove"],
      // Nothing is drawn yet: a guess on the blank sheet would only fish for the top score.
      [guesser, { t: "guess", picture: 0, step: 0, text: view(drawer).word! }, "badMove"],
      [guesser, { t: "guess", picture: 0, step: 1, text: "パンダ" }, "tooLate"],
      [guesser, { t: "next", picture: 0 }, "tooLate"],
      [drawer, null, "badMove"],
      [drawer, { t: "nope" }, "badMove"],
    ];

    const snapshot = structuredClone(state);
    for (const [id, m, expected] of badMoves) {
      expect(relay.move(state, id, m, company)).toBe(expected);
      expect(state).toEqual(snapshot);
    }

    // Accepting up to the exact turn budget succeeds and keeps total ink within INK across all steps.
    const exactStroke = [makeStrokeOfInk(budget)];
    expect(inkOf(exactStroke)).toBeLessThanOrEqual(budget);
    expect(relay.move(state, drawer, { t: "art", picture: 0, step: 0, art: exactStroke }, company)).toEqual([
      { type: "stroke", by: drawer, from: 0, count: 1 },
    ]);
    expect(inkOf(view(drawer).strokes)).toBeLessThanOrEqual(INK);
  });

  it("never exceeds INK even when every drawer spends their full turn budget", () => {
    const { state, move, view } = begin(10, { rounds: 1, laps: 2 });
    let turns = 0;
    while (view("p0").phase === "draw") {
      const v = view("p0");
      const stroke = makeStrokeOfInk(v.budget);
      expect(inkOf([stroke])).toBeLessThanOrEqual(v.budget);
      move(v.drawer!, { t: "art", picture: v.picture, step: v.step, art: [stroke] });
      turns++;
    }
    expect(turns).toBe(18);
    expect(inkOf(view("p0").strokes)).toBeLessThanOrEqual(INK);
    expect(relay.waiting(state)).toEqual([view("p0").guesser]);
  });
});

describe("guessing, turn counter, and scoring", () => {
  it("allows only one guess per draw step and keeps turn unchanged on a miss", () => {
    const { state, move, view } = begin(3, { rounds: 3, laps: 0 });
    const v0 = view("p0");
    const guesser = v0.guesser;
    const drawer0 = v0.drawer!;
    move(drawer0, { t: "art", picture: 0, step: 0, art: LINE });
    const turnBefore = relay.turn(state);

    // First wrong guess on step 1 is accepted as an interjection: turn stays the same.
    expect(move(guesser, { t: "guess", picture: 0, step: 1, text: "はずれ1" })).toEqual([
      { type: "miss", by: guesser, text: "はずれ1" },
    ]);
    expect(relay.turn(state)).toBe(turnBefore);
    expect(view(guesser).guessed).toBe(true);

    // Second guess on the same step is refused without mutating state.
    const snapshot = structuredClone(state);
    expect(relay.move(state, guesser, { t: "guess", picture: 0, step: 1, text: "はずれ2" }, company)).toBe(
      "alreadyGuessed",
    );
    expect(state).toEqual(snapshot);

    // Submitting a stroke advances step & turn and unlocks a fresh guess on step 2.
    move(view(guesser).drawer!, { t: "art", picture: 0, step: 1, art: LINE });
    expect(relay.turn(state)).toBe(turnBefore + 1);
    expect(view(guesser).guessed).toBe(false);
    expect(move(guesser, { t: "guess", picture: 0, step: 2, text: "はずれ2" })).toEqual([
      { type: "miss", by: guesser, text: "はずれ2" },
    ]);
    expect(relay.turn(state)).toBe(turnBefore + 1);
  });

  it("accepts any listed spelling of the prompt, kanji or kana", () => {
    const { state, move, view } = begin(3, { rounds: 1, laps: 0 });
    const v0 = view("p0");
    // Pin a prompt with several spellings; the first is what gets revealed.
    state.words[0] = ["てるてるぼうず", "てるてる坊主"];
    move(v0.drawer!, { t: "art", picture: 0, step: 0, art: LINE });
    expect(move(v0.guesser, { t: "guess", picture: 0, step: 1, text: "てるてる坊主" })).toEqual([
      { type: "reveal", word: "てるてるぼうず", hit: true, guess: "てるてる坊主", points: 4 },
    ]);
  });

  it("keeps the battle music through the last chance and lets a finished picture time out quietly", () => {
    const { state, move, view } = begin(2, { rounds: 2, laps: 0 });
    const guesser = view("p0").guesser;
    expect(relay.track(state)).toBe("battle");
    for (let step = 0; step < 4; step++) move(view("p0").drawer!, { t: "art", picture: 0, step, art: LINE });
    expect(view("p0").phase).toBe("final");
    expect(relay.track(state)).toBe("battle");
    move(guesser, { t: "guess", picture: 0, step: 4, text: "はずれ" });
    expect(relay.track(state)).toBe("lobby");
    // A guesser who stays connected but never taps "next" must not hold up the room.
    expect(relay.waiting(state)).toEqual([guesser]);
    expect(relay.limit(state, guesser)).toEqual({ ms: REVEAL_MS, silent: true });
    expect(relay.lingerMs!(state)).toBeGreaterThan(0);
  });

  it("ends the picture on a correct guess, awards earlier guesses more, and ranks everyone 1st together", () => {
    const { ids, state, move, view } = begin(3, { rounds: 3, laps: 0 });
    // 3 players -> 2 drawers, auto laps = 2 -> 4 steps per picture.
    expect(view("p0").steps).toBe(4);

    // Picture 0: correct guess on step 1 (after 1 draw turn) -> (4 - 1) + 1 = 4 points.
    const p0v0 = view("p0");
    const p0Word = view(p0v0.drawer!).word!;
    move(p0v0.drawer!, { t: "art", picture: 0, step: 0, art: LINE });
    const turnBeforeHit = relay.turn(state);
    // Test kana normalization: convert katakana to hiragana for the guess.
    const hiragana = p0Word.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
    const hit0 = move(p0v0.guesser, { t: "guess", picture: 0, step: 1, text: ` ${hiragana}! ` });
    expect(hit0).toEqual([{ type: "reveal", word: p0Word, hit: true, guess: `${hiragana}!`, points: 4 }]);
    expect(relay.turn(state)).toBe(turnBeforeHit + 1);
    expect(view(p0v0.guesser).phase).toBe("reveal");
    expect(view(p0v0.guesser).earned).toBe(4);

    // Non-guesser cannot advance from reveal; guesser can.
    expect(relay.move(state, p0v0.drawer!, { t: "next", picture: 0 }, company)).toBe("notYourTurn");
    move(p0v0.guesser, { t: "next", picture: 0 });
    // Double-tap next is refused.
    expect(relay.move(state, p0v0.guesser, { t: "next", picture: 0 }, company)).toBe("tooLate");

    // Picture 1: draw all 4 steps, then correct on final guess -> 1 point.
    const p1v0 = view("p0");
    expect(p1v0.guesser).not.toBe(p0v0.guesser);
    const p1Word = view(p1v0.drawer!).word!;
    for (let s = 0; s < 4; s++) {
      const cur = view("p0");
      move(cur.drawer!, { t: "art", picture: 1, step: s, art: LINE });
    }
    expect(view("p0").phase).toBe("final");
    expect(relay.waiting(state)).toEqual([p1v0.guesser]);
    expect(relay.limit(state, p1v0.guesser)).toEqual({ ms: FINAL_GUESS_MS, graceMs: 2500 });
    const hit1 = move(p1v0.guesser, { t: "guess", picture: 1, step: 4, text: p1Word });
    expect(hit1).toEqual([{ type: "reveal", word: p1Word, hit: true, guess: p1Word, points: 1 }]);
    move(p1v0.guesser, { t: "next", picture: 1 });

    // Picture 2: draw all 4 steps, then miss on final guess -> 0 points.
    const p2v0 = view("p0");
    for (let s = 0; s < 4; s++) {
      const cur = view("p0");
      move(cur.drawer!, { t: "art", picture: 2, step: s, art: LINE });
    }
    const miss2 = move(p2v0.guesser, { t: "guess", picture: 2, step: 4, text: "わかりません" });
    expect(miss2[0]).toMatchObject({ type: "reveal", hit: false, points: 0 });
    expect(move(p2v0.guesser, { t: "next", picture: 2 })).toEqual([{ type: "end" }]);

    // Final standings: everyone gets 4 + 1 + 0 = 5 points and shares 1st place.
    const standings = relay.result(state)!;
    expect(standings).toHaveLength(ids.length);
    expect(standings.map((s) => [s.points, s.place])).toEqual(ids.map(() => [5, 1]));
    expect(view("p0").gallery).toHaveLength(3);
  });
});

describe("timeouts, disconnections, and 2-player mode", () => {
  it("passes on act for a disconnected drawer and surrenders on final timeout", () => {
    const { state, view } = begin(3, { rounds: 1, laps: 1 });
    // 2 drawers, 1 lap -> 2 draw turns then final.
    const v0 = view("p0");
    const firstDrawer = v0.drawer!;
    const secondDrawer = v0.drawers[1];
    const guesser = v0.guesser;
    const word = view(firstDrawer).word!;

    expect(relay.act(state, firstDrawer, company, false)).toEqual([
      { type: "stroke", by: firstDrawer, from: 0, count: 0 },
    ]);
    expect(view("p0").strokes).toEqual([]);
    expect(view("p0").step).toBe(1);

    expect(relay.act(state, secondDrawer, company, true)).toEqual([
      { type: "stroke", by: secondDrawer, from: 0, count: 0 },
      { type: "final", guesser },
    ]);
    expect(view("p0").phase).toBe("final");
    expect(relay.waiting(state)).toEqual([guesser]);

    // Final timeout surrenders with "？？？" and 0 points.
    expect(relay.act(state, guesser, company, true)).toEqual([
      { type: "reveal", word, hit: false, guess: "？？？", points: 0 },
    ]);
    expect(view(guesser).phase).toBe("reveal");
    expect(view(guesser).guesses.at(-1)).toEqual({ step: 2, text: "？？？", hit: false });

    // Advancing from reveal via act finishes the round cleanly.
    expect(relay.act(state, guesser, company, false)).toEqual([{ type: "end" }]);
    expect(relay.result(state)).toHaveLength(3);
  });

  it("plays cleanly with 2 players, rotating guesser and auto-expanding laps", () => {
    const { state, move, view } = begin(2, { rounds: 0, laps: 0 });
    // rounds: 0 ("全員") with 2 players -> 2 pictures, 1 drawer, auto laps = 4 -> 4 steps per picture.
    const v0 = view("p0");
    expect(v0.total).toBe(2);
    expect(v0.drawers).toHaveLength(1);
    expect(v0.steps).toBe(4);
    const firstGuesser = v0.guesser;
    const firstDrawer = v0.drawers[0];

    // The single drawer draws all 4 turns.
    for (let step = 0; step < 4; step++) {
      expect(view("p0").drawer).toBe(firstDrawer);
      move(firstDrawer, { t: "art", picture: 0, step, art: LINE });
    }
    expect(view("p0").strokes).toHaveLength(4);
    expect(view("p0").phase).toBe("final");
    const word0 = view(firstDrawer).word!;
    move(firstGuesser, { t: "guess", picture: 0, step: 4, text: word0 });
    move(firstGuesser, { t: "next", picture: 0 });

    // Second picture swaps guesser and drawer.
    const v1 = view("p0");
    expect(v1.picture).toBe(1);
    expect(v1.guesser).toBe(firstDrawer);
    expect(v1.drawers).toEqual([firstGuesser]);
    const word1 = view(firstGuesser).word!;
    move(firstGuesser, { t: "art", picture: 1, step: 0, art: LINE });
    move(v1.guesser, { t: "guess", picture: 1, step: 1, text: word1 });
    move(v1.guesser, { t: "next", picture: 1 });

    // 1 point (final) + 4 points (step 1 of 4) = 5 points for both players, tied 1st.
    expect(relay.result(state)!.map((s) => [s.points, s.place])).toEqual([
      [5, 1],
      [5, 1],
    ]);
  });

  it("finishes a full round driven only by act when everyone drops", () => {
    const { ids, state } = begin(4, { rounds: 3, laps: 0 });
    for (let i = 0; i < 200 && !relay.result(state); i++) {
      const [who] = relay.waiting(state);
      relay.act(state, who, company, true);
    }
    expect(relay.result(state)).toHaveLength(ids.length);
  });
});

describe("room integration", () => {
  const rng = () => 0.5;
  function seat(room: RoomState, name: string): string {
    const p = join(room, `token-${name}-0000`, name, "🦁");
    if (typeof p === "string") throw new Error(p);
    return p.id;
  }
  function must(room: RoomState, id: string, message: ClientMessage, now = 0) {
    const out = handle(room, id, message, now, rng);
    if (typeof out === "string") throw new Error(out);
    return out;
  }

  it("does not reset the drawer clock on a wrong guess, hides prompt from latecomers, and passes on disconnect", () => {
    const room = createRoom("9999", 0);
    const a = seat(room, "a");
    seat(room, "b");
    seat(room, "c");
    must(room, a, { t: "settings", game: "relay", options: { rounds: 3, draw: 20, laps: 2 } }, 0);
    must(room, a, { t: "start" }, 0);

    const vStart = viewFor(room, a);
    const table = vStart.table!;
    if (table.game !== "relay") throw new Error("expected relay");
    const guesser = table.guesser;

    // The first drawer hands in a line, so the guesser has something to go on.
    must(room, table.drawer!, { t: "move", move: { t: "art", picture: 0, step: 0, art: LINE } }, room.busyUntil + 1000);
    const turnBusy = room.busyUntil;
    const next = viewFor(room, a).table!;
    if (next.game !== "relay") throw new Error("expected relay");
    const drawer = next.drawer!;

    // The second drawer's deadline is a fresh 20 seconds once the new strokes have replayed.
    const initialDeadline = viewFor(room, drawer).deadline!;
    expect(initialDeadline).toBe(turnBusy + 20_000);

    // Latecomer joins mid-game: marked waiting and cannot see the secret prompt.
    const late = seat(room, "late");
    const lateView = viewFor(room, late);
    expect(lateView.players.find((p) => p.id === late)?.waiting).toBe(true);
    expect(lateView.table?.game === "relay" ? lateView.table.word : "leak").toBeNull();

    // Guesser misses halfway through the drawer's turn: deadline extends only by the miss show, not a full reset.
    const guessAt = turnBusy + 10_000;
    must(room, guesser, { t: "move", move: { t: "guess", picture: 0, step: 1, text: "ちがうよ" } }, guessAt);
    const afterMissDeadline = viewFor(room, drawer).deadline!;
    expect(afterMissDeadline).toBeGreaterThanOrEqual(initialDeadline);
    expect(afterMissDeadline).toBeLessThan(guessAt + 20_000);

    // Drawer drops and times out -> tick auto-passes the drawer's turn.
    drop(room, drawer, guessAt + 100);
    const due = nextAction(room)!;
    expect(due.id).toBe(drawer);
    expect(tick(room, due.at, rng)).not.toBeNull();
    const afterPass = viewFor(room, guesser).table;
    expect(afterPass?.game === "relay" && afterPass.step).toBe(2);
  });
});

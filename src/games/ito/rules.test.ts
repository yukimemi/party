import { describe, expect, it } from "vitest";
import { createRoom, handle, join, nextAction, type RoomState, tick, viewFor } from "../../../worker/room.ts";
import { type Company, defaultsOf } from "../../game/module.ts";
import type { TableOf } from "../../game/protocol.ts";
import { sameWord } from "../../game/text.ts";
import { hintFor, placeIndex } from "./bot.ts";
import { reduceIto } from "./reduce.ts";
import { HINT_LENGTH, ito, type ItoEvent, type ItoMove, type ItoState, TIMEOUT_HINT } from "./rules.ts";
import { THEMES } from "./themes.ts";

const company: Company = { rng: Math.random, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };

function begin(players: number, options = {}) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state, events } = ito.start(ids, { ...defaultsOf(ito.options), ...options }, company, null);
  const move = (id: string, m: ItoMove) => {
    const res = ito.move(state, id, m, company);
    if (typeof res === "string") throw new Error(res);
    return res;
  };
  return { ids, state, events, move };
}

describe("ito", () => {
  it("keeps every theme clean and within the hint length", () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(20);
    for (const theme of THEMES) {
      expect(theme.scale).toHaveLength(10);
      expect(new Set(theme.scale).size).toBe(10);
      for (const word of theme.scale) {
        expect([...word].length).toBeLessThanOrEqual(HINT_LENGTH);
        expect(word).not.toMatch(/[0-9０-９]/);
      }
    }
  });

  it("never exposes other players' numbers in view before over", () => {
    const { ids, state, move } = begin(4);
    state.numbers = { p0: 13, p1: 47, p2: 79, p3: 94 };

    for (const id of ids) {
      const view = ito.view(state, id);
      expect(view.number).toBe(state.numbers[id]);
      expect(view.cards).toBeNull();
      expect(view.score).toBeNull();
      const json = JSON.stringify(view);
      for (const other of ids) {
        if (other !== id) expect(json).not.toContain(String(state.numbers[other]));
      }
    }
    expect(ito.view(state, "stranger").number).toBeNull();
    expect(JSON.stringify(ito.view(state, "stranger"))).not.toContain("47");

    // Still secret during line phase.
    for (const [i, id] of ids.entries()) move(id, { t: "hint", text: ["アリ", "ネコ", "ウマ", "ゾウ"][i] });
    expect(state.phase).toBe("line");
    for (const id of ids) {
      const view = ito.view(state, id);
      expect(view.cards).toBeNull();
      const json = JSON.stringify(view);
      for (const other of ids) {
        if (other !== id) expect(json).not.toContain(String(state.numbers[other]));
      }
    }
  });

  it("refuses invalid moves without mutating state", () => {
    const { ids: [a, b], state, move } = begin(2);

    const expectRefused = (id: string, m: unknown, reason: string) => {
      const before = structuredClone(state);
      expect(ito.move(state, id, m, company)).toBe(reason);
      expect(state).toEqual(before);
    };

    expectRefused("stranger", { t: "hint", text: "アリ" }, "badMove");
    expectRefused(a, { t: "hint", text: "" }, "badMove");
    expectRefused(a, { t: "hint", text: "   " }, "badMove");
    expectRefused(a, { t: "hint", text: "50" }, "digits");
    expectRefused(a, { t: "hint", text: "５０" }, "digits");
    expectRefused(a, { t: "hint", text: " 100! " }, "digits");
    expectRefused(a, { t: "hint", text: "42くらい" }, "digits");
    expectRefused(a, { t: "hint", text: "テストで５０点" }, "digits");
    expectRefused(a, { t: "place", index: 0 }, "tooLate");
    expectRefused(a, { t: "ready" }, "tooLate");
    expectRefused(a, { t: "unknown" }, "badMove");

    move(a, { t: "hint", text: "アリ" });
    expectRefused(a, { t: "hint", text: "ゾウ" }, "tooLate");
    move(b, { t: "hint", text: "ゾウ" });
    expect(state.phase).toBe("line");

    expectRefused(a, { t: "hint", text: "ネコ" }, "tooLate");
    expectRefused(a, { t: "ready" }, "unplaced");
    expectRefused(a, { t: "place", index: -1 }, "badMove");
    expectRefused(a, { t: "place", index: 1 }, "badMove");
    expectRefused(a, { t: "place", index: 0.5 }, "badMove");
    expectRefused(a, { t: "place", index: Number.NaN }, "badMove");
    expectRefused(a, { t: "place", index: "0" }, "badMove");
    expectRefused(a, { t: "place", index: 0, who: b }, "badMove");

    move(a, { t: "place", index: 0 });
    // Already in line of length 1: valid index is only 0, not 1.
    expectRefused(a, { t: "place", index: 1 }, "badMove");
    move(a, { t: "ready" });
    expectRefused(a, { t: "ready" }, "tooLate");
  });

  it("works for both 2 and 10 players with distinct numbers in 1..100", () => {
    for (const count of [2, 10]) {
      const { ids, state, move } = begin(count);
      const nums = Object.values(state.numbers);
      expect(nums).toHaveLength(count);
      expect(new Set(nums).size).toBe(count);
      for (const n of nums) {
        expect(Number.isInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(100);
      }

      expect(ito.turn(state)).toBe(0);
      for (const [i, id] of ids.entries()) move(id, { t: "hint", text: `ヒント${String.fromCharCode(65 + i)}` });
      expect(state.phase).toBe("line");
      expect(ito.turn(state)).toBe(1);

      const sorted = [...ids].sort((x, y) => state.numbers[x] - state.numbers[y]);
      for (const [i, id] of sorted.entries()) move(id, { t: "place", index: i });
      expect(ito.turn(state)).toBe(1);

      let finalEvents: ReturnType<typeof move> = [];
      for (const id of ids) finalEvents = move(id, { t: "ready" });
      expect(state.phase).toBe("over");
      expect(ito.turn(state)).toBe(2);
      expect(finalEvents[0]).toEqual({ type: "reveal", line: sorted });
      expect(finalEvents.at(-1)).toEqual({ type: "end", score: count, total: count });
      const standings = ito.result(state)!;
      expect(standings).toHaveLength(count);
      expect(standings.every((s) => s.place === 1 && s.points === count)).toBe(true);
    }
  });

  it("scores ascending order card-by-card with the first card always ok", () => {
    const { ids, state, move } = begin(4);
    state.numbers = { p0: 10, p1: 80, p2: 40, p3: 90 };
    for (const id of ids) move(id, { t: "hint", text: "ことば" });
    for (const [i, id] of ids.entries()) move(id, { t: "place", index: i });

    let events: ReturnType<typeof move> = [];
    for (const id of ids) events = move(id, { t: "ready" });

    expect(events).toEqual([
      { type: "reveal", line: ["p0", "p1", "p2", "p3"] },
      { type: "flip", who: "p0", number: 10, ok: true },
      { type: "flip", who: "p1", number: 80, ok: true },
      { type: "flip", who: "p2", number: 40, ok: false },
      { type: "flip", who: "p3", number: 90, ok: true },
      { type: "end", score: 3, total: 4 },
    ]);
    expect(ito.result(state)!.every((s) => s.place === 1 && s.points === 3)).toBe(true);
    expect(ito.view(state, "p0").score).toEqual({ ok: 3, total: 4 });
    expect(ito.view(state, "p0").cards).toHaveLength(4);
  });

  it("clears ready only when the line order actually changes, and keeps turn constant", () => {
    const { ids: [a, b], state, move } = begin(2);
    move(a, { t: "hint", text: "アリ" });
    move(b, { t: "hint", text: "ゾウ" });
    const lineTurn = ito.turn(state);

    move(a, { t: "place", index: 0 });
    move(b, { t: "place", index: 1 });
    move(a, { t: "ready" });
    expect(state.ready).toEqual([a]);

    // Placing at the exact same index leaves ready intact.
    move(a, { t: "place", index: 0 });
    expect(state.ready).toEqual([a]);
    expect(ito.turn(state)).toBe(lineTurn);

    // Actually moving clears ready, without changing turn.
    move(a, { t: "place", index: 1 });
    expect(state.line).toEqual([b, a]);
    expect(state.ready).toEqual([]);
    expect(ito.turn(state)).toBe(lineTurn);
  });

  it("handles hint and line timeouts cleanly", () => {
    const { ids: [a, b], state, move } = begin(2);
    move(a, { t: "hint", text: "アリ" });
    const lineEvents = ito.act(state, b, company, true);
    expect(state.hints[b]).toBe(TIMEOUT_HINT);
    expect(lineEvents).toEqual([{ type: "line" }]);

    // Only `a` placed before line timeout; `b` is auto-placed and revealed.
    move(a, { t: "place", index: 0 });
    const revealEvents = ito.act(state, b, company, true);
    expect(state.phase).toBe("over");
    expect(state.line).toHaveLength(2);
    expect(revealEvents[0].type).toBe("reveal");
    expect(revealEvents.at(-1)?.type).toBe("end");
  });

  it("reduces reveal events card-by-card ahead of the final state", () => {
    const { ids: [a, b], state, move } = begin(2);
    state.numbers = { p0: 20, p1: 70 };
    move(a, { t: "hint", text: "アリ" });
    move(b, { t: "hint", text: "ゾウ" });
    move(a, { t: "place", index: 0 });
    const before = ito.view(state, a);
    expect(before.cards).toBeNull();

    const events = ito.act(state, b, company, true);
    let table = before;
    table = reduceIto(table, events[0]);
    expect(table.cards).toEqual([]);
    expect(table.line).toHaveLength(2);

    table = reduceIto(table, events[1]);
    expect(table.cards).toHaveLength(1);

    table = reduceIto(table, events[2]);
    expect(table.cards).toHaveLength(2);

    table = reduceIto(table, events[3]);
    expect(table.score).toEqual({ ok: state.score!.ok, total: 2 });
  });

  it("nudges CPU hints away from already-used words and places by own number only", () => {
    const theme = THEMES[0];
    expect(hintFor(5, theme, [])).toBe(theme.scale[0]);
    expect(hintFor(5, theme, [theme.scale[0]])).toBe(theme.scale[1]);
    expect(hintFor(99, theme, [theme.scale[9]])).toBe(theme.scale[8]);
    const fallback = hintFor(55, theme, theme.scale);
    expect(fallback).toBe(`${theme.scale[5]}くらい`);
    expect(theme.scale.some((word) => sameWord(word, fallback))).toBe(false);

    expect(placeIndex(50, 0)).toBe(0);
    expect(placeIndex(10, 4)).toBe(0);
    expect(placeIndex(95, 4)).toBe(4);
  });

  it("progresses smoothly with CPUs in a room and re-readies after human reorders without advancing turn", () => {
    const room = createRoom("1234", 0);
    const human = join(room, "token-human-00000000", "アリス", "🦁");
    if (typeof human === "string") throw new Error(human);

    handle(room, human.id, { t: "settings", game: "ito" }, 0, Math.random);
    handle(room, human.id, { t: "addBot" }, 0, Math.random);
    handle(room, human.id, { t: "addBot" }, 0, Math.random);
    const started = handle(room, human.id, { t: "start" }, 1000, Math.random);
    if (typeof started === "string") throw new Error(started);

    // Let CPUs submit their hints.
    for (let steps = 0; steps < 10; steps++) {
      const action = nextAction(room);
      if (!action || action.why !== "auto") break;
      tick(room, action.at, Math.random);
    }
    const hintTable = viewFor(room, human.id).table as TableOf<"ito">;
    expect(Object.keys(hintTable.hints)).toHaveLength(2);

    // Human submits hint -> transitions to line phase.
    const toLine = handle(room, human.id, { t: "move", move: { t: "hint", text: "ネコ" } }, room.busyUntil, Math.random);
    if (typeof toLine === "string") throw new Error(toLine);
    const lineTurn = viewFor(room, human.id).turn;
    const deadlineBefore = viewFor(room, human.id).deadline;

    // CPUs place their cards and ready up without hanging.
    let cpuSteps = 0;
    for (; cpuSteps < 20; cpuSteps++) {
      const action = nextAction(room);
      if (!action || action.why !== "auto") break;
      tick(room, action.at, Math.random);
    }
    expect(cpuSteps).toBeLessThan(20);
    expect(viewFor(room, human.id).waitingFor).toEqual([human.id]);

    // Human places and repeatedly reorders; CPUs re-ready every time, turn & deadline stay fixed.
    const now = room.busyUntil + 3000;
    handle(room, human.id, { t: "move", move: { t: "place", index: 0 } }, now, Math.random);
    for (let reorder = 1; reorder <= 3; reorder++) {
      let ticks = 0;
      for (; ticks < 10; ticks++) {
        const action = nextAction(room);
        if (!action || action.why !== "auto") break;
        tick(room, Math.max(now, action.at), Math.random);
      }
      expect(ticks).toBeLessThan(10);
      expect(viewFor(room, human.id).waitingFor).toEqual([human.id]);
      expect(viewFor(room, human.id).turn).toBe(lineTurn);
      expect(viewFor(room, human.id).deadline).toBe(deadlineBefore);
      handle(room, human.id, { t: "move", move: { t: "place", index: reorder % 3 } }, now + reorder * 100, Math.random);
    }

    // Let CPUs re-ready one last time, then human confirms ready -> result.
    for (let i = 0; i < 10; i++) {
      const action = nextAction(room);
      if (!action || action.why !== "auto") break;
      tick(room, Math.max(now + 500, action.at), Math.random);
    }
    handle(room, human.id, { t: "move", move: { t: "ready" } }, now + 600, Math.random);
    expect(viewFor(room, human.id).phase).toBe("result");
  });

  it("lets ten bots settle the line in a linear number of actions", () => {
    const { ids, state } = begin(10);
    for (const id of ids) ito.act(state, id, company, false);
    expect(state.phase).toBe("line");
    let actions = 0;
    while (state.phase === "line") {
      // The room acts for the first player waiting() lists when everyone is due at once.
      ito.act(state, ito.waiting(state)[0], company, false);
      actions++;
    }
    // Each places once (clearing ready), then the placed ones confirm once more.
    expect(actions).toBe(2 * ids.length - 1);
  });

  it("supports mid-game takeover of a CPU seat without revealing other numbers", () => {
    const room = createRoom("5678", 0);
    const host = join(room, "token-host-000000000", "ホスト", "🦁");
    if (typeof host === "string") throw new Error(host);
    handle(room, host.id, { t: "settings", game: "ito" }, 0, Math.random);
    handle(room, host.id, { t: "addBot" }, 0, Math.random);
    handle(room, host.id, { t: "start" }, 1000, Math.random);

    const state = room.play!.state as { numbers: Record<string, number> };
    const botId = room.play!.ids.find((id) => id !== host.id)!;
    state.numbers = { [host.id]: 83, [botId]: 29 };

    const latecomer = join(room, "token-late-000000000", "途中参加", "🐧");
    if (typeof latecomer === "string") throw new Error(latecomer);
    expect(latecomer.id).toBe(botId);

    const hostView = viewFor(room, host.id).table as TableOf<"ito">;
    const lateView = viewFor(room, latecomer.id).table as TableOf<"ito">;
    expect(hostView.number).toBe(83);
    expect(lateView.number).toBe(29);
    expect(lateView.cards).toBeNull();
    expect(JSON.stringify(lateView)).not.toContain("83");
  });
});

function seatIn(room: RoomState, name: string): string {
  const player = join(room, `token-of-${name}-000000`, name, "🦁");
  if (typeof player === "string") throw new Error(player);
  return player.id;
}

describe("ito in the room", () => {
  it.each([[2, 0], [1, 1], [1, 9]])("reaches the end with %i people and %i CPUs left alone", (people, bots) => {
    const room = createRoom("1234", 0);
    const ids = Array.from({ length: people }, (_, i) => seatIn(room, `p${i}`));
    for (let i = 0; i < bots; i++) handle(room, ids[0], { t: "addBot" }, 0, Math.random);
    handle(room, ids[0], { t: "settings", game: "ito" }, 0, Math.random);
    const started = handle(room, ids[0], { t: "start" }, 0, Math.random);
    if (typeof started === "string") throw new Error(started);

    let reduced: TableOf<"ito"> | null = null;
    let steps = 0;
    for (let action = nextAction(room); action; action = nextAction(room)) {
      expect(++steps).toBeLessThan(100);
      const before = viewFor(room, ids[0]).table as TableOf<"ito">;
      const { events } = tick(room, action.at, Math.random)!;
      if (events.some((event) => (event as ItoEvent).type === "reveal"))
        reduced = events.reduce((table, event) => reduceIto(table, event as ItoEvent), before);
    }

    expect(viewFor(room, ids[0]).phase).toBe("result");
    const state = room.play!.state as ItoState;
    expect(state.line).toHaveLength(people + bots);
    const final = viewFor(room, ids[0]).table as TableOf<"ito">;
    expect(reduced).not.toBeNull();
    expect(reduced!.cards).toEqual(final.cards);
    expect(reduced!.score).toEqual(final.score);
  });
});

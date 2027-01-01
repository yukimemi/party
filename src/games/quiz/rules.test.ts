import { describe, expect, it } from "vitest";
import type { ClientMessage, TableOf } from "../../game/protocol.ts";
import { createRoom, drop, handle, join, nextAction, type RoomState, tick, type Update, viewFor } from "../../../worker/room.ts";
import { GENRES } from "./questions.ts";
import { ANSWER_MS, CALL_MS, LETTER_MS, type QuizMove } from "./rules.ts";

const rng = Math.random;
const ROWS = GENRES.flatMap(({ easy, normal }) => [...easy, ...normal]);
const BY_TEXT = new Map(ROWS.map((row) => [row[0], row]));

/** A room with the quiz on, played by hand against the real clock. */
function begin(players: number, options = {}) {
  const room = createRoom("1234", 0);
  const seat = (name: string) => {
    const player = join(room, `token-of-${name}-000000`, name, "🦁");
    if (typeof player === "string") throw new Error(player);
    return player.id;
  };
  const ids = Array.from({ length: players }, (_, i) => seat(`n${i}`));
  const say = (id: string, message: ClientMessage, now: number) => handle(room, id, message, now, rng);
  say(ids[0], { t: "settings", game: "quiz", options }, 0);
  say(ids[0], { t: "start" }, 0);
  const move = (id: string, m: unknown, now: number) => say(id, { t: "move", move: m as QuizMove }, now);
  const buzz = (id: string, at: number, arrives = at) => move(id, { t: "buzz", at }, arrives);
  const table = (id = ids[0]) => viewFor(room, id).table as TableOf<"quiz">;
  /** Runs the clock to the next thing that happens by itself. */
  const pass = () => {
    const { at } = nextAction(room)!;
    return tick(room, at, rng)!.events.map((e) => e.type);
  };
  /** When the letters start, or the choices open. */
  const opens = () => viewFor(room, ids[0]).turnAt! + table().leadMs;
  const answer = (id: string, right: boolean, now = opens()) => {
    const choices = table(id).choices!;
    const key = BY_TEXT.get(table().text)![1];
    return move(id, { t: "answer", pick: choices.findIndex((c) => (c === key) === right) }, now);
  };
  return { room, ids, seat, say, move, buzz, table, pass, opens, answer };
}

const types = (update: Update | string) =>
  typeof update === "string" ? update : update.events.map((e) => e.type);

describe("quiz", () => {
  it("gives the floor to whoever pressed first, not to whoever got through first", () => {
    const { ids: [a, b, c], buzz, pass, opens, table } = begin(3);
    pass();
    const at = opens();
    expect(types(buzz(a, at + 900, at + 920))).toEqual([]);
    expect(table(b)).toMatchObject({ phase: "ask", buzzer: null, stop: 900 });
    expect(types(buzz(b, at + 860, at + 1100))).toEqual([]);
    expect(pass()).toEqual(["buzz"]);
    expect(table()).toMatchObject({ phase: "answer", buzzer: b, stop: 860, out: [] });
    expect(buzz(c, at + 850, at + 1460)).toBe("tooLate");
  });

  it("waits past the old settlement window for an earlier press within the latency allowance", () => {
    const { room, ids: [a, b], buzz, pass, opens, table } = begin(3);
    pass();
    const at = opens();
    expect(types(buzz(b, at + 1000, at + 1020))).toEqual([]);
    expect(tick(room, at + 1270, rng)).toBeNull();
    expect(types(buzz(a, at + 900, at + 1300))).toEqual([]);
    expect(nextAction(room)!.at).toBe(at + 1500);
    expect(tick(room, at + 1499, rng)).toBeNull();
    expect(pass()).toEqual(["buzz"]);
    expect(table()).toMatchObject({ phase: "answer", buzzer: a, stop: 900 });
  });

  it("does not believe a press from the future, from long ago, or from before the letters", () => {
    const { room, ids: [a, b, c], buzz, move, pass, opens, table } = begin(4);
    pass();
    const at = opens();
    const before = structuredClone(room);
    expect(buzz(a, at - 1, at - 1)).toBe("tooLate");
    expect(buzz(a, at - 1, at + 50)).toBe("tooLate");
    expect(buzz(a, at + 5, at - 100)).toBe("tooLate");
    for (const junk of [undefined, null, "9", NaN, Infinity]) expect(move(a, { t: "buzz", at: junk }, at + 50)).toBe("badMove");
    expect(move(a, { t: "answer", pick: 0 }, at + 50)).toBe("tooLate");
    expect(room).toEqual(before);
    buzz(a, at + 99_999, at + 3000);
    expect(table().stop).toBe(3000);
    buzz(b, at, at + 3100);
    expect(table().stop).toBe(2500);
    buzz(c, at + 2900, at + 3120);
    pass();
    expect(table().buzzer).toBe(b);
  });

  it("locks a wrong answer out and lets the others read on from the same letter", () => {
    const { ids: [a, b], buzz, pass, opens, table, answer } = begin(3);
    pass();
    const at = opens();
    buzz(a, at + 1000);
    pass();
    expect(types(answer(a, false))).toEqual(["wrong"]);
    expect(table()).toMatchObject({ phase: "ask", from: 1000, stop: null, out: [a] });
    const again = opens();
    expect(buzz(a, again + 100)).toBe("tooLate");
    // A press left over from before the wrong answer.
    expect(buzz(b, at + 1100, again + 50)).toBe("tooLate");
    buzz(b, again + 500);
    expect(pass()).toEqual(["buzz"]);
    expect(table()).toMatchObject({ buzzer: b, stop: 1500 });
    expect(types(answer(b, true))).toEqual(["right"]);
    expect(table().scores).toMatchObject({ [a]: 0, [b]: 10 });
    expect(table()).toMatchObject({ phase: "show", settled: { winner: b, heard: 10 } });
  });

  it("counts silence as a wrong answer, and ends the question with nobody left", () => {
    const { ids: [a, b], room, buzz, pass, opens, table } = begin(2);
    pass();
    buzz(a, opens() + 300);
    pass();
    const opened = opens();
    expect(viewFor(room, a).deadline).toBe(opened + ANSWER_MS);
    expect(nextAction(room)!.at).toBeGreaterThan(opened + ANSWER_MS);
    expect(pass()).toEqual(["wrong"]);
    // The last one in the running has nobody to wait for.
    expect(types(buzz(b, opens() + 300))).toEqual(["buzz"]);
    expect(pass()).toEqual(["wrong", "missed"]);
    expect(table()).toMatchObject({ phase: "show", settled: { winner: null, picks: { [a]: null, [b]: null } } });
    expect(pass()).toEqual(["question"]);
    expect(table()).toMatchObject({ number: 2, out: [], from: 0 });
  });

  it("gives a last call once the whole question is out, and all of it again after a wrong answer", () => {
    const { room, ids: [a, b], buzz, pass, opens, table, answer } = begin(3);
    pass();
    const whole = [...table().text].length * LETTER_MS;
    const at = opens();
    expect(nextAction(room)!.at).toBeGreaterThanOrEqual(at + whole + CALL_MS);
    expect(buzz(b, at + whole + CALL_MS + 1, at + whole + CALL_MS + 20)).toBe("tooLate");
    buzz(a, at + whole + CALL_MS - 100);
    pass();
    answer(a, false);
    expect(table().from).toBe(whole);
    expect(nextAction(room)!.at).toBeGreaterThanOrEqual(opens() + CALL_MS);
    expect(pass()).toEqual(["missed"]);
  });

  it("shows nobody the answer, and only the one answering the choices, before it is over", () => {
    const { room, ids: [a, b], seat, buzz, pass, opens, table, answer } = begin(3);
    const watcher = seat("late");
    const secret = (id: string) => {
      const [, ...rest] = BY_TEXT.get(table().text)!;
      const seen = JSON.stringify({ ...table(id), text: "", genre: "" });
      return rest.some((word) => seen.includes(JSON.stringify(word)));
    };
    const events = JSON.stringify(tick(room, nextAction(room)!.at, rng)!.events);
    const [, ...rest] = BY_TEXT.get(table().text)!;
    expect(rest.some((word) => events.includes(word))).toBe(false);
    for (const id of [a, b, watcher]) expect(secret(id)).toBe(false);
    expect(buzz(watcher, opens() + 500)).toBe("notYourTurn");
    buzz(a, opens() + 500);
    expect(secret(a)).toBe(false);
    pass();
    expect([a, b, watcher].map(secret)).toEqual([true, false, false]);
    expect(table(a).choices).toHaveLength(4);
    expect(table(a).settled).toBeNull();
    answer(a, false);
    for (const id of [a, b, watcher]) expect(secret(id)).toBe(false);
    pass();
    for (const id of [a, b, watcher]) expect(table(id).settled!.choices).toHaveLength(4);
  });

  it("refuses an answer from anybody else, or off the list", () => {
    const { room, ids: [a, b], buzz, move, pass, opens } = begin(3);
    pass();
    buzz(a, opens() + 500);
    pass();
    const now = opens() + 100;
    const before = structuredClone(room);
    expect(move(b, { t: "answer", pick: 0 }, now)).toBe("tooLate");
    for (const pick of [-1, 4, 0.5, "0", "length", null]) expect(move(a, { t: "answer", pick }, now)).toBe("badMove");
    for (const junk of [null, 7, "buzz", {}, []]) expect(move(a, junk, now)).toBe("badMove");
    expect(room).toEqual(before);
  });

  it("picks the letters up where a pause left them", () => {
    const { ids: [a, b], say, buzz, pass, opens, table } = begin(3);
    pass();
    const at = opens();
    say(b, { t: "pause" }, at + 600);
    say(b, { t: "resume" }, at + 60_600);
    expect(opens()).toBe(at + 60_000);
    buzz(a, at + 60_900);
    expect(table().stop).toBe(900);
    pass();
    expect(table().buzzer).toBe(a);
  });

  it("does not hold a question up for a phone that is gone, nor hurry it", () => {
    const { room, ids: [a, b, c], buzz, pass, opens, table, answer } = begin(3);
    pass();
    const at = opens();
    drop(room, c, at);
    expect(nextAction(room)!.at).toBeGreaterThan(at + CALL_MS);
    buzz(a, at + 300);
    pass();
    answer(a, false);
    buzz(b, opens() + 300);
    pass();
    expect(types(answer(b, false))).toEqual(["wrong", "missed"]);
    expect(table().phase).toBe("show");
  });

  it("never repeats a question before the chosen pool is used up", () => {
    const texts = (options: object) => {
      const game = begin(2, options);
      const out: string[] = [];
      while (viewFor(game.room, game.ids[0]).phase === "play") {
        if (game.pass()[0] === "question") out.push(game.table().text);
      }
      return out;
    };
    expect(new Set(texts({ count: 20 })).size).toBe(20);
    const pool = GENRES[2].easy.map(([text]) => text);
    const asked = texts({ count: 20, genre: 3, level: 1 });
    expect(asked).toHaveLength(20);
    expect(new Set(asked.slice(0, pool.length))).toEqual(new Set(pool));
  });

  it("plays to the end for any number of players, whatever they do", () => {
    for (let players = 2; players <= 10; players++) {
      const { room, ids, say, seat, buzz, answer, table } = begin(players, { count: 5 });
      let now = 0;
      let last = 0;
      for (let steps = 0; viewFor(room, ids[0]).phase === "play"; steps++) {
        expect(steps).toBeLessThan(2000);
        const action = nextAction(room)!;
        now = Math.max(now, Math.min(action.at, now + 1 + rng() * 900));
        const id = ids[Math.floor(rng() * players)];
        const player = room.players.find((p) => p.id === id)!;
        const roll = rng();
        if (roll < 0.05) {
          say(id, { t: "pause" }, now);
          now += rng() * 90_000;
          say(id, { t: "resume" }, now);
        } else if (roll < 0.1 && id !== ids[0]) drop(room, id, now);
        else if (roll < 0.15 && player.token) seat(player.name);
        else if (roll < 0.155 && id !== ids[0]) say(id, { t: "leave" }, now);
        else if (action.at <= now) {
          for (const event of tick(room, now, rng)!.events) {
            expect(event.at).toBeGreaterThan(last);
            last = event.at;
          }
        } else if (table().phase === "answer") answer(table().buzzer!, rng() < 0.5, now);
        else if (roll > 0.8) buzz(id, now - rng() * 400, now);
      }
      const { review, scores } = table();
      expect(review).toHaveLength(5);
      const won = review!.filter((q) => q.winner !== null).length;
      expect(Object.values(scores).reduce((a, b) => a + b, 0)).toBe(won * 10);
      for (const p of viewFor(room, ids[0]).players) expect(p.earned).toBe(scores[p.id]);
      expect(JSON.parse(JSON.stringify(room)) as RoomState).toEqual(room);
    }
  });
});

describe("questions", () => {
  it("has enough of every kind, each once, with four different choices", () => {
    expect(ROWS.length).toBeGreaterThanOrEqual(200);
    expect(BY_TEXT.size).toBe(ROWS.length);
    for (const { easy, normal } of GENRES) expect(Math.min(easy.length, normal.length)).toBeGreaterThanOrEqual(10);
    for (const row of ROWS) {
      expect(new Set(row.slice(1, 5)).size, row[0]).toBe(4);
      expect(row.every(Boolean), row[0]).toBe(true);
    }
  });

  it("does not give its answer away in the text", () => {
    for (const [text, right] of ROWS) if (right.length > 1) expect(text).not.toContain(right);
  });
});

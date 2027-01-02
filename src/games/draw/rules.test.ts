import { describe, expect, it } from "vitest";
import type { Company } from "../../game/module.ts";
import { sameWord } from "../../game/text.ts";
import { INK } from "../../sketch/art.ts";
import { bookAt, draw, type DrawEvent, type DrawMove } from "./rules.ts";

const company: Company = { rng: Math.random, now: 0, openedAt: 0, holds: 0, isCpu: () => false, isAway: () => false };
const LINE = [[1, 0, 10, 10, 20, 20]];

function begin(players: number, pages = 0) {
  const ids = Array.from({ length: players }, (_, i) => `p${i}`);
  const { state } = draw.start(ids, { draw: 60, pages }, company, null);
  const move = (id: string, m: DrawMove): DrawEvent[] => {
    const events = draw.move(state, id, m, company);
    if (typeof events === "string") throw new Error(events);
    return events;
  };
  const task = (id: string) => draw.view(state, id).task;
  /** Everybody does their job; `guess` turns a drawing's prompt into the answer. */
  const make = (guess: (prompt: string) => string = () => "ちがうもの") => {
    const prompts = new Map<string, string>();
    for (let step = 0; draw.view(state, ids[0]).phase === "make"; step++)
      for (const id of ids) {
        const job = task(id)!;
        if (job.kind === "word") move(id, { t: "text", step, text: `お題${id}` });
        else if (job.kind === "art") {
          // The drawing carries its prompt in its ink, for the next player.
          const ink = [1, 0, prompts.size, step];
          prompts.set(String(ink), job.prompt);
          move(id, { t: "art", step, art: [ink] });
        } else move(id, { t: "text", step, text: guess(prompts.get(String(job.art[0]))!) });
      }
  };
  const turn = () => {
    const { book, pages, owner } = draw.view(state, ids[0]).show!;
    return move(owner, { t: "next", book, open: pages.length });
  };
  return { ids, state, move, task, make, turn };
}

describe("passing the books", () => {
  it("ends every book on a guess, and puts each player in it once", () => {
    for (let players = 2; players <= 10; players++) {
      const steps = players % 2 ? players : players + 1;
      for (let step = 0; step < steps; step++) {
        const books = Array.from({ length: players }, (_, seat) => bookAt(players, seat, step));
        expect(new Set(books).size).toBe(players);
      }
      const own = Array.from({ length: steps }, (_, step) => bookAt(players, 0, step));
      expect(new Set(own).size).toBe(players);
      expect(steps % 2).toBe(1);
    }
  });

  it("shows only the page before, never where it came from", () => {
    const { ids, move, task } = begin(3);
    for (const id of ids) move(id, { t: "text", step: 0, text: `お題${id}` });
    const prompts = ids.map((id) => {
      const job = task(id);
      return job?.kind === "art" ? job.prompt : null;
    });
    expect([...prompts].sort()).toEqual(ids.map((id) => `お題${id}`));
    ids.forEach((id, i) => expect(prompts[i]).not.toBe(`お題${id}`));
  });

  it("stops early when the books are set to be short", () => {
    const { state, make } = begin(6, 3);
    make();
    expect(draw.view(state, "p0")).toMatchObject({ steps: 3, show: { length: 3, books: 6 } });
    expect(draw.view(begin(2, 5).state, "p0").steps).toBe(3);
  });
});

describe("handing in", () => {
  it("refuses the wrong kind, an empty answer, a second page and a late one", () => {
    const { ids: [a, b], state, move } = begin(2);
    const tryMove = (m: unknown, id = a) => draw.move(state, id, m, company);
    expect(tryMove({ t: "art", step: 0, art: LINE })).toBe("badMove");
    expect(tryMove({ t: "text", step: 0, text: "  " })).toBe("badMove");
    expect(tryMove(null)).toBe("badMove");
    move(a, { t: "text", step: 0, text: "犬" });
    expect(tryMove({ t: "text", step: 0, text: "猫" })).toBe("tooLate");
    expect(tryMove({ t: "reroll" })).toBe("tooLate");
    move(b, { t: "text", step: 0, text: "猫" });
    expect(tryMove({ t: "text", step: 0, text: "鳥" })).toBe("tooLate");
    expect(state.books.map((book) => book.pages.length)).toEqual([1, 1]);
  });

  it("keeps anything that is not a drawing out", () => {
    const { ids: [a, b], state, move } = begin(2);
    move(a, { t: "text", step: 0, text: "犬" });
    move(b, { t: "text", step: 0, text: "猫" });
    const bad = [
      "x", [[1, 0, 5]], [[1, 0, 5, 601]], [[99, 0, 5, 5]], [[1, 9, 5, 5]], [[1, 0, 5.5, 5]], [[1, 0, "5", 5]],
      [Array.from({ length: INK + 2 }, () => 1)],
    ];
    for (const art of bad) expect(draw.move(state, a, { t: "art", step: 1, art }, company)).toBe("badMove");
    expect(draw.move(state, a, { t: "art", step: 1, art: [] }, company)).toEqual([]);
  });

  it("keeps the game going for somebody who is gone", () => {
    const { ids, state } = begin(4);
    for (let i = 0; i < 500 && !draw.result(state); i++) draw.act(state, draw.waiting(state)[0], company, true);
    expect(draw.result(state)).toHaveLength(ids.length);
  });
});

describe("the reveal", () => {
  it("is turned page by page by the book's owner, once per tap", () => {
    const { ids, state, make, move } = begin(3);
    make();
    const { owner, book } = draw.view(state, ids[0]).show!;
    const other = ids.find((id) => id !== owner)!;
    expect(draw.waiting(state)).toEqual([owner]);
    expect(draw.move(state, other, { t: "next", book, open: 1 }, company)).toBe("notYourTurn");
    expect(move(owner, { t: "next", book, open: 1 })).toEqual([{ type: "flip", art: true }]);
    expect(draw.move(state, owner, { t: "next", book, open: 1 }, company)).toBe("tooLate");
  });

  it("celebrates a word that came through, and pays everyone in the book", () => {
    const { ids, state, make, turn } = begin(3);
    make((prompt) => prompt);
    const events: DrawEvent[] = [];
    while (!draw.result(state)) events.push(...turn());
    expect(events.filter((e) => e.type === "verdict" && e.same)).toHaveLength(3);
    expect(events.at(-1)).toEqual({ type: "end" });
    expect(draw.result(state)!.map((s) => [s.points, s.place])).toEqual(ids.map(() => [6, 1]));
  });

  it("counts a heart once, takes it back, and refuses your own page", () => {
    const { ids, state, make, move, turn } = begin(3);
    make();
    const [page] = draw.view(state, ids[0]).show!.pages;
    const fan = ids.find((id) => id !== page.by)!;
    expect(draw.move(state, page.by, { t: "heart", book: 0, page: 0 }, company)).toBe("badMove");
    expect(draw.move(state, fan, { t: "heart", book: 0, page: 1 }, company)).toBe("badMove");
    expect(draw.move(state, fan, { t: "heart", book: 1, page: 0 }, company)).toBe("tooLate");
    for (const hearts of [[fan], [], [fan]]) {
      move(fan, { t: "heart", book: 0, page: 0 });
      expect(draw.view(state, fan).show!.pages[0].hearts).toEqual(hearts);
    }
    while (!draw.result(state)) turn();
    expect(draw.result(state)![0]).toEqual({ id: page.by, points: 1, place: 1 });
  });
});

it("forgives spelling, not meaning", () => {
  expect(sameWord("ライオン", "らいおん!")).toBe(true);
  expect(sameWord("ＵＦＯ", "ufo")).toBe(true);
  expect(sameWord("犬", "猫")).toBe(false);
});

import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { isArt, type Stroke } from "./art.ts";
import { WORDS } from "./words.ts";

export const TEXT_LENGTH = 20;
const SUGGESTIONS = 3;
/** What the CPU writes for somebody who ran out of time. */
const NO_IDEA = "？？？";

/** One page of a book. `hearts` are the players who liked it. */
export type Page = { by: string; hearts: string[] } & ({ kind: "text"; text: string } | { kind: "art"; art: Stroke[] });

interface Book {
  owner: string;
  pages: Page[];
}

interface DrawState {
  /** In passing order. */
  ids: string[];
  drawSeconds: number;
  writeSeconds: number;
  /** Pages every book ends up with; always odd, so the last one is a guess. */
  steps: number;
  phase: "make" | "show" | "over";
  step: number;
  /** Everyone's book, in the order of `ids`. */
  books: Book[];
  suggestions: Record<string, string[]>;
  /** The book on show, and how many of its pages are open. */
  book: number;
  open: number;
  turn: number;
}

export type Task =
  | { kind: "word"; suggestions: string[] }
  | { kind: "art"; prompt: string }
  | { kind: "text"; art: Stroke[] };

export interface DrawView {
  phase: "make" | "show" | "over";
  step: number;
  steps: number;
  /** Your job right now; null when you are done, or only watching. */
  task: Task | null;
  /** The open pages of the book on show. */
  show: Show | null;
}

export interface Show {
  owner: string;
  /** Which book it is, out of how many. */
  book: number;
  books: number;
  pages: Page[];
  /** Pages the whole book has. */
  length: number;
}

export type DrawEvent =
  | { type: "step"; step: number; kind: Task["kind"] }
  | { type: "reveal" }
  | { type: "open"; owner: string }
  | { type: "flip"; art: boolean }
  | { type: "verdict"; from: string; to: string; same: boolean }
  | { type: "end" };

export type DrawMove =
  | { t: "text"; step: number; text: string }
  | { t: "art"; step: number; art: Stroke[] }
  | { t: "reroll" }
  /** Names the page on show, so that a double tap turns only one. */
  | { t: "next"; book: number; open: number }
  | { t: "heart"; book: number; page: number };

const kindAt = (step: number): Task["kind"] => (step === 0 ? "word" : step % 2 ? "art" : "text");

/**
 * Whose book somebody works on. With an even number of players everyone draws
 * their own word first; otherwise the last page would be a drawing.
 */
export function bookAt(players: number, seat: number, step: number): number {
  const passed = players % 2 ? step : Math.max(0, step - 1);
  return (((seat - passed) % players) + players) % players;
}

const bookOf = ({ ids, books, step }: DrawState, id: string): Book | undefined =>
  books[bookAt(ids.length, ids.indexOf(id), step)];

/** Whether `id` still owes this step's page. */
const owes = (state: DrawState, id: string) =>
  state.phase === "make" && state.ids.includes(id) && bookOf(state, id)!.pages.length === state.step;

const showOf = ({ books, book, open }: DrawState): Show => ({
  owner: books[book].owner,
  book,
  books: books.length,
  pages: books[book].pages.slice(0, open),
  length: books[book].pages.length,
});

/** Close enough to call it the same word: width, case, kana and spacing aside. */
export const sameWord = (a: string, b: string) => plain(a) === plain(b);
const plain = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s、。!?・「」〜~]/g, "");

const hasText = (page: Page): page is Extract<Page, { kind: "text" }> => page.kind === "text";

/** Whether a book ended on the word it started with. */
function verdictOf({ pages }: Book): Extract<DrawEvent, { type: "verdict" }> | null {
  const first = pages[0];
  const last = pages.at(-1)!;
  if (!hasText(first) || !hasText(last)) return null;
  return { type: "verdict", from: first.text, to: last.text, same: sameWord(first.text, last.text) };
}

const pickWords = (rng: () => number) => shuffled(WORDS, rng).slice(0, SUGGESTIONS);

function submit(state: DrawState, id: string, page: Page): DrawEvent[] {
  bookOf(state, id)!.pages.push(page);
  if (state.ids.some((other) => owes(state, other))) return [];
  state.step++;
  state.turn++;
  if (state.step < state.steps) return [{ type: "step", step: state.step, kind: kindAt(state.step) }];
  state.phase = "show";
  state.open = 1;
  return [{ type: "reveal" }, { type: "open", owner: state.books[0].owner }];
}

function turnPage(state: DrawState): DrawEvent[] {
  const book = state.books[state.book];
  state.turn++;
  if (state.open < book.pages.length) {
    state.open++;
    const verdict = state.open === book.pages.length ? verdictOf(book) : null;
    return [{ type: "flip", art: !hasText(book.pages[state.open - 1]) }, ...(verdict ? [verdict] : [])];
  }
  if (state.book + 1 < state.books.length) {
    state.book++;
    state.open = 1;
    return [{ type: "open", owner: state.books[state.book].owner }];
  }
  state.phase = "over";
  return [{ type: "end" }];
}

function heart(state: DrawState, id: string, index: number): DrawEvent[] | Refusal {
  const page = state.books[state.book].pages.slice(0, state.open).at(index);
  if (state.phase !== "show" || !page || index < 0 || page.by === id || !state.ids.includes(id)) return "badMove";
  page.hearts = page.hearts.includes(id) ? page.hearts.filter((h) => h !== id) : [...page.hearts, id];
  return [];
}

export const draw: GameRules<DrawState, DrawView, DrawEvent> = {
  name: "お絵かき伝言",
  summary: "お題を絵にして、次の人が当てて、また絵にして…。最後は何になっている?",
  icon: "🎨",
  bots: false,
  options: [
    { key: "draw", name: "描く時間", initial: 60, choices: [[40, "40秒"], [60, "60秒"], [90, "90秒"], [0, "なし"]] },
    {
      key: "pages",
      name: "まわす長さ",
      hint: "「全員」だと、どの本も全員の手を渡る",
      initial: 0,
      choices: [[3, "3枚"], [5, "5枚"], [0, "全員"]],
    },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, { rng }) {
    const order = shuffled(ids, rng);
    const full = order.length % 2 ? order.length : order.length + 1;
    const state: DrawState = {
      ids: order,
      drawSeconds: options.draw,
      writeSeconds: options.draw && 45,
      steps: options.pages ? Math.min(options.pages, full) : full,
      phase: "make",
      step: 0,
      books: order.map((owner) => ({ owner, pages: [] })),
      suggestions: Object.fromEntries(order.map((id) => [id, pickWords(rng)])),
      book: 0,
      open: 0,
      turn: 0,
    };
    return { state, events: [{ type: "step", step: 0, kind: "word" }] };
  },

  move(state, id, move, { rng }) {
    const { t, step, text, art, book, open, page } = (move ?? {}) as Partial<Record<string, unknown>>;
    switch (t) {
      case "text":
      case "art": {
        // The phone hands in whatever it has when time is up; by then the
        // table may have moved on.
        if (!owes(state, id) || step !== state.step) return "tooLate";
        if ((t === "art") !== (kindAt(state.step) === "art")) return "badMove";
        if (t === "art") return isArt(art) ? submit(state, id, { by: id, hearts: [], kind: "art", art }) : "badMove";
        const clean = typeof text === "string" ? [...text.trim()].slice(0, TEXT_LENGTH).join("") : "";
        return clean ? submit(state, id, { by: id, hearts: [], kind: "text", text: clean }) : "badMove";
      }
      case "reroll":
        if (!owes(state, id) || state.step !== 0) return "tooLate";
        state.suggestions[id] = pickWords(rng);
        return [];
      case "next":
        if (state.phase !== "show" || book !== state.book || open !== state.open) return "tooLate";
        return state.books[state.book].owner === id ? turnPage(state) : "notYourTurn";
      case "heart":
        // Meant for a page that has just been put away.
        if (book !== state.book) return "tooLate";
        return Number.isInteger(page) ? heart(state, id, page as number) : "badMove";
      default:
        return "badMove";
    }
  },

  act(state, id) {
    if (state.phase === "show") return turnPage(state);
    const base = { by: id, hearts: [] };
    const kind = kindAt(state.step);
    if (kind === "art") return submit(state, id, { ...base, kind, art: [] });
    return submit(state, id, { ...base, kind: "text", text: kind === "word" ? state.suggestions[id][0] : NO_IDEA });
  },

  waiting(state) {
    if (state.phase === "make") return state.ids.filter((id) => owes(state, id));
    return state.phase === "show" ? [state.books[state.book].owner] : [];
  },

  turn: ({ turn }) => turn,

  limit({ phase, step, drawSeconds, writeSeconds }) {
    const seconds = phase === "make" ? (kindAt(step) === "art" ? drawSeconds : writeSeconds) : 0;
    return seconds ? { ms: seconds * 1000, graceMs: 2500 } : null;
  },

  track: ({ phase }) => (phase === "make" ? "battle" : "lobby"),

  eventMs(event) {
    switch (event.type) {
      case "step":
        return 1400;
      case "reveal":
        return 1900;
      case "open":
        return 1600;
      case "flip":
        return event.art ? REPLAY_MS + 300 : 1300;
      case "verdict":
        return 2200;
      case "end":
        return 1000;
    }
  },

  // The verdict comes after the page it is about.
  showAt: (_, events) => (events[0]?.type === "flip" ? "first" : "last"),

  result({ phase, ids, books }) {
    if (phase !== "over") return null;
    const points = new Map(ids.map((id) => [id, 0]));
    const add = (id: string, n: number) => points.set(id, points.get(id)! + n);
    for (const book of books) {
      const bonus = verdictOf(book)?.same ? MATCH_POINTS : 0;
      for (const { by, hearts } of book.pages) add(by, hearts.length + bonus);
    }
    return rank([...points].map(([id, points]) => ({ id, points })));
  },

  view(state, id) {
    const { phase, step, steps } = state;
    let task: Task | null = null;
    if (owes(state, id)) {
      const last = bookOf(state, id)!.pages.at(-1);
      if (!last) task = { kind: "word", suggestions: state.suggestions[id] };
      else task = hasText(last) ? { kind: "art", prompt: last.text } : { kind: "text", art: last.art };
    }
    return { phase, step, steps, task, show: phase === "show" ? showOf(state) : null };
  },
};

/** How long a drawing takes to redraw itself. */
export const REPLAY_MS = 2600;
/** For everyone who worked on a book that came out right. */
const MATCH_POINTS = 2;

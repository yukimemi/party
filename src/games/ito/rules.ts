import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { cleanText } from "../../game/text.ts";
import { hintFor, placeIndex } from "./bot.ts";
import { pickTheme, type Theme, type ThemeView } from "./themes.ts";

export const HINT_LENGTH = 20;
export const TIMEOUT_HINT = "(時間切れ)";

const HINT_MS = 60_000;
const DECK = Array.from({ length: 100 }, (_, i) => i + 1);

export type Phase = "hint" | "line" | "over";

export interface Flip {
  who: string;
  number: number;
  ok: boolean;
}

export interface ItoState {
  ids: string[];
  theme: Theme;
  /** Secret 1-100 card dealt to each seated player. Never sent before reveal. */
  numbers: Record<string, number>;
  /** Submitted word clues by player id. */
  hints: Record<string, string>;
  /** Ordered player ids from smallest to largest. */
  line: string[];
  /** Seated players who have confirmed the current line. */
  ready: string[];
  flips: Flip[] | null;
  score: { ok: number; total: number } | null;
  lineMs: number;
  phase: Phase;
  turn: number;
}

export interface ItoView {
  phase: Phase;
  theme: ThemeView;
  /** Yours alone; null for a spectator. */
  number: number | null;
  hints: Record<string, string>;
  line: string[];
  ready: string[];
  /** Null before reveal; populated card-by-card via `reduceIto` during reveal, and full once over. */
  cards: Flip[] | null;
  score: { ok: number; total: number } | null;
}

export type ItoEvent =
  | { type: "deal" }
  | { type: "line" }
  | { type: "reveal"; line: string[] }
  | { type: "flip"; who: string; number: number; ok: boolean }
  | { type: "end"; score: number; total: number };

export type ItoMove =
  | { t: "hint"; text: string }
  | { t: "place"; index: number }
  | { t: "ready" };

function open(state: ItoState, phase: Phase) {
  state.phase = phase;
  state.ready = [];
  state.turn++;
}

function submitHint(state: ItoState, id: string, text: string): ItoEvent[] {
  state.hints[id] = text;
  if (Object.keys(state.hints).length < state.ids.length) return [];
  open(state, "line");
  return [{ type: "line" }];
}

function placeOwn(state: ItoState, id: string, index: number): boolean {
  const current = state.line.indexOf(id);
  if (current === index) return false;
  const next = state.line.filter((other) => other !== id);
  next.splice(index, 0, id);
  state.line = next;
  state.ready = [];
  return true;
}

function reveal(state: ItoState): ItoEvent[] {
  // Ensure every seated player is in the line (covers timeout during line phase).
  for (const id of state.ids) {
    if (!state.line.includes(id)) {
      const idx = placeIndex(state.numbers[id], state.line.length);
      state.line.splice(idx, 0, id);
    }
  }
  const flips: Flip[] = state.line.map((who, i) => {
    const number = state.numbers[who];
    const ok = i === 0 || number > state.numbers[state.line[i - 1]];
    return { who, number, ok };
  });
  const ok = flips.filter((f) => f.ok).length;
  state.flips = flips;
  state.score = { ok, total: flips.length };
  open(state, "over");
  return [
    { type: "reveal", line: [...state.line] },
    ...flips.map((flip): ItoEvent => ({ type: "flip", ...flip })),
    { type: "end", score: ok, total: flips.length },
  ];
}

export const ito: GameRules<ItoState, ItoView, ItoEvent> = {
  name: "ito",
  summary: "1〜100の秘密の数字を言葉だけでたとえて、小さい順に並べよう。全員協力ゲーム!",
  howTo: {
    goal: "全員で協力して、秘密の数字を小さい順に並べきる。",
    flow: [
      "1〜100の数字が、1人ずつ配られる",
      "お題に合わせて、自分の数字を言葉でたとえる",
      "たとえを聞いて、場に小さい順にカードを出していく",
    ],
  },
  icon: "🧵",
  bots: true,
  takeover: true,
  options: [
    { key: "line", name: "相談時間", initial: 3, choices: [[2, "2分"], [3, "3分"], [5, "5分"], [0, "なし"]] },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, { rng }) {
    const cards = shuffled(DECK, rng).slice(0, ids.length);
    const numbers = Object.fromEntries(ids.map((id, i) => [id, cards[i]]));
    const state: ItoState = {
      ids: [...ids],
      theme: pickTheme(rng),
      numbers,
      hints: {},
      line: [],
      ready: [],
      flips: null,
      score: null,
      lineMs: options.line * 60_000,
      phase: "hint",
      turn: 0,
    };
    return { state, events: [{ type: "deal" }] };
  },

  move(state, id, move): ItoEvent[] | Refusal {
    if (!state.ids.includes(id)) return "badMove";
    const { t, text, index, who } = (move ?? {}) as Partial<Record<string, unknown>>;
    switch (t) {
      case "hint": {
        if (state.phase !== "hint" || state.hints[id] !== undefined) return "tooLate";
        const clean = cleanText(text, HINT_LENGTH);
        if (!clean) return "badMove";
        // Any digit at all ("42くらい", "５０点") would just say the number.
        if (/\d/.test(clean.normalize("NFKC"))) return "digits";
        return submitHint(state, id, clean);
      }
      case "place": {
        if (state.phase !== "line") return "tooLate";
        if (who !== undefined && who !== id) return "badMove";
        if (typeof index !== "number" || !Number.isInteger(index)) return "badMove";
        const max = state.line.includes(id) ? state.line.length - 1 : state.line.length;
        if (index < 0 || index > max) return "badMove";
        placeOwn(state, id, index);
        return [];
      }
      case "ready": {
        if (state.phase !== "line" || state.ready.includes(id)) return "tooLate";
        if (!state.line.includes(id)) return "unplaced";
        state.ready.push(id);
        return state.ready.length < state.ids.length ? [] : reveal(state);
      }
      default:
        return "badMove";
    }
  },

  act(state, id, company, late) {
    if (state.phase === "hint") {
      if (state.hints[id] !== undefined) return [];
      const text = late && !company.isCpu(id)
        ? TIMEOUT_HINT
        : hintFor(state.numbers[id], state.theme, Object.values(state.hints));
      return submitHint(state, id, text);
    }
    if (state.phase === "line") {
      // One clock for the whole table: when discussion time is up, reveal as-is.
      if (late) return reveal(state);
      if (!state.line.includes(id)) placeOwn(state, id, placeIndex(state.numbers[id], state.line.length));
      if (!state.ready.includes(id)) state.ready.push(id);
      return state.ready.length < state.ids.length ? [] : reveal(state);
    }
    return [];
  },

  waiting({ phase, ids, hints, line, ready }) {
    if (phase === "hint") return ids.filter((id) => hints[id] === undefined);
    if (phase === "line") {
      // Unplaced players first: the room acts for the first one due, and every placement
      // clears `ready`, so bots that confirm before the rest have placed must confirm again.
      const unready = ids.filter((id) => !ready.includes(id));
      return [...unready.filter((id) => !line.includes(id)), ...unready.filter((id) => line.includes(id))];
    }
    return [];
  },

  turn: ({ turn }) => turn,

  limit({ phase, lineMs }) {
    if (phase === "hint") return { ms: HINT_MS, graceMs: 1500 };
    if (phase === "line") return lineMs ? { ms: lineMs } : null;
    return null;
  },

  track: ({ phase }) => (phase === "line" ? "pinch" : "lobby"),

  eventMs(event) {
    switch (event.type) {
      case "deal":
        return 1600;
      case "line":
        return 1500;
      case "reveal":
        return 1800;
      case "flip":
        return 1400;
      case "end":
        return 2300;
    }
  },

  result({ phase, ids, score }) {
    if (phase !== "over" || !score) return null;
    return rank(ids.map((id) => ({ id, points: score.ok })));
  },

  view(state, id) {
    const { phase, ids, theme, numbers, hints, line, ready, flips, score } = state;
    return {
      phase,
      theme: { title: theme.title, low: theme.low, high: theme.high },
      number: ids.includes(id) ? numbers[id] : null,
      hints: { ...hints },
      line: [...line],
      ready: [...ready],
      cards: phase === "over" && flips ? flips.map((f) => ({ ...f })) : null,
      score: phase === "over" && score ? { ...score } : null,
    };
  },
};

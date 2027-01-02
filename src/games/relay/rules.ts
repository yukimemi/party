import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { cleanText, sameWord } from "../../game/text.ts";
import { INK, inkOf, isArt, type Stroke } from "../../sketch/art.ts";
import { WORDS } from "./words.ts";

export const TEXT_LENGTH = 20;
/** How long one turn's newly added strokes take to replay. */
export const STROKE_REPLAY_MS = 1100;
/** Time given for the final guess after every drawing turn is done. */
export const FINAL_GUESS_MS = 30_000;
/** How long a finished picture stays up before the next one, unless the guesser moves on. */
export const REVEAL_MS = 15_000;
/** Extra time a CPU guesser leaves everyone to look at the finished picture. */
const REVEAL_LINGER_MS = 4000;
/** Minimum drawing turns per picture when laps are set to auto. */
const MIN_TURNS = 4;
/** Recorded when the guesser runs out of time on the final guess. */
const NO_IDEA = "？？？";

export interface GuessEntry {
  step: number;
  text: string;
  hit: boolean;
}

export interface GalleryEntry {
  word: string;
  guesser: string;
  drawers: string[];
  strokes: Stroke[];
  guesses: GuessEntry[];
  hit: boolean;
  points: number;
}

interface RelayState {
  ids: string[];
  total: number;
  drawSeconds: number;
  laps: number;
  /** Per picture: the prompt, then the other spellings a guess may come in. */
  words: string[][];
  picture: number;
  phase: "draw" | "final" | "reveal" | "over";
  step: number;
  steps: number;
  strokes: Stroke[];
  lastFrom: number;
  guesses: GuessEntry[];
  guessedStep: number;
  teamPoints: number;
  earned: number;
  gallery: GalleryEntry[];
  turn: number;
}

export interface RelayView {
  phase: "draw" | "final" | "reveal" | "over";
  picture: number;
  total: number;
  step: number;
  steps: number;
  guesser: string;
  drawers: string[];
  /** Who is drawing right now; null outside `"draw"`. */
  drawer: string | null;
  /** Secret prompt: only shown to drawers during play, and to everyone on reveal. */
  word: string | null;
  strokes: Stroke[];
  /** Index in `strokes` where the most recently submitted turn starts. */
  lastFrom: number;
  /** Ink budget for the current turn; 0 outside `"draw"`. */
  budget: number;
  guesses: GuessEntry[];
  /** Whether the guesser already used their guess on this drawing turn. */
  guessed: boolean;
  teamPoints: number;
  /** Points earned on the current picture (meaningful on `"reveal"`). */
  earned: number;
  /** Finished pictures, sent once the round is over for the recap. */
  gallery: GalleryEntry[] | null;
}

export type RelayEvent =
  | { type: "picture"; picture: number; guesser: string }
  | { type: "stroke"; by: string; from: number; count: number }
  | { type: "miss"; by: string; text: string }
  | { type: "final"; guesser: string }
  | { type: "reveal"; word: string; hit: boolean; guess: string; points: number }
  | { type: "end" };

export type RelayMove =
  | { t: "art"; picture: number; step: number; art: Stroke[] }
  | { t: "guess"; picture: number; step: number; text: string }
  | { t: "next"; picture: number };

const guesserIndex = ({ ids, picture }: RelayState) => picture % ids.length;
const guesserOf = (state: RelayState) => state.ids[guesserIndex(state)];

/** Drawers in turn order, starting right after the guesser. */
function drawersOf(state: RelayState): string[] {
  const g = guesserIndex(state);
  return [...state.ids.slice(g + 1), ...state.ids.slice(0, g)];
}

const drawerOf = (state: RelayState) => {
  const drawers = drawersOf(state);
  return drawers[state.step % drawers.length];
};

/** How much ink this turn may add, sharing the remaining picture budget evenly. */
export function turnBudget(usedInk: number, stepsLeft: number): number {
  if (stepsLeft <= 0) return 0;
  return Math.floor(Math.max(0, INK - usedInk) / stepsLeft);
}

const budgetOf = (state: RelayState) => turnBudget(inkOf(state.strokes), state.steps - state.step);

function addStrokes(state: RelayState, by: string, art: Stroke[]): RelayEvent[] {
  const from = state.strokes.length;
  for (const stroke of art) state.strokes.push([...stroke]);
  state.lastFrom = from;
  state.step++;
  state.turn++;
  const events: RelayEvent[] = [{ type: "stroke", by, from, count: art.length }];
  if (state.step >= state.steps) {
    state.phase = "final";
    events.push({ type: "final", guesser: guesserOf(state) });
  }
  return events;
}

const wordOf = (state: RelayState) => state.words[state.picture][0];

function finishPicture(state: RelayState, hit: boolean, guess: string): RelayEvent[] {
  const word = wordOf(state);
  const points = hit ? state.steps - state.step + 1 : 0;
  state.earned = points;
  state.teamPoints += points;
  state.gallery.push({
    word,
    guesser: guesserOf(state),
    drawers: drawersOf(state),
    strokes: state.strokes.map((s) => [...s]),
    guesses: state.guesses.map((g) => ({ ...g })),
    hit,
    points,
  });
  state.phase = "reveal";
  state.turn++;
  return [{ type: "reveal", word, hit, guess, points }];
}

function advancePicture(state: RelayState): RelayEvent[] {
  state.turn++;
  if (state.picture + 1 < state.total) {
    state.picture++;
    state.phase = "draw";
    state.step = 0;
    state.strokes = [];
    state.lastFrom = 0;
    state.guesses = [];
    state.guessedStep = -1;
    state.earned = 0;
    return [{ type: "picture", picture: state.picture, guesser: guesserOf(state) }];
  }
  state.phase = "over";
  return [{ type: "end" }];
}

export const relay: GameRules<RelayState, RelayView, RelayEvent> = {
  name: "協力お絵かき",
  summary: "みんなで1枚の絵をリレーで描いて、当てる人に伝えよう! 早く当たるほど高得点",
  howTo: {
    goal: "みんなで1枚の絵を描き足して、当てる人にお題を伝える。",
    flow: [
      "お題が見えるのは描く人だけ。当てる人は絵だけを見る",
      "1人ずつ順番に、短い時間で線を描き足していく",
      "当てる人は、絵が増えるたびに1回だけ答えられる",
      "少ない線で当たるほど、チームの得点が高い",
    ],
  },
  icon: "🖍️",
  bots: false,
  options: [
    {
      key: "rounds",
      name: "絵の枚数",
      hint: "「全員」だと、全員が1回ずつ当てる役になる",
      initial: 3,
      choices: [[3, "3枚"], [5, "5枚"], [0, "全員"]],
    },
    {
      key: "draw",
      name: "1人の描く時間",
      initial: 20,
      choices: [[15, "15秒"], [20, "20秒"], [30, "30秒"]],
    },
    {
      key: "laps",
      name: "まわす回数",
      hint: "「自動」は少人数のとき自動で周回を増やす",
      initial: 0,
      choices: [[0, "自動"], [1, "1周"], [2, "2周"]],
    },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, { rng }) {
    const order = shuffled(ids, rng);
    const total = options.rounds || order.length;
    const drawerCount = order.length - 1;
    const laps = options.laps || Math.ceil(MIN_TURNS / drawerCount);
    const state: RelayState = {
      ids: order,
      total,
      drawSeconds: options.draw,
      laps,
      words: shuffled(WORDS, rng)
        .slice(0, total)
        .map((answers) => [...answers]),
      picture: 0,
      phase: "draw",
      step: 0,
      steps: drawerCount * laps,
      strokes: [],
      lastFrom: 0,
      guesses: [],
      guessedStep: -1,
      teamPoints: 0,
      earned: 0,
      gallery: [],
      turn: 0,
    };
    return { state, events: [{ type: "picture", picture: 0, guesser: order[0] }] };
  },

  move(state, id, move): RelayEvent[] | Refusal {
    const { t, picture, step, art, text } = (move ?? {}) as Partial<Record<string, unknown>>;
    switch (t) {
      case "art": {
        if (state.phase !== "draw" || picture !== state.picture || step !== state.step) return "tooLate";
        if (id !== drawerOf(state)) return "notYourTurn";
        const budget = budgetOf(state);
        if (!isArt(art, budget) || inkOf(state.strokes) + inkOf(art) > INK) return "badMove";
        return addStrokes(state, id, art);
      }
      case "guess": {
        if ((state.phase !== "draw" && state.phase !== "final") || picture !== state.picture || step !== state.step)
          return "tooLate";
        if (id !== guesserOf(state)) return "notYourTurn";
        if (state.phase === "draw" && state.guessedStep === state.step) return "alreadyGuessed";
        // A blank sheet says nothing yet; guessing on it would only fish for the top score.
        if (state.step === 0) return "badMove";
        const clean = cleanText(text, TEXT_LENGTH);
        if (!clean) return "badMove";
        const hit = state.words[state.picture].some((answer) => sameWord(answer, clean));
        state.guesses.push({ step: state.step, text: clean, hit });
        if (state.phase === "draw") {
          state.guessedStep = state.step;
          if (!hit) return [{ type: "miss", by: id, text: clean }];
        }
        return finishPicture(state, hit, clean);
      }
      case "next": {
        if (state.phase !== "reveal" || picture !== state.picture) return "tooLate";
        if (id !== guesserOf(state)) return "notYourTurn";
        return advancePicture(state);
      }
      default:
        return "badMove";
    }
  },

  act(state, id) {
    if (state.phase === "draw") return addStrokes(state, id, []);
    if (state.phase === "final") {
      state.guesses.push({ step: state.step, text: NO_IDEA, hit: false });
      return finishPicture(state, false, NO_IDEA);
    }
    if (state.phase === "reveal") return advancePicture(state);
    return [];
  },

  waiting(state) {
    if (state.phase === "draw") return [drawerOf(state)];
    if (state.phase === "final" || state.phase === "reveal") return [guesserOf(state)];
    return [];
  },

  turn: ({ turn }) => turn,

  limit(state, id) {
    if (state.phase === "draw" && id === drawerOf(state)) return { ms: state.drawSeconds * 1000, graceMs: 2500 };
    if (state.phase === "final" && id === guesserOf(state)) return { ms: FINAL_GUESS_MS, graceMs: 2500 };
    // Keeps a guesser who stays connected but walks away from holding up the room.
    if (state.phase === "reveal" && id === guesserOf(state)) return { ms: REVEAL_MS, silent: true };
    return null;
  },

  lingerMs: ({ phase }) => (phase === "reveal" ? REVEAL_LINGER_MS : 0),

  track: ({ phase }) => (phase === "draw" || phase === "final" ? "battle" : "lobby"),

  eventMs(event) {
    switch (event.type) {
      case "picture":
        return 1600;
      case "stroke":
        return event.count > 0 ? STROKE_REPLAY_MS + 300 : 900;
      case "miss":
        return 1200;
      case "final":
        return 1500;
      case "reveal":
        return event.hit ? 2200 : 2000;
      case "end":
        return 1000;
    }
  },

  // Let newly added strokes replay on the updated table before a follow-up banner.
  showAt: (_, events) => (events[0]?.type === "stroke" ? "first" : "last"),

  result({ phase, ids, teamPoints }) {
    if (phase !== "over") return null;
    return rank(ids.map((id) => ({ id, points: teamPoints })));
  },

  view(state, id) {
    const { phase, picture, total, step, steps, strokes, lastFrom, guesses, guessedStep, teamPoints, earned, gallery } =
      state;
    const guesser = guesserOf(state);
    const drawers = drawersOf(state);
    const isDrawer = state.ids.includes(id) && id !== guesser;
    const word = phase === "reveal" || (phase !== "over" && isDrawer) ? wordOf(state) : null;
    return {
      phase,
      picture,
      total,
      step,
      steps,
      guesser,
      drawers,
      drawer: phase === "draw" ? drawerOf(state) : null,
      word,
      strokes: phase === "over" ? [] : strokes,
      lastFrom,
      budget: phase === "draw" ? budgetOf(state) : 0,
      guesses,
      guessed: phase === "draw" && guessedStep === step,
      teamPoints,
      earned,
      gallery: phase === "over" ? gallery : null,
    };
  },
};

import { type Company, type GameRules, type Limit, type Options, rank, type Refusal, shuffled } from "../../game/module.ts";
import { GENRES } from "./questions.ts";

/** One letter of the question. */
export const LETTER_MS = 150;
/** What is left to press once the whole question is out. */
export const CALL_MS = 7000;
export const ANSWER_MS = 6000;
export const RIGHT_POINTS = 10;
/**
 * The oldest press worth believing, which caps what a doctored phone can gain.
 * Every press waits this long for an earlier one, so it is felt as well.
 */
const LATENCY_MS = 400;
/** Long enough to read the answer and the line below it aloud. */
const SHOW_MS = 6000;

type Phase = "intro" | "ask" | "answer" | "show" | "over";

interface Question {
  genre: string;
  text: string;
  choices: string[];
  answer: number;
  note: string;
}

/** How a question went. */
interface Outcome {
  winner: string | null;
  /** Letters that were out when the winner pressed. */
  heard: number;
  /** What everyone who pressed picked; null for running out of time. */
  picks: Record<string, number | null>;
}

interface QuizState {
  ids: string[];
  /** The whole round, in order. */
  questions: Question[];
  /** The one being played. */
  index: number;
  phase: Phase;
  /** Who pressed since the question last started running, and when. */
  buzzes: { id: string; at: number }[];
  /** When to stop waiting for an earlier press, counted from the opening. */
  settleMs: number | null;
  /** How much of the question's time had run when it last started, and where it stopped. */
  from: number;
  stop: number | null;
  /** The one answering. */
  buzzer: string | null;
  outcome: Outcome;
  /** Questions already settled. */
  log: Outcome[];
  scores: Record<string, number>;
  /** How long the event that opened this phase holds the stage. */
  leadMs: number;
  turn: number;
}

export interface QuizView {
  phase: Phase;
  /** 1-based. */
  number: number;
  count: number;
  genre: string;
  /** All of it: phones let the letters out themselves, in step with the clock. */
  text: string;
  /** The phase's own clock starts this long after `turnAt`. */
  leadMs: number;
  from: number;
  /** Set while a press holds the question. */
  stop: number | null;
  buzzer: string | null;
  /** Out of this question for a wrong answer. */
  out: string[];
  /** Only for the one answering. */
  choices: string[] | null;
  /** Once the question is over. */
  settled: Settled | null;
  scores: Record<string, number>;
  /** Every question, once the round is over. */
  review: Settled[] | null;
}

export interface Settled extends Question, Outcome {}

export type QuizEvent =
  | { type: "open"; count: number }
  | { type: "question"; number: number; last: boolean; genre: string }
  | { type: "buzz"; who: string }
  | { type: "right"; who: string; answer: string }
  | { type: "wrong"; who: string; late: boolean }
  /** Nobody got it. */
  | { type: "missed"; answer: string }
  | { type: "end" };

export type QuizMove =
  /** `at` is the server time of the press. */
  | { t: "buzz"; at: number }
  | { t: "answer"; pick: number };

const isOut = ({ outcome }: QuizState, id: string) => id in outcome.picks;
const noOutcome = (): Outcome => ({ winner: null, heard: 0, picks: {} });
const question = ({ questions, index }: QuizState) => questions[index];
const textMs = (text: string) => [...text].length * LETTER_MS;

function draft({ count, genre, level }: Options, rng: () => number): Question[] {
  const pool = GENRES.filter((_, i) => !genre || genre === i + 1).flatMap(({ name, icon, easy, normal }) =>
    [...(level === 2 ? [] : easy), ...(level === 1 ? [] : normal)].map((row) => ({ genre: `${icon} ${name}`, row })),
  );
  const order = shuffled(pool, rng);
  return Array.from({ length: count }, (_, i) => {
    // Round again in the same order, so that a repeat is as far off as it can be.
    const { genre, row } = order[i % order.length];
    const [text, right, wrong1, wrong2, wrong3, note] = row;
    const choices = shuffled([right, wrong1, wrong2, wrong3], rng);
    return { genre, text, choices, answer: choices.indexOf(right), note };
  });
}

/** Moves on to `phase`, which starts once the last of `events` has played. */
function open(state: QuizState, phase: Phase, ...events: QuizEvent[]): QuizEvent[] {
  state.phase = phase;
  state.leadMs = quiz.eventMs(events.at(-1)!);
  state.buzzes = [];
  state.settleMs = null;
  state.turn++;
  return events;
}

function ask(state: QuizState, index: number): QuizEvent[] {
  if (index === state.questions.length) return open(state, "over", { type: "end" });
  Object.assign(state, { index, from: 0, stop: null, buzzer: null, outcome: noOutcome() });
  return open(state, "ask", {
    type: "question",
    number: index + 1,
    last: index + 1 === state.questions.length,
    genre: question(state).genre,
  });
}

/** Gives the floor to the earliest press. */
function settle(state: QuizState): QuizEvent[] {
  const { id } = state.buzzes.reduce((first, buzz) => (buzz.at < first.at ? buzz : first));
  state.buzzer = id;
  return open(state, "answer", { type: "buzz", who: id });
}

function show(state: QuizState, ...events: QuizEvent[]): QuizEvent[] {
  state.log.push(state.outcome);
  return open(state, "show", ...events);
}

function missed(state: QuizState, ...before: QuizEvent[]): QuizEvent[] {
  const { choices, answer } = question(state);
  return show(state, ...before, { type: "missed", answer: choices[answer] });
}

function judge(state: QuizState, pick: number | null, { isAway }: Company): QuizEvent[] {
  const { ids, outcome, scores } = state;
  const { choices, answer, text } = question(state);
  const who = state.buzzer!;
  outcome.picks[who] = pick;
  if (pick === answer) {
    outcome.winner = who;
    outcome.heard = Math.floor(Math.min(state.stop!, textMs(text)) / LETTER_MS);
    scores[who] += RIGHT_POINTS;
    return show(state, { type: "right", who, answer: choices[answer] });
  }
  const wrong: QuizEvent = { type: "wrong", who, late: pick === null };
  // Nobody left who could still press.
  if (ids.every((id) => isOut(state, id) || isAway(id))) return missed(state, wrong);
  // Stopped during the last call, the others get all of it again.
  state.from = Math.min(state.stop!, textMs(text));
  state.stop = state.buzzer = null;
  return open(state, "ask", wrong);
}

function buzz(state: QuizState, id: string, at: unknown, { now, openedAt }: Company): QuizEvent[] | Refusal {
  const { phase, ids, buzzes, from } = state;
  if (typeof at !== "number" || !Number.isFinite(at)) return "badMove";
  if (phase !== "ask" || !ids.includes(id) || isOut(state, id) || buzzes.some((b) => b.id === id)) return "tooLate";
  // Before the letters start, or meant for a stretch that is over.
  if (at < openedAt || now < openedAt) return "tooLate";
  const pressed = Math.min(now, Math.max(at, now - LATENCY_MS, openedAt));
  const elapsed = pressed - openedAt;
  if (elapsed > runMs(state)) return "tooLate";
  buzzes.push({ id, at: pressed });
  // At this deadline, any press that can still arrive is too late to beat the earliest one.
  state.settleMs = Math.min(state.settleMs ?? Infinity, elapsed + LATENCY_MS);
  // Tells the phones to hold the letters, but not who pressed: that is not settled yet.
  state.stop = Math.min(state.stop ?? Infinity, from + elapsed);
  return ids.every((other) => isOut(state, other) || buzzes.some((b) => b.id === other)) ? settle(state) : [];
}

/** How long a question runs from here if nobody presses. */
const runMs = (state: QuizState) => textMs(question(state).text) - state.from + CALL_MS;

function limitOf(state: QuizState): Required<Limit> {
  switch (state.phase) {
    case "ask":
      // Not on the room's countdown: the phones draw the letters instead.
      return state.settleMs === null
        ? { ms: runMs(state), graceMs: LATENCY_MS, silent: true }
        : { ms: state.settleMs, graceMs: 0, silent: true };
    case "answer":
      return { ms: ANSWER_MS, graceMs: 800, silent: false };
    default:
      return { ms: state.phase === "show" ? SHOW_MS : 0, graceMs: 0, silent: true };
  }
}

export const quiz: GameRules<QuizState, QuizView, QuizEvent> = {
  name: "早押しクイズ",
  summary: "問題が1文字ずつあらわれる。わかった瞬間、だれよりも早くボタンを押せ!",
  howTo: {
    goal: "だれよりも早く、正しく答えてポイントを集める。",
    flow: [
      "問題が1文字ずつあらわれる",
      "わかったらすぐにボタンを押す",
      "答えが合えば得点。まちがえると休みになる",
    ],
  },
  icon: "⚡",
  bots: false,
  options: [
    { key: "count", name: "問題の数", initial: 10, choices: [[5, "5問"], [10, "10問"], [20, "20問"]] },
    {
      key: "level",
      name: "むずかしさ",
      hint: "「やさしい」は、小さな子も知っていることから",
      initial: 0,
      choices: [[1, "やさしい"], [2, "ふつう"], [0, "まぜる"]],
    },
    {
      key: "genre",
      name: "ジャンル",
      initial: 0,
      choices: [[0, "全部"], ...GENRES.map(({ name }, i) => [i + 1, name] as const)],
    },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, { rng }) {
    const event: QuizEvent = { type: "open", count: options.count };
    const state: QuizState = {
      ids: [...ids],
      questions: draft(options, rng),
      index: 0,
      phase: "intro",
      buzzes: [],
      settleMs: null,
      from: 0,
      stop: null,
      buzzer: null,
      outcome: noOutcome(),
      log: [],
      scores: Object.fromEntries(ids.map((id) => [id, 0])),
      leadMs: quiz.eventMs(event),
      turn: 0,
    };
    return { state, events: [event] };
  },

  move(state, id, move, company) {
    const { t, at, pick } = (move ?? {}) as Partial<Record<string, unknown>>;
    switch (t) {
      case "buzz":
        return buzz(state, id, at, company);
      case "answer":
        if (state.phase !== "answer" || state.buzzer !== id) return "tooLate";
        return Number.isInteger(pick) && (pick as number) in question(state).choices
          ? judge(state, pick as number, company)
          : "badMove";
      default:
        return "badMove";
    }
  },

  // Nobody presses for somebody else, so this is only ever time moving on.
  act(state, _, company) {
    switch (state.phase) {
      case "intro":
        return ask(state, 0);
      case "ask":
        return state.buzzes.length ? settle(state) : missed(state);
      case "answer":
        return judge(state, null, company);
      default:
        return ask(state, state.index + 1);
    }
  },

  waiting(state) {
    const { phase, ids, buzzer } = state;
    if (phase === "over") return [];
    if (phase === "answer") return [buzzer!];
    return phase === "ask" ? ids.filter((id) => !isOut(state, id)) : ids;
  },

  // Nobody owes a press, and the rest only waits for the clock.
  waitingSeenBy: ({ phase, buzzer }) => (phase === "answer" ? [buzzer!] : []),

  turn: ({ turn }) => turn,

  limit: limitOf,

  // An empty seat must not hurry a question along, only its own answer.
  lingerMs(state) {
    const { ms, graceMs } = limitOf(state);
    return state.phase === "answer" ? 0 : ms + graceMs;
  },

  track: ({ phase }) => (phase === "answer" ? "pinch" : "quiz.think"),

  eventMs(event) {
    switch (event.type) {
      case "open":
        return 1900;
      case "question":
        return 1500;
      case "buzz":
        return 900;
      case "right":
        return 1900;
      case "wrong":
        return 1500;
      case "missed":
        return 1700;
      case "end":
        return 1000;
    }
  },

  result({ phase, ids, scores }) {
    return phase === "over" ? rank(ids.map((id) => ({ id, points: scores[id] }))) : null;
  },

  view(state, id) {
    const { phase, index, questions, log, outcome, from, stop, buzzer, scores, leadMs } = state;
    const { text, genre, choices } = question(state);
    const started = phase !== "intro";
    return {
      phase,
      number: index + 1,
      count: questions.length,
      genre: started ? genre : "",
      text: started ? text : "",
      leadMs,
      from,
      stop,
      buzzer: phase === "answer" ? buzzer : null,
      out: Object.keys(outcome.picks).filter((who) => who !== outcome.winner),
      choices: phase === "answer" && id === buzzer ? choices : null,
      settled: phase === "show" ? { ...question(state), ...outcome } : null,
      scores,
      review: phase === "over" ? questions.map((q, i) => ({ ...q, ...log[i] })) : null,
    };
  },
};

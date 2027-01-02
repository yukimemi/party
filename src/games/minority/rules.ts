import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { QUESTIONS } from "./questions.ts";

export const SIDE_POINTS = 1;
/** For being the only one on the smaller side. */
export const LONE_POINTS = 3;

/** Long enough to find everybody on the two sides, and to tease them. */
const SHOW_MS = 4500;

export type Side = 0 | 1;
export type Goal = "minority" | "majority";

export interface Question {
  text: string;
  answers: [string, string];
}

/** What everybody seated picked; null for running out of time. */
export type Picks = Record<string, Side | null>;

export interface Verdict {
  /** Who scored, or why nobody did. */
  kind: "lone" | Goal | "tie" | "unanimous" | "nobody";
  /** The side that scored. */
  side: Side | null;
  winners: string[];
  /** For each of them. */
  points: number;
}

/** One question, once it is settled. */
export interface Settled {
  question: Question;
  picks: Picks;
  verdict: Verdict;
}

export interface MinorityState {
  ids: string[];
  /** The whole game, in order. Never sent ahead of its time. */
  questions: Question[];
  /** The one being played. */
  index: number;
  phase: "pick" | "show" | "over";
  /** What has been handed in for it. Secret until everybody is done. */
  picks: Picks;
  log: Settled[];
  scores: Record<string, number>;
  goal: Goal;
  pickMs: number;
  turn: number;
}

export interface MinorityView {
  /** `count` and `split` only pass by on stage, through `reduceMinority`. */
  phase: MinorityState["phase"] | "count" | "split";
  goal: Goal;
  /** 1-based. */
  number: number;
  count: number;
  question: Question;
  /** Who has picked, but not what. */
  done: string[];
  /** Your own pick. */
  mine: Side | null;
  /** Everybody's, once the question is settled. */
  picks: Picks | null;
  verdict: Verdict | null;
  scores: Record<string, number>;
  /** Every question, once the game is over. */
  review: Settled[] | null;
}

export type MinorityEvent =
  | { type: "open"; goal: Goal; count: number }
  | { type: "question"; number: number; last: boolean; text: string }
  /** No more picks. `all` when nobody ran out of time. */
  | { type: "close"; number: number; goal: Goal; all: boolean }
  | { type: "split"; number: number; picks: Picks }
  /** `answer` is the one that scored. */
  | ({ type: "verdict"; answer: string | null } & Verdict)
  | { type: "end" };

export interface MinorityMove {
  t: "pick";
  /** The question it is meant for, 1-based. */
  number: number;
  side: Side;
}

/** How many picked each side. */
export function tally(picks: Picks): [number, number] {
  const sides = Object.values(picks);
  return [sides.filter((side) => side === 0).length, sides.filter((side) => side === 1).length];
}

/** Which side has fewer people; null when there is no telling them apart. */
export function smallerSide(picks: Picks): Side | null {
  const [left, right] = tally(picks);
  if (left === right || !left || !right) return null;
  return left < right ? 0 : 1;
}

export function judge(picks: Picks, goal: Goal): Verdict {
  const [left, right] = tally(picks);
  const smaller = smallerSide(picks);
  if (smaller === null)
    return { kind: left !== right ? "unanimous" : left ? "tie" : "nobody", side: null, winners: [], points: 0 };
  const side = goal === "minority" ? smaller : smaller === 0 ? 1 : 0;
  const winners = Object.keys(picks).filter((id) => picks[id] === side);
  const lone = goal === "minority" && winners.length === 1;
  return { kind: lone ? "lone" : goal, side, winners, points: lone ? LONE_POINTS : SIDE_POINTS };
}

function ask(state: MinorityState, index: number): MinorityEvent {
  Object.assign(state, { index, phase: "pick", picks: {} });
  state.turn++;
  return {
    type: "question",
    number: index + 1,
    last: index + 1 === state.questions.length,
    text: state.questions[index].text,
  };
}

/** Opens the picks. Whoever has not handed one in is on neither side. */
function settle(state: MinorityState): MinorityEvent[] {
  const { ids, questions, index, goal, scores } = state;
  const number = index + 1;
  const question = questions[index];
  const picks: Picks = Object.fromEntries(ids.map((id) => [id, state.picks[id] ?? null]));
  const verdict = judge(picks, goal);
  for (const id of verdict.winners) scores[id] += verdict.points;
  state.picks = picks;
  state.log.push({ question, picks, verdict });
  state.phase = "show";
  state.turn++;
  return [
    { type: "close", number, goal, all: !Object.values(picks).includes(null) },
    { type: "split", number, picks },
    { type: "verdict", answer: verdict.side === null ? null : question.answers[verdict.side], ...verdict },
  ];
}

function pick(state: MinorityState, id: string, side: Side): MinorityEvent[] {
  state.picks[id] = side;
  return minority.waiting(state).length ? [] : settle(state);
}

export const minority: GameRules<MinorityState, MinorityView, MinorityEvent> = {
  name: "少数派",
  summary: "二択の問題を、全員同時にこっそりえらぶ。人数が少ないほうが得点、1人だけなら3点!",
  howTo: {
    goal: "みんなと違うほうをえらんで、少数派になって点を集める。",
    flow: [
      "「朝ごはんは? ごはん派・パン派」のような二択の問題が出る",
      "全員同時に、こっそり片方をえらぶ。えらびなおしはできない",
      "人数が少なかったほうが1点ずつ。自分1人だけなら3点",
      "同じ人数のときと、全員が同じほうのときは、だれも点が入らない",
    ],
  },
  icon: "🦓",
  bots: true,
  takeover: true,
  options: [
    { key: "rounds", name: "問題の数", initial: 8, choices: [[5, "5問"], [8, "8問"], [12, "12問"]] },
    { key: "time", name: "えらぶ時間", initial: 15, choices: [[10, "10秒"], [15, "15秒"], [30, "30秒"]] },
    {
      key: "goal",
      name: "点が入るのは",
      hint: "「多数派」は、人数が多かったほうに1点ずつ",
      initial: 0,
      choices: [[0, "少数派"], [1, "多数派"]],
    },
  ],
  seats: () => ({ min: 3, max: 10 }),

  start(ids, options, { rng }) {
    const goal: Goal = options.goal === 1 ? "majority" : "minority";
    const state: MinorityState = {
      ids: [...ids],
      questions: shuffled(QUESTIONS, rng)
        .slice(0, options.rounds)
        .map(([text, left, right]) => ({ text, answers: [left, right] })),
      index: 0,
      phase: "pick",
      picks: {},
      log: [],
      scores: Object.fromEntries(ids.map((id) => [id, 0])),
      goal,
      pickMs: options.time * 1000,
      turn: 0,
    };
    return { state, events: [{ type: "open", goal, count: options.rounds }, ask(state, 0)] };
  },

  move(state, id, move): MinorityEvent[] | Refusal {
    const { t, number, side } = (move ?? {}) as Partial<Record<string, unknown>>;
    if (t !== "pick" || !state.ids.includes(id) || !Number.isInteger(number) || (side !== 0 && side !== 1)) return "badMove";
    if (number !== state.index + 1) return "tooLate";
    // The second half of a double tap, even if the first one settled the question.
    if (state.picks[id] === side) return [];
    if (state.phase !== "pick") return "tooLate";
    return state.picks[id] === undefined ? pick(state, id, side) : "picked";
  },

  act(state, id, { rng }, late) {
    if (state.phase === "pick") {
      // One clock for the whole table, so everybody else is out of time as well.
      return late ? settle(state) : pick(state, id, rng() < 0.5 ? 0 : 1);
    }
    if (state.index + 1 < state.questions.length) return [ask(state, state.index + 1)];
    state.phase = "over";
    state.turn++;
    return [{ type: "end" }];
  },

  waiting({ phase, ids, picks }) {
    if (phase === "over") return [];
    return phase === "pick" ? ids.filter((id) => picks[id] === undefined) : ids;
  },

  // The reveal only waits for the clock.
  waitingSeenBy: (state) => (state.phase === "pick" ? minority.waiting(state) : []),

  turn: ({ turn }) => turn,

  limit: ({ phase, pickMs }) => (phase === "pick" ? { ms: pickMs, graceMs: 800 } : { ms: SHOW_MS, silent: true }),

  // An empty seat must not hurry the reveal along.
  lingerMs: ({ phase }) => (phase === "show" ? SHOW_MS : 0),

  track: ({ index, questions }) => (index + 1 === questions.length ? "pinch" : "battle"),

  eventMs(event) {
    switch (event.type) {
      case "open":
        return 2000;
      case "question":
        return 1500;
      case "close":
        return 2000;
      case "split":
        return 1700;
      case "verdict":
        return 2000;
      case "end":
        return 1200;
    }
  },

  result({ phase, ids, scores }) {
    return phase === "over" ? rank(ids.map((id) => ({ id, points: scores[id] }))) : null;
  },

  view(state, id) {
    const { ids, phase, goal, index, questions, picks, log, scores } = state;
    const settled = phase === "pick" ? null : log[index];
    return {
      phase,
      goal,
      number: index + 1,
      count: questions.length,
      question: questions[index],
      done: ids.filter((other) => (picks[other] ?? null) !== null),
      mine: picks[id] ?? null,
      picks: settled && settled.picks,
      verdict: settled && settled.verdict,
      scores,
      review: phase === "over" ? log : null,
    };
  },
};

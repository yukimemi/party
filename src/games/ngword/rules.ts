import { type Company, type GameRules, rank, type Refusal } from "../../game/module.ts";
import { cleanText, sameWord } from "../../game/text.ts";
import { dealWords, type Word } from "./words.ts";

export const GUESS_LENGTH = 20;

const READY_MS = 40_000;

/** Scoring: first solver > later solvers > survivors > out. */
const FIRST_GUESS_POINTS = 4;
const GUESS_POINTS = 3;
const SURVIVE_POINTS = 1;
const OUT_POINTS = 0;

export type Phase = "word" | "talk" | "over";
export type PlayerStatus = "alive" | "guessed" | "out";
/** Said their word, guessed wrong, dropped out of the room, or gave up on their own. */
export type OutReason = "ng" | "wrong" | "left" | "quit";
export type Ending = "all" | "time";

interface NgwordState {
  ids: string[];
  words: Record<string, Word>;
  status: Record<string, PlayerStatus>;
  outReason: Partial<Record<string, OutReason>>;
  /** What a player guessed, when they tried. */
  guesses: Partial<Record<string, string>>;
  /** Order of players who guessed their own word right. */
  solved: string[];
  /** Pending NG accusations per alive target: targetId -> markerIds. */
  marks: Record<string, string[]>;
  talkMs: number;
  phase: Phase;
  /** Who has finished checking others' words in `word` phase. */
  done: string[];
  ending: Ending | null;
  turn: number;
}

export interface Truth {
  words: Record<string, string>;
  status: Record<string, PlayerStatus>;
  outReason: Partial<Record<string, OutReason>>;
  guesses: Partial<Record<string, string>>;
  solved: string[];
  ending: Ending;
}

export interface NgwordView {
  phase: Phase;
  /**
   * Seated players' display words visible to `id`.
   * Null for `id` while alive, and all null for non-seated spectators until `over`.
   */
  words: Record<string, string | null>;
  status: Record<string, PlayerStatus>;
  outReason: Partial<Record<string, OutReason>>;
  solved: string[];
  done: string[];
  /** Pending NG marks per alive target, never containing `id` itself (empty for spectators). */
  marks: Record<string, string[]>;
  /** Everything, once the round is over. */
  truth: Truth | null;
}

export type NgwordEvent =
  | { type: "deal" }
  | { type: "talk" }
  | { type: "out"; who: string; word: string; reason: OutReason; guess?: string }
  | { type: "guess"; who: string; word: string; order: number }
  | { type: "end"; reason: Ending };

export type NgwordMove =
  | { t: "done"; phase: "word" }
  | { t: "mark"; who: string }
  | { t: "guess"; text: string }
  /** Gives up on guessing: the only way out when the talk has no time limit. */
  | { t: "quit" };

const aliveOf = (state: NgwordState) => state.ids.filter((id) => state.status[id] === "alive");

function open(state: NgwordState, phase: Phase) {
  state.phase = phase;
  state.done = [];
  state.turn++;
}

function finish(state: NgwordState, reason: Ending): NgwordEvent {
  state.ending = reason;
  state.marks = {};
  open(state, "over");
  return { type: "end", reason };
}

function moveOn(state: NgwordState): NgwordEvent[] {
  if (state.phase === "word") {
    open(state, "talk");
    return [{ type: "talk" }];
  }
  if (state.phase === "talk") return [finish(state, "time")];
  return [];
}

/**
 * Two seated others must agree to call a player out, or one if only one other is here.
 * Presence alone decides: a player who left and came back counts again, and a mark
 * only counts while whoever made it is here: it stays put meanwhile and counts again on return.
 */
function markThreshold(state: NgwordState, target: string, company: Company): number {
  const others = state.ids.filter((other) => other !== target && !company.isAway(other));
  return Math.min(2, Math.max(1, others.length));
}

function eliminate(state: NgwordState, who: string, reason: OutReason, guess?: string): NgwordEvent[] {
  state.status[who] = "out";
  state.outReason[who] = reason;
  delete state.marks[who];
  if (reason === "left") {
    for (const target of Object.keys(state.marks)) {
      const next = state.marks[target].filter((m) => m !== who);
      if (next.length) state.marks[target] = next;
      else delete state.marks[target];
    }
  }
  const event: NgwordEvent = guess !== undefined
    ? { type: "out", who, word: state.words[who][0], reason, guess }
    : { type: "out", who, word: state.words[who][0], reason };
  return aliveOf(state).length === 0 ? [event, finish(state, "all")] : [event];
}

export const ngword: GameRules<NgwordState, NgwordView, NgwordEvent> = {
  name: "NGワード",
  summary: "みんなのNGワードは見えるのに、自分のだけはわからない。会話で自分のワードを当てよう。言ったらアウト!",
  howTo: {
    goal: "会話の中で自分のNGワードを当てる。言ったらアウト。",
    flow: [
      "自分以外の人のNGワードが見える",
      "自分のワードは見えないので、会話でヒントを探る",
      "自分のワードがわかったら答える",
    ],
  },
  icon: "🤐",
  bots: false,
  options: [
    { key: "talk", name: "制限時間", initial: 5, choices: [[3, "3分"], [5, "5分"], [8, "8分"], [0, "なし"]] },
  ],
  seats: () => ({ min: 3, max: 10 }),

  start(ids, options, { rng }) {
    const dealt = dealWords(ids.length, rng);
    const words = Object.fromEntries(ids.map((id, i) => [id, dealt[i]]));
    const status = Object.fromEntries(ids.map((id) => [id, "alive" as PlayerStatus]));
    const state: NgwordState = {
      ids: [...ids],
      words,
      status,
      outReason: {},
      guesses: {},
      solved: [],
      marks: {},
      talkMs: options.talk * 60_000,
      phase: "word",
      done: [],
      ending: null,
      turn: 0,
    };
    return { state, events: [{ type: "deal" }] };
  },

  move(state, id, move, company): NgwordEvent[] | Refusal {
    if (!state.ids.includes(id)) return "notYourTurn";
    const { t, phase, who, text } = (move ?? {}) as Partial<Record<string, unknown>>;
    switch (t) {
      case "done": {
        if (state.phase !== "word" || phase !== "word" || state.done.includes(id)) return "tooLate";
        state.done.push(id);
        return state.done.length < state.ids.length ? [] : moveOn(state);
      }
      case "mark": {
        if (state.phase !== "talk") return "tooLate";
        if (state.talkMs > 0 && company.now >= company.openedAt + state.talkMs) return "tooLate";
        if (typeof who !== "string" || who === id || !state.ids.includes(who) || state.status[who] !== "alive")
          return "badMove";
        const current = state.marks[who] ?? [];
        if (current.includes(id)) {
          const next = current.filter((m) => m !== id);
          if (next.length) state.marks[who] = next;
          else delete state.marks[who];
          return [];
        }
        const next = [...current, id];
        if (next.filter((m) => !company.isAway(m)).length >= markThreshold(state, who, company))
          return eliminate(state, who, "ng");
        state.marks[who] = next;
        return [];
      }
      case "guess": {
        if (state.phase !== "talk" || state.status[id] !== "alive") return "tooLate";
        if (state.talkMs > 0 && company.now >= company.openedAt + state.talkMs) return "tooLate";
        const clean = cleanText(text, GUESS_LENGTH);
        if (!clean) return "badMove";
        state.guesses[id] = clean;
        const right = state.words[id].some((spelling) => sameWord(spelling, clean));
        if (!right) return eliminate(state, id, "wrong", clean);
        state.status[id] = "guessed";
        delete state.marks[id];
        state.solved.push(id);
        const event: NgwordEvent = { type: "guess", who: id, word: state.words[id][0], order: state.solved.length };
        return aliveOf(state).length === 0 ? [event, finish(state, "all")] : [event];
      }
      case "quit": {
        if (state.phase !== "talk" || state.status[id] !== "alive") return "tooLate";
        if (state.talkMs > 0 && company.now >= company.openedAt + state.talkMs) return "tooLate";
        return eliminate(state, id, "quit");
      }
      default:
        return "badMove";
    }
  },

  act(state, id, _, late) {
    if (state.phase === "over") return [];
    // One shared clock for the whole table: when time is up, move on for everyone.
    if (late) return moveOn(state);
    if (state.phase === "word") {
      if (!state.done.includes(id)) state.done.push(id);
      return state.done.length < state.ids.length ? [] : moveOn(state);
    }
    if (state.status[id] !== "alive") return [];
    return eliminate(state, id, "left");
  },

  waiting(state) {
    if (state.phase === "over") return [];
    if (state.phase === "word") return state.ids.filter((id) => !state.done.includes(id));
    return aliveOf(state);
  },

  waitingSeenBy(state) {
    // Eliminated or solved seated players still want to see the shared talk countdown.
    if (state.phase === "talk") return [...state.ids];
    return ngword.waiting(state);
  },

  turn: ({ turn }) => turn,

  limit({ phase, talkMs }) {
    if (phase === "word") return { ms: READY_MS, graceMs: 1500 };
    if (phase === "talk") return talkMs ? { ms: talkMs } : null;
    return null;
  },

  track(state) {
    if (state.phase === "talk" && aliveOf(state).length === 1) return "pinch";
    return "lobby";
  },

  eventMs(event) {
    switch (event.type) {
      case "deal":
        return 1600;
      case "talk":
        return 1500;
      case "out":
        return event.reason === "left" || event.reason === "quit" ? 1800 : 2600;
      case "guess":
        return 2600;
      case "end":
        return 2200;
    }
  },

  result(state) {
    if (!state.ending) return null;
    return rank(
      state.ids.map((id) => {
        const status = state.status[id];
        const points =
          status === "guessed"
            ? state.solved[0] === id
              ? FIRST_GUESS_POINTS
              : GUESS_POINTS
            : status === "alive"
              ? SURVIVE_POINTS
              : OUT_POINTS;
        return { id, points };
      }),
    );
  },

  view(state, id) {
    const { phase, ids, words, status, outReason, guesses, solved, done, marks, ending } = state;
    const seated = ids.includes(id);
    const over = phase === "over";
    const visibleWords = Object.fromEntries(
      ids.map((other) => {
        if (over) return [other, words[other][0]];
        if (!seated) return [other, null];
        if (other === id && status[id] === "alive") return [other, null];
        return [other, words[other][0]];
      }),
    );
    const visibleMarks =
      phase === "talk" && seated
        ? Object.fromEntries(
            Object.entries(marks)
              .filter(([target, list]) => target !== id && status[target] === "alive" && list.length > 0)
              .map(([target, list]) => [target, [...list]]),
          )
        : {};
    return {
      phase,
      words: visibleWords,
      status: { ...status },
      outReason: { ...outReason },
      solved: [...solved],
      done: [...done],
      marks: visibleMarks,
      truth: ending
        ? {
            words: Object.fromEntries(ids.map((other) => [other, words[other][0]])),
            status: { ...status },
            outReason: { ...outReason },
            guesses: { ...guesses },
            solved: [...solved],
            ending,
          }
        : null,
    };
  },
};

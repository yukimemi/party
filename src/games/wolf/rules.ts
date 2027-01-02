import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { cleanText, sameWord } from "../../game/text.ts";
import { pickPair, type Word } from "./words.ts";

export const GUESS_LENGTH = 20;

const READY_MS = 40_000;
const VOTE_MS = 45_000;
const GUESS_MS = 45_000;

/** What each side takes home. */
const ESCAPE_POINTS = 3;
const COMEBACK_POINTS = 2;
const CATCH_POINTS = 2;

type Phase = "word" | "talk" | "vote" | "guess" | "over";
/** How it ended: caught for good, caught but named the word, or never caught. */
export type Ending = "caught" | "comeback" | "escaped";

interface WolfState {
  ids: string[];
  wolves: string[];
  /** The word most people have, and the one the wolves have. */
  words: { people: Word; wolves: Word };
  talkMs: number;
  phase: Phase;
  /** Who has finished with this phase. */
  done: string[];
  /** Who pointed at whom; null for nobody. */
  votes: Record<string, string | null>;
  accused: string | null;
  guess: string | null;
  ending: Ending | null;
  turn: number;
}

export interface WolfView {
  phase: Phase;
  /** Yours alone. Nobody is told which side they are on. */
  word: string | null;
  done: string[];
  /** Who you voted for. */
  vote: string | null;
  /** The wolf everybody pointed at, now guessing. */
  accused: string | null;
  /** Everything, once it is over. */
  truth: Truth | null;
}

export interface Truth {
  wolves: string[];
  people: string;
  odd: string;
  votes: Record<string, string | null>;
  guess: string | null;
  ending: Ending;
}

export type WolfEvent =
  | { type: "deal" }
  | { type: "talk" }
  | { type: "vote" }
  | { type: "count" }
  /** `who` is null when the votes were split. */
  | { type: "accuse"; who: string | null; wolf: boolean }
  | { type: "guess"; text: string | null; right: boolean }
  | { type: "end"; ending: Ending };

export type WolfMove =
  /** Done reading the word, or done talking. */
  | { t: "done"; phase: "word" | "talk" }
  | { t: "vote"; who: string }
  | { t: "guess"; text: string };

function open(state: WolfState, phase: Phase) {
  state.phase = phase;
  state.done = [];
  state.turn++;
}

function finish(state: WolfState, ending: Ending): WolfEvent {
  state.ending = ending;
  open(state, "over");
  return { type: "end", ending };
}

/** Marks `id` as done, and moves on once everybody is. */
function settle(state: WolfState, id: string): WolfEvent[] {
  state.done.push(id);
  return state.done.length < state.ids.length ? [] : moveOn(state);
}

function moveOn(state: WolfState): WolfEvent[] {
  if (state.phase === "word") {
    open(state, "talk");
    return [{ type: "talk" }];
  }
  if (state.phase === "talk") {
    open(state, "vote");
    return [{ type: "vote" }];
  }
  return accuse(state);
}

function accuse(state: WolfState): WolfEvent[] {
  const { ids, votes, wolves } = state;
  const count = (id: string) => Object.values(votes).filter((v) => v === id).length;
  const most = Math.max(...ids.map(count));
  const [who, tied] = ids.filter((id) => most > 0 && count(id) === most);
  state.accused = tied === undefined ? (who ?? null) : null;
  const wolf = state.accused !== null && wolves.includes(state.accused);
  const events: WolfEvent[] = [{ type: "count" }, { type: "accuse", who: state.accused, wolf }];
  if (!wolf) return [...events, finish(state, "escaped")];
  open(state, "guess");
  return events;
}

function answer(state: WolfState, text: string | null): WolfEvent[] {
  state.guess = text;
  const right = text !== null && state.words.people.some((spelling) => sameWord(spelling, text));
  return [{ type: "guess", text, right }, finish(state, right ? "comeback" : "caught")];
}

export const wolf: GameRules<WolfState, WolfView, WolfEvent> = {
  name: "ワードウルフ",
  summary: "1人だけ、みんなと違うお題。話しながら仲間はずれを探せ。自分かもしれない!",
  howTo: {
    goal: "仲間はずれ(ウルフ)を見つける。ウルフは隠れ通すか、みんなのお題を当てれば勝ち。",
    flow: [
      "全員にお題が配られる。1人(設定で2人)だけ違うお題",
      "お題そのものは言わずに、話し合ってウルフを探る",
      "時間になったら投票。いちばん票を集めた人が指名される",
      "ウルフが指名されても、みんなのお題を当てれば逆転勝ち",
    ],
  },
  icon: "🐺",
  bots: false,
  options: [
    { key: "talk", name: "話し合い", initial: 3, choices: [[2, "2分"], [3, "3分"], [5, "5分"], [0, "なし"]] },
    { key: "wolves", name: "オオカミの数", hint: "2人にするなら5人から", initial: 1, choices: [[1, "1人"], [2, "2人"]] },
  ],
  seats: ({ wolves }) => ({ min: wolves === 2 ? 5 : 3, max: 10 }),

  start(ids, options, { rng }) {
    const [people, wolves] = pickPair(rng);
    const state: WolfState = {
      ids: [...ids],
      wolves: shuffled(ids, rng).slice(0, options.wolves),
      words: { people, wolves },
      talkMs: options.talk * 60_000,
      phase: "word",
      done: [],
      votes: {},
      accused: null,
      guess: null,
      ending: null,
      turn: 0,
    };
    return { state, events: [{ type: "deal" }] };
  },

  move(state, id, move): WolfEvent[] | Refusal {
    const { t, phase, who, text } = (move ?? {}) as Partial<Record<string, unknown>>;
    const waited = wolf.waiting(state).includes(id);
    switch (t) {
      case "done":
        if (!waited || phase !== state.phase || (phase !== "word" && phase !== "talk")) return "tooLate";
        return settle(state, id);
      case "vote":
        if (!waited || state.phase !== "vote") return "tooLate";
        if (who === id || !state.ids.includes(who as string)) return "badMove";
        state.votes[id] = who as string;
        return settle(state, id);
      case "guess": {
        if (!waited || state.phase !== "guess") return "tooLate";
        const clean = cleanText(text, GUESS_LENGTH);
        return clean ? answer(state, clean) : "badMove";
      }
      default:
        return "badMove";
    }
  },

  act(state, id, _, late) {
    // One clock for the whole table: when the talk is over, it is over.
    if (late && state.phase === "talk") return moveOn(state);
    if (state.phase === "guess") return answer(state, null);
    if (state.phase === "vote") state.votes[id] = null;
    return settle(state, id);
  },

  waiting({ phase, ids, done, accused }) {
    if (phase === "over") return [];
    return phase === "guess" ? [accused!] : ids.filter((id) => !done.includes(id));
  },

  turn: ({ turn }) => turn,

  limit({ phase, talkMs }) {
    if (phase === "talk") return talkMs ? { ms: talkMs } : null;
    return { ms: phase === "word" ? READY_MS : phase === "vote" ? VOTE_MS : GUESS_MS, graceMs: 1500 };
  },

  track: ({ phase }) => (phase === "vote" || phase === "guess" ? "pinch" : "lobby"),

  eventMs(event) {
    switch (event.type) {
      case "deal":
        return 1600;
      case "talk":
      case "vote":
        return 1500;
      case "count":
        return 2200;
      case "accuse":
        return 2800;
      case "guess":
        return 2600;
      case "end":
        return 2200;
    }
  },

  result({ ending, ids, wolves }) {
    if (!ending) return null;
    return rank(
      ids.map((id) => {
        if (!wolves.includes(id)) return { id, points: ending === "caught" ? CATCH_POINTS : 0 };
        return { id, points: ending === "escaped" ? ESCAPE_POINTS : ending === "comeback" ? COMEBACK_POINTS : 0 };
      }),
    );
  },

  view(state, id) {
    const { phase, ids, wolves, words, done, votes, accused, guess, ending } = state;
    return {
      phase,
      word: ids.includes(id) ? (wolves.includes(id) ? words.wolves : words.people)[0] : null,
      done,
      vote: votes[id] ?? null,
      accused: phase === "guess" ? accused : null,
      truth: ending && { wolves, people: words.people[0], odd: words.wolves[0], votes, guess, ending },
    };
  },
};

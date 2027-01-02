import { type Company, type GameRules, rank, type Refusal } from "../../game/module.ts";
import { DARES, type Level, needsPartner } from "./dares.ts";
import { SPIN_MS } from "./wheel.ts";

/** Without a time limit, the others may move on once a dare has been open this long. */
export const SKIP_AFTER_MS = 30_000;

/** How often a dare comes from the chosen level itself, rather than a gentler one. */
const OWN_LEVEL_SHARE = 0.65;

export interface Dare {
  who: string;
  /** The second player, in dares that take one. */
  partner: string | null;
  /** With the partner's place still open; `readDare` fills in the name. */
  text: string;
}

export interface Tried extends Dare {
  done: boolean;
}

interface DareState {
  ids: string[];
  rounds: number;
  level: Level;
  limitMs: number;
  /** Null once the last one is settled. */
  dare: Dare | null;
  log: Tried[];
}

export interface DareView {
  /** 1-based. */
  round: number;
  rounds: number;
  /** In the order they sit around the wheel. */
  ids: string[];
  /**
   * Whoever the wheel is about to stop on, and for what. Phones have to know as
   * it starts, or they could not all stop together; the screen keeps quiet.
   */
  dare: Dare | null;
  log: Tried[];
}

/** Their own choice, out of time, or moved on without them. */
export type PassReason = "self" | "time" | "away";

export type DareEvent =
  | { type: "spin"; round: number }
  | { type: "done"; who: string }
  | { type: "pass"; who: string; why: PassReason }
  | { type: "end" };

export type DareMove = {
  /** `skip` is for the others, when nothing happens any more. */
  t: "done" | "pass" | "skip";
  round: number;
};

const oneOf = <T>(items: readonly T[], rng: () => number): T => items[Math.floor(rng() * items.length)];
const roundOf = (state: DareState) => Math.min(state.rounds, state.log.length + 1);

/** How often each player did what the wheel asked. */
export const pointsOf = (ids: readonly string[], log: readonly Tried[]) =>
  ids.map((id) => ({ id, points: log.filter((tried) => tried.who === id && tried.done).length }));

/** Whoever did the most, all of them when several did; nobody when nothing was done. */
export function boldest(ids: readonly string[], log: readonly Tried[]): string[] {
  const points = pointsOf(ids, log);
  const most = Math.max(...points.map((p) => p.points));
  return most > 0 ? points.filter((p) => p.points === most).map(({ id }) => id) : [];
}

function deal({ ids, level, log }: Pick<DareState, "ids" | "level" | "log">, { rng, isAway }: Company): Dare {
  const here = ids.filter((id) => !isAway(id));
  const seats = here.length ? here : ids;
  const picks = (id: string) => log.filter((tried) => tried.who === id).length;
  const fewest = Math.min(...seats.map(picks));
  const due = seats.filter((id) => picks(id) <= fewest + 1);
  // Somebody back from a long absence catches up, but not several times in a row.
  const last = log.at(-1)?.who;
  const catchingUp = due.length === 1 && due[0] === last && seats.length > 1;
  const who = oneOf(catchingUp ? seats.filter((id) => id !== last) : due, rng);

  const others = here.filter((id) => id !== who);
  const used = new Set(log.map((tried) => tried.text));
  const fresh = DARES.filter((d) => d.level <= level && !used.has(d.text) && (others.length > 0 || !needsPartner(d.text)));
  const gentler = fresh.filter((d) => d.level < level);
  const own = fresh.filter((d) => d.level === level);
  const { text } = oneOf(gentler.length && rng() >= OWN_LEVEL_SHARE ? gentler : own, rng);
  return { who, partner: needsPartner(text) ? oneOf(others, rng) : null, text };
}

/** Writes down how the open dare went, and spins for the next one. */
function settle(state: DareState, dare: Dare, outcome: DareEvent & { type: "done" | "pass" }, company: Company): DareEvent[] {
  state.log.push({ ...dare, done: outcome.type === "done" });
  if (state.log.length === state.rounds) {
    state.dare = null;
    return [outcome, { type: "end" }];
  }
  state.dare = deal(state, company);
  return [outcome, { type: "spin", round: roundOf(state) }];
}

export const dare: GameRules<DareState, DareView, DareEvent> = {
  name: "お題ルーレット",
  summary: "ルーレットが止まった人に、ちょっとしたお題が出る。やってもパスしてもOK。できたら1点!",
  howTo: {
    goal: "ルーレットで当たったお題に挑戦する。できたら1点。",
    flow: [
      "みんなの顔をルーレットが回り、だれか1人で止まる",
      "当たった人にお題が出る。声や表情、身ぶりでその場でできるものだけ",
      "できたら「やった!」。気分でなければ「パス」でOK",
      "ほかの人は応援しよう。決めた回数だけ回したら結果発表",
    ],
  },
  icon: "🎡",
  bots: false,
  options: [
    { key: "rounds", name: "ルーレットの回数", initial: 10, choices: [[5, "5回"], [10, "10回"], [15, "15回"]] },
    {
      key: "level",
      name: "お題の雰囲気",
      hint: "にぎやかにしても、ゆるめのお題が少しまざる",
      initial: 2,
      choices: [[1, "ゆるめ"], [2, "ふつう"], [3, "もりあがる"]],
    },
    {
      key: "seconds",
      name: "お題の時間",
      hint: "なしのときは、30秒たつとほかの人が先へ進められる",
      initial: 90,
      choices: [[60, "60秒"], [90, "90秒"], [0, "なし"]],
    },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, company) {
    const seats = { ids: [...ids], level: options.level as Level, log: [] };
    const state: DareState = {
      ...seats,
      rounds: options.rounds,
      limitMs: options.seconds * 1000,
      dare: deal(seats, company),
    };
    return { state, events: [{ type: "spin", round: 1 }] };
  },

  move(state, id, move, company): DareEvent[] | Refusal {
    const { dare, limitMs } = state;
    const { t, round } = (move ?? {}) as Partial<Record<string, unknown>>;
    if (!state.ids.includes(id)) return "notYourTurn";
    if ((t !== "done" && t !== "pass" && t !== "skip") || !Number.isInteger(round)) return "badMove";
    if (!dare || round !== roundOf(state)) return "tooLate";
    if ((id === dare.who) === (t === "skip")) return "notYourTurn";
    // The wheel is still turning.
    if (company.now < company.openedAt) return "tooEarly";
    if (t === "done") return settle(state, dare, { type: "done", who: id }, company);
    if (t === "pass") return settle(state, dare, { type: "pass", who: id, why: "self" }, company);
    if (limitMs || company.now < company.openedAt + SKIP_AFTER_MS) return "tooEarly";
    return settle(state, dare, { type: "pass", who: dare.who, why: "away" }, company);
  },

  act(state, id, company, late) {
    const { dare } = state;
    if (dare?.who !== id) return [];
    return settle(state, dare, { type: "pass", who: id, why: late ? "time" : "away" }, company);
  },

  waiting: ({ dare }) => (dare ? [dare.who] : []),
  // Everybody follows the same countdown. And a phone that alone knew it was
  // being waited for would chime, and give the wheel away as it starts.
  waitingSeenBy: ({ dare, ids }) => (dare ? [...ids] : []),
  turn: ({ log }) => log.length,
  limit: ({ limitMs }) => (limitMs ? { ms: limitMs, graceMs: 1500 } : null),
  track: () => "lobby",

  eventMs(event) {
    switch (event.type) {
      case "spin":
        return SPIN_MS;
      case "done":
        return 2000;
      case "pass":
        return 1400;
      case "end":
        return 2200;
    }
  },

  result: ({ dare, ids, log }) => (dare ? null : rank(pointsOf(ids, log))),

  view: (state) => ({
    round: roundOf(state),
    rounds: state.rounds,
    ids: state.ids,
    dare: state.dare,
    log: state.log,
  }),
};

import { type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { PROMPTS } from "./prompts.ts";

const GRACE_MS = 1500;
/** Long enough to laugh about it; names of the voters take longer to read. */
const SHOW_MS = 6000;
const OPEN_SHOW_MS = 8500;
/** From one group of bars to the next. */
export const STEP_MS = 650;

type Phase = "vote" | "show" | "over";

/** How one prompt went. */
export interface Outcome {
  prompt: string;
  /** Everyone seated, most votes first. */
  tally: { id: string; votes: number }[];
  /** Everyone with the most votes; empty when nobody voted. */
  winners: string[];
  /** Who voted for whom, only in a game that shows it. */
  votes: Record<string, string> | null;
}

interface LikelyState {
  ids: string[];
  /** The whole game, in order. */
  prompts: string[];
  /** The one being played. */
  index: number;
  phase: Phase;
  /** Zero for no time limit. */
  voteMs: number;
  /** Whether the reveal says who voted for whom. */
  open: boolean;
  /** This round's ballots; null for a seat the CPU covered. Gone once counted. */
  votes: Record<string, string | null>;
  log: Outcome[];
  turn: number;
}

export interface LikelyView {
  /** `bars` only ever exists on phones: the count is out, but not yet who won. */
  phase: Phase | "bars";
  /** 1-based. */
  number: number;
  count: number;
  prompt: string;
  /** Who has voted in this round. For whom is nobody's business. */
  voted: string[];
  /** You may end a vote that has no time limit. */
  canClose: boolean;
  /** This round, once it is counted. */
  outcome: Outcome | null;
  /** Every round, once the game is over. */
  review: Outcome[] | null;
}

export type LikelyEvent =
  | { type: "prompt"; number: number; last: boolean; prompt: string }
  | { type: "count" }
  | { type: "bars"; outcome: Outcome }
  | { type: "crown"; who: string[]; prompt: string }
  /** Nobody voted. */
  | { type: "none" }
  | { type: "end" };

export type LikelyMove =
  /** `round` is the `number` of the prompt it answers. */
  | { t: "vote"; round: number; who: string }
  | { t: "close"; round: number };

/** The vote counts below the winners', lowest first: the order in which the bars come out. */
export const stepsOf = (tally: Outcome["tally"]): number[] =>
  [...new Set(tally.map(({ votes }) => votes))].sort((a, b) => a - b).slice(0, -1);

const votersOf = ({ ids, votes }: LikelyState) => ids.filter((id) => typeof votes[id] === "string");

/** Seats the CPU covers never vote, so they do not count towards the half. */
function canClose(state: LikelyState, id: string): boolean {
  const { ids, phase, voteMs, votes } = state;
  const voters = votersOf(state);
  const voting = ids.filter((other) => votes[other] !== null);
  return phase === "vote" && !voteMs && voters.includes(id) && voters.length * 2 >= voting.length;
}

function ask(state: LikelyState, index: number): LikelyEvent[] {
  state.turn++;
  state.votes = {};
  if (index === state.prompts.length) {
    state.phase = "over";
    return [{ type: "end" }];
  }
  state.phase = "vote";
  state.index = index;
  return [{ type: "prompt", number: index + 1, last: index + 1 === state.prompts.length, prompt: state.prompts[index] }];
}

function count(state: LikelyState): LikelyEvent[] {
  const { ids, votes, prompts, index, open, log } = state;
  const prompt = prompts[index];
  const cast = votersOf(state).map((id) => [id, votes[id]!] as const);
  const tally = ids
    .map((id) => ({ id, votes: cast.filter(([, who]) => who === id).length }))
    .sort((a, b) => b.votes - a.votes);
  const winners = cast.length ? tally.filter((row) => row.votes === tally[0].votes).map(({ id }) => id) : [];
  const outcome: Outcome = { prompt, tally, winners, votes: open ? Object.fromEntries(cast) : null };
  log.push(outcome);
  if (!winners.length) return [{ type: "none" }, ...ask(state, index + 1)];
  state.phase = "show";
  state.votes = {};
  state.turn++;
  return [{ type: "count" }, { type: "bars", outcome }, { type: "crown", who: winners, prompt }];
}

/** Takes down a ballot, and counts once there is none left to wait for. */
function settle(state: LikelyState, id: string, who: string | null): LikelyEvent[] {
  state.votes[id] = who;
  return likely.waiting(state).length ? [] : count(state);
}

const showMs = ({ open }: LikelyState) => (open ? OPEN_SHOW_MS : SHOW_MS);

export const likely: GameRules<LikelyState, LikelyView, LikelyEvent> = {
  name: "誰が一番?",
  summary: "「一番〇〇なのは?」に、せーので投票。選ばれるほどおいしい! 票を集めて「話題の人」になろう。",
  howTo: {
    goal: "みんなの票をたくさん集めて「話題の人」になる。選ばれたら勝ち!",
    flow: [
      "「無人島で一番生き残りそうなのは?」のようなお題が出る",
      "ぴったりだと思う人に、全員が同時に投票。自分に入れてもOK",
      "票がいちばん多い人が、お題の称号をもらえる",
      "もらった1票が1点。最後に話題の人ランキングを発表",
    ],
  },
  icon: "🫵",
  bots: false,
  options: [
    { key: "rounds", name: "お題の数", initial: 5, choices: [[5, "5問"], [8, "8問"], [12, "12問"]] },
    {
      key: "time",
      name: "投票の時間",
      hint: "「なし」は、半分以上が投票したら締め切れる",
      initial: 30,
      choices: [[15, "15秒"], [30, "30秒"], [0, "なし"]],
    },
    {
      key: "open",
      name: "だれがだれに入れたか見せる",
      hint: "オフなら票の数だけ。だれの票かは最後まで秘密",
      initial: 0,
    },
  ],
  seats: () => ({ min: 3, max: 10 }),

  start(ids, options, { rng }) {
    const state: LikelyState = {
      ids: [...ids],
      prompts: shuffled(PROMPTS, rng).slice(0, options.rounds),
      index: 0,
      phase: "vote",
      voteMs: options.time * 1000,
      open: options.open === 1,
      votes: {},
      log: [],
      turn: 0,
    };
    return { state, events: ask(state, 0) };
  },

  move(state, id, move): LikelyEvent[] | Refusal {
    const { ids, phase, index, votes } = state;
    if (!ids.includes(id)) return "notYourTurn";
    const { t, round, who } = (move ?? {}) as Partial<Record<string, unknown>>;
    if ((t !== "vote" && t !== "close") || !Number.isInteger(round)) return "badMove";
    if (phase !== "vote" || round !== index + 1) return "tooLate";
    if (t === "close") return canClose(state, id) ? count(state) : "tooSoon";
    if (typeof who !== "string" || !ids.includes(who)) return "badMove";
    // Whoever comes back to a seat the CPU covered may still vote.
    if (typeof votes[id] === "string") return "voted";
    return settle(state, id, who);
  },

  act(state, id, _, late) {
    if (state.phase === "show") return ask(state, state.index + 1);
    // One clock for the whole table: whoever has not voted by now abstains.
    return late ? count(state) : settle(state, id, null);
  },

  waiting({ phase, ids, votes }) {
    if (phase === "over") return [];
    return phase === "show" ? ids : ids.filter((id) => !(id in votes));
  },

  // The countdown is everybody's, voted or not; the reveal only waits for the clock.
  waitingSeenBy: ({ phase, ids }) => (phase === "vote" ? ids : []),

  turn: ({ turn }) => turn,

  limit(state) {
    if (state.phase === "show") return { ms: showMs(state), silent: true };
    return state.phase === "vote" && state.voteMs ? { ms: state.voteMs, graceMs: GRACE_MS } : null;
  },

  // An empty seat must not cut the reveal short.
  lingerMs: (state) => (state.phase === "show" ? showMs(state) : 0),

  track: ({ index, prompts }) => (index + 1 === prompts.length ? "battle" : "lobby"),

  eventMs(event) {
    switch (event.type) {
      case "prompt":
        return 1700;
      case "count":
        return 1800;
      case "bars":
        return 700 + stepsOf(event.outcome.tally).length * STEP_MS;
      case "crown":
        return 2800;
      case "none":
        return 2200;
      case "end":
        return 2000;
    }
  },

  result({ phase, ids, log }) {
    if (phase !== "over") return null;
    const points = (id: string) => log.reduce((sum, { tally }) => sum + tally.find((row) => row.id === id)!.votes, 0);
    return rank(ids.map((id) => ({ id, points: points(id) })));
  },

  view(state, id) {
    const { phase, index, prompts, log } = state;
    return {
      phase,
      number: index + 1,
      count: prompts.length,
      prompt: prompts[index],
      voted: votersOf(state),
      canClose: canClose(state, id),
      outcome: phase === "show" ? log[index] : null,
      review: phase === "over" ? log : null,
    };
  },
};

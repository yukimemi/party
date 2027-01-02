import { type Company, type GameRules, rank, type Refusal, shuffled } from "../../game/module.ts";
import { castOf, MAX_PLAYERS, MIN_PLAYERS, type Role, type Side, sideOf } from "./roles.ts";

const ROLE_MS = 90_000;
const VOTE_MS = 60_000;
const VERDICT_MS = 40_000;
const NIGHT_MS = 60_000;
/** However quick everybody is, the night is no shorter than this. */
export const NIGHT_MIN_MS = 15_000;
/** Dawn only breaks on this beat, or a wolf's last tap would bring it on for all to see. */
export const NIGHT_BEAT_MS = 5_000;
const GRACE_MS = 1000;
/** Past the last beat, so that running out of time does not show in when dawn breaks. */
const NIGHT_GRACE_MS = 2000;

const VILLAGE_POINTS = 2;
const WOLVES_POINTS = 3;

/**
 * Waited for all night like a player nobody sits as, so that the room's clock
 * comes back to end it. Never shown to anybody.
 */
export const MOON = "moon";

type Phase = "role" | "talk" | "vote" | "verdict" | "night" | "over";
/** Who pointed at whom; null for nobody. */
export type Votes = Record<string, string | null>;

export interface Fallen {
  id: string;
  /** Attacked in the night that followed this day, or exiled on it. */
  day: number;
  how: "attacked" | "exiled";
}

export interface Night {
  /** Whom everybody picked, each for reasons of their own. */
  aims: Record<string, string>;
  attacked: string;
  /** Null when the knight stood in the way. */
  victim: string | null;
}

export interface Day {
  /** The vote, and the runoff if there was one. */
  ballots: Votes[];
  exiled: string | null;
  night: Night | null;
}

export interface JinrouState {
  ids: string[];
  roles: Record<string, Role>;
  alive: string[];
  fallen: Fallen[];
  /** 0 until the first morning. */
  day: number;
  days: Day[];
  phase: Phase;
  /** Who has finished with this phase. */
  done: string[];
  aims: Record<string, string>;
  votes: Votes;
  runoff: string[] | null;
  /** Somebody the seer knows from the start to be no wolf. */
  cleared: string | null;
  talkMs: number;
  guardTwice: boolean;
  /** Beats of this night gone by. */
  beats: number;
  winner: Side | null;
  turn: number;
}

export interface Finding {
  /** 0 is the night before the first morning. */
  day: number;
  who: string;
  wolf: boolean;
}

/** What a living player alone knows. */
export interface Self {
  role: Role;
  /** The other wolves, for a wolf. */
  mates: string[];
  /** Whom they are after right now. */
  mateAims: Record<string, string>;
  /** What the seer saw, or the medium heard. */
  findings: Finding[];
  /** Whom they picked last night. */
  lastAim: string | null;
  /** Tonight, whom a knight may not guard again. */
  barred: string | null;
}

/** For those this game has done away with, and for everybody once it is over. */
export interface Truth {
  roles: Record<string, Role>;
  days: Day[];
  cleared: string | null;
  /** Tonight, as it happens. */
  aims: Record<string, string>;
  settled: string[];
}

export interface JinrouView {
  /** `dawn` and `finale` exist on phones only, while their events play out. */
  phase: Phase | "dawn" | "finale";
  day: number;
  /** Which roles are about, whoever has them. */
  cast: Role[];
  alive: string[];
  fallen: Fallen[];
  /** At night, only yourself. */
  done: string[];
  /** Whom you picked tonight, or voted for. */
  pick: string | null;
  /** Who is left to vote for after a tie. */
  runoff: string[] | null;
  /** Today's votes, as far as they have been counted. */
  ballots: Votes[];
  self: Self | null;
  truth: Truth | null;
  winner: Side | null;
  /** The votes are being read out. */
  counting?: boolean;
  /** Who was found this morning. */
  news?: string | null;
}

export type JinrouEvent =
  | { type: "deal" }
  | { type: "dawn"; day: number }
  /** Null when everybody made it through the night, for whatever reason. */
  | { type: "news"; victim: string | null }
  | { type: "vote" }
  | { type: "count"; votes: Votes }
  | { type: "tie" }
  | { type: "exile"; who: string | null }
  | { type: "night"; day: number }
  | { type: "end"; winner: Side };

export type JinrouMove =
  | { t: "done"; phase: "role" | "talk" | "verdict" }
  /** Tonight's pick, free to change until dawn. Wolves see each other's. */
  | { t: "aim"; who: string }
  | { t: "settle" }
  | { t: "vote"; who: string; runoff: boolean };

const isWolf = (state: JinrouState, id: string) => state.roles[id] === "wolf";
const livingWolves = (state: JinrouState) => state.alive.filter((id) => isWolf(state, id));
const undone = ({ alive, done }: JinrouState) => alive.filter((id) => !done.includes(id));
const lastAim = ({ days }: JinrouState, id: string) => days.at(-2)?.night?.aims[id] ?? null;
const barredFor = (state: JinrouState, id: string) =>
  state.roles[id] === "knight" && !state.guardTwice ? lastAim(state, id) : null;

function open(state: JinrouState, phase: Phase) {
  state.phase = phase;
  state.done = [];
  state.turn++;
}

function fall(state: JinrouState, id: string, how: Fallen["how"]) {
  state.alive = state.alive.filter((other) => other !== id);
  state.fallen.push({ id, day: state.day, how });
}

/** Ends the game if a side has won, or goes on to `phase`. */
function settleOr(state: JinrouState, phase: Phase): JinrouEvent[] {
  const wolves = livingWolves(state).length;
  const winner = wolves === 0 ? "village" : wolves * 2 >= state.alive.length ? "wolves" : null;
  state.winner = winner;
  open(state, winner ? "over" : phase);
  return winner ? [{ type: "end", winner }] : [];
}

function beginDay(state: JinrouState) {
  state.day++;
  state.days.push({ ballots: [], exiled: null, night: null });
}

function moveOn(state: JinrouState, company: Company): JinrouEvent[] {
  switch (state.phase) {
    case "role":
      beginDay(state);
      open(state, "talk");
      return [{ type: "dawn", day: 1 }];
    case "talk":
      state.votes = {};
      open(state, "vote");
      return [{ type: "vote" }];
    case "vote":
      return count(state);
    case "verdict":
      state.aims = {};
      state.beats = 0;
      open(state, "night");
      return [{ type: "night", day: state.day }];
    case "night":
      return dawn(state, company);
    case "over":
      return [];
  }
}

function count(state: JinrouState): JinrouEvent[] {
  const today = state.days.at(-1)!;
  const votes = Object.fromEntries(state.alive.map((id) => [id, state.votes[id] ?? null]));
  today.ballots.push(votes);
  const events: JinrouEvent[] = [{ type: "count", votes }];
  const votesFor = (id: string) => Object.values(votes).filter((v) => v === id).length;
  const most = Math.max(1, ...state.alive.map(votesFor));
  const top = state.alive.filter((id) => votesFor(id) === most);
  if (top.length > 1 && !state.runoff) {
    state.runoff = top;
    state.votes = {};
    open(state, "vote");
    return [...events, { type: "tie" }];
  }
  const who = top.length === 1 ? top[0] : null;
  state.runoff = null;
  today.exiled = who;
  if (who) fall(state, who, "exiled");
  return [...events, { type: "exile", who }, ...settleOr(state, "verdict")];
}

/** Whom the wolves are after. One who is away leaves it to the other. */
function prey(state: JinrouState, company: Company): string[] {
  const wanted = (wolves: string[]) => [...new Set(wolves.flatMap((id) => state.aims[id] ?? []))];
  const wolves = livingWolves(state);
  const present = wanted(wolves.filter((id) => !company.isCpu(id)));
  return present.length ? present : wanted(wolves);
}

function dawn(state: JinrouState, company: Company): JinrouEvent[] {
  const { aims, alive } = state;
  const wanted = prey(state, company);
  // Somebody is always attacked: a quiet morning has to mean the knight was there.
  const among = wanted.length ? wanted : alive.filter((id) => !isWolf(state, id));
  const attacked = among[Math.floor(company.rng() * among.length)];
  const knight = alive.find((id) => state.roles[id] === "knight");
  const victim = knight !== undefined && aims[knight] === attacked ? null : attacked;
  state.days.at(-1)!.night = { aims: { ...aims }, attacked, victim };
  if (victim) fall(state, victim, "attacked");
  const ending = settleOr(state, "talk");
  if (!ending.length) beginDay(state);
  return [{ type: "dawn", day: ending.length ? state.day + 1 : state.day }, { type: "news", victim }, ...ending];
}

/** Lets the night go on for another beat, unless time is up or there is nothing left to wait for. */
function passMoon(state: JinrouState, company: Company): JinrouEvent[] {
  const overdue = NIGHT_MIN_MS + state.beats * NIGHT_BEAT_MS >= NIGHT_MS;
  if (overdue || (undone(state).length === 0 && prey(state, company).length < 2)) return dawn(state, company);
  state.beats++;
  return [];
}

function findingsOf(state: JinrouState, id: string): Finding[] {
  const { days, cleared, phase } = state;
  if (state.roles[id] === "seer") {
    const seen = days.flatMap(({ night }, i) => (night?.aims[id] ? [{ day: i + 1, who: night.aims[id] }] : []));
    return [...(cleared ? [{ day: 0, who: cleared }] : []), ...seen].map((f) => ({ ...f, wolf: isWolf(state, f.who) }));
  }
  if (state.roles[id] === "medium")
    return days.flatMap(({ exiled }, i) =>
      // Today's only speaks once night has fallen.
      exiled && (i + 1 < state.day || phase === "night") ? [{ day: i + 1, who: exiled, wolf: isWolf(state, exiled) }] : [],
    );
  return [];
}

function selfOf(state: JinrouState, id: string): Self {
  const mates = isWolf(state, id) ? state.ids.filter((other) => other !== id && isWolf(state, other)) : [];
  return {
    role: state.roles[id],
    mates,
    mateAims: Object.fromEntries(
      mates.flatMap((mate) => (state.phase === "night" && state.aims[mate] ? [[mate, state.aims[mate]]] : [])),
    ),
    findings: findingsOf(state, id),
    lastAim: lastAim(state, id),
    barred: state.phase === "night" ? barredFor(state, id) : null,
  };
}

/** The phases whose progress says something about somebody's role. */
const isHushed = ({ phase }: JinrouState) => phase === "role" || phase === "night";

export const jinrou: GameRules<JinrouState, JinrouView, JinrouEvent> = {
  name: "人狼",
  summary: "夜ごと村をおそう人狼を、昼の話し合いと投票で追放する。占い師や騎士の力がたより。お題は出ません",
  howTo: {
    goal: "村人は人狼を見つけ出し、人狼は正体を隠して村人を減らす。",
    flow: [
      "🌙 夜は、人狼がこっそり1人をおそう。ほかの人も、あやしい人を1人選ぶ",
      "☀️ 昼は、声を出して話し合い。人狼はだれだ?",
      "🗳️ 投票でいちばん票を集めた人を、村から追放する",
      "🏁 人狼がいなくなれば村の勝ち。人狼とほかの人が同じ数になれば人狼の勝ち",
    ],
  },
  icon: "🌕",
  bots: false,
  options: [
    { key: "talk", name: "話し合い", initial: 3, choices: [[2, "2分"], [3, "3分"], [5, "5分"]] },
    { key: "madman", name: "狂人", hint: "人狼の味方をする人間。4人と7人のときは出ません", initial: 1 },
    { key: "cleared", name: "初日の占い", hint: "占い師は、人狼でない人を1人知って始まる", initial: 1 },
    { key: "guardTwice", name: "騎士の連続護衛", hint: "2晩つづけて同じ人を守れる", initial: 0 },
  ],
  seats: () => ({ min: MIN_PLAYERS, max: MAX_PLAYERS }),

  start(ids, options, { rng }) {
    const cast = shuffled(castOf(ids.length, options.madman === 1), rng);
    const roles = Object.fromEntries(ids.map((id, i) => [id, cast[i]]));
    const harmless = ids.filter((id) => roles[id] !== "wolf" && roles[id] !== "seer");
    const state: JinrouState = {
      ids: [...ids],
      roles,
      alive: [...ids],
      fallen: [],
      day: 0,
      days: [],
      phase: "role",
      done: [],
      aims: {},
      votes: {},
      runoff: null,
      cleared: options.cleared ? shuffled(harmless, rng)[0] : null,
      talkMs: options.talk * 60_000,
      guardTwice: options.guardTwice === 1,
      beats: 0,
      winner: null,
      turn: 0,
    };
    return { state, events: [{ type: "deal" }] };
  },

  move(state, id, move, company): JinrouEvent[] | Refusal {
    const { t, phase, who, runoff } = (move ?? {}) as Partial<Record<string, unknown>>;
    if (!state.alive.includes(id)) return "notYourTurn";
    const isDone = state.done.includes(id);
    const target = state.alive.find((other) => other === who && other !== id);
    switch (t) {
      case "done":
        if (isDone || phase !== state.phase || (phase !== "role" && phase !== "talk" && phase !== "verdict")) return "tooLate";
        break;
      case "aim":
        if (state.phase !== "night") return "tooLate";
        if (!target || target === barredFor(state, id) || (isWolf(state, id) && isWolf(state, target))) return "badMove";
        state.aims[id] = target;
        return [];
      case "settle":
        if (isDone || state.phase !== "night") return "tooLate";
        if (!state.aims[id]) return "badMove";
        state.done.push(id);
        return [];
      case "vote":
        if (isDone || state.phase !== "vote" || runoff !== (state.runoff !== null)) return "tooLate";
        if (!target || (state.runoff && !state.runoff.includes(target))) return "badMove";
        state.votes[id] = target;
        break;
      default:
        return "badMove";
    }
    state.done.push(id);
    return undone(state).length ? [] : moveOn(state, company);
  },

  act(state, id, company, late) {
    if (id === MOON) return passMoon(state, company);
    // One clock for the whole table: when time is up, it is up for everybody.
    if (late) return moveOn(state, company);
    state.done.push(id);
    return state.phase === "night" || undone(state).length ? [] : moveOn(state, company);
  },

  waiting(state) {
    if (state.phase === "over") return [];
    return state.phase === "night" ? [...undone(state), MOON] : undone(state);
  },

  waitingSeenBy(state, id) {
    if (isHushed(state)) return undone(state).filter((other) => other === id);
    // Whoever is ready to vote still wants to see the time running.
    return state.phase === "talk" ? state.alive : undone(state);
  },

  turn: ({ turn }) => turn,

  limit({ phase, talkMs }, id) {
    if (id === MOON) return null;
    if (phase === "talk") return { ms: talkMs };
    if (phase === "night") return { ms: NIGHT_MS, graceMs: NIGHT_GRACE_MS };
    return { ms: phase === "role" ? ROLE_MS : phase === "vote" ? VOTE_MS : VERDICT_MS, graceMs: GRACE_MS };
  },

  lingerMs: ({ phase, beats }) => (phase === "night" ? NIGHT_MIN_MS + beats * NIGHT_BEAT_MS : 0),

  track: ({ phase }) => (phase === "talk" ? "jinrou.day" : phase === "vote" ? "pinch" : "jinrou.night"),
  isCue: ({ type }) => type === "dawn" || type === "vote" || type === "night",

  eventMs(event) {
    switch (event.type) {
      case "deal":
        return 2200;
      case "dawn":
        return 2800;
      case "news":
        return 4400;
      case "vote":
        return 1700;
      case "count":
        return 2600 + new Set(Object.values(event.votes)).size * 450;
      case "tie":
        return 2400;
      case "exile":
        return 3400;
      case "night":
        return 2600;
      case "end":
        return 4200;
    }
  },

  // The sunrise is a scene of its own, and plays out before the talk begins.
  showAt: (_, events) => (events.some(({ type }) => type === "dawn") ? "end" : "last"),

  result({ winner, ids, roles }) {
    if (!winner) return null;
    const prize = winner === "wolves" ? WOLVES_POINTS : VILLAGE_POINTS;
    return rank(ids.map((id) => ({ id, points: sideOf(roles[id]) === winner ? prize : 0 })));
  },

  view(state, id) {
    const { phase, day, roles, alive, fallen, done, aims, votes, runoff, days, cleared, winner } = state;
    const living = alive.includes(id);
    // Never for somebody without a seat, or a second browser would tell a player everything.
    const initiated = phase === "over" || (state.ids.includes(id) && !living);
    return {
      phase,
      day,
      cast: castOf(state.ids.length, Object.values(roles).includes("madman")),
      alive,
      fallen,
      done: isHushed(state) ? done.filter((other) => other === id) : done,
      pick: (phase === "night" ? aims[id] : phase === "vote" ? votes[id] : null) ?? null,
      runoff,
      ballots: days.at(-1)?.ballots ?? [],
      self: living ? selfOf(state, id) : null,
      truth: initiated ? { roles, days, cleared, aims: phase === "night" ? aims : {}, settled: done } : null,
      winner,
    };
  },
};

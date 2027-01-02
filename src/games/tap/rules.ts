import { type Company, type GameRules, type Limit, type Options, rank, type Refusal, shuffled } from "../../game/module.ts";

export type Kind = "mash" | "just" | "rhythm";

export const KINDS: readonly Kind[] = ["mash", "just", "rhythm"];

/** How long the mashing lasts. */
export const MASH_MS = 5000;
/** Presses closer together than this are one press, or no finger at all. */
export const MIN_GAP_MS = 45;
/** Past the target, how long a press still counts. */
export const JUST_OVER_MS = 3000;
/** The clock on screen goes out this long into a "just" round. */
export const JUST_HIDE_MS = 1500;
/** Beats heard before the ones to press along to, which are silent. */
export const COUNT_IN = 4;
export const BEATS = 8;
/** More than any finger can press in one round. */
export const MAX_TAPS = 200;
/** What the start of a round holds the stage for: its name, then 3, 2, 1. */
export const ROUND_MS = 4500;
/** Time past the end of a round for a phone to hand in what it pressed. */
export const GRACE_MS = 2000;
const SHOW_MS = 5000;

type Phase = "intro" | "play" | "show" | "over";

export interface Round {
  kind: Kind;
  /** When to press in a "just" round, counted from the start. */
  targetMs: number;
  /** The beat of a "rhythm" round. */
  beatMs: number;
}

export interface Settled extends Round {
  /**
   * Presses for "mash", the signed miss for "just", the average miss for
   * "rhythm". Null for nobody pressing.
   */
  values: Record<string, number | null>;
  places: Record<string, number>;
  gained: Record<string, number>;
}

interface TapState {
  /** Server time the match started, which tells it apart from an abandoned one. */
  match: number;
  ids: string[];
  rounds: Round[];
  index: number;
  phase: Phase;
  /** What everyone pressed this round, in milliseconds from its start. */
  taps: Record<string, number[]>;
  log: Settled[];
  scores: Record<string, number>;
  /** How long the event that opened this phase holds the stage. */
  leadMs: number;
  turn: number;
}

export interface TapView {
  /** To be handed back with what was pressed. */
  match: number;
  phase: Phase;
  /** 1-based. */
  number: number;
  count: number;
  /** Null before the first round. */
  round: Round | null;
  /** The phase's own clock starts this long after `turnAt`. */
  leadMs: number;
  /** Whether what you pressed this round is in. */
  done: boolean;
  scores: Record<string, number>;
  /** Once the round is over. */
  settled: Settled | null;
  /** Every round, once the game is over. */
  review: Settled[] | null;
}

export type TapEvent =
  | { type: "open"; count: number }
  | { type: "round"; number: number; last: boolean; kind: Kind }
  | { type: "result"; kind: Kind; winners: string[] }
  | { type: "end" };

/**
 * `ms` is every press, in milliseconds from the start of round `round`
 * (1-based) of the match started at `match`. Times are relative, so only
 * these two can tell a late hand-in for another round from one for this.
 */
export type TapMove = {
  t: "taps";
  match: number;
  round: number;
  ms: number[];
  /** How many holds of the round the times leave out. */
  holds: number;
};

/** How long a round takes, from its start. */
export function windowOf({ kind, targetMs, beatMs }: Round): number {
  switch (kind) {
    case "mash":
      return MASH_MS;
    case "just":
      return targetMs + JUST_OVER_MS;
    case "rhythm":
      return (COUNT_IN + BEATS) * beatMs;
  }
}

/** When each silent beat falls, from the start of the round. */
export const beatsOf = ({ beatMs }: Round) => Array.from({ length: BEATS }, (_, i) => (COUNT_IN + i) * beatMs);

/** Presses that a finger could actually have made. */
export function countMash(ms: readonly number[]): number {
  let count = 0;
  let last = -Infinity;
  for (const t of ms)
    if (t - last >= MIN_GAP_MS) {
      count++;
      last = t;
    }
  return count;
}

/**
 * The average miss over the silent beats. Each press goes to its nearest beat;
 * a beat nobody pressed for, and every press after a beat's first, count as
 * half a beat off.
 */
function rhythmMiss(round: Round, ms: readonly number[]): number | null {
  const half = round.beatMs / 2;
  const beats = beatsOf(round);
  const best: number[] = beats.map(() => half);
  let extra = 0;
  const pressed = new Set<number>();
  for (const t of ms) {
    if (t < beats[0] - half) continue;
    const i = Math.max(0, Math.min(BEATS - 1, Math.round(t / round.beatMs) - COUNT_IN));
    if (pressed.has(i)) extra++;
    pressed.add(i);
    best[i] = Math.min(best[i], Math.abs(t - beats[i]));
  }
  if (!pressed.size) return null;
  return Math.round((best.reduce((a, b) => a + b, 0) + extra * half) / BEATS);
}

export function valueOf(round: Round, ms: readonly number[]): number | null {
  switch (round.kind) {
    case "mash":
      return ms.length ? countMash(ms) : null;
    case "just":
      return ms.length ? Math.round(ms[0] - round.targetMs) : null;
    case "rhythm":
      return rhythmMiss(round, ms);
  }
}

/** Bigger is better. */
const goodness = (kind: Kind, value: number | null) =>
  value === null ? -Infinity : kind === "mash" ? value : -Math.abs(value);

/**
 * Mixed, every kind comes once in each run of three, so the first three rounds
 * show them all; where two runs meet, the same kind never comes twice in a row.
 */
function kindsOf({ rounds, kind }: Options, rng: () => number): Kind[] {
  if (kind) return Array.from({ length: rounds }, () => KINDS[kind - 1]);
  const out: Kind[] = [];
  while (out.length < rounds) {
    const bag = shuffled(KINDS, rng);
    if (bag[0] === out.at(-1)) [bag[0], bag[1]] = [bag[1], bag[0]];
    out.push(...bag);
  }
  return out.slice(0, rounds);
}

const draft = (options: Options, rng: () => number): Round[] =>
  kindsOf(options, rng).map((kind) => ({
    kind,
    targetMs: 3000 + Math.floor(rng() * 41) * 100,
    beatMs: Math.round(60_000 / (80 + Math.floor(rng() * 61))),
  }));

const round = ({ rounds, index }: TapState) => rounds[index];

/** Moves on to `phase`, which starts once the last of `events` has played. */
function open(state: TapState, phase: Phase, ...events: TapEvent[]): TapEvent[] {
  state.phase = phase;
  state.leadMs = tap.eventMs(events.at(-1)!);
  state.taps = {};
  state.turn++;
  return events;
}

function next(state: TapState, index: number): TapEvent[] {
  if (index === state.rounds.length) return open(state, "over", { type: "end" });
  state.index = index;
  return open(state, "play", {
    type: "round",
    number: index + 1,
    last: index + 1 === state.rounds.length,
    kind: state.rounds[index].kind,
  });
}

function settle(state: TapState): TapEvent[] {
  const { ids, taps, scores } = state;
  const current = round(state);
  const values = Object.fromEntries(ids.map((id) => [id, valueOf(current, taps[id] ?? [])]));
  const standings = rank(ids.map((id) => ({ id, points: goodness(current.kind, values[id]) })));
  const places = Object.fromEntries(standings.map(({ id, place }) => [id, place]));
  const gained = Object.fromEntries(ids.map((id) => [id, values[id] === null ? 0 : ids.length - places[id]]));
  for (const id of ids) scores[id] += gained[id];
  state.log.push({ ...current, values, places, gained });
  const winners = ids.filter((id) => values[id] !== null && places[id] === 1);
  return open(state, "show", { type: "result", kind: current.kind, winners });
}

/** Hands in `ms`, or settles the round if that was the last one missing. */
function record(state: TapState, id: string, ms: number[]): TapEvent[] {
  state.taps[id] = ms;
  return state.ids.every((other) => other in state.taps) ? settle(state) : [];
}

function submit(
  state: TapState,
  id: string,
  { match, round: number, ms, holds }: Partial<Record<string, unknown>>,
  company: Company,
): TapEvent[] | Refusal {
  const { now, openedAt } = company;
  if (
    typeof match !== "number" ||
    !Number.isInteger(number) ||
    !Number.isInteger(holds) ||
    (holds as number) > company.holds ||
    !Array.isArray(ms) ||
    ms.length > MAX_TAPS ||
    !ms.every((t, i) => typeof t === "number" && Number.isFinite(t) && (i === 0 || t >= ms[i - 1]))
  )
    return "badMove";
  if (
    state.phase !== "play" ||
    match !== state.match ||
    number !== state.index + 1 ||
    id in state.taps ||
    now < openedAt
  )
    return "tooLate";
  // Timed before the phone heard of a hold: some of it may have been pressed
  // while the room stood still. It is sent again, timed afresh.
  if ((holds as number) < company.holds) return "missedHold";
  // Nobody can claim a press that is still to come.
  const upTo = Math.min(windowOf(round(state)), now - openedAt);
  return record(state, id, (ms as number[]).map((t) => Math.max(0, Math.min(upTo, t))));
}

/** Around zero, as a hand would be. */
const wobble = (rng: () => number, size: number) => (rng() + rng() - 1) * size;

/** What a CPU presses: quick enough to beat, but not always. */
function cpuTaps(current: Round, rng: () => number): number[] {
  switch (current.kind) {
    case "mash": {
      const gap = 1000 / (6 + rng() * 3);
      const out: number[] = [];
      for (let t = 120 + rng() * 200; t < MASH_MS; t += gap * (0.8 + rng() * 0.4)) out.push(Math.round(t));
      return out;
    }
    case "just":
      return [Math.max(0, Math.round(current.targetMs + wobble(rng, 300)))];
    case "rhythm":
      return beatsOf(current)
        .filter(() => rng() > 0.05)
        .map((t) => Math.round(t + wobble(rng, 60)));
  }
}

function limitOf(state: TapState): Required<Limit> {
  switch (state.phase) {
    case "play":
      // The phones draw their own clock.
      return { ms: windowOf(round(state)), graceMs: GRACE_MS, silent: true };
    case "show":
      return { ms: SHOW_MS, graceMs: 0, silent: true };
    default:
      return { ms: 0, graceMs: 0, silent: true };
  }
}

export const tap: GameRules<TapState, TapView, TapEvent> = {
  name: "連打・タイミング",
  summary: "連打に、ぴったり何秒、リズムキープ。全員いっせいに押して、指先で勝負!",
  howTo: {
    goal: "全員いっせいにボタンを押して、うまく押せた順に点が入る。",
    flow: [
      "「連打」は、5秒間でいちばん多く押した人が勝ち",
      "「ぴったり」は、決められた秒数になったと思った瞬間に1回押す",
      "「リズム」は、4拍きいたら、音が消えても同じテンポで8回押す",
      "押した時刻で決まるので、通信が遅くても不利にならない",
    ],
  },
  icon: "⏱️",
  bots: true,
  takeover: true,
  options: [
    { key: "rounds", name: "回数", initial: 5, choices: [[3, "3回"], [5, "5回"], [8, "8回"]] },
    {
      key: "kind",
      name: "種目",
      initial: 0,
      choices: [[0, "まぜる"], [1, "連打"], [2, "ぴったり"], [3, "リズム"]],
    },
  ],
  seats: () => ({ min: 2, max: 10 }),

  start(ids, options, { rng, now }) {
    const event: TapEvent = { type: "open", count: options.rounds };
    const state: TapState = {
      match: now,
      ids: [...ids],
      rounds: draft(options, rng),
      index: 0,
      phase: "intro",
      taps: {},
      log: [],
      scores: Object.fromEntries(ids.map((id) => [id, 0])),
      leadMs: tap.eventMs(event),
      turn: 0,
    };
    return { state, events: [event] };
  },

  move(state, id, move, company) {
    const fields = (move ?? {}) as Partial<Record<string, unknown>>;
    return fields.t === "taps" ? submit(state, id, fields, company) : "badMove";
  },

  act(state, id, { rng, isCpu }) {
    switch (state.phase) {
      case "intro":
        return next(state, 0);
      case "play":
        // Whoever never handed anything in pressed nothing.
        return record(state, id, isCpu(id) ? cpuTaps(round(state), rng) : []);
      case "show":
        return next(state, state.index + 1);
      default:
        return [];
    }
  },

  waiting({ phase, ids, taps }) {
    if (phase === "over") return [];
    return phase === "play" ? ids.filter((id) => !(id in taps)) : ids;
  },

  // Who is done already says when they pressed.
  waitingSeenBy: () => [],

  turn: ({ turn }) => turn,

  limit: limitOf,

  // A CPU hands in after the round, as a phone does.
  lingerMs: (state) => limitOf(state).ms,

  track: (state) => (state.phase === "play" && round(state).kind === "rhythm" ? "tap.hush" : "battle"),

  eventMs(event) {
    switch (event.type) {
      case "open":
        return 1900;
      case "round":
        return ROUND_MS;
      case "result":
        return 1700;
      case "end":
        return 1000;
    }
  },

  result({ phase, ids, scores }) {
    return phase === "over" ? rank(ids.map((id) => ({ id, points: scores[id] }))) : null;
  },

  view(state, id) {
    const { match, phase, index, rounds, log, taps, scores, leadMs } = state;
    return {
      match,
      phase,
      number: index + 1,
      count: rounds.length,
      round: phase === "intro" ? null : round(state),
      leadMs,
      done: id in taps,
      scores,
      settled: phase === "show" ? log.at(-1)! : null,
      review: phase === "over" ? log : null,
    };
  },
};

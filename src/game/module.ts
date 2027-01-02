import type { Track } from "../games/songs.ts";

/** Why a game turned a move down. Each game words its own reasons in its screen. */
export type Refusal = string;

/** A setting the host picks in the lobby. */
export interface OptionInfo {
  key: string;
  name: string;
  hint?: string;
  initial: number;
  /** Left out for an on/off switch, which is 1 or 0. */
  choices?: readonly (readonly [value: number, label: string])[];
  /** Heading to list it under. */
  group?: string;
  /** The setting does nothing unless this holds. */
  needs?: (options: Options) => boolean;
}

export type Options = Readonly<Record<string, number>>;

export interface Standing {
  id: string;
  points: number;
  /** 1-based; equals may share one. */
  place: number;
}

/** What a game may ask about the room it is played in. */
export interface Company {
  rng: () => number;
  /** Server time of this call. */
  now: number;
  /**
   * When the choice on the table opened, time on hold left out. Still to come
   * while events play out.
   */
  openedAt: number;
  /** How many times the room has been on hold since the choice on the table came up. */
  holds: number;
  /** Nobody is holding this seat's phone: a CPU, or one covering for somebody. */
  isCpu(id: string): boolean;
  /** As above, or the phone has only just dropped off. */
  isAway(id: string): boolean;
}

/** When a choice is made for a player who has not. */
export interface Limit {
  ms: number;
  /** Time past the deadline for what the phone hands in at the last second. */
  graceMs?: number;
  /** Not worth a countdown on screen. */
  silent?: boolean;
}

/**
 * One game, as the room server sees it. The room owns seats, the clock,
 * pausing and disconnections; a game only says who it is waiting for, and what
 * happens when they move or fail to. `State` is plain JSON, changed in place.
 */
export interface GameRules<State, View extends object, Event extends { type: string }> {
  name: string;
  /** One line under the name in the lobby. */
  summary: string;
  /** The one-screen rules shown to first-time players. Japanese, each step short. */
  howTo: { goal: string; flow: readonly string[] };
  icon: string;
  /** Whether the CPU can sit in from the start. */
  bots: boolean;
  /** Somebody who arrives during a round takes over a CPU's seat, rather than wait. */
  takeover?: boolean;
  /** Whether a seat still has anything to play for; nobody is put in one that has not. Every seat, when left out. */
  inPlay?(state: State, id: string): boolean;
  options: readonly OptionInfo[];
  seats(options: Options): { min: number; max: number };

  /** `previous` is the last finished round of this game, best first. */
  start(
    ids: readonly string[],
    options: Options,
    company: Company,
    previous: readonly string[] | null,
  ): { state: State; events: Event[] };
  /** `move` comes straight off the wire. Must leave `state` alone when it refuses. */
  move(state: State, id: string, move: unknown, company: Company): Event[] | Refusal;
  /**
   * Whether an accepted move only shows something for the moment, like a finger
   * resting on a card. Phones see it at once, but it is not worth a write to
   * storage, so nothing may depend on it having lasted.
   */
  isFleeting?(state: State, move: unknown): boolean;
  /** A move for somebody the CPU plays for, or who ran `late`. */
  act(state: State, id: string, company: Company, late: boolean): Event[];

  /** Everyone the game cannot go on without. */
  waiting(state: State): string[];
  /** Who of those `id` may know about. Everyone, when left out. */
  waitingSeenBy?(state: State, id: string): string[];
  /** Changes with every fresh choice, which restarts the clock. Interjections leave it. */
  turn(state: State): number;
  /** Null for as long as it takes. */
  limit(state: State, id: string): Limit | null;
  /** Extra time a CPU leaves people to cut in before it moves. */
  lingerMs?(state: State): number;
  track(state: State): Track;
  /** Whether the music changes on this event, rather than along with the new state. */
  isCue?(event: Event): boolean;
  /** How long an event holds the stage before the next one starts. */
  eventMs(event: Event): number;
  /** When the new state appears: with the first event, the last, or after all of them. */
  showAt?(state: State, events: readonly Event[]): "first" | "last" | "end";
  /** Set once the round is over. */
  result(state: State): Standing[] | null;
  /** What `id` may see. The secrecy boundary of the game. */
  view(state: State, id: string): View;
}

export const defaultsOf = (infos: readonly OptionInfo[]): Options =>
  Object.fromEntries(infos.map(({ key, initial }) => [key, initial]));

/** Takes over the values of `patch` that are on offer, and nothing else. */
export function mergeOptions(infos: readonly OptionInfo[], options: Options | undefined, patch: unknown): Options {
  const wanted = new Map<string, unknown>(Object.entries(patch ?? {}));
  return Object.fromEntries(
    infos.map(({ key, initial, choices }) => {
      const value = wanted.get(key);
      const offered = choices ? choices.some(([v]) => v === value) : value === 0 || value === 1;
      return [key, offered ? (value as number) : (options?.[key] ?? initial)];
    }),
  );
}

/** Ranks by points, with equals sharing a place. */
export const rank = (points: readonly { id: string; points: number }[]): Standing[] =>
  points
    .map((p) => ({ ...p, place: 1 + points.filter((other) => other.points > p.points).length }))
    .sort((a, b) => a.place - b.place);

export function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

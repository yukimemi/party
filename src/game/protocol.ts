import type { Events, GameId, Tables } from "../games/registry.ts";
import type { Track } from "../games/songs.ts";
import type { Options, Refusal } from "./module.ts";

export const MAX_PLAYERS = 10;
export const NAME_LENGTH = 8;
export const AVATARS = [
  "🦁", "🐯", "🐼", "🦊", "🐸", "🐙", "🦄", "🐲",
  "🐧", "🐰", "🐻", "🦖", "👑", "🥷", "🤖", "👻",
] as const;
export const BGM_MODES = ["ensemble", "unison", "host"] as const;

export type BgmMode = (typeof BGM_MODES)[number];

export interface Profile {
  name: string;
  avatar: string;
}

export interface PlayerView extends Profile {
  id: string;
  bot: boolean;
  connected: boolean;
  /** The CPU is covering for a disconnected human. */
  auto: boolean;
  /** Sitting out until the next round starts. */
  waiting: boolean;
  /** Points over every round of every game so far. */
  points: number;
  /** Points won in the round just finished. */
  earned: number;
  /** 1-based place once the round is over; equal points share one. */
  place: number | null;
}

export type TableOf<Id extends GameId> = { game: Id } & Tables[Id];
type AnyTable = { [Id in GameId]: TableOf<Id> }[GameId];

export interface RoomView {
  code: string;
  you: string;
  host: string;
  phase: "lobby" | "play" | "result";
  /** Which round of `game` this is, in this room. */
  round: number;
  players: PlayerView[];
  /** The game on the table, or the one picked for next time. */
  game: GameId;
  options: Options;
  bgmMode: BgmMode;
  bgm: { track: Track; startAt: number };
  /** Set while the round is on hold. */
  paused: { by: string } | null;
  /** Your place in the phone orchestra; `size` 0 means you are silent. */
  orchestra: { index: number; size: number };
  table: AnyTable | null;
  /** Everyone the table is waiting for. */
  waitingFor: string[];
  /** Changes whenever a fresh choice opens. */
  turn: number;
  /** Server time the current turn appeared on stage. */
  turnAt: number | null;
  /** Server time the current choice times out. */
  deadline: number | null;
}

/** What happens on stage, and the server time it does. */
export type TimedEvent<Id extends GameId = GameId> = Events[Id] & { at: number };

/** One phone's turn to chirp for the listener. */
export interface TuningSlot {
  id: string;
  at: number;
}

/** Why the listener could not place a phone. */
export type TuningFault = "unheard" | "unsteady";

export type ClientMessage =
  /** `games` lists what this build can show; builds from before it leave it out. */
  | { t: "hello"; token: string; name: string; avatar: string; games?: readonly string[] }
  | { t: "ping"; c: number }
  | { t: "sound"; on: boolean }
  /** `options` belong to `game`, or to the one already picked. */
  | { t: "settings"; game?: GameId; options?: Options; bgmMode?: BgmMode }
  | { t: "addBot" }
  | { t: "remove"; id: string }
  | { t: "start" }
  /** Back to the lobby, abandoning the round if one is running. */
  | { t: "lobby" }
  | { t: "pause" }
  | { t: "resume" }
  /** Only the game on the table knows what is in `move`. */
  | { t: "move"; move: unknown }
  | { t: "soundcheck" }
  /** This phone's microphone is open; have everyone chirp in turn. */
  | { t: "tune" }
  /** What the listener worked out: ms each phone should play earlier. */
  | { t: "tuned"; shifts: Record<string, number>; faults: Record<string, TuningFault> }
  | { t: "leave" };

export type Denial =
  // Any string, but editors still offer the ones below.
  | (Refusal & {})
  | "notYourTurn"
  | "roomFull"
  | "noRoom"
  | "removed"
  | "notHost"
  | "tooFew"
  | "paused"
  | "playing"
  | "tuning"
  /** Some phone still runs a build that cannot show that game. */
  | "outdated"
  | "badMessage";

export type ServerMessage =
  | { t: "pong"; c: number; s: number }
  /** Run each event at its `at`, then show `view` at `applyAt`. */
  | { t: "state"; view: RoomView; events: TimedEvent[]; applyAt: number }
  | { t: "soundcheck"; at: number }
  | { t: "tune"; listener: string; slots: TuningSlot[]; endsAt: number }
  /** `shift` is null when this phone could not be compared; `fault` is set if it was the reason. */
  | {
      t: "tuned";
      shift: number | null;
      fault: TuningFault | null;
      faults: { name: string; fault: TuningFault }[];
    }
  | { t: "denied"; reason: Denial };

/** Head start that lets every phone hear about an event before it plays. */
export const LEAD_MS = 280;

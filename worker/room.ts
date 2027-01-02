import { type Company, type Limit, mergeOptions, type Options } from "../src/game/module.ts";
import {
  AVATARS,
  BGM_MODES,
  type BgmMode,
  type ClientMessage,
  type Denial,
  LEAD_MS,
  MAX_PLAYERS,
  NAME_LENGTH,
  type PlayerView,
  type RoomView,
  type TimedEvent,
  type TuningFault,
  type TuningSlot,
} from "../src/game/protocol.ts";
import { type AnyGame, GAME_IDS, type GameEvent, type GameId, gameOf } from "../src/games/registry.ts";
import type { Track } from "../src/games/songs.ts";

/** How long after a phone was last heard from the CPU steps in for it. */
const DROPPED_MS = 60_000;
/** Room for one late chirp before the next phone's. */
const TUNING_SLOT_MS = 1300;
/** Two rounds have to agree; the third is for whatever drowned one out. */
const TUNING_ROUNDS = 3;
/** How long the listener may take to work out the result. */
const TUNING_GRACE_MS = 10_000;
const BOT_NAMES = ["タロウ", "ハナコ", "ゴン", "モモ", "キング", "ミケ", "ハチ", "クロ", "サクラ"];

interface Player {
  id: string;
  /** Null for bots. Never leaves the server. */
  token: string | null;
  name: string;
  avatar: string;
  connected: boolean;
  droppedAt: number;
  auto: boolean;
  /** Left mid-round; the seat goes away when the round ends. */
  leaving: boolean;
  sound: boolean;
  /** Games keep score in units of their own. */
  points: Partial<Record<GameId, number>>;
  /** The last round this player had a seat in. */
  seatedIn: number;
}

/** The round on the table, or the one that just ended. */
interface Play {
  game: GameId;
  options: Options;
  ids: string[];
  /** Only its game can read it. */
  state: unknown;
  /** When the current turn appears on stage, before any input delay. Time on hold moves it along. */
  turnAt?: number;
  /** The holds that moved `turnAt` along. */
  holds?: { at: number; ms: number }[];
  /** When the current choice opened, and how long a CPU mulls it over. */
  openedAt: number;
  thinkMs: number;
}

/** Plain JSON, stored whole after every change. */
export interface RoomState {
  code: string;
  nextId: number;
  host: string | null;
  players: Player[];
  game: GameId;
  options: Partial<Record<GameId, Options>>;
  bgmMode: BgmMode;
  bgm: { track: Track; startAt: number };
  /** Rounds started, over every game. */
  round: number;
  /** The same for each game, which is what players count by. */
  rounds: Partial<Record<GameId, number>>;
  play: Play | null;
  /** The last finished round of each game, best first. */
  orders: Partial<Record<GameId, string[]>>;
  /** When the last scheduled event finishes on every phone. */
  busyUntil: number;
  /** The latest staged update, for phones joining before its cues have played. */
  pending?: Update;
  paused: { by: string; at: number } | null;
  /** The tuning run in progress; only its listener may report a result. */
  tuning: { listener: string; phones: string[]; endsAt: number } | null;
}

export interface Update {
  events: TimedEvent[];
  applyAt: number;
  /** Need not survive the room going to sleep. */
  fleeting?: boolean;
}

export const createRoom = (code: string, now: number): RoomState => ({
  code,
  nextId: 1,
  host: null,
  players: [],
  game: GAME_IDS[0],
  options: {},
  bgmMode: "ensemble",
  bgm: { track: "lobby", startAt: now },
  round: 0,
  rounds: {},
  play: null,
  orders: {},
  busyUntil: 0,
  paused: null,
  tuning: null,
});

export function restoreRoom(stored: Partial<RoomState> & Pick<RoomState, "code">): RoomState {
  const room = { ...createRoom(stored.code, 0), ...stored };
  // Before per-game counts, drawing was the only game.
  if (stored.rounds === undefined) room.rounds = room.round > 0 ? { draw: room.round } : {};
  return room;
}

const resultOf = ({ play }: RoomState) => play && gameOf(play.game).result(play.state);
const isRunning = (room: RoomState) => room.play !== null && !resultOf(room);
const isPlaying = ({ play }: RoomState, id: string) => play?.ids.includes(id) ?? false;
const optionsFor = (room: RoomState, game: GameId) => mergeOptions(gameOf(game).options, room.options[game], null);

/** Whoever can press the host's buttons right now. */
const actingHost = (room: RoomState) =>
  room.players.find((p) => p.id === room.host && p.connected) ??
  room.players.find((p) => p.connected);

function companyOf(room: RoomState, rng: () => number, now: number, openedAt: number, holds = 0): Company {
  const isCpu = (id: string) => {
    const player = room.players.find((p) => p.id === id);
    return !player || player.token === null || player.auto;
  };
  return {
    rng,
    now,
    openedAt,
    holds,
    isCpu,
    isAway: (id) => isCpu(id) || !room.players.find((p) => p.id === id)!.connected,
  };
}

/** Puts events on the shared clock, one after another. */
function schedule(room: RoomState, game: AnyGame, events: readonly GameEvent[], now: number): TimedEvent[] {
  if (!events.length) return [];
  let at = Math.max(now + LEAD_MS, room.busyUntil);
  const timed = events.map((event) => {
    const entry = { ...event, at };
    at += game.eventMs(event);
    return entry;
  });
  room.busyUntil = at;
  return timed;
}

function setTrack(room: RoomState, track: Track, startAt: number) {
  if (room.bgm.track !== track) room.bgm = { track, startAt };
}

function newPlayer(room: RoomState, who: Pick<Player, "token" | "name" | "avatar">): Player {
  const player: Player = {
    id: `p${room.nextId++}`,
    ...who,
    connected: false,
    droppedAt: 0,
    auto: false,
    leaving: false,
    sound: who.token !== null,
    points: {},
    seatedIn: 0,
  };
  room.players.push(player);
  return player;
}

/** A CPU in a seat worth taking over. */
function cpuInPlay({ players, play }: RoomState): Player | undefined {
  const game = gameOf(play!.game);
  return players.find(
    (p) => p.token === null && play!.ids.includes(p.id) && (game.inPlay?.(play!.state, p.id) ?? true),
  );
}

export function join(
  room: RoomState,
  token: string,
  name: unknown,
  avatar: unknown,
): Player | Denial {
  const cleanName =
    (typeof name === "string" ? [...name.trim()].slice(0, NAME_LENGTH).join("") : "") || "ななし";
  const cleanAvatar = AVATARS.find((a) => a === avatar) ?? AVATARS[0];
  let player = room.players.find((p) => p.token === token);
  if (!player) {
    player = isRunning(room) && gameOf(room.play!.game).takeover ? cpuInPlay(room) : undefined;
    // Chair, hand and all, but not the score of whoever sat there.
    if (player) Object.assign(player, { token, sound: true, points: {} });
  }
  if (!player) {
    if (room.players.length >= MAX_PLAYERS) {
      // A CPU that is not in the middle of anything gives up its chair.
      const idle = room.players.find((p) => p.token === null && !(isRunning(room) && isPlaying(room, p.id)));
      if (!idle) return "roomFull";
      removePlayer(room, idle.id);
    }
    player = newPlayer(room, { token, name: cleanName, avatar: cleanAvatar });
  }
  room.host ??= player.id;
  Object.assign(player, {
    name: cleanName,
    avatar: cleanAvatar,
    connected: true,
    auto: false,
    leaving: false,
  });
  return player;
}

export function drop(room: RoomState, id: string, now: number) {
  const player = room.players.find((p) => p.id === id);
  if (player) Object.assign(player, { connected: false, droppedAt: now });
}

function removePlayer(room: RoomState, id: string) {
  const player = room.players.find((p) => p.id === id);
  if (!player) return;
  if (isRunning(room) && isPlaying(room, id)) {
    // The seat has to stay until the round ends, so the CPU plays it out.
    Object.assign(player, { leaving: true, connected: false, auto: true, token: null });
  } else {
    room.players = room.players.filter((p) => p !== player);
  }
  if (room.host === id)
    room.host = room.players.find((p) => p.token !== null && !p.leaving)?.id ?? null;
}

function addBot(room: RoomState): Denial | null {
  if (room.players.length >= MAX_PLAYERS) return "roomFull";
  const used = new Set(room.players.map((p) => p.name));
  const usedAvatars = new Set(room.players.map((p) => p.avatar));
  newPlayer(room, {
    token: null,
    name: BOT_NAMES.find((n) => !used.has(n)) ?? "CPU",
    avatar: AVATARS.findLast((a) => !usedAvatars.has(a)) ?? "🤖",
  });
  return null;
}

/** Who gets a seat: people before CPUs, and whoever sat out longest first. */
function seatPlayers(room: RoomState, game: AnyGame, options: Options): string[] | Denial {
  const { min, max } = game.seats(options);
  const people = room.players
    .filter((p) => p.token !== null)
    .sort((a, b) => a.seatedIn - b.seatedIn)
    .slice(0, max);
  if (game.bots) while (room.players.length < min) if (addBot(room)) break;
  const bots = game.bots ? room.players.filter((p) => p.token === null).slice(0, max - people.length) : [];
  const chosen = new Set([...people, ...bots]);
  if (chosen.size < min) return "tooFew";
  // Seated in the order they came in, not in the order they were picked.
  return room.players.filter((p) => chosen.has(p)).map((p) => p.id);
}

function start(room: RoomState, now: number, rng: () => number): Update | Denial {
  const game = gameOf(room.game);
  const options = optionsFor(room, room.game);
  const ids = seatPlayers(room, game, options);
  if (typeof ids === "string") return ids;
  const { state, events } = game.start(ids, options, companyOf(room, rng, now, now), room.orders[room.game] ?? null);
  room.round++;
  room.rounds[room.game] = (room.rounds[room.game] ?? 0) + 1;
  for (const player of room.players) if (ids.includes(player.id)) player.seatedIn = room.round;
  room.play = { game: room.game, options, ids, state, openedAt: 0, thinkMs: 0 };
  return advance(room, room.play, events, now, rng, null);
}

/** Books what just happened. `before` is the turn it happened in, null for a new round. */
function advance(
  room: RoomState,
  play: Play,
  moved: readonly GameEvent[],
  now: number,
  rng: () => number,
  before: number | null,
): Update {
  const game = gameOf(play.game);
  const events = schedule(room, game, moved, now);
  const standings = game.result(play.state);
  // The table has to be there for the first event to land on, and the last
  // fanfare should breathe before the standings take over.
  const when = before === null ? "first" : standings ? "end" : (game.showAt?.(play.state, moved) ?? "last");
  const applyAt = !events.length ? now : when === "end" ? room.busyUntil : events.at(when === "first" ? 0 : -1)!.at;
  const cue = game.isCue && events.findLast((event) => game.isCue!(event));
  setTrack(room, standings ? "result" : game.track(play.state), cue && !standings ? cue.at : applyAt);
  if (standings) {
    for (const { id, points } of standings) {
      const player = room.players.find((p) => p.id === id);
      if (player) player.points[play.game] = (player.points[play.game] ?? 0) + points;
    }
    room.orders[play.game] = standings.map(({ id }) => id);
    room.players = room.players.filter((p) => !p.leaving);
  }
  if (before !== game.turn(play.state)) {
    play.turnAt = applyAt;
    delete play.holds;
    play.openedAt = Math.max(now, room.busyUntil);
    play.thinkMs = 650 + rng() * 900;
  } else if (events.length) {
    // Nobody's choice is new: they keep the time they had left, and only the
    // show itself is free.
    play.openedAt += room.busyUntil - Math.max(now, play.openedAt);
  }
  return { events, applyAt };
}

const QUIET: Update = { events: [], applyAt: 0 };

/** Applies one message from a seated player. */
export function handle(
  room: RoomState,
  id: string,
  message: ClientMessage,
  now: number,
  rng: () => number,
): Update | Denial {
  const isHost = actingHost(room)?.id === id;
  const { play } = room;
  // Game sounds would drown out the phones still waiting to be measured.
  if ((message.t === "start" || message.t === "resume") && room.tuning && now < room.tuning.endsAt)
    return "tuning";

  switch (message.t) {
    case "sound": {
      const player = room.players.find((p) => p.id === id);
      if (player) player.sound = message.on === true;
      return QUIET;
    }
    case "settings":
      if (!isHost) return "notHost";
      // The round being played keeps the game and the rules it started with.
      room.game = GAME_IDS.find((g) => g === message.game) ?? room.game;
      room.options[room.game] = mergeOptions(gameOf(room.game).options, room.options[room.game], message.options);
      room.bgmMode = BGM_MODES.find((v) => v === message.bgmMode) ?? room.bgmMode;
      return QUIET;
    case "addBot":
      if (!isHost) return "notHost";
      return addBot(room) ?? QUIET;
    case "remove":
      if (!isHost) return "notHost";
      removePlayer(room, String(message.id));
      return QUIET;
    case "leave":
      removePlayer(room, id);
      return QUIET;
    case "start":
      if (!isHost) return "notHost";
      return isRunning(room) ? QUIET : start(room, now, rng);
    case "lobby":
      if (!isHost) return "notHost";
      if (isRunning(room)) {
        // An abandoned round never happened.
        room.round--;
        room.rounds[play!.game]!--;
        room.players = room.players.filter((p) => !p.leaving);
      }
      room.paused = null;
      room.play = null;
      // Cues still to come belong to the game just left; a phone joining now
      // would stage them as the game the room has moved on to.
      delete room.pending;
      setTrack(room, "lobby", Math.max(now + LEAD_MS, room.busyUntil));
      return QUIET;
    case "pause":
      if (isRunning(room)) room.paused ??= { by: id, at: now };
      return QUIET;
    case "resume":
      if (room.paused) {
        // Nobody's clock ran while the table was on hold.
        const held = now - room.paused.at;
        if (play) {
          play.openedAt += held;
          if (play.turnAt !== undefined) play.turnAt += held;
          play.holds = [...(play.holds ?? []), { at: room.paused.at, ms: held }];
        }
        for (const player of room.players) if (!player.connected) player.droppedAt = now;
        room.paused = null;
      }
      return QUIET;
    case "move": {
      if (room.paused) return "paused";
      if (!play || !isPlaying(room, id) || !isRunning(room)) return "notYourTurn";
      const game = gameOf(play.game);
      const limit = game.limit(play.state, id);
      if (limit && now >= dueAt(play, limit) && game.waiting(play.state).includes(id)) return "tooLate";
      const before = game.turn(play.state);
      const events = game.move(
        play.state,
        id,
        message.move,
        companyOf(room, rng, now, play.openedAt, play.holds?.length),
      );
      if (typeof events === "string") return events;
      const fleeting = !events.length && before === game.turn(play.state) && game.isFleeting?.(play.state, message.move);
      const update = advance(room, play, events, now, rng, before);
      return fleeting ? { ...update, fleeting } : update;
    }
    default:
      return "badMessage";
  }
}

export interface NextAction {
  id: string;
  at: number;
  /** `auto` is a CPU, `late` a player out of time, `dropped` one who vanished. */
  why: "auto" | "late" | "dropped";
}

const dueAt = (play: Play, { ms, graceMs = 0 }: Limit) => play.openedAt + ms + graceMs;

/** The next moment the server has to move for somebody, and for whom. */
export function nextAction(room: RoomState): NextAction | null {
  const { play } = room;
  // With every phone gone there is nobody to play for.
  if (!play || room.paused || !room.players.some((p) => p.connected)) return null;
  const game = gameOf(play.game);
  const cpuAt = play.openedAt + play.thinkMs + (game.lingerMs?.(play.state) ?? 0);
  let soonest: NextAction | null = null;
  for (const id of game.waiting(play.state)) {
    const player = room.players.find((p) => p.id === id);
    const limit = game.limit(play.state, id);
    const actions: NextAction[] = limit ? [{ id, at: dueAt(play, limit), why: "late" }] : [];
    if (!player || player.token === null || player.auto) actions.push({ id, at: cpuAt, why: "auto" });
    // The wait runs from the disconnection, not from each new turn.
    else if (!player.connected)
      actions.push({ id, at: Math.max(cpuAt, player.droppedAt + DROPPED_MS), why: "dropped" });
    for (const action of actions) {
      // Nobody's turn is settled while an interjection is still being shown.
      action.at = Math.max(action.at, room.busyUntil);
      if (action.at < (soonest?.at ?? Infinity)) soonest = action;
    }
  }
  return soonest;
}

/** Moves for a bot, a timed-out player or a dropped one, if anyone is due. */
export function tick(room: RoomState, now: number, rng: () => number): Update | null {
  const action = nextAction(room);
  const { play } = room;
  if (!play || !action || action.at > now) return null;
  const { id, why } = action;
  const player = room.players.find((p) => p.id === id);
  if (why === "dropped" && player) player.auto = true;
  const game = gameOf(play.game);
  const before = game.turn(play.state);
  const events = game.act(play.state, id, companyOf(room, rng, now, play.openedAt, play.holds?.length), why === "late");
  return advance(room, play, events, now, rng, before);
}

/** Has every connected phone chirp alone, in rounds, while `listener` records. */
export function planTuning(
  room: RoomState,
  listener: string,
  now: number,
): { slots: TuningSlot[]; endsAt: number } | Denial {
  if (isRunning(room) && !room.paused) return "playing";
  if (room.tuning && now < room.tuning.endsAt + TUNING_GRACE_MS) return "tuning";
  const phones = room.players.filter((p) => p.connected).map((p) => p.id);
  if (phones.length < 2) return "tooFew";
  const start = now + 1200;
  const slots = Array.from({ length: phones.length * TUNING_ROUNDS }, (_, i) => ({
    id: phones[i % phones.length],
    at: start + i * TUNING_SLOT_MS,
  }));
  const endsAt = start + slots.length * TUNING_SLOT_MS;
  room.tuning = { listener, phones, endsAt };
  return { slots, endsAt };
}

/** Closes the run. Only a phone with a `fault` is to blame for a missing `shift`. */
export function finishTuning(
  room: RoomState,
  id: string,
  { shifts, faults }: { shifts?: unknown; faults?: unknown },
  now: number,
): Map<string, { shift: number | null; fault: TuningFault | null }> | Denial {
  const { tuning } = room;
  if (tuning?.listener !== id || now > tuning.endsAt + TUNING_GRACE_MS) return "badMessage";
  room.tuning = null;
  const reported = new Map<string, unknown>(Object.entries(shifts ?? {}));
  const blamed = new Map<string, unknown>(Object.entries(faults ?? {}));
  return new Map(
    tuning.phones.map((phone) => {
      const shift = reported.get(phone);
      const fault = blamed.get(phone);
      return [
        phone,
        {
          shift: typeof shift === "number" && Number.isFinite(shift) ? shift : null,
          fault: fault === "unheard" || fault === "unsteady" ? fault : null,
        },
      ];
    }),
  );
}

/** What one player is allowed to see. */
export function viewFor(room: RoomState, id: string): RoomView {
  const { play } = room;
  const standings = resultOf(room);
  const shown = play?.game ?? room.game;
  const players = room.players.map((p): PlayerView => {
    const standing = standings?.find((s) => s.id === p.id);
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      bot: p.token === null && !p.leaving,
      connected: p.connected,
      auto: p.auto,
      waiting: play !== null && !standings && !play.ids.includes(p.id),
      points: p.points[shown] ?? 0,
      earned: standing?.points ?? 0,
      place: standing?.place ?? null,
    };
  });

  const host = actingHost(room)?.id ?? id;
  const orchestra =
    room.bgmMode === "host"
      ? [host]
      : room.players.filter((p) => p.connected && p.sound).map((p) => p.id);
  const index = orchestra.indexOf(id);

  return {
    code: room.code,
    you: id,
    host,
    phase: !play ? "lobby" : standings ? "result" : "play",
    round: room.rounds[shown] ?? 0,
    players,
    game: shown,
    options: play && !standings ? play.options : optionsFor(room, shown),
    bgmMode: room.bgmMode,
    bgm: room.bgm,
    paused: room.paused ? { by: room.paused.by } : null,
    orchestra: { index, size: index < 0 ? 0 : orchestra.length },
    ...tableFor(room, id),
  };
}

function tableFor(
  room: RoomState,
  id: string,
): Pick<RoomView, "table" | "waitingFor" | "turn" | "turnAt" | "holds" | "deadline"> {
  const { play } = room;
  if (!play) return { table: null, waitingFor: [], turn: 0, turnAt: null, holds: [], deadline: null };
  const game = gameOf(play.game);
  const waitingFor = (game.waitingSeenBy ?? game.waiting)(play.state, id);
  const limit = waitingFor.includes(id) && !room.paused ? game.limit(play.state, id) : null;
  return {
    // The registry ties each game to its own kind of table.
    table: { game: play.game, ...game.view(play.state, id) } as RoomView["table"],
    waitingFor,
    turn: game.turn(play.state),
    turnAt: play.turnAt ?? null,
    holds: play.holds ?? [],
    deadline: limit && !limit.silent ? play.openedAt + limit.ms : null,
  };
}

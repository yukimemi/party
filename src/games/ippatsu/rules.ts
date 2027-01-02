import type { Company, GameRules } from "../../game/module.ts";
import { actForSeat, chooseAnswer, idleForSeat } from "./bot.ts";
import {
  answer,
  type CallType,
  type Claim,
  type Discarded,
  finalPoints,
  type Game,
  type GameEvent,
  isFuriten,
  type Move,
  nextHand,
  type Outcome,
  play,
  type Refusal,
  type Seat,
  setQuiet,
  startGame,
  tilesLeft,
  turnOptions,
  type TurnOptions,
  waitingSeats,
} from "./engine.ts";
import { OPTIONS, rulesFrom } from "./options.ts";
import { EAST, type Kind, type Tile } from "./tiles.ts";
import type { Meld } from "./yaku.ts";

/** Seconds to answer a discard, when there is a turn limit at all. */
const ANSWER_LIMIT = 10;
/** After a riichi there is nothing to decide, but the tile should still be seen. */
const AUTO_MS = 650;
/** A finished hand moves on by itself, in case somebody put their phone down. */
const OUTCOME_MS = 30_000;
/** A limit hand may come once in years. */
const YAKUMAN_MS = 4200;

const EVENT_MS: Record<GameEvent["type"], number> = {
  deal: 1700,
  draw: 120,
  riichi: 1500,
  discard: 300,
  call: 800,
  kan: 900,
  north: 650,
  dora: 700,
  win: 1400,
  value: 2200,
  drawn: 1700,
  over: 900,
};

/** These put new tiles on the table straight away; the rest of their chain is show. */
const SETTING: readonly GameEvent["type"][] = ["deal", "call", "kan", "north"];
const ANSWERS: readonly unknown[] = ["ron", "pon", "kan", "chi", "pass"] satisfies (CallType | "pass")[];

interface IppatsuState {
  game: Game;
  /** Seconds to think, 0 for as long as it takes. */
  turnLimit: number;
  /** Goes up with everything that happens at the table. */
  turn: number;
}

/** What everybody can see of one seat. */
export interface SeatView {
  id: string;
  wind: Kind;
  score: number;
  /** Concealed tiles, the one just drawn aside. */
  count: number;
  melds: Meld[];
  river: Discarded[];
  norths: Tile[];
  riichi: boolean;
}

export type ClaimView = Pick<Claim, "ron" | "pon" | "chi" | "kan"> & { tile: Tile };

export interface IppatsuView {
  /** In turn order, the first dealer first. */
  seats: SeatView[];
  hand: Tile[];
  drawn: Tile | null;
  /** 0 for the east round, 1 for the south. */
  wind: number;
  dealer: string;
  honba: number;
  sticks: number;
  /** Tiles still to be drawn. */
  left: number;
  indicators: Tile[];
  /** Whose last discard is the newest tile on the table. */
  latest: string | null;
  /** What you can do with your turn, if it is yours. */
  options: TurnOptions | null;
  /** What you can do with somebody else's tile. */
  claim: ClaimView | null;
  furiten: boolean;
  quiet: boolean;
  /** Set while a finished hand is on show. */
  outcome: (Outcome & { done: string[] }) | null;
}

export type { GameEvent as IppatsuEvent } from "./engine.ts";

export type IppatsuMove =
  | Move
  /** Only ask about wins from now on, or about every call again. */
  | { t: "quiet"; on: boolean }
  /** Seen enough of the finished hand. */
  | { t: "next" };

const seatOf = (game: Game, id: string) => game.seats.findIndex((s) => s.id === id);

/** After a riichi, drawing a useless tile leaves nothing to decide. */
function mustThrow(game: Game, seat: number): boolean {
  if (game.seats[seat].riichi === "none") return false;
  const options = turnOptions(game, seat);
  return options !== null && !options.tsumo && !options.north && !options.kans.length;
}

/** Has CPUs that want nothing say so at once, rather than hold up the table. */
function proceed(state: IppatsuState, moved: readonly GameEvent[], { isCpu }: Company): GameEvent[] {
  const { game } = state;
  const events = [...moved];
  for (const claim of [...game.claims]) {
    if (!game.claims.includes(claim) || claim.answer || !isCpu(game.seats[claim.seat].id)) continue;
    if (chooseAnswer(game, claim).type !== "pass") continue;
    const more = answer(game, claim.seat, "pass", []);
    if (typeof more !== "string") events.push(...more);
  }
  // One of several answers leaves the table as it was, and the others their time.
  if (events.length) state.turn++;
  return events;
}

const isTiles = (value: unknown) => Array.isArray(value) && value.length <= 2 && value.every(Number.isInteger);

function take(game: Game, seat: number, move: unknown, { rng, isAway }: Company): GameEvent[] | Refusal | "badMove" {
  const { t, type, tiles, on } = (move ?? {}) as Partial<Record<string, unknown>>;
  switch (t) {
    case "discard":
    case "tsumo":
    case "kan":
    case "north":
    case "nine":
      return play(game, seat, move as Move);
    case "answer":
      return ANSWERS.includes(type) && isTiles(tiles ?? []) ? play(game, seat, move as Move) : "badMove";
    case "quiet": {
      setQuiet(game, seat, on === true);
      const claim = game.claims.find((c) => c.seat === seat);
      return on === true && claim && !claim.answer && !claim.ron ? answer(game, seat, "pass", []) : [];
    }
    case "next":
      if (game.phase !== "scored") return [];
      if (!game.done.includes(seat)) game.done.push(seat);
      return game.seats.every(({ id }, i) => game.done.includes(i) || isAway(id)) ? nextHand(game, rng) : [];
    default:
      return "badMove";
  }
}

export const ippatsu: GameRules<IppatsuState, IppatsuView, GameEvent> = {
  name: "一発",
  summary: "リーチ麻雀。空いた席には CPU が座り、あとから来た人は CPU と交代できる",
  howTo: {
    goal: "リーチ麻雀で、持ち点の多い順位を目指して和了する。",
    flow: [
      "牌を1枚引いて、1枚捨てる",
      "手牌を4組+雀頭にそろえたら、ツモかロンで和了",
      "空席はCPUが座り、あとから来た人は交代できる",
    ],
  },
  icon: "🀄",
  bots: true,
  takeover: true,
  options: OPTIONS,
  seats: ({ seats }) => ({ min: seats, max: seats }),

  start(ids, options, { rng }) {
    const { game, events } = startGame(ids, rulesFrom(options), rng);
    return { state: { game, turnLimit: options.limit, turn: 0 }, events };
  },

  move(state, id, move, company) {
    const events = take(state.game, seatOf(state.game, id), move, company);
    return typeof events === "string" ? events : proceed(state, events, company);
  },

  act(state, id, company, late) {
    const { game } = state;
    const seat = seatOf(game, id);
    if (game.phase === "scored") return proceed(state, nextHand(game, company.rng) as GameEvent[], company);
    return proceed(state, late ? idleForSeat(game, seat) : actForSeat(game, seat, company.rng), company);
  },

  waiting({ game }) {
    const seats = game.phase === "scored" ? [...game.seats.keys()].filter((s) => !game.done.includes(s)) : waitingSeats(game);
    return seats.map((s) => game.seats[s].id);
  },

  // Who is thinking about a call says something about their hand.
  waitingSeenBy({ game }, id) {
    const ids = waitingSeats(game).map((s) => game.seats[s].id);
    return game.phase === "claim" ? ids.filter((other) => other === id) : ids;
  },

  turn: ({ turn }) => turn,

  limit({ game, turnLimit }, id) {
    if (game.phase === "scored") return { ms: OUTCOME_MS, silent: true };
    if (mustThrow(game, seatOf(game, id))) return { ms: AUTO_MS, silent: true };
    if (!turnLimit) return null;
    return { ms: 1000 * (game.phase === "claim" ? Math.min(ANSWER_LIMIT, turnLimit) : turnLimit) };
  },

  // A finished hand is for people to read; no CPU hurries it along.
  lingerMs: ({ game }) => (game.phase === "scored" ? OUTCOME_MS : 0),

  track: ({ game }) =>
    game.phase !== "scored" && game.seats.some((s) => s.riichi !== "none") ? "ippatsu.pinch" : "ippatsu.battle",

  // The fanfare ends the chase, well before the sums appear.
  isCue: ({ type }) => type === "value" || type === "drawn",

  eventMs: (event) => (event.type === "value" && event.grade === "yakuman" ? YAKUMAN_MS : EVENT_MS[event.type]),

  showAt({ game }, events) {
    // Let the fanfare breathe before the sums take over.
    if (game.phase === "scored") return "end";
    return SETTING.includes(events[0]?.type) ? "first" : "last";
  },

  result({ game }) {
    if (game.phase !== "over") return null;
    const points = finalPoints(game);
    return game.order!.map((id, i) => ({ id, points: points[seatOf(game, id)], place: i + 1 }));
  },

  view({ game }, id) {
    const { seats, phase, turn, drawn, offer, outcome, dealer } = game;
    const seat = seatOf(game, id);
    const mine: Seat | undefined = seats[seat];
    const claim = game.claims.find((c) => c.seat === seat && c.answer === null);
    const before = (turn + seats.length - 1) % seats.length;
    const newest =
      phase === "claim" ? (offer?.kan ? null : offer!.by) : phase === "turn" && drawn !== null && !game.replaced ? before : null;
    return {
      seats: seats.map((s, i) => ({
        id: s.id,
        wind: EAST + ((i - dealer + seats.length) % seats.length),
        score: s.score,
        count: s.hand.length,
        melds: s.melds,
        river: s.river,
        norths: s.norths,
        riichi: s.riichi !== "none",
      })),
      hand: mine?.hand ?? [],
      drawn: turn === seat ? drawn : null,
      wind: game.wind,
      dealer: seats[dealer].id,
      honba: game.honba,
      sticks: game.sticks,
      left: tilesLeft(game),
      indicators: game.indicators.slice(0, game.shown),
      latest: newest === null ? null : seats[newest].id,
      options: mine ? turnOptions(game, seat) : null,
      claim: claim ? { ron: claim.ron, pon: claim.pon, chi: claim.chi, kan: claim.kan, tile: offer!.tile } : null,
      furiten: mine !== undefined && mine.waits.length > 0 && isFuriten(mine),
      quiet: mine?.quiet ?? false,
      outcome: outcome && { ...outcome, done: game.done.map((s) => seats[s].id) },
    };
  },
};

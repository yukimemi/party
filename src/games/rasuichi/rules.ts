import type { GameRules } from "../../game/module.ts";
import { actForSeat } from "./bot.ts";
import { type Card, type Color, DECK_SIZE, sortHand } from "./cards.ts";
import {
  activeSeats,
  callLast,
  catchOut,
  challenge,
  drawCards,
  finalOrder,
  type Game,
  pass,
  type PilePlay,
  playCards,
  type RasuichiEvent,
  type Refusal,
  startRound,
  swapHands,
  topOf,
  waitingSeats,
} from "./engine.ts";
import { OPTIONS, rulesOf } from "./options.ts";

export type { RasuichiEvent } from "./engine.ts";

/** Extra time a CPU leaves people to call, or to catch someone who did not. */
const CATCH_MS = 2200;

const EVENT_MS: Record<RasuichiEvent["type"], number> = {
  deal: 1700,
  jumpIn: 700,
  play: 380,
  wild: 750,
  stack: 900,
  draw: 650,
  skip: 700,
  reverse: 750,
  swap: 1100,
  rotate: 1100,
  call: 950,
  caught: 1200,
  challenge: 1500,
  pass: 260,
  finish: 1900,
  over: 900,
};

export interface RasuichiState {
  game: Game;
  /** Seconds to choose in; 0 is no limit. */
  limit: number;
  /** Counts moves. Calling and catching are none. */
  turn: number;
}

export interface SeatView {
  id: string;
  cards: number;
  /** 1-based place for whoever is out, null while still playing. */
  place: number | null;
}

export interface RasuichiView {
  hand: Card[];
  /** In playing order. */
  seats: SeatView[];
  dir: 1 | -1;
  top: Card;
  color: Color;
  /** The last few plays, newest last. */
  pile: PilePlay[];
  penalty: { count: number; kind: "draw2" | "wild4"; challengeable: boolean } | null;
  /** The card you just drew and may still play. */
  drawn: Card | null;
  /** Who is choosing a hand to trade for. */
  swapper: string | null;
  /** Down to one card without saying so: fair game for everyone else. */
  uncalled: string | null;
}

export type RasuichiMove =
  /** `color` goes with a wild card, `call` with the second to last. */
  | { t: "play"; cards: Card[]; color?: Color; call?: boolean }
  /** Draws a card, or takes the whole penalty. */
  | { t: "draw" }
  /** Keeps the card just drawn. */
  | { t: "pass" }
  | { t: "swap"; to: string }
  | { t: "call" }
  | { t: "catch" }
  | { t: "challenge" };

const isCards = (value: unknown): value is Card[] =>
  Array.isArray(value) && value.length <= DECK_SIZE && value.every(Number.isInteger);

const seatOf = (game: Game, id: string) => game.seats.findIndex((s) => s.id === id);

function play(game: Game, seat: number, move: unknown, rng: () => number): RasuichiEvent[] | Refusal | "badMove" {
  const { t, cards, color, call, to } = (move ?? {}) as Partial<Record<string, unknown>>;
  switch (t) {
    case "play":
      if (!isCards(cards)) return "badCards";
      // The engine looks the colour up before it uses it.
      return playCards(game, seat, cards, { color: color as Color | undefined, call: call === true }, rng);
    case "draw":
      return drawCards(game, seat, rng);
    case "pass":
      return pass(game, seat);
    case "swap":
      return swapHands(game, seat, game.seats.findIndex((s) => s.id === to));
    case "call":
      return callLast(game, seat);
    case "catch":
      return catchOut(game, seat, rng);
    case "challenge":
      return challenge(game, seat, rng);
    default:
      return "badMove";
  }
}

export const rasuichi: GameRules<RasuichiState, RasuichiView, RasuichiEvent> = {
  name: "ラスイチ",
  summary: "色か数字を合わせて出していく。最後の1枚になったら「ラスイチ!」と叫ぶ",
  howTo: {
    goal: "手札をいちばん早くなくす。",
    flow: [
      "場と同じ色か数字のカードを順に出す",
      "出せないときは、山札から1枚引く",
      "残り1枚になったら「ラスイチ!」と叫ぶ",
    ],
  },
  icon: "☝️",
  bots: true,
  options: OPTIONS,
  seats: () => ({ min: 2, max: 8 }),

  start(ids, options, { rng }, previous) {
    const { game, events } = startRound(ids, rulesOf(options), previous?.[0] ?? null, rng);
    return { state: { game, limit: options.limit, turn: 0 }, events };
  },

  move(state, id, move, { rng }) {
    const events = play(state.game, seatOf(state.game, id), move, rng);
    const cutIn = Array.isArray(events) && (events[0].type === "call" || events[0].type === "caught");
    if (Array.isArray(events) && !cutIn) state.turn++;
    return events;
  },

  act(state, id, { rng }) {
    state.turn++;
    return actForSeat(state.game, seatOf(state.game, id), rng);
  },

  waiting: ({ game }) => waitingSeats(game).map((seat) => game.seats[seat].id),
  turn: ({ turn }) => turn,
  limit: ({ limit }) => (limit ? { ms: limit * 1000 } : null),
  lingerMs: ({ game }) => (game.uncalled === null ? 0 : CATCH_MS),
  track: ({ game }) => (activeSeats(game).some((seat) => game.seats[seat].hand.length === 1) ? "pinch" : "battle"),
  eventMs: ({ type }) => EVENT_MS[type],

  result({ game }) {
    if (game.phase !== "over") return null;
    return finalOrder(game).map((id, i) => ({ id, points: game.earned[seatOf(game, id)], place: i + 1 }));
  },

  view({ game }, id) {
    const seat = seatOf(game, id);
    const { seats, finished, penalty, swapper, uncalled } = game;
    const idAt = (s: number | null) => (s === null ? null : seats[s].id);
    return {
      hand: sortHand(seats[seat]?.hand ?? []),
      seats: seats.map(({ id, hand }, s) => ({
        id,
        cards: hand.length,
        place: finished.includes(s) ? finished.indexOf(s) + 1 : null,
      })),
      dir: game.dir,
      top: topOf(game),
      color: game.color,
      pile: game.recent,
      penalty: penalty && {
        count: penalty.count,
        kind: penalty.kind,
        // Whether it really was a bluff must not leave the server.
        challengeable: penalty.bluff !== null,
      },
      drawn: seat === game.turn ? game.drawn : null,
      swapper: idAt(swapper),
      uncalled: idAt(uncalled),
    };
  },
};

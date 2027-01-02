import type { GameRules } from "../../game/module.ts";
import { type Card, type Suit } from "../../cards/cards.ts";
import { actForSeat } from "./bot.ts";
import { sortHand } from "./cards.ts";
import {
  finalOrder,
  type Game,
  isReversed,
  type KakumeiEvent,
  pass,
  type Pending,
  playCards,
  returnCards,
  settlePending,
  startRound,
  type Title,
  titleFor,
  type TrickPlay,
  waitingSeats,
} from "./engine.ts";
import { OPTIONS, rulesOf } from "./options.ts";

interface KakumeiState {
  game: Game;
  /** Counts the choices opened so far. */
  turn: number;
  /** Plays laid on the table this round. */
  laid: number;
  /** How long a choice may take; 0 for as long as it takes. */
  seconds: number;
  /** The finished round whose titles are worn in this one, best first. */
  titled: readonly string[] | null;
}

/** What everybody can see of a player. */
export interface SeatView {
  cards: number;
  passed: boolean;
  /** Title won last round. */
  title: Title | null;
  /** 1-based once out, null while still playing. */
  place: number | null;
  /** Dropped to the bottom by a foul or by losing the crown. */
  fallen: boolean;
}

export interface KakumeiView {
  phase: Game["phase"];
  /** By player id. */
  seats: Record<string, SeatView>;
  hand: Card[];
  dir: 1 | -1;
  trick: TrickPlay[];
  /** Plays laid this round, the trick included. Tells one play from the next. */
  laid: number;
  revolution: boolean;
  elevenBack: boolean;
  suitLock: Suit[] | null;
  numberLock: boolean;
  pending: { kind: Pending["kind"]; by: string; to: string; max: number } | null;
  /** Cards you must hand back in the exchange. */
  owes: { to: string; count: number } | null;
}

export type KakumeiMove =
  | { t: "play"; cards: Card[] }
  | { t: "pass" }
  /** Answers an exchange, a 7-give or a 10-discard. */
  | { t: "choose"; cards: Card[] };

const EVENT_MS: Record<KakumeiEvent["type"], number> = {
  deal: 1700,
  exchange: 900,
  play: 380,
  pass: 260,
  stairs: 700,
  spade3: 1300,
  revolution: 2400,
  elevenBack: 1000,
  suitLock: 850,
  numberLock: 850,
  reverse: 750,
  skip: 750,
  eightCut: 1000,
  give: 700,
  discard: 600,
  lastCard: 700,
  finish: 1700,
  foul: 1700,
  fallen: 2200,
  gekokujo: 2700,
  clear: 420,
  over: 900,
};

const seatOf = (game: Game, id: string) => game.seats.findIndex((s) => s.id === id);

const isCards = (value: unknown): value is Card[] =>
  Array.isArray(value) && value.length <= 54 && value.every(Number.isInteger);

/** Keeps count of what just happened. */
function book(state: KakumeiState, from: Game["phase"], events: KakumeiEvent[]): KakumeiEvent[] {
  if (events[0]?.type === "play") state.laid++;
  // One rich player handing cards back leaves the other's choice as it was.
  if (from !== "exchange" || state.game.phase !== "exchange") state.turn++;
  return events;
}

function pendingView({ seats, pending, dir, finished, fallen }: Game): KakumeiView["pending"] {
  const owed = pending[0];
  if (!owed) return null;
  let to = owed.seat;
  do to = (to + dir + seats.length) % seats.length;
  while (finished.includes(to) || fallen.includes(to));
  return { kind: owed.kind, by: seats[owed.seat].id, to: seats[to].id, max: owed.max };
}

export const kakumei: GameRules<KakumeiState, KakumeiView, KakumeiEvent> = {
  name: "革命",
  summary: "みんなで大富豪。同じ数字を4枚出せば、強さがまるごとひっくり返る",
  howTo: {
    goal: "手札を出し切って、いちばん早くあがる。",
    flow: [
      "場より強い同じ枚数のカードを順に出す",
      "出せないときはパス。全員パスで場が流れる",
      "同じ数字を4枚出すと革命。強さが逆転する",
    ],
  },
  icon: "👑",
  bots: true,
  options: OPTIONS,
  seats: () => ({ min: 2, max: 8 }),

  start(ids, options, { rng }, previous) {
    // Titles only carry over while the same people are at the table.
    const same = previous?.length === ids.length && previous.every((id) => ids.includes(id));
    const titled = same ? previous : null;
    const { game, events } = startRound(ids, rulesOf(options), titled, rng);
    return { state: { game, turn: 0, laid: 0, seconds: options.seconds, titled }, events };
  },

  move(state, id, move) {
    const { t, cards } = (move ?? {}) as Partial<Record<string, unknown>>;
    const { game } = state;
    const { phase } = game;
    const seat = seatOf(game, id);
    let events;
    if (t === "pass") events = pass(game, seat);
    else if (!isCards(cards)) return "badCards";
    else if (t === "play") events = playCards(game, seat, cards);
    else if (t !== "choose") return "badMove";
    else events = phase === "exchange" ? returnCards(game, seat, cards) : settlePending(game, seat, cards);
    return typeof events === "string" ? events : book(state, phase, events);
  },

  act(state, id, { rng }) {
    const { game } = state;
    const { phase } = game;
    return book(state, phase, actForSeat(game, seatOf(game, id), rng));
  },

  waiting: ({ game }) => waitingSeats(game).map((seat) => game.seats[seat].id),
  turn: ({ turn }) => turn,
  limit: ({ seconds }) => (seconds ? { ms: seconds * 1000 } : null),

  track: ({ game }) => (game.revolution ? "kakumei.revolution" : "kakumei.battle"),
  isCue: ({ type }) => type === "revolution",
  eventMs: ({ type }) => EVENT_MS[type],

  result({ game }) {
    if (game.phase !== "over") return null;
    return finalOrder(game).map((id, i, order) => ({ id, points: order.length - 1 - i, place: i + 1 }));
  },

  view({ game, laid, titled }, id) {
    const mine = seatOf(game, id);
    const debt = game.exchanges.find((e) => e.rich === mine && !e.done);
    const seats = game.seats.map((seat, i): [string, SeatView] => {
      const finished = game.finished.indexOf(i);
      return [
        seat.id,
        {
          cards: seat.hand.length,
          passed: game.passed[i],
          title: titled && titleFor(titled.indexOf(seat.id), titled.length),
          place: finished < 0 ? null : finished + 1,
          fallen: game.fallen.includes(i),
        },
      ];
    });
    return {
      phase: game.phase,
      seats: Object.fromEntries(seats),
      hand: sortHand(game.seats[mine]?.hand ?? [], isReversed(game)),
      dir: game.dir,
      trick: game.trick,
      laid,
      revolution: game.revolution,
      elevenBack: game.elevenBack,
      suitLock: game.suitLock,
      numberLock: game.numberLock,
      pending: pendingView(game),
      owes: debt ? { to: game.seats[debt.poor].id, count: debt.count } : null,
    };
  },
};

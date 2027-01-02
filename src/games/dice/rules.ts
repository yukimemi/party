import type { Company, GameRules, Refusal } from "../../game/module.ts";
import { type Bid, chance, FACES, isHit, isRaise } from "./bids.ts";
import { type Choice, choose, chooseLate } from "./bot.ts";

/** A cup comes up, then its matching dice light up one by one. */
export const LIFT_MS = 480;
export const HIT_MS = 260;
const LIFT_REST_MS = 260;
/** Extra time a CPU leaves people to cut in with a doubt. */
const CUT_IN_MS = 2600;
/** A bid less likely than this makes hearts race. */
export const DARING = 0.4;

export type Call = "doubt" | "exact";

export interface Spoken extends Bid {
  by: string;
}

/** One bid put to the test. */
export interface Showdown {
  call: Call;
  by: string;
  bid: Spoken;
  /** In the order the cups come up, the bidder's last. */
  hands: { id: string; dice: number[] }[];
  /** Matching dice under those cups. */
  count: number;
}

export interface DiceState {
  /** In playing order. */
  ids: string[];
  /** What is under each cup. Empty for whoever is out. */
  dice: Record<string, number[]>;
  /** How many dice everybody starts with, and can get back to. */
  full: number;
  rules: { joker: boolean; exact: boolean; anyone: boolean };
  /** Seconds to choose in; 0 is no limit. */
  limit: number;
  round: number;
  /** This round's bids, the one that stands last. */
  bids: Spoken[];
  /** Whose choice it is. */
  next: string;
  /** Somebody could cut in on the last bid, and may need a moment to. */
  contested: boolean;
  /** First one out first. */
  out: string[];
  last: Showdown | null;
  turn: number;
}

export interface SeatView {
  id: string;
  dice: number;
  /** 1-based place for whoever is out, null while still playing. */
  place: number | null;
}

export interface DiceView {
  round: number;
  seats: SeatView[];
  /** What is under your own cup. */
  hand: number[];
  bids: Spoken[];
  /** Cups up. Built by the events during a round, and there in full once the game is over. */
  show: Showdown | null;
}

export type DiceEvent =
  | { type: "roll"; round: number; total: number; opener: string }
  /** `risk` is how unlikely the bid looks from outside, 0 to 1. */
  | ({ type: "bid"; risk: number } & Spoken)
  | { type: "call"; call: Call; by: string; bid: Spoken }
  /** One cup comes up, and takes the count `from` there `to` here. */
  | { type: "lift"; call: Call; by: string; bid: Spoken; id: string; dice: number[]; from: number; to: number }
  | { type: "verdict"; show: Showdown; right: boolean; loser: string | null }
  | { type: "dice"; id: string; left: number; change: 1 | -1; place: number | null }
  | { type: "win"; id: string };

/** `turn` is the room's, so that no answer lands on a bid it was not meant for. */
export type DiceMove = Choice & { turn: number };

const inPlay = ({ ids, dice }: DiceState) => ids.filter((id) => dice[id].length > 0);
const totalOf = ({ dice }: DiceState) => Object.values(dice).reduce((sum, hand) => sum + hand.length, 0);

/** Everybody once round the table, `id` last. */
export function roundFrom<T>(seats: readonly T[], at: number): T[] {
  return [...seats.slice(at + 1), ...seats.slice(0, at + 1)];
}

const after = (state: DiceState, id: string) =>
  roundFrom(state.ids, state.ids.indexOf(id)).find((other) => state.dice[other].length > 0)!;

function roll(state: DiceState, opener: string, rng: () => number): DiceEvent {
  for (const hand of Object.values(state.dice)) {
    hand.forEach((_, i) => (hand[i] = 1 + Math.floor(rng() * FACES)));
    hand.sort();
  }
  state.bids = [];
  state.next = opener;
  state.contested = false;
  state.round++;
  return { type: "roll", round: state.round, total: totalOf(state), opener };
}

function raise(state: DiceState, by: string, { count, face }: Bid, { isCpu }: Company): DiceEvent[] {
  const bid = { by, count, face };
  state.bids.push(bid);
  state.next = after(state, by);
  state.contested = state.rules.anyone && inPlay(state).some((id) => id !== by && !isCpu(id));
  state.turn++;
  return [{ type: "bid", ...bid, risk: 1 - chance(bid, totalOf(state), state.rules.joker) }];
}

function showdown(state: DiceState, by: string, call: Call, rng: () => number): DiceEvent[] {
  const { ids, dice, rules, full } = state;
  const bid = state.bids.at(-1)!;
  const events: DiceEvent[] = [{ type: "call", call, by, bid }];
  const hands: Showdown["hands"] = [];
  let count = 0;
  for (const id of roundFrom(ids, ids.indexOf(bid.by))) {
    if (!dice[id].length) continue;
    const hand = [...dice[id]];
    const from = count;
    count += hand.filter((die) => isHit(die, bid.face, rules.joker)).length;
    hands.push({ id, dice: hand });
    events.push({ type: "lift", call, by, bid, id, dice: hand, from, to: count });
  }
  state.last = { call, by, bid, hands, count };
  state.turn++;

  const right = call === "doubt" ? count < bid.count : count === bid.count;
  const loser = !right ? by : call === "doubt" ? bid.by : null;
  events.push({ type: "verdict", show: state.last, right, loser });
  if (loser) {
    const place = dice[loser].length === 1 ? inPlay(state).length : null;
    dice[loser].pop();
    if (place) state.out.push(loser);
    events.push({ type: "dice", id: loser, left: dice[loser].length, change: -1, place });
  } else if (dice[by].length < full) {
    dice[by].push(0);
    events.push({ type: "dice", id: by, left: dice[by].length, change: 1, place: null });
  }

  const [winner, rival] = inPlay(state);
  if (!rival) return [...events, { type: "win", id: winner }];
  const opener = loser ?? by;
  return [...events, roll(state, dice[opener].length ? opener : after(state, opener), rng)];
}

const placeOf = ({ ids, out }: DiceState, id: string) => (out.includes(id) ? ids.length - out.indexOf(id) : null);
const isOver = ({ ids, out }: DiceState) => out.length === ids.length - 1;

export const dice: GameRules<DiceState, DiceView, DiceEvent> = {
  name: "ダウトダイス",
  summary: "サイコロはコップの中。全員の目を読んで数を競り上げ、ウソだと思ったら「ダウト!」",
  howTo: {
    goal: "自分のサイコロの目と相手の宣言から、ウソを見抜いて勝ち残る。",
    flow: [
      "各自のサイコロを、自分だけがこっそり見る",
      "順番に、全員のサイコロに「◯の目が□個ある」と競り上げる",
      "ウソだと思ったら「ダウト!」。負けた人がサイコロを1つ失う",
    ],
  },
  icon: "🎲",
  bots: true,
  options: [
    { key: "dice", name: "サイコロの数", hint: "1人がはじめに持つ数", initial: 5, choices: [[3, "3個"], [5, "5個"]] },
    { key: "limit", name: "持ち時間", initial: 30, choices: [[0, "なし"], [15, "15秒"], [30, "30秒"]] },
    { key: "joker", name: "ジョーカー", hint: "1の目は★になって、どの目としても数える", initial: 1 },
    { key: "exact", name: "ぴったり", hint: "予想とぴったり同じ数だと思ったら宣言。当たれば1個もどり、外れたら1個減る", initial: 0 },
    { key: "anyone", name: "だれでもダウト", hint: "次の人でなくても、いつでもダウトできる", initial: 0 },
  ],
  seats: () => ({ min: 2, max: 8 }),

  start(ids, options, { rng }, previous) {
    const state: DiceState = {
      ids: [...ids],
      dice: Object.fromEntries(ids.map((id) => [id, Array<number>(options.dice).fill(0)])),
      full: options.dice,
      rules: { joker: options.joker === 1, exact: options.exact === 1, anyone: options.anyone === 1 },
      limit: options.limit,
      round: 0,
      bids: [],
      next: "",
      contested: false,
      out: [],
      last: null,
      turn: 0,
    };
    // Whoever came last opens, as the loser of a round does.
    const opener = previous?.findLast((id) => ids.includes(id)) ?? ids[Math.floor(rng() * ids.length)];
    return { state, events: [roll(state, opener, rng)] };
  },

  move(state, id, move, company): DiceEvent[] | Refusal {
    const { t, turn, count, face } = (move ?? {}) as Partial<Record<string, unknown>>;
    const { rules, next } = state;
    const last = state.bids.at(-1) ?? null;
    if (!state.dice[id]?.length || isOver(state)) return "notYourTurn";
    if (turn !== state.turn) return "tooLate";
    switch (t) {
      case "bid": {
        if (id !== next) return "notYourTurn";
        if (!Number.isInteger(count) || !Number.isInteger(face)) return "badMove";
        const bid = { count, face } as Bid;
        return isRaise(bid, last, totalOf(state), rules.joker) ? raise(state, id, bid, company) : "badMove";
      }
      case "doubt":
        if (!last || last.by === id) return "badMove";
        return id === next || rules.anyone ? showdown(state, id, "doubt", company.rng) : "notYourTurn";
      case "exact":
        if (!last || !rules.exact) return "badMove";
        return id === next ? showdown(state, id, "exact", company.rng) : "notYourTurn";
      default:
        return "badMove";
    }
  },

  act(state, id, company, late) {
    const { rules, bids, full } = state;
    const last = bids.at(-1) ?? null;
    const total = totalOf(state);
    const hand = state.dice[id];
    const named = new Set(bids.filter(({ by }) => by !== id).map(({ face }) => face));
    const choice = late
      ? chooseLate(last, total, rules.joker)
      : choose({ hand, last, named, total, ...rules, short: hand.length < full }, company.rng);
    return choice.t === "bid" ? raise(state, id, choice, company) : showdown(state, id, choice.t, company.rng);
  },

  waiting: (state) => (isOver(state) ? [] : [state.next]),
  turn: ({ turn }) => turn,
  limit: ({ limit }) => (limit ? { ms: limit * 1000 } : null),
  lingerMs: ({ contested }) => (contested ? CUT_IN_MS : 0),

  track(state) {
    const last = state.bids.at(-1);
    return last && chance(last, totalOf(state), state.rules.joker) < DARING ? "pinch" : "battle";
  },

  eventMs(event) {
    switch (event.type) {
      case "roll":
        return 1700;
      case "bid":
        return 650;
      case "call":
        return 1500;
      case "lift":
        return LIFT_MS + (event.to - event.from) * HIT_MS + LIFT_REST_MS;
      case "verdict":
        return 2700;
      case "dice":
        return event.place ? 1900 : 1200;
      case "win":
        return 2400;
    }
  },

  result(state) {
    if (!isOver(state)) return null;
    return state.ids
      .map((id) => ({ id, place: placeOf(state, id) ?? 1 }))
      .map(({ id, place }) => ({ id, place, points: state.ids.length - place }))
      .sort((a, b) => a.place - b.place);
  },

  view(state, id) {
    return {
      round: state.round,
      seats: state.ids.map((seat) => ({ id: seat, dice: state.dice[seat].length, place: placeOf(state, seat) })),
      hand: state.dice[id] ?? [],
      bids: state.bids,
      show: isOver(state) ? state.last : null,
    };
  },
};

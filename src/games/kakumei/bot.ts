import { type Card, isJoker, rankOf } from "../../cards/cards.ts";
import { sortHand, strength } from "./cards.ts";
import {
  fieldOf,
  type Game,
  type KakumeiEvent,
  isFoulFinish,
  isReversed,
  pass,
  playCards,
  returnCards,
  settlePending,
} from "./engine.ts";
import { legalMoves, type Play } from "./plays.ts";

/** Lower is cheaper to let go of. */
function cost(play: Play, hand: readonly Card[], reversed: boolean, leading: boolean): number {
  const naturals = play.cards.filter((c) => !isJoker(c));
  const jokers = play.cards.length - naturals.length;
  const power =
    naturals.reduce((sum, c) => sum + strength(rankOf(c), reversed), 0) /
    Math.max(1, naturals.length);
  // Splitting a pair or triple wastes its remaining cards.
  const broken = new Set(naturals.map(rankOf)).size === 1
    ? hand.filter((c) => rankOf(c) === rankOf(naturals[0])).length - naturals.length
    : 0;
  return power + jokers * 9 + broken * 3 - (leading ? play.cards.length * 2 : 0);
}

function chooseMove(game: Game, seat: number, rng: () => number): Play | null {
  const { hand } = game.seats[seat];
  const field = fieldOf(game);
  const leading = field.top === null;
  const goesOut = (m: Play) => m.cards.length === hand.length;
  const all = legalMoves(hand, field);
  const clean = all.filter(
    (m) => !(goesOut(m) && isFoulFinish(m, game.rules, field.reversed)),
  );
  const moves = clean.length || !leading ? clean : all;
  if (!moves.length) return null;
  const winning = moves.find(goesOut);
  if (winning) return winning;

  let best = moves[0];
  let bestCost = Infinity;
  for (const move of moves) {
    const c = cost(move, hand, field.reversed, leading);
    if (c < bestCost) {
      best = move;
      bestCost = c;
    }
  }
  // Early on, sit out rather than burn an A, a 2 or a joker.
  if (!leading && hand.length > 6 && bestCost >= 14 && rng() < 0.55) return null;
  return best;
}

/** Plays one step for `seat`, which must be a seat the game is waiting for. */
export function actForSeat(game: Game, seat: number, rng: () => number): KakumeiEvent[] {
  const { hand } = game.seats[seat];
  let events;
  if (game.phase === "exchange") {
    const { count } = game.exchanges.find((e) => e.rich === seat && !e.done)!;
    events = returnCards(game, seat, sortHand(hand).slice(0, count));
  } else if (game.pending.length) {
    const weakest = sortHand(hand, isReversed(game)).slice(0, game.pending[0].max);
    events = settlePending(game, seat, weakest);
  } else {
    const move = chooseMove(game, seat, rng);
    events = move ? playCards(game, seat, move.cards) : pass(game, seat);
  }
  if (typeof events === "string") throw new Error(`bot made an illegal move: ${events}`);
  return events;
}

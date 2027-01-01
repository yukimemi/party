import {
  type Claim,
  type Game,
  type GameEvent,
  type Move,
  play,
  type Seat,
  turnOptions,
} from "./engine.ts";
import { countKinds, shantenOf, usefulKinds } from "./shape.ts";
import {
  doraOf,
  EAST,
  isHonor,
  isOrphan,
  isRed,
  type Kind,
  kindOf,
  suitOf,
  type Tile,
  WHITE,
} from "./tiles.ts";
import type { Meld } from "./yaku.ts";

/** How many of each kind `seat` can see, its own tiles included. */
function seenBy(game: Game, seat: number): number[] {
  const own = game.seats[seat].hand;
  return countKinds([
    ...own,
    ...(seat === game.turn && game.drawn !== null ? [game.drawn] : []),
    ...game.indicators.slice(0, game.shown),
    ...game.seats.flatMap((s) => [
      ...s.norths,
      ...s.melds.flatMap((m) => m.tiles),
      ...s.river.filter((d) => !d.taken).map((d) => d.tile),
    ]),
  ]);
}

const isPrized = (game: Game, seat: number, kind: Kind) =>
  kind >= WHITE ||
  kind === EAST + game.wind ||
  kind === EAST + ((seat - game.dealer + game.seats.length) % game.seats.length);

/** Whether a tile gets in the way of the only yaku an open hand is likely to have. */
function misfits(game: Game, seat: number, melds: readonly Meld[], kind: Kind): boolean {
  if (!melds.some((m) => m.type !== "closedKan")) return false;
  const blocks = melds.map((m) => kindOf(m.tiles[0]));
  if (blocks.some((k, i) => melds[i].type !== "chi" && isPrized(game, seat, k))) return false;
  const simple = melds.every((m) => m.tiles.every((t) => !isOrphan(kindOf(t))));
  if (simple && game.rules.openTanyao) return isOrphan(kind);
  const suit = blocks.map(suitOf).find((s) => s < 3);
  return !isHonor(kind) && suit !== undefined && suitOf(kind) !== suit;
}

/** How likely a tile is to be what a riichi waits for; 0 is certainly safe. */
function dangerOf(kind: Kind, threat: Seat, seen: readonly number[]): number {
  const thrown = (k: Kind) => threat.river.some((d) => kindOf(d.tile) === k);
  if (thrown(kind)) return 0;
  if (isHonor(kind)) return seen[kind] >= 3 ? 1 : seen[kind] === 2 ? 3 : 6;
  const rank = kind % 9;
  const covered = (rank < 3 || thrown(kind - 3)) && (rank > 5 || thrown(kind + 3));
  const edge = Math.min(rank, 8 - rank);
  return covered ? 2 + Math.min(edge, 2) : 6 + Math.min(edge, 3) * 1.5;
}

const threatsTo = (game: Game, seat: number) => game.seats.filter((s, i) => i !== seat && s.riichi !== "none");

function chooseDiscard(game: Game, seat: number): Tile {
  const player = game.seats[seat];
  const held = game.drawn === null ? player.hand : [...player.hand, game.drawn];
  const allowed = held.filter((t) => !game.barred.includes(kindOf(t)));
  const calls = player.melds.length;
  const counts = countKinds(held);
  const seen = seenBy(game, seat);
  const dora = game.indicators.slice(0, game.shown).map((t) => doraOf(t, game.rules.seats));
  const threats = threatsTo(game, seat);
  const danger = (tile: Tile) => threats.reduce((sum, s) => sum + dangerOf(kindOf(tile), s, seen), 0);
  const worth = (tile: Tile) => dora.filter((k) => k === kindOf(tile)).length + (isRed(tile) ? 1 : 0);

  const now = shantenOf(counts, calls);
  const riches = held.reduce((sum, t) => sum + worth(t), 0);
  // Push with a ready hand, or a rich one nearly there; otherwise get out of the way.
  if (threats.length && now > (riches >= 2 ? 1 : 0))
    return allowed.reduce((best, t) => (danger(t) < danger(best) ? t : best));

  let best = allowed[0];
  let bestScore = -Infinity;
  const tried = new Set<string>();
  for (const tile of allowed) {
    const kind = kindOf(tile);
    const label = `${kind}${isRed(tile)}`;
    if (tried.has(label)) continue;
    tried.add(label);
    counts[kind]--;
    const shanten = shantenOf(counts, calls);
    let score = -1000 * shanten;
    if (shanten <= now) {
      const room = usefulKinds(counts, calls, shanten).reduce((sum, k) => sum + Math.max(0, 4 - seen[k]), 0);
      score += room * 10;
    }
    counts[kind]++;
    score -= worth(tile) * 45 + danger(tile) * 4;
    if (misfits(game, seat, player.melds, kind)) score += 400;
    // Between equals, let go of what is hardest to build on.
    if (isHonor(kind)) score += counts[kind] > 1 && isPrized(game, seat, kind) ? -20 : 14;
    else score += 8 - 2 * Math.min(kind % 9, 8 - (kind % 9));
    if (score > bestScore) [best, bestScore] = [tile, score];
  }
  return best;
}

/** What the CPU would say to the tile on offer. */
export function chooseAnswer(game: Game, claim: Claim): Extract<Move, { t: "answer" }> {
  const pass = { t: "answer", type: "pass" } as const;
  if (claim.ron) return { t: "answer", type: "ron" };
  const { seat } = claim;
  const { hand, melds } = game.seats[seat];
  const { tile, by } = game.offer!;
  const calls = melds.length;
  const before = shantenOf(countKinds(hand), calls);
  if (threatsTo(game, seat).length && before > 1) return pass;

  let best: ReturnType<typeof chooseAnswer> = pass;
  let bestShanten = before;
  for (const type of ["pon", "chi"] as const)
    for (const pair of claim[type]) {
      const rest = hand.filter((t) => !pair.includes(t));
      const counts = countKinds(rest);
      let after = Infinity;
      for (const kind of new Set(rest.map(kindOf))) {
        counts[kind]--;
        after = Math.min(after, shantenOf(counts, calls + 1));
        counts[kind]++;
      }
      if (after >= bestShanten) continue;
      const table: Meld[] = [...melds, { type, tiles: [tile, ...pair], from: by }];
      const prized = type === "pon" && isPrized(game, seat, kindOf(tile));
      const astray = rest.filter((t) => misfits(game, seat, table, kindOf(t))).length;
      // A closed hand this close is better off waiting for a riichi.
      if (!prized && (after > 2 || astray > 2 || (calls === 0 && before <= 1))) continue;
      best = { t: "answer", type, tiles: pair };
      bestShanten = after;
    }
  return best;
}

/** What the CPU would do for `seat`, which must be a seat the game is waiting for. */
export function chooseMove(game: Game, seat: number, rng: () => number): Move {
  if (game.phase === "claim") return chooseAnswer(game, game.claims.find((c) => c.seat === seat)!);
  const options = turnOptions(game, seat)!;
  if (options.tsumo) return { t: "tsumo" };
  const player = game.seats[seat];
  const held = game.drawn === null ? player.hand : [...player.hand, game.drawn];
  const counts = countKinds(held);
  const orphans = counts.filter((n, kind) => n > 0 && isOrphan(kind)).length;
  if (options.nine && orphans < 11) return { t: "nine" };
  if (options.north && orphans < 11) return { t: "north" };
  if (options.kans.length && !threatsTo(game, seat).length) {
    const calls = player.melds.length;
    const now = shantenOf(counts, calls);
    for (const kind of options.kans) {
      const own = counts[kind];
      counts[kind] = 0;
      const after = shantenOf(counts, calls + (own === 4 ? 1 : 0));
      counts[kind] = own;
      if (after <= now) return { t: "kan", kind };
    }
  }
  if (player.riichi !== "none") return { t: "discard", tile: game.drawn! };
  const tile = chooseDiscard(game, seat);
  return { t: "discard", tile, riichi: options.riichi.includes(tile) && rng() < 0.92 };
}

/** The least a player out of time would want: take a win, otherwise let things be. */
function chooseIdle(game: Game, seat: number): Move {
  if (game.phase === "claim")
    return { t: "answer", type: game.claims.find((c) => c.seat === seat)!.ron ? "ron" : "pass" };
  if (turnOptions(game, seat)!.tsumo) return { t: "tsumo" };
  return { t: "discard", tile: game.drawn ?? chooseDiscard(game, seat) };
}

function must(game: Game, seat: number, move: Move): GameEvent[] {
  const events = play(game, seat, move);
  if (typeof events === "string") throw new Error(`illegal move ${JSON.stringify(move)}: ${events}`);
  return events;
}

export const actForSeat = (game: Game, seat: number, rng: () => number) =>
  must(game, seat, chooseMove(game, seat, rng));

export const idleForSeat = (game: Game, seat: number) => must(game, seat, chooseIdle(game, seat));

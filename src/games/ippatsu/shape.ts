import { isOrphan, type Kind, KINDS, kindOf, type Tile } from "./tiles.ts";

export function countKinds(tiles: readonly Tile[]): number[] {
  const counts = new Array<number>(KINDS).fill(0);
  for (const tile of tiles) counts[kindOf(tile)]++;
  return counts;
}

/**
 * For one suit, the most half-finished pairs of tiles left beside `sets`
 * complete ones, indexed `pair * 5 + sets`; -1 where that split is impossible.
 */
type Splits = Int8Array;

const SLOTS = 10;
/** Suits repeat endlessly between hands that differ by a tile. */
const memo = new Map<number, Splits>();
const MEMO_LIMIT = 30_000;

function splitsOf(counts: readonly number[], from: number): Splits {
  const size = from === 27 ? 7 : 9;
  const runs = size === 9;
  let key = runs ? 1 : 2;
  for (let i = 0; i < size; i++) key = key * 5 + counts[from + i];
  const known = memo.get(key);
  if (known) return known;

  const best: Splits = new Int8Array(SLOTS).fill(-1);
  const left = counts.slice(from, from + size);
  const walk = (i: number, sets: number, halves: number, pair: 0 | 1) => {
    while (i < size && left[i] === 0) i++;
    if (i === size) {
      const slot = pair * 5 + Math.min(sets, 4);
      if (halves > best[slot]) best[slot] = halves;
      return;
    }
    if (left[i] >= 3) {
      left[i] -= 3;
      walk(i, sets + 1, halves, pair);
      left[i] += 3;
    }
    if (left[i] >= 2) {
      left[i] -= 2;
      if (!pair) walk(i, sets, halves, 1);
      walk(i, sets, halves + 1, pair);
      left[i] += 2;
    }
    if (runs) {
      const next = i + 1 < size && left[i + 1] > 0;
      const after = i + 2 < size && left[i + 2] > 0;
      left[i]--;
      if (next && after) {
        left[i + 1]--;
        left[i + 2]--;
        walk(i, sets + 1, halves, pair);
        left[i + 1]++;
        left[i + 2]++;
      }
      for (const [there, j] of [[next, i + 1], [after, i + 2]] as const) {
        if (!there) continue;
        left[j]--;
        walk(i, sets, halves + 1, pair);
        left[j]++;
      }
      left[i]++;
    }
    // Leave this tile out of it.
    left[i]--;
    walk(i, sets, halves, pair);
    left[i]++;
  };
  walk(0, 0, 0, 0);
  if (memo.size >= MEMO_LIMIT) memo.clear();
  memo.set(key, best);
  return best;
}

/** Tiles away from being ready: 0 is ready, -1 is complete. `calls` is how many sets are already on the table. */
export function shantenOf(counts: readonly number[], calls: number): number {
  const need = 4 - calls;
  let total = splitsOf(counts, 0);
  for (const from of [9, 18, 27]) {
    const suit = splitsOf(counts, from);
    const merged: Splits = new Int8Array(SLOTS).fill(-1);
    for (let a = 0; a < SLOTS; a++) {
      if (total[a] < 0) continue;
      for (let b = 0; b < SLOTS; b++) {
        if (suit[b] < 0 || (a >= 5 && b >= 5)) continue;
        const sets = (a % 5) + (b % 5);
        if (sets > 4) continue;
        const slot = (a >= 5 || b >= 5 ? 5 : 0) + sets;
        merged[slot] = Math.max(merged[slot], total[a] + suit[b]);
      }
    }
    total = merged;
  }
  let best = 8;
  for (let slot = 0; slot < SLOTS; slot++) {
    if (total[slot] < 0) continue;
    const sets = Math.min(slot % 5, need);
    best = Math.min(best, 2 * (need - sets) - Math.min(total[slot], need - sets) - (slot >= 5 ? 1 : 0));
  }
  if (calls) return best;

  let pairs = 0;
  let kinds = 0;
  let orphans = 0;
  let orphanPair = 0;
  for (let kind = 0; kind < KINDS; kind++) {
    if (!counts[kind]) continue;
    kinds++;
    if (counts[kind] >= 2) pairs++;
    if (!isOrphan(kind)) continue;
    orphans++;
    if (counts[kind] >= 2) orphanPair = 1;
  }
  return Math.min(best, 6 - pairs + Math.max(0, 7 - kinds), 13 - orphans - orphanPair);
}

/** Kinds that bring a hand a step closer. `counts` is left as it was. */
export function usefulKinds(counts: number[], calls: number, shanten: number): Kind[] {
  const out: Kind[] = [];
  for (let kind = 0; kind < KINDS; kind++) {
    if (counts[kind] >= 4) continue;
    counts[kind]++;
    if (shantenOf(counts, calls) < shanten) out.push(kind);
    counts[kind]--;
  }
  return out;
}

/**
 * Kinds that complete a hand waiting for its last tile, empty when it is not
 * ready. `melded` are the tiles on the table: a fifth copy is no wait.
 */
export function waitsOf(hand: readonly Tile[], calls: number, melded: readonly Tile[] = []): Kind[] {
  const counts = countKinds(hand);
  if (shantenOf(counts, calls) !== 0) return [];
  const shown = countKinds(melded);
  return usefulKinds(counts, calls, 0).filter((kind) => counts[kind] + shown[kind] < 4);
}

export interface Group {
  type: "run" | "triplet";
  /** Lowest kind in it. */
  kind: Kind;
}

export interface Split {
  pair: Kind;
  groups: Group[];
}

/** Every way to read a complete hand as sets and a pair. */
export function splitHand(counts: readonly number[]): Split[] {
  const left = [...counts];
  const out: Split[] = [];
  const groups: Group[] = [];
  const walk = (pair: Kind, from: Kind) => {
    let kind = from;
    while (kind < KINDS && left[kind] === 0) kind++;
    if (kind === KINDS) {
      out.push({ pair, groups: [...groups] });
      return;
    }
    if (left[kind] >= 3) {
      left[kind] -= 3;
      groups.push({ type: "triplet", kind });
      walk(pair, kind);
      groups.pop();
      left[kind] += 3;
    }
    if (kind < 27 && kind % 9 < 7 && left[kind + 1] && left[kind + 2]) {
      for (let i = 0; i < 3; i++) left[kind + i]--;
      groups.push({ type: "run", kind });
      walk(pair, kind);
      groups.pop();
      for (let i = 0; i < 3; i++) left[kind + i]++;
    }
  };
  for (let pair = 0; pair < KINDS; pair++) {
    if (left[pair] < 2) continue;
    left[pair] -= 2;
    walk(pair, 0);
    left[pair] += 2;
  }
  return out;
}

export const isSevenPairs = (counts: readonly number[]) => counts.filter((n) => n === 2).length === 7;

export const isThirteenOrphans = (counts: readonly number[]) =>
  counts.every((n, kind) => (isOrphan(kind) ? n >= 1 : n === 0)) &&
  counts.reduce((a, b) => a + b, 0) === 14;

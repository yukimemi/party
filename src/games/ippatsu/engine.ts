import { shuffled } from "../../game/module.ts";
import type { Rules } from "./options.ts";
import { countKinds, isThirteenOrphans, shantenOf, splitHand, waitsOf } from "./shape.ts";
import {
  byKind,
  doraOf,
  EAST,
  isOrphan,
  isRed,
  type Kind,
  KINDS,
  kindOf,
  NORTH,
  type Tile,
  tileSet,
} from "./tiles.ts";
import { baseOf, evaluate, type HandValue, isConcealed, type Meld } from "./yaku.ts";

/** Tiles kept back at the end of the wall for replacement draws. */
const RESERVE = 4;
/** Indicators for dora, then as many again for the ones underneath. */
const INDICATORS = 5;
const RIICHI_STICK = 1000;
const MAX_KANS = 4;

export interface Discarded {
  tile: Tile;
  /** Thrown straight from the wall. */
  drawn: boolean;
  riichi: boolean;
  /** Called by somebody, so it lies with them now. */
  taken: boolean;
}

export interface Seat {
  id: string;
  /** Sorted, without the tile just drawn. */
  hand: Tile[];
  melds: Meld[];
  river: Discarded[];
  /** Norths set aside, with three players. */
  norths: Tile[];
  score: number;
  riichi: "none" | "riichi" | "double";
  /** Still within one go-around of the riichi. */
  ippatsu: boolean;
  /** What completes the hand, while it is not this seat's turn. */
  waits: Kind[];
  /** Let a winning tile go by, and may not win off a discard until the next own turn. */
  missed: boolean;
  /** The same after a riichi, where it lasts. */
  missedForGood: boolean;
  /** Wants to be asked about wins only. */
  quiet: boolean;
}

export type CallType = "ron" | "pon" | "kan" | "chi";

export interface Claim {
  seat: number;
  ron: boolean;
  /** Pairs from the hand that would go with the tile. */
  pon: Tile[][];
  chi: Tile[][];
  kan: boolean;
  answer: { type: CallType; tiles: Tile[] } | "pass" | null;
}

export interface Win {
  by: string;
  /** Null when self-drawn. */
  from: string | null;
  hand: Tile[];
  melds: Meld[];
  norths: number;
  tile: Tile;
  value: HandValue;
  limit: string | null;
  /** From the other players, riichi sticks aside. */
  points: number;
}

export interface Outcome {
  wins: Win[];
  /** Why nobody won. */
  draw: string | null;
  /** Hands shown at a draw. */
  ready: { id: string; hand: Tile[]; melds: Meld[]; waits: Kind[] }[];
  /** By seat. */
  deltas: number[];
  /** Points from riichi sticks, which went to the first winner. */
  pot: number;
  indicators: Tile[];
  /** Shown only to a winner with a riichi. */
  hidden: Tile[];
}

/** Plain JSON. Seats are referred to by index, players by id. */
export interface Game {
  rules: Rules;
  /** `claim` waits for answers to the last tile; `scored` shows a finished hand. */
  phase: "turn" | "claim" | "scored" | "over";
  /** In turn order, the first dealer first. */
  seats: Seat[];
  /** Hands dealt so far, counting repeats. */
  deals: number;
  /** 0 for the east round, and who deals within it. */
  wind: number;
  dealer: number;
  /** Repeats and draws in a row. */
  honba: number;
  /** Riichi sticks on the table. */
  sticks: number;
  /** Drawn from the end; the first few are replacements. */
  wall: Tile[];
  indicators: Tile[];
  hidden: Tile[];
  /** Indicators turned over. */
  shown: number;
  turn: number;
  /** The tile just drawn, or null right after a call. */
  drawn: Tile | null;
  /** The drawn tile is a replacement. */
  replaced: boolean;
  /** Somebody called, which ends every first-turn privilege. */
  called: boolean;
  /** Kinds that may not be thrown right after calling for them. */
  barred: Kind[];
  claims: Claim[];
  /** The tile on offer, and whether it is from a kan rather than a discard. */
  offer: { tile: Tile; by: number; kan: boolean } | null;
  outcome: Outcome | null;
  /** Seats that have seen enough of the outcome. */
  done: number[];
  /** Player ids, best first, once over. */
  order: string[] | null;
}

export type GameEvent =
  | { type: "deal"; wind: number; hand: number; honba: number; dealer: string; last: boolean }
  /** What was drawn is nobody else's business. */
  | { type: "draw"; by: string }
  | { type: "riichi"; by: string; double: boolean }
  | { type: "discard"; by: string; tile: Tile; drawn: boolean; riichi: boolean }
  | { type: "call"; by: string; from: string; kind: "chi" | "pon" | "kan" }
  | { type: "kan"; by: string }
  | { type: "north"; by: string }
  | { type: "dora"; tile: Tile }
  | { type: "win"; by: string; from: string | null; tile: Tile; ippatsu: boolean }
  | { type: "value"; by: string; title: string; points: number; grade: Grade }
  | { type: "drawn"; reason: string }
  | { type: "over" };

/** How loud a win gets. */
export type Grade = "plain" | "mangan" | "haneman" | "baiman" | "yakuman";

export type Refusal = "notYourTurn" | "badTile" | "barred" | "notReady" | "tooLate";

type Result = GameEvent[] | Refusal;

/** Everything a seat can do, as it also travels from the phones. */
export type Move =
  | { t: "discard"; tile: Tile; riichi?: boolean }
  | { t: "tsumo" }
  | { t: "kan"; kind: Kind }
  | { t: "north" }
  | { t: "nine" }
  /** `tiles` are the two from the hand, for a pon or a chi. */
  | { t: "answer"; type: CallType | "pass"; tiles?: Tile[] };

export const startScore = (rules: Rules) => (rules.seats === 3 ? 35_000 : 25_000);

export function startGame(
  ids: readonly string[],
  rules: Rules,
  rng: () => number,
): { game: Game; events: GameEvent[] } {
  const game: Game = {
    rules,
    phase: "turn",
    seats: shuffled(ids, rng).map((id) => ({
      id,
      hand: [],
      melds: [],
      river: [],
      norths: [],
      score: startScore(rules),
      riichi: "none",
      ippatsu: false,
      waits: [],
      missed: false,
      missedForGood: false,
      quiet: false,
    })),
    deals: 0,
    wind: 0,
    dealer: 0,
    honba: 0,
    sticks: 0,
    wall: [],
    indicators: [],
    hidden: [],
    shown: 0,
    turn: 0,
    drawn: null,
    replaced: false,
    called: false,
    barred: [],
    claims: [],
    offer: null,
    outcome: null,
    done: [],
    order: null,
  };
  return { game, events: deal(game, rng) };
}

function deal(game: Game, rng: () => number): GameEvent[] {
  const { rules, dealer } = game;
  const wall = shuffled(tileSet(rules.seats, rules.red), rng);
  game.seats.forEach((seat) =>
    Object.assign(seat, {
      hand: wall.splice(-13).sort(byKind),
      melds: [],
      river: [],
      norths: [],
      riichi: "none",
      ippatsu: false,
      missed: false,
      missedForGood: false,
    } satisfies Partial<Seat>),
  );
  Object.assign(game, {
    phase: "turn",
    deals: game.deals + 1,
    indicators: wall.splice(-INDICATORS),
    hidden: wall.splice(-INDICATORS),
    wall,
    shown: 1,
    called: false,
    barred: [],
    claims: [],
    offer: null,
    outcome: null,
    done: [],
  } satisfies Partial<Game>);
  for (const seat of game.seats) seat.waits = waitsOf(seat.hand, 0);
  return [
    {
      type: "deal",
      wind: game.wind,
      hand: dealer + 1,
      honba: game.honba,
      dealer: game.seats[dealer].id,
      last: isLastHand(game),
    },
    ...draw(game, dealer),
  ];
}

export const tilesLeft = (game: Game) => game.wall.length - RESERVE;

const windOf = (game: Game, seat: number): Kind => EAST + ((seat - game.dealer + game.seats.length) % game.seats.length);

const meldedTiles = ({ melds, norths }: Seat) => [...melds.flatMap((m) => m.tiles), ...norths];

/** Concealed tiles, the drawn one included. */
const heldBy = (game: Game, seat: number) =>
  seat === game.turn && game.drawn !== null ? [...game.seats[seat].hand, game.drawn] : game.seats[seat].hand;

const isFirstTurn = (game: Game, seat: number) => !game.called && game.seats[seat].river.length === 0;

const kansOf = (seat: Seat) => seat.melds.filter((m) => m.tiles.length === 4).length;
const totalKans = (game: Game) => game.seats.reduce((n, seat) => n + kansOf(seat), 0);
/** Four kans between them end the hand; one player alone may go on for the limit hand. */
const isFourKans = (game: Game) =>
  game.rules.abort && totalKans(game) === MAX_KANS && !game.seats.some((s) => kansOf(s) === MAX_KANS);

/** Takes the next tile, or a replacement from the other end. */
function draw(game: Game, seat: number, replacement = false): GameEvent[] {
  Object.assign(game, {
    phase: "turn",
    turn: seat,
    drawn: (replacement ? game.wall.shift() : game.wall.pop()) ?? null,
    replaced: replacement,
    barred: [],
    claims: [],
    offer: null,
  } satisfies Partial<Game>);
  return [{ type: "draw", by: game.seats[seat].id }];
}

function valueFor(game: Game, seat: number, tile: Tile, tsumo: boolean, chankan = false): HandValue | null {
  const player = game.seats[seat];
  const { indicators, hidden, shown, rules } = game;
  const dora = (from: readonly Tile[]) => from.slice(0, shown).map((t) => doraOf(t, rules.seats));
  return evaluate({
    hand: [...player.hand, tile],
    melds: player.melds,
    tile,
    tsumo,
    seatWind: windOf(game, seat),
    roundWind: EAST + game.wind,
    riichi: player.riichi,
    ippatsu: player.ippatsu,
    rinshan: tsumo && game.replaced,
    chankan,
    last: tilesLeft(game) === 0,
    first: isFirstTurn(game, seat),
    onRiichiTile: !tsumo && !chankan && game.seats[game.turn].river.at(-1)?.riichi === true,
    dora: dora(indicators),
    ura: dora(hidden),
    norths: player.norths.length,
    rules,
  });
}

/** May not win off a discard, having thrown or passed up a winning tile. */
export function isFuriten({ waits, river, missed, missedForGood }: Seat): boolean {
  return missed || missedForGood || river.some(({ tile }) => waits.includes(kindOf(tile)));
}

const canAct = (game: Game, seat: number) => game.phase === "turn" && game.turn === seat;

export interface TurnOptions {
  tsumo: boolean;
  /** Tiles that may go with a riichi. */
  riichi: Tile[];
  kans: Kind[];
  north: boolean;
  /** Nine or more different terminals and honours on the first draw. */
  nine: boolean;
  barred: Kind[];
}

export function turnOptions(game: Game, seat: number): TurnOptions | null {
  if (!canAct(game, seat)) return null;
  const { drawn, rules, seats } = game;
  const player = seats[seat];
  const options: TurnOptions = { tsumo: false, riichi: [], kans: [], north: false, nine: false, barred: game.barred };
  if (drawn === null) return options;
  const held = heldBy(game, seat);
  const counts = countKinds(held);
  const calls = player.melds.length;
  const left = tilesLeft(game);
  const shanten = shantenOf(counts, calls);

  options.tsumo = shanten === -1 && valueFor(game, seat, drawn, true) !== null;
  if (left > 0) {
    options.north = rules.seats === 3 && counts[NORTH] > 0 && (player.riichi === "none" || kindOf(drawn) === NORTH);
    if (totalKans(game) < MAX_KANS)
      for (let kind = 0; kind < KINDS; kind++) {
        const added = counts[kind] > 0 && player.melds.some((m) => m.type === "pon" && kindOf(m.tiles[0]) === kind);
        if (added || (counts[kind] === 4 && (player.riichi === "none" || keepsWaits(player, kind, drawn))))
          options.kans.push(kind);
      }
  }
  if (player.riichi === "none" && shanten <= 0 && isConcealed(player.melds) && player.score >= RIICHI_STICK && left >= seats.length)
    options.riichi = held.filter((tile) => waitsWithout(player, held, tile).length > 0);
  options.nine =
    rules.abort && isFirstTurn(game, seat) && counts.filter((n, kind) => n > 0 && isOrphan(kind)).length >= 9;
  return options;
}

const waitsWithout = (player: Seat, held: readonly Tile[], tile: Tile) =>
  waitsOf(held.filter((t) => t !== tile), player.melds.length, meldedTiles(player));

/** After a riichi, a kan may not change what the hand waits for or how it reads. */
function keepsWaits(player: Seat, kind: Kind, drawn: Tile): boolean {
  if (kindOf(drawn) !== kind) return false;
  const rest = player.hand.filter((t) => kindOf(t) !== kind);
  const waits = waitsOf(rest, player.melds.length + 1, meldedTiles(player));
  if (String(waits) !== String(player.waits)) return false;
  return waits.every((wait) => {
    const counts = countKinds(player.hand);
    counts[wait]++;
    return splitHand(counts).every(({ groups }) => groups.some((g) => g.type === "triplet" && g.kind === kind));
  });
}

/** Where a seat comes after the one that offered a tile; nearest goes first. */
const distance = (game: Game, from: number, to: number) => (to - from + game.seats.length) % game.seats.length;

/** One of each way to pick tiles, telling red fives apart but not plain copies. */
function pickTwo(hand: readonly Tile[], first: Kind, second: Kind): Tile[][] {
  const out = new Map<string, Tile[]>();
  hand.forEach((a, i) => {
    hand.forEach((b, j) => {
      if (kindOf(a) !== first || kindOf(b) !== second || i === j || (first === second && j < i)) return;
      const label = [a, b].map((t) => (isRed(t) ? "r" : "") + kindOf(t)).sort().join();
      if (!out.has(label)) out.set(label, [a, b]);
    });
  });
  return [...out.values()];
}

/** Opens the floor for the offered tile; whoever cannot use it is not asked. */
function offer(game: Game, by: number, tile: Tile, kan?: "closed" | "added") {
  const kind = kindOf(tile);
  // After either, the hand ends with this tile unless somebody wins off it.
  const last = tilesLeft(game) === 0 || isFourKans(game);
  const claims: Claim[] = [];
  game.seats.forEach((seat, index) => {
    if (index === by) return;
    const claim: Claim = { seat: index, ron: false, pon: [], chi: [], kan: false, answer: null };
    if (seat.waits.includes(kind) && !isFuriten(seat))
      claim.ron = kan === "closed"
        ? seat.melds.length === 0 && isThirteenOrphans(countKinds([...seat.hand, tile]))
        : valueFor(game, index, tile, false, kan === "added") !== null;
    if (!kan && !last && seat.riichi === "none" && !seat.quiet) {
      claim.pon = pickTwo(seat.hand, kind, kind);
      claim.kan = seat.hand.filter((t) => kindOf(t) === kind).length === 3 && totalKans(game) < MAX_KANS;
      if (game.rules.seats === 4 && kind < EAST && distance(game, by, index) === 1)
        for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
          const rank = kind % 9;
          if (rank + a < 0 || rank + b > 8) continue;
          claim.chi.push(...pickTwo(seat.hand, kind + a, kind + b));
        }
      // A call that leaves nothing to throw is no call.
      const playable = (pair: Tile[], type: "chi" | "pon") => {
        const barred = barredAfter(tile, pair, type);
        return seat.hand.some((t) => !pair.includes(t) && !barred.includes(kindOf(t)));
      };
      claim.pon = claim.pon.filter((pair) => playable(pair, "pon"));
      claim.chi = claim.chi.filter((pair) => playable(pair, "chi"));
    }
    if (claim.ron || claim.kan || claim.pon.length || claim.chi.length) claims.push(claim);
  });
  Object.assign(game, { phase: "claim", offer: { tile, by, kan: kan !== undefined }, claims } satisfies Partial<Game>);
}

/** Throwing back the tile just called, or its other end, is not allowed. */
function barredAfter(tile: Tile, pair: readonly Tile[], type: "chi" | "pon"): Kind[] {
  const kind = kindOf(tile);
  if (type === "pon") return [kind];
  const [low, high] = pair.map(kindOf).sort((a, b) => a - b);
  const barred = [kind];
  if (high - low === 1) {
    const other = kind < low ? high + 1 : low - 1;
    if (Math.floor(other / 9) === Math.floor(kind / 9) && other >= 0) barred.push(other);
  }
  return barred;
}

export function discard(
  game: Game,
  seat: number,
  tile: Tile,
  riichi: boolean,
): Result {
  if (!canAct(game, seat)) return "notYourTurn";
  const player = game.seats[seat];
  const held = heldBy(game, seat);
  if (!held.includes(tile)) return "badTile";
  if (game.barred.includes(kindOf(tile))) return "barred";
  const drawn = tile === game.drawn;
  if (player.riichi !== "none" && !drawn) return "badTile";
  if (riichi && !turnOptions(game, seat)?.riichi.includes(tile)) return "notReady";

  const events: GameEvent[] = [];
  const by = player.id;
  player.ippatsu = false;
  player.missed = false;
  if (riichi) {
    const double = isFirstTurn(game, seat);
    player.riichi = double ? "double" : "riichi";
    events.push({ type: "riichi", by, double });
  }
  player.hand = held.filter((t) => t !== tile).sort(byKind);
  player.river.push({ tile, drawn, riichi, taken: false });
  player.waits = waitsOf(player.hand, player.melds.length, meldedTiles(player));
  game.drawn = null;
  game.barred = [];
  events.push({ type: "discard", by, tile, drawn, riichi });
  offer(game, seat, tile);
  return [...events, ...settle(game)];
}

/** What a seat says about the tile on offer. */
export function answer(
  game: Game,
  seat: number,
  type: CallType | "pass",
  tiles: readonly Tile[],
): Result {
  const claim = game.claims.find((c) => c.seat === seat);
  if (game.phase !== "claim" || !claim || claim.answer) return "tooLate";
  if (type === "pass") claim.answer = "pass";
  else if (type === "ron" || type === "kan") {
    if (!claim[type]) return "badTile";
    claim.answer = { type, tiles: [] };
  } else {
    const wanted = claim[type].find((pair) => pair.length === tiles.length && pair.every((t) => tiles.includes(t)));
    if (!wanted) return "badTile";
    claim.answer = { type, tiles: wanted };
  }
  return settle(game);
}

/** Acts on the answers as soon as nobody left could change what happens. */
function settle(game: Game): GameEvent[] {
  const { claims, offer: offered } = game;
  const { by, tile, kan } = offered!;
  const open = claims.filter((c) => c.answer === null);
  const said = (type: CallType) =>
    claims.filter((c) => c.answer && c.answer !== "pass" && c.answer.type === type);

  let rons = said("ron").sort((a, b) => distance(game, by, a.seat) - distance(game, by, b.seat));
  if (!game.rules.manyRon) rons = rons.slice(0, 1);
  const awaited = open.some(
    (c) => c.ron && (game.rules.manyRon || !rons.length || distance(game, by, c.seat) < distance(game, by, rons[0].seat)),
  );
  if (awaited) return [];
  if (rons.length) {
    if (kan) {
      // A robbed concealed kan leaves the other three tiles in the declarer's hand.
      const player = game.seats[by];
      const meld = player.melds.at(-1);
      if (meld?.type === "closedKan" && meld.tiles[0] === tile) {
        player.melds.pop();
        player.hand = [...player.hand, ...meld.tiles.slice(1)].sort(byKind);
      }
    }
    return finish(game, rons.map((c) => c.seat), by, tile, kan);
  }

  // Only one seat can hold the pair for a pon, so these never compete.
  const strong = said("pon")[0] ?? said("kan")[0];
  if (!strong && open.some((c) => c.pon.length || c.kan)) return [];
  const caller = strong ?? said("chi")[0];
  if (!caller && open.length) return [];

  // Nobody won, so whoever could have has now let it go by.
  for (const [index, seat] of game.seats.entries()) {
    if (index === by || !seat.waits.includes(kindOf(tile))) continue;
    if (kan && !claims.some((c) => c.seat === index && c.ron)) continue;
    seat.missed = true;
    if (seat.riichi !== "none") seat.missedForGood = true;
  }
  if (kan) {
    const kind = kindOf(tile);
    const pon = game.seats[by].melds.find((meld) => meld.type === "pon" && kindOf(meld.tiles[0]) === kind);
    if (pon) {
      pon.type = "addedKan";
      pon.tiles.push(tile);
    }
    return completeKan(game, by);
  }
  acceptRiichi(game, by);
  if (caller && caller.answer && caller.answer !== "pass") return call(game, caller.seat, caller.answer.type, caller.answer.tiles);

  const reason = abortReason(game);
  if (reason) return drawnGame(game, reason);
  if (tilesLeft(game) === 0) return drawnGame(game, null);
  return draw(game, (by + 1) % game.seats.length);
}

/** The stick goes down once the tile has survived. */
function acceptRiichi(game: Game, seat: number) {
  const player = game.seats[seat];
  if (!player.river.at(-1)?.riichi) return;
  player.score -= RIICHI_STICK;
  game.sticks++;
  player.ippatsu = true;
}

function abortReason(game: Game): string | null {
  const { rules, seats } = game;
  if (!rules.abort) return null;
  if (isFourKans(game)) return "四開槓";
  if (seats.length < 4) return null;
  if (seats.every((s) => s.riichi !== "none")) return "四家立直";
  const first = kindOf(seats[0].river[0]?.tile ?? 0);
  if (!game.called && first >= EAST && first <= NORTH && seats.every((s) => s.river.length === 1 && kindOf(s.river[0].tile) === first))
    return "四風連打";
  return null;
}

function disturb(game: Game) {
  game.called = true;
  for (const seat of game.seats) seat.ippatsu = false;
}

function call(game: Game, seat: number, type: CallType, pair: readonly Tile[]): GameEvent[] {
  const { by, tile } = game.offer!;
  const player = game.seats[seat];
  const tiles = type === "kan" ? player.hand.filter((t) => kindOf(t) === kindOf(tile)) : pair;
  const kind = type as Exclude<CallType, "ron">;
  disturb(game);
  game.seats[by].river.at(-1)!.taken = true;
  player.hand = player.hand.filter((t) => !tiles.includes(t));
  player.melds.push({ type: kind, tiles: [tile, ...tiles], from: by });
  const event: GameEvent = { type: "call", by: player.id, from: game.seats[by].id, kind };
  if (kind === "kan") return [event, turnDora(game), ...draw(game, seat, true)];
  Object.assign(game, {
    phase: "turn",
    turn: seat,
    drawn: null,
    replaced: false,
    claims: [],
    offer: null,
    barred: barredAfter(tile, pair, kind),
  } satisfies Partial<Game>);
  return [event];
}

function turnDora(game: Game): GameEvent {
  game.shown++;
  return { type: "dora", tile: game.indicators[game.shown - 1] };
}

/** Declares a kan from the hand, or adds the fourth tile to a pon. */
function declareKan(game: Game, seat: number, kind: Kind): Result {
  if (!canAct(game, seat)) return "notYourTurn";
  if (!turnOptions(game, seat)?.kans.includes(kind)) return "badTile";
  const player = game.seats[seat];
  const held = heldBy(game, seat);
  const tiles = held.filter((t) => kindOf(t) === kind);
  player.hand = held.filter((t) => kindOf(t) !== kind).sort(byKind);
  game.drawn = null;
  const event: GameEvent = { type: "kan", by: player.id };
  const pon = player.melds.some((meld) => meld.type === "pon" && kindOf(meld.tiles[0]) === kind);
  if (!pon) {
    player.melds.push({ type: "closedKan", tiles, from: seat });
    if (!isOrphan(kind)) return [event, ...completeKan(game, seat)];
  }
  offer(game, seat, tiles[0], pon ? "added" : "closed");
  return [event, ...settle(game)];
}

function completeKan(game: Game, seat: number): GameEvent[] {
  disturb(game);
  return [turnDora(game), ...draw(game, seat, true)];
}

/** Sets a north aside for a replacement tile. */
function setNorth(game: Game, seat: number): Result {
  if (!canAct(game, seat)) return "notYourTurn";
  if (!turnOptions(game, seat)?.north) return "badTile";
  const player = game.seats[seat];
  const held = heldBy(game, seat);
  const tile = game.drawn !== null && kindOf(game.drawn) === NORTH ? game.drawn : held.find((t) => kindOf(t) === NORTH)!;
  player.hand = held.filter((t) => t !== tile).sort(byKind);
  player.norths.push(tile);
  disturb(game);
  return [{ type: "north", by: player.id }, ...draw(game, seat, true)];
}

export function declareTsumo(game: Game, seat: number): Result {
  if (!canAct(game, seat)) return "notYourTurn";
  if (!turnOptions(game, seat)?.tsumo) return "notReady";
  return finish(game, [seat], null, game.drawn!, false);
}

function declareNine(game: Game, seat: number): Result {
  if (!canAct(game, seat)) return "notYourTurn";
  if (!turnOptions(game, seat)?.nine) return "notReady";
  return drawnGame(game, "九種九牌");
}

export function setQuiet(game: Game, seat: number, quiet: boolean) {
  game.seats[seat].quiet = quiet;
}

const gradeOf = (base: number): Grade =>
  base >= 8000 ? "yakuman" : base >= 4000 ? "baiman" : base >= 3000 ? "haneman" : base >= 2000 ? "mangan" : "plain";

const hundreds = (points: number) => Math.ceil(points / 100) * 100;

/** Self-drawn when `from` is null. Winners are given nearest first. */
function finish(game: Game, winners: readonly number[], from: number | null, tile: Tile, chankan: boolean): GameEvent[] {
  const { seats, dealer, honba, rules } = game;
  const deltas = seats.map(() => 0);
  const events: GameEvent[] = [];
  const wins = winners.map((seat, i): Win => {
    const player = seats[seat];
    const value = valueFor(game, seat, tile, from === null, chankan)!;
    const { base, limit } = baseOf(value, rules);
    // Repeats and sticks go to the nearest winner only.
    const extra = i === 0 ? honba * 100 : 0;
    const before = deltas[seat];
    const pay = (payer: number, points: number) => {
      deltas[payer] -= points;
      deltas[seat] += points;
    };
    if (from === null) {
      for (const payer of seats.keys())
        if (payer !== seat) pay(payer, hundreds(base * (seat === dealer || payer === dealer ? 2 : 1)) + extra);
    } else pay(from, hundreds(base * (seat === dealer ? 6 : 4)) + extra * (seats.length - 1));
    const points = deltas[seat] - before;
    if (i === 0) deltas[seat] += game.sticks * RIICHI_STICK;

    const { id } = player;
    events.push(
      { type: "win", by: id, from: from === null ? null : seats[from].id, tile, ippatsu: player.ippatsu },
      {
        type: "value",
        by: id,
        title: value.yakuman === 1 ? value.yaku[0].name : (limit ?? `${value.han}翻 ${value.fu}符`),
        points,
        grade: gradeOf(base),
      },
    );
    return { by: id, from: from === null ? null : seats[from].id, hand: player.hand, melds: player.melds, norths: player.norths.length, tile, value, limit, points };
  });
  const pot = game.sticks * RIICHI_STICK;
  game.sticks = 0;
  const again = winners.includes(dealer);
  score(game, { wins, draw: null, ready: [], deltas, pot }, again, again ? honba + 1 : 0);
  return events;
}

/** `reason` is null when the wall simply ran out. */
function drawnGame(game: Game, reason: string | null): GameEvent[] {
  const { seats, rules, dealer } = game;
  const deltas = seats.map(() => 0);
  const ready = seats.flatMap(({ id, hand, melds, waits }, seat) => (waits.length ? [{ seat, id, hand, melds, waits }] : []));
  let title = reason ?? "流局";
  let again = true;
  if (reason === null) {
    const rivers = rules.riverMangan
      ? seats.flatMap(({ river }, seat) => (river.every((d) => !d.taken && isOrphan(kindOf(d.tile))) ? [seat] : []))
      : [];
    if (rivers.length) {
      title = "流し満貫";
      for (const seat of rivers)
        for (const payer of seats.keys()) {
          if (payer === seat) continue;
          const points = seat === dealer || payer === dealer ? 4000 : 2000;
          deltas[seat] += points;
          deltas[payer] -= points;
        }
    } else if (ready.length && ready.length < seats.length) {
      const pot = (seats.length - 1) * 1000;
      seats.forEach((_, seat) => {
        deltas[seat] = ready.some((r) => r.seat === seat) ? pot / ready.length : -pot / (seats.length - ready.length);
      });
    }
    again = rules.readyDealer && ready.some((r) => r.seat === dealer);
  }
  score(
    game,
    { wins: [], draw: title, ready: reason === null ? ready.map(({ id, hand, melds, waits }) => ({ id, hand, melds, waits })) : [], deltas, pot: 0 },
    again,
    game.honba + 1,
  );
  return [{ type: "drawn", reason: title }];
}

const isLastHand = ({ rules, wind, dealer, seats }: Game) =>
  rules.length === "single" || (wind === (rules.length === "south" ? 1 : 0) && dealer === seats.length - 1);

/** Books a finished hand and lines up the next one, if there is one. */
function score(
  game: Game,
  outcome: Omit<Outcome, "indicators" | "hidden">,
  again: boolean,
  honba: number,
) {
  const { seats, rules, indicators, hidden, shown } = game;
  const lucky = outcome.wins.some(({ by }) => seats.find((s) => s.id === by)!.riichi !== "none");
  seats.forEach((seat, i) => (seat.score += outcome.deltas[i]));
  Object.assign(game, {
    phase: "scored",
    outcome: { ...outcome, indicators: indicators.slice(0, shown), hidden: lucky ? hidden.slice(0, shown) : [] },
    claims: [],
    offer: null,
    honba,
    done: [],
  } satisfies Partial<Game>);

  const leads = standings(game)[0] === game.dealer;
  const over =
    rules.length === "single" ||
    (rules.bust && seats.some((s) => s.score < 0)) ||
    (isLastHand(game) && (!again || (rules.lastTop && leads && outcome.draw === null)));
  if (over) {
    const order = standings(game);
    // Sticks nobody won go to whoever came first.
    seats[order[0]].score += game.sticks * RIICHI_STICK;
    game.sticks = 0;
    game.order = order.map((seat) => seats[seat].id);
  } else if (!again) {
    game.dealer = (game.dealer + 1) % seats.length;
    if (game.dealer === 0) game.wind++;
  }
}

/** Seats by score; the one nearer the first dealer wins a tie. */
export const standings = (game: Game): number[] =>
  [...game.seats.keys()].sort((a, b) => game.seats[b].score - game.seats[a].score || a - b);

/** Final points in tenths, by seat: against the target score, with a bonus by place. They add up to zero. */
export function finalPoints(game: Game): number[] {
  const { rules, seats } = game;
  const single = rules.length === "single";
  const target = startScore(rules) + (single ? 0 : 5000);
  const bonus = single ? [0, 0, 0, 0] : rules.seats === 3 ? [0, 0, -150] : [0, 100, -100, -200];
  const out = seats.map(() => 0);
  const [first, ...rest] = standings(game);
  rest.forEach((seat, i) => {
    out[seat] = Math.round((seats[seat].score - target) / 100) + bonus[i + 1];
    out[first] -= out[seat];
  });
  return out;
}

export function play(game: Game, seat: number, move: Move): Result {
  switch (move.t) {
    case "discard":
      return discard(game, seat, move.tile, move.riichi === true);
    case "tsumo":
      return declareTsumo(game, seat);
    case "kan":
      return declareKan(game, seat, move.kind);
    case "north":
      return setNorth(game, seat);
    case "nine":
      return declareNine(game, seat);
    case "answer":
      return answer(game, seat, move.type, move.tiles ?? []);
  }
}

/** Moves on from a finished hand. */
export function nextHand(game: Game, rng: () => number): Result {
  if (game.phase !== "scored") return "tooLate";
  if (!game.order) return deal(game, rng);
  game.phase = "over";
  return [{ type: "over" }];
}

/** The seats the game is waiting for. */
export const waitingSeats = (game: Game): number[] =>
  game.phase === "turn"
    ? [game.turn]
    : game.phase === "claim"
      ? game.claims.filter((c) => c.answer === null).map((c) => c.seat)
      : [];

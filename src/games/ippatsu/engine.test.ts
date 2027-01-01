import { describe, expect, it } from "vitest";
import { actForSeat } from "./bot.ts";
import {
  answer,
  declareTsumo,
  discard,
  finalPoints,
  type Game,
  isFuriten,
  nextHand,
  play,
  startGame,
  turnOptions,
  waitingSeats,
} from "./engine.ts";
import { outlookOf } from "./outlook.ts";
import { DEFAULT_RULES, FLAGS, type Rules } from "./options.ts";
import { countKinds, shantenOf, waitsOf } from "./shape.ts";
import { byKind, doraOf, kindOf, parseKinds, type Tile, tileSet } from "./tiles.ts";
import { evaluate, type Meld, type WinContext } from "./yaku.ts";

/** Real tiles for a shorthand hand, each used once. */
function tiles(text: string, used = new Set<Tile>()): Tile[] {
  return parseKinds(text).map((kind) => {
    const tile = [0, 1, 2, 3].map((i) => kind * 4 + i).find((t) => !used.has(t));
    if (tile === undefined) throw new Error(`no more of ${text}`);
    used.add(tile);
    return tile;
  });
}

const meld = (type: Meld["type"], text: string): Meld => ({ type, tiles: tiles(text), from: 1 });

/** The last tile of `text` is the winning one. South seat in the east round, unless told otherwise. */
function value(text: string, over: Partial<WinContext> = {}) {
  const hand = tiles(text);
  const result = evaluate({
    hand,
    melds: [],
    tile: hand.at(-1)!,
    tsumo: false,
    seatWind: 28,
    roundWind: 27,
    riichi: "none",
    ippatsu: false,
    rinshan: false,
    chankan: false,
    last: false,
    first: false,
    onRiichiTile: false,
    dora: [],
    ura: [],
    norths: 0,
    rules: DEFAULT_RULES,
    ...over,
  });
  return result && { ...result, names: result.yaku.map((y) => y.name) };
}

const waits = (text: string) => waitsOf(tiles(text), (13 - parseKinds(text).length) / 3);

/** Names of the yaku a hand in progress shows; South seat in the east round. */
function outlook(text: string, over: Partial<Parameters<typeof outlookOf>[0]> = {}) {
  const hand = tiles(text);
  const melds = over.melds ?? [];
  const { sure, maybe, bonus, yakuless } = outlookOf({
    hand,
    melds,
    waits: hand.length % 3 === 1 ? waitsOf(hand, melds.length, melds.flatMap((m) => m.tiles)) : [],
    won: null,
    seatWind: 28,
    roundWind: 27,
    riichi: false,
    dora: [],
    norths: 0,
    rules: DEFAULT_RULES,
    ...over,
  });
  const names = (lines: typeof sure) => lines.map((l) => l.name);
  return { sure: names(sure), maybe: names(maybe), bonus: bonus.map((l) => `${l.name}${l.han}`), yakuless };
}

describe("the yaku so far", () => {
  it("separates yaku every wait gives from those only some do", () => {
    // 1m leaves tanyao out, 4m keeps it; pinfu holds either way.
    expect(outlook("23m456m345p678p55s")).toMatchObject({ sure: ["平和"], maybe: ["タンヤオ"], yakuless: false });
  });

  it("calls a ready hand yakuless until riichi or a self-draw", () => {
    const hand = "13m789m234p678p55s";
    expect(outlook(hand)).toMatchObject({ sure: [], maybe: [], yakuless: true });
    expect(outlook(hand, { riichi: true })).toMatchObject({ sure: ["リーチ"], yakuless: false });
    const full = tiles("13m789m234p678p55s2m");
    expect(outlook("", { hand: full, won: full.at(-1)! }).sure).toEqual(["門前清自摸和"]);
  });

  it("counts honour triplets before the hand is ready, but no stranger's wind", () => {
    expect(outlook("147m258p3s222z666z").sure).toEqual(["自風 南", "發"]);
    expect(outlook("147m258p3s333z55z1m").sure).toEqual([]);
    expect(outlook("147m258p3699s", { melds: [meld("pon", "555z")] }).sure).toEqual(["白"]);
  });

  it("shows what the tiles are heading for", () => {
    expect(outlook("1357999m1133z22z").maybe).toEqual(["混一色"]);
    expect(outlook("2468m2468p24688s").maybe).toEqual(["タンヤオ"]);
    expect(outlook("1199m3377p55s147s").maybe).toEqual(["七対子"]);
    const open = { melds: [meld("chi", "234s")] };
    expect(outlook("2468m2468p68s", open).maybe).toEqual(["タンヤオ"]);
    expect(outlook("2468m2468p68s", { ...open, rules: { ...DEFAULT_RULES, openTanyao: false } }).maybe).toEqual([]);
  });

  it("keeps dora apart from yaku", () => {
    const hand = [...tiles("13m789m234p678p5s"), 138];
    const waits = waitsOf(hand, 0);
    expect(outlook("", { hand, waits, dora: [8, 8], norths: 1 })).toEqual({
      sure: [],
      maybe: [],
      bonus: ["ドラ2", "赤ドラ1", "北ドラ1"],
      yakuless: true,
    });
  });
});

describe("shape", () => {
  it("counts the steps to a ready hand", () => {
    const shanten = (text: string) => shantenOf(countKinds(tiles(text)), 0);
    expect(shanten("123m456p789s1122z")).toBe(0);
    expect(shanten("123m456p789s11222z")).toBe(-1);
    expect(shanten("147m258p369s1234z")).toBe(6);
    expect(shanten("19m19p19s1234567z")).toBe(0);
    expect(shanten("1188m2266p33s115z")).toBe(0);
    expect(shanten("1111m2222p3333s1z")).toBeGreaterThan(0);
  });

  it("finds every wait", () => {
    expect(waits("1112345678999p")).toEqual(parseKinds("123456789p"));
    expect(waits("19m19p19s1234567z")).toHaveLength(13);
    expect(waits("234m456p2345678s")).toEqual(parseKinds("258s"));
    expect(waits("2345m")).toEqual(parseKinds("25m"));
    expect(waits("123m456p789s135z1m")).toEqual([]);
    // Holding all four leaves nothing to wait for.
    expect(waits("1111m234p567s789s")).not.toContain(0);
  });
});

describe("yaku", () => {
  it.each<[string, string[], number, number, Partial<WinContext>?]>([
    ["234m345p22s67888s5s", ["タンヤオ"], 1, 40],
    ["234m345p22s678s34s5s", ["平和", "タンヤオ"], 2, 30],
    ["234m345p22s678s34s5s", ["門前清自摸和", "平和", "タンヤオ"], 3, 20, { tsumo: true }],
    ["112233m456p78s99s9s", ["一盃口", "平和"], 0, 0],
    ["223344m223344p5s5s", ["二盃口", "タンヤオ"], 4, 40],
    ["1133m2266p3388s5z5z", ["七対子"], 2, 25],
    ["234m234p23s55567s4s", ["三色同順", "タンヤオ", "平和"], 4, 30],
    ["123456789m11p23s1s", ["平和", "一気通貫"], 3, 30],
    ["123m789p12s99s111z3s", ["混全帯幺九", "場風 東"], 3, 40],
    ["123m789m123p99s78s9s", ["平和", "純全帯幺九"], 4, 30],
    ["111m111p11s22z789s1s", ["三色同刻", "混全帯幺九"], 4, 60],
    ["555z66z777z234m55p5p", ["白", "中", "小三元"], 4, 50],
    ["123m456m789m11z22z1z", ["場風 東", "混一色", "一気通貫"], 6, 40],
    ["234456678p22p78p9p", ["清一色", "平和"], 7, 30],
    ["234m345p22s67888s5s", ["リーチ", "一発", "河底撈魚", "タンヤオ"], 4, 40, { riichi: "riichi", ippatsu: true, last: true }],
  ])("reads %s", (text, names, han, fu, over) => {
    const result = value(text, over);
    if (!han) return expect(result).not.toBeNull();
    expect(result?.names.toSorted()).toEqual(names.toSorted());
    expect(result).toMatchObject({ han, fu, yakuman: 0 });
  });

  it.each([
    ["19m19p19s12345677z", "国士無双十三面", false],
    ["19m19p19s1123456z7z", "国士無双", false],
    ["111m222p333s444z5z5z", "四暗刻単騎", false],
    ["111m222p333s55z44z4z", "四暗刻", true],
    ["555z666z77z123m99p7z", "大三元", false],
    ["111z222z333z4z23m4z1m", "小四喜", false],
    ["22334466888s66z6z", "緑一色", false],
    ["1112345678999m5m", "純正九蓮宝燈", false],
    ["1123456789991m1m", "純正九蓮宝燈", false],
    ["1112234567999m8m", "九蓮宝燈", false],
  ])("crowns %s", (text, name, tsumo) => {
    expect(value(text, { tsumo })?.names).toContain(name);
  });

  it("stacks limit hands", () => {
    expect(value("111z222z333z444z5z5z")?.yakuman).toBe(3);
    expect(value("234m345p22s678s34s5s", { first: true, tsumo: true })?.names).toEqual(["地和"]);
  });

  it("needs a yaku, which dora are not", () => {
    const melds = [meld("chi", "123m")];
    const open = { melds, dora: [0] };
    expect(value("456p789s99p23s1s", open)).toBeNull();
    expect(value("456p678s55p23s4s", { melds: [meld("chi", "234m")] })).toMatchObject({ names: ["タンヤオ"], han: 1, fu: 30 });
    expect(
      value("456p678s55p23s4s", { melds: [meld("chi", "234m")], rules: { ...DEFAULT_RULES, openTanyao: false } }),
    ).toBeNull();
    expect(value("456p789s99p23s1s", { first: true, rules: { ...DEFAULT_RULES, renhou: true } })?.names).toContain("人和");
  });

  it("counts every dora twice over when it is shown twice", () => {
    const result = value("234m345p22s678s34s5s", { riichi: "riichi", dora: [1, 1], ura: [13], norths: 2 });
    expect(result?.yaku).toEqual(
      expect.arrayContaining([{ name: "ドラ", han: 2 }, { name: "裏ドラ", han: 1 }, { name: "北ドラ", han: 2 }]),
    );
  });

  it("offers local yaku only when asked for", () => {
    expect(value("234m345p678s11z55z5z")?.names).toEqual(["白"]);
    const rules = { ...DEFAULT_RULES, fiveGates: true, wheels: true, threeInARow: true };
    expect(value("234m345p678s11z55z5z", { rules })?.names).toContain("五門斉");
    expect(value("2233445566778p8p", { rules })?.names).toContain("大車輪");
    expect(value("2233445566778p8p")?.yakuman).toBe(0);
    expect(value("222333444p567m9s9s", { rules })?.names).toContain("三連刻");
  });
});

/** A table in mid-hand with known tiles; seat 0 deals and is about to throw. */
function table(hands: string[], drawn: string, rules: Partial<Rules> = {}): Game {
  const all = { ...DEFAULT_RULES, red: false, ...rules };
  const { game } = startGame(["a", "b", "c", "d"].slice(0, all.seats), all, seeded(1));
  const used = new Set<Tile>();
  game.seats.forEach((seat, i) => {
    seat.id = "abcd"[i];
    seat.hand = tiles(hands[i], used).sort(byKind);
  });
  [game.drawn] = tiles(drawn, used);
  // Red dragons point at white ones, which nobody here holds.
  const rest = tileSet(all.seats, false)
    .filter((t) => !used.has(t))
    .sort((a, b) => Number(kindOf(b) === 33) - Number(kindOf(a) === 33) || a - b);
  game.indicators = rest.splice(0, 5);
  game.hidden = rest.splice(0, 5);
  game.wall = rest;
  for (const seat of game.seats) seat.waits = waitsOf(seat.hand, 0);
  return game;
}

/** Mulberry32: the same seed deals the same game every time. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function must<T>(result: T | string): T {
  if (typeof result === "string") throw new Error(result);
  return result;
}

const JUNK = "147m258p369s1234z";
const types = (events: { type: string }[]) => events.map((e) => e.type);

describe("table", () => {
  const ready = "234m345p22s67888s";

  it("pays a ron from the thrower, and keeps the deal when the dealer wins", () => {
    const game = table([JUNK, ready, "19m19p19s1234567z", JUNK.replace("147m", "369m")], "5s");
    must(discard(game, 0, game.drawn!, false));
    expect(waitingSeats(game)).toEqual([1]);
    expect(types(must(answer(game, 1, "ron", [])))).toEqual(["win", "value"]);
    expect(game.outcome?.deltas).toEqual([-1300, 1300, 0, 0]);
    expect(game).toMatchObject({ phase: "scored", dealer: 1, honba: 0 });
  });

  it("splits a self-drawn win by who deals", () => {
    const game = table([ready, JUNK, JUNK.replace("147m", "369m"), "19m19p19s1234567z"], "5s");
    game.called = true;
    must(declareTsumo(game, 0));
    // 門前清自摸和 and タンヤオ, 30 fu.
    expect(game.outcome?.deltas).toEqual([3000, -1000, -1000, -1000]);
    expect(game).toMatchObject({ dealer: 0, honba: 1 });
  });

  it("lets two players win off one tile, or only the nearer one", () => {
    const hands = [JUNK, "234m345p22s67888s", "234m345p22p67s777m", "19m19p19s1234567z"];
    const both = table(hands, "5s");
    must(discard(both, 0, both.drawn!, false));
    must(answer(both, 2, "ron", []));
    expect(both.phase).toBe("claim");
    must(answer(both, 1, "ron", []));
    expect(both.outcome?.wins.map((w) => w.by)).toEqual(["b", "c"]);

    const one = table(hands, "5s", { manyRon: false });
    must(discard(one, 0, one.drawn!, false));
    must(answer(one, 1, "ron", []));
    expect(one.outcome?.wins.map((w) => w.by)).toEqual(["b"]);
  });

  it("puts the stick down only once the riichi tile has passed", () => {
    const game = table([ready, JUNK, "19m19p19s1234567z", JUNK.replace("147m", "369m")], "4z");
    expect(turnOptions(game, 0)?.riichi).toContain(game.drawn);
    must(discard(game, 0, game.drawn!, true));
    expect(game.phase).toBe("claim");
    must(answer(game, 2, "pass", []));
    expect(game.seats[0]).toMatchObject({ riichi: "double", score: 24_000, ippatsu: true });
    expect(game.sticks).toBe(1);
    // The one who let it go by cannot win off a later one this time around.
    expect(isFuriten(game.seats[2])).toBe(true);

    const caught = table([ready, JUNK, "19m19p19s1234567z", JUNK.replace("147m", "369m")], "4z");
    must(discard(caught, 0, caught.drawn!, true));
    must(answer(caught, 2, "ron", []));
    expect(caught.seats[0].score).toBe(25_000 - 32_000);
    expect(caught.order?.at(-1)).toBe("a");
  });

  it("bars throwing back what was just called", () => {
    const game = table([JUNK, "2344567m123p456s", "19m19p19s1234567z", "19m19p19s1234567z".replace("1234567z", "1122334z")], "1m");
    must(discard(game, 0, game.drawn!, false));
    const claim = game.claims.find((c) => c.seat === 1)!;
    expect(claim.chi.map((pair) => pair.map(kindOf))).toEqual([parseKinds("23m")]);
    for (const c of [...game.claims]) if (c.seat !== 1) must(answer(game, c.seat, "pass", []));
    must(answer(game, 1, "chi", claim.chi[0]));
    expect(game.turn).toBe(1);
    const four = game.seats[1].hand.find((t) => kindOf(t) === 3)!;
    expect(discard(game, 1, four, false)).toBe("barred");
    must(discard(game, 1, game.seats[1].hand.at(-1)!, false));
  });

  it("gives a pon the right of way over a chi", () => {
    const game = table([JUNK.replace("147m", "369m"), "23m456m123p456s99p", "44m19p19s1234567z", "19m19p19s1234567z"], "4m");
    must(discard(game, 0, game.drawn!, false));
    expect(waitingSeats(game)).toEqual([1, 2]);
    const chi = game.claims[0].chi[0];
    expect(must(answer(game, 1, "chi", chi))).toEqual([]);
    const events = must(answer(game, 2, "pon", game.claims[1].pon[0]));
    expect(events).toEqual([{ type: "call", by: "c", from: "a", kind: "pon" }]);
    expect(game.turn).toBe(2);
  });

  const closedKanHands = ["111m246p358s1122z", "99m19p19s1234567z", "23m234456p789s55z", "467m258p369s1234z"];

  it("lets only thirteen orphans rob a concealed kan before the dora and replacement", () => {
    const game = table(closedKanHands, "1m");
    const kind = parseKinds("1m")[0];
    expect(game.seats[2].waits).toContain(kind);
    const wallSize = game.wall.length;
    expect(types(must(play(game, 0, { t: "kan", kind })))).toEqual(["kan"]);
    expect(waitingSeats(game)).toEqual([1]);
    expect(answer(game, 2, "ron", [])).toBe("tooLate");
    const tile = game.offer!.tile;
    expect(types(must(answer(game, 1, "ron", [])))).toEqual(["win", "value"]);
    expect(game.outcome?.wins[0]).toMatchObject({
      by: "b", from: "a", tile, points: 32_000, value: { yaku: [{ name: "国士無双", han: null }] },
    });
    expect(game.outcome?.indicators).toHaveLength(1);
    expect(game.wall).toHaveLength(wallSize);
    expect(game.seats[0].melds).toEqual([]);
    expect(game.seats[0].hand.filter((t) => kindOf(t) === kind)).toHaveLength(3);
  });

  it("completes an unrobbed concealed kan without making ordinary waits furiten", () => {
    const game = table(closedKanHands, "1m");
    const kind = parseKinds("1m")[0];
    const replacement = game.wall[0];
    must(play(game, 0, { t: "kan", kind }));
    expect(types(must(answer(game, 1, "pass", [])))).toEqual(["dora", "draw"]);
    expect(game).toMatchObject({ phase: "turn", turn: 0, shown: 2, drawn: replacement, replaced: true });
    expect(isFuriten(game.seats[1])).toBe(true);
    expect(isFuriten(game.seats[2])).toBe(false);
  });

  it("does not offer a concealed kan to a furiten thirteen-orphans hand", () => {
    const game = table(closedKanHands, "1m");
    game.seats[1].missed = true;
    expect(types(must(play(game, 0, { t: "kan", kind: parseKinds("1m")[0] })))).toEqual(["kan", "dora", "draw"]);
    expect(waitingSeats(game)).toEqual([0]);
  });

  function addedKanTable() {
    const game = table(closedKanHands, "1m");
    const kind = parseKinds("1m")[0];
    const player = game.seats[0];
    const ponTiles = player.hand.filter((t) => kindOf(t) === kind);
    player.melds.push({ type: "pon", tiles: ponTiles.slice(), from: 3 });
    player.hand = player.hand.filter((t) => kindOf(t) !== kind);
    return { game, player, kind, ponTiles, tile: game.drawn! };
  }

  it("keeps the original pon when an ordinary hand robs the added tile", () => {
    const { game, player, kind, ponTiles, tile } = addedKanTable();
    const pon = { type: "pon", tiles: ponTiles, from: 3 };
    expect(types(must(play(game, 0, { t: "kan", kind })))).toEqual(["kan"]);
    expect(waitingSeats(game)).toEqual([1, 2]);
    expect(player.melds).toEqual([pon]);

    must(answer(game, 1, "pass", []));
    expect(types(must(answer(game, 2, "ron", [])))).toEqual(["win", "value"]);
    expect(game.outcome?.wins[0].tile).toBe(tile);
    expect(game.outcome?.wins[0].value.yaku).toContainEqual({ name: "槍槓", han: 1 });
    expect(player.melds).toEqual([pon]);
    expect(player.hand).not.toContain(tile);
    expect(game.outcome?.indicators).toHaveLength(1);
  });

  it.each([true, false])("completes an unrobbed added kan (asks for ron: %s)", (asks) => {
    const { game, player, kind, ponTiles, tile } = addedKanTable();
    const replacement = game.wall[0];
    if (!asks) {
      game.seats[1].missed = true;
      game.seats[2].missed = true;
    }
    const events = must(play(game, 0, { t: "kan", kind }));
    if (asks) {
      expect(types(events)).toEqual(["kan"]);
      expect(must(answer(game, 1, "pass", []))).toEqual([]);
      expect(types(must(answer(game, 2, "pass", [])))).toEqual(["dora", "draw"]);
    } else {
      expect(types(events)).toEqual(["kan", "dora", "draw"]);
    }
    expect(player.melds).toEqual([{ type: "addedKan", tiles: [...ponTiles, tile], from: 3 }]);
    expect(game).toMatchObject({ phase: "turn", turn: 0, shown: 2, drawn: replacement, replaced: true });
  });

  it("ends the hand when nobody is left to draw, and pays whoever was ready", () => {
    const game = table([JUNK, ready, JUNK.replace("147m", "369m"), JUNK.replace("147m", "258m")], "1z");
    game.wall = game.wall.slice(0, 4);
    game.seats[0].river.push({ tile: 20, drawn: false, riichi: false, taken: false });
    must(discard(game, 0, game.drawn!, false));
    expect(game.outcome).toMatchObject({ draw: "流し満貫" });

    const plain = table([JUNK, ready, JUNK.replace("147m", "369m"), JUNK.replace("147m", "258m")], "1z", { riverMangan: false });
    plain.wall = plain.wall.slice(0, 4);
    must(discard(plain, 0, plain.drawn!, false));
    expect(plain.outcome?.deltas).toEqual([-1000, 3000, -1000, -1000]);
    expect(plain).toMatchObject({ dealer: 1, honba: 1 });
  });

  it("asks only about wins once four kans have been called", () => {
    const hands = [JUNK.replace("147m", "369m"), "44m19p19s1234567z", ready, JUNK.replace("147m", "258m")];
    for (const abort of [true, false]) {
      const game = table(hands, "4m", { abort });
      game.seats[2].melds = ["111m", "999m"].map((t) => ({ type: "closedKan", tiles: [...tiles(t), 0], from: 2 }));
      game.seats[3].melds = ["111p", "999p"].map((t) => ({ type: "closedKan", tiles: [...tiles(t), 0], from: 3 }));
      must(discard(game, 0, game.drawn!, false));
      if (abort) expect(game.outcome?.draw).toBe("四開槓");
      else expect(waitingSeats(game)).toEqual([1]);
    }
  });

  it("turns indicators into the right dora", () => {
    const at = (text: string, players = 4) => doraOf(parseKinds(text)[0] * 4, players);
    expect([at("9p"), at("4z"), at("7z"), at("1m", 3), at("9m", 3)]).toEqual([...parseKinds("1p1z5z9m1m")]);
  });
});

describe("whole games", () => {
  /** Plays one out, checking after every step that no tile or point goes missing. */
  function play(seed: number, rules: Rules) {
    const dice = seeded(seed);
    const { game } = startGame(["a", "b", "c", "d"].slice(0, rules.seats), rules, dice);
    const box = tileSet(rules.seats, rules.red).sort((a, b) => a - b);
    const points = game.seats.reduce((n, s) => n + s.score, 0);
    let steps = 0;
    while (game.phase !== "over") {
      if (++steps > 20_000) throw new Error("never ends");
      if (game.phase === "scored") must(nextHand(game, dice));
      else actForSeat(game, waitingSeats(game)[0], dice);
      expect(game.seats.reduce((n, s) => n + s.score, 0) + game.sticks * 1000).toBe(points);
      if (game.phase === "turn" || game.phase === "claim") {
        const out = game.seats.flatMap((s) => [
          ...s.hand, ...s.norths, ...s.melds.flatMap((m) => m.tiles), ...s.river.filter((d) => !d.taken).map((d) => d.tile),
        ]);
        const all = [...out, ...game.wall, ...game.indicators, ...game.hidden, ...(game.drawn === null ? [] : [game.drawn])];
        if (String(all.sort((a, b) => a - b)) !== String(box)) throw new Error("a tile went missing");
      }
    }
    return game;
  }

  it("reach an end under any mix of rules, losing neither tiles nor points", () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const pick = seeded(seed * 31);
      const rules: Rules = {
        ...DEFAULT_RULES,
        ...Object.fromEntries(FLAGS.map((key) => [key, pick() < 0.5])),
        seats: seed % 3 ? 4 : 3,
        length: seed % 7 ? "east" : "south",
      };
      const game = play(seed, rules);
      const final = finalPoints(game);
      expect(final.reduce((a, b) => a + b, 0)).toBe(0);
      expect(game.order).toHaveLength(rules.seats);
      for (const win of game.outcome?.wins ?? []) for (const { name } of win.value.yaku) seen.add(name);
    }
    expect(seen.size).toBeGreaterThan(8);
  }, 60_000);
});

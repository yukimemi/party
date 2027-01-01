import { describe, expect, it } from "vitest";
import { type Card, JOKER, makeCard, type Suit } from "../../cards/cards.ts";
import { actForSeat } from "./bot.ts";
import {
  finalOrder,
  type Game,
  type KakumeiEvent,
  pass,
  playCards,
  returnCards,
  settlePending,
  startRound,
  waitingSeats,
} from "./engine.ts";
import { DEFAULT_RULES, type Rules } from "./options.ts";

const RANKS: Record<string, number> = { J: 11, Q: 12, K: 13, A: 14, "2": 15 };

/** "S3 H10 JK" — suit letter then rank; JK and JK2 are the jokers. */
const cards = (text: string): Card[] =>
  text
    .split(" ")
    .filter(Boolean)
    .map((t) => {
      if (t === "JK") return JOKER;
      if (t === "JK2") return JOKER + 1;
      return makeCard("SHDC".indexOf(t[0]) as Suit, RANKS[t.slice(1)] ?? Number(t.slice(1)));
    });

function table(hands: string[], rules: Partial<Rules> = {}): Game {
  const ids = hands.map((_, i) => `p${i}`);
  const { game } = startRound(ids, { ...DEFAULT_RULES, ...rules }, null, () => 0.5);
  hands.forEach((h, i) => (game.seats[i].hand = cards(h)));
  game.turn = 0;
  return game;
}

const ok = (result: KakumeiEvent[] | string): KakumeiEvent[] => {
  if (typeof result === "string") throw new Error(`refused: ${result}`);
  return result;
};
const types = (result: KakumeiEvent[] | string) => ok(result).map((e) => e.type);
const play = (game: Game, seat: number, text: string) => playCards(game, seat, cards(text));

const FILL = "C4 C5 C6 C7 C9";

describe("comparing plays", () => {
  it("needs a stronger play of the same size", () => {
    const g = table([`S9 H9 ${FILL}`, `S10 D10 H5 ${FILL}`, FILL]);
    ok(play(g, 0, "S9 H9"));
    expect(play(g, 1, "S10")).toBe("count");
    expect(play(g, 1, "H5 C5")).toBe("weak");
    ok(play(g, 1, "S10 D10"));
    expect(g.turn).toBe(2);
  });

  it("refuses cards out of turn or not in hand", () => {
    const g = table([FILL, "S10 S2", FILL]);
    expect(play(g, 1, "S10")).toBe("notYourTurn");
    expect(play(g, 0, "S2")).toBe("badCards");
    expect(playCards(g, 0, [cards("C4")[0], cards("C4")[0]])).toBe("badCards");
    expect(pass(g, 0)).toBe("mustLead");
  });
});

describe("stairs", () => {
  it("takes three in a row of one suit, jokers filling gaps", () => {
    const g = table([`H5 JK H7 ${FILL}`, `S6 S7 JK2 D6 H8 ${FILL}`, FILL]);
    expect(types(play(g, 0, "H5 JK H7"))).toContain("stairs");
    expect(play(g, 1, "S6 S7 D6")).toBe("shape");
    // The joker goes on top, where it is hardest to beat, and so cuts as an 8.
    const events = ok(play(g, 1, "S6 S7 JK2"));
    expect(events[0]).toMatchObject({ type: "play", ranks: [6, 7, 8] });
    expect(g.turn).toBe(1);
  });

  it("does not run past the 2", () => {
    const g = table([`SA S2 JK ${FILL}`, FILL]);
    ok(play(g, 0, "SA S2 JK"));
    expect(g.trick[0].ranks).toEqual([13, 14, 15]);
  });

  it("is refused when the rule is off", () => {
    const g = table([`H5 H6 H7 ${FILL}`, FILL], { stairs: false });
    expect(play(g, 0, "H5 H6 H7")).toBe("shape");
  });
});

describe("revolution", () => {
  it("reverses the order and a second one restores it", () => {
    const g = table([`S9 H9 D9 C9 S4 ${FILL}`, `S5 H5 D5 JK ${FILL}`, FILL]);
    expect(types(play(g, 0, "S9 H9 D9 C9"))).toContain("revolution");
    expect(g.revolution).toBe(true);
    ok(play(g, 1, "S5 H5 D5 JK"));
    expect(g.revolution).toBe(false);
  });

  it("makes low cards win but keeps the joker on top", () => {
    const g = table([`S9 ${FILL}`, `H10 H4 ${FILL}`, `JK ${FILL}`]);
    g.revolution = true;
    ok(play(g, 0, "S9"));
    expect(play(g, 1, "H10")).toBe("weak");
    ok(play(g, 1, "H4"));
    ok(play(g, 2, "JK"));
  });

  it("comes from four stairs only when that rule is on", () => {
    const hands = [`H9 H10 HJ HQ ${FILL}`, FILL];
    const on = table(hands);
    ok(play(on, 0, "H9 H10 HJ HQ"));
    expect(on.revolution).toBe(true);
    const off = table(hands, { stairRevolution: false });
    ok(play(off, 0, "H9 H10 HJ HQ"));
    expect(off.revolution).toBe(false);
  });
});

describe("locks", () => {
  it("suit lock holds until the table clears", () => {
    const g = table([`S4 ${FILL}`, `S6 ${FILL}`, `HK S9 ${FILL}`]);
    ok(play(g, 0, "S4"));
    expect(types(play(g, 1, "S6"))).toContain("suitLock");
    expect(play(g, 2, "HK")).toBe("suitLock");
    ok(play(g, 2, "S9"));
    ok(pass(g, 0));
    expect(types(pass(g, 1))).toContain("clear");
    expect(g.suitLock).toBeNull();
  });

  it("a joker can stand in for the missing suit of a locked pair", () => {
    const g = table([`S4 H4 ${FILL}`, `S6 JK ${FILL}`, `D9 S9 H9 ${FILL}`]);
    ok(play(g, 0, "S4 H4"));
    expect(types(play(g, 1, "S6 JK"))).toContain("suitLock");
    expect(play(g, 2, "S9 D9")).toBe("suitLock");
    ok(play(g, 2, "S9 H9"));
  });

  it("number lock demands the next rank", () => {
    const g = table([`S4 ${FILL}`, `H5 ${FILL}`, `D7 D6 ${FILL}`], { numberLock: true });
    ok(play(g, 0, "S4"));
    expect(types(play(g, 1, "H5"))).toContain("numberLock");
    expect(play(g, 2, "D7")).toBe("numberLock");
    ok(play(g, 2, "D6"));
  });

  it("does nothing when switched off", () => {
    const g = table([`S4 ${FILL}`, `S6 ${FILL}`, `HK ${FILL}`], { suitLock: false });
    ok(play(g, 0, "S4"));
    ok(play(g, 1, "S6"));
    ok(play(g, 2, "HK"));
  });
});

describe("special cards", () => {
  it("8 clears the table and leads again", () => {
    const g = table([`S8 ${FILL}`, FILL]);
    expect(types(play(g, 0, "S8"))).toEqual(["play", "eightCut", "clear"]);
    expect(g.turn).toBe(0);
    expect(g.trick).toEqual([]);
  });

  it("8 is an ordinary card when the rule is off", () => {
    const g = table([`S8 ${FILL}`, FILL], { eightCut: false });
    ok(play(g, 0, "S8"));
    expect(g.turn).toBe(1);
  });

  it("spade 3 beats a lone joker, even through a lock", () => {
    const g = table([`H4 JK ${FILL}`, `H6 S3 ${FILL}`]);
    ok(play(g, 0, "H4"));
    ok(play(g, 1, "H6"));
    ok(play(g, 0, "JK"));
    expect(types(play(g, 1, "S3"))).toEqual(["play", "spade3", "clear"]);
    expect(g.turn).toBe(1);
  });

  it("J reverses the order until the table clears", () => {
    const g = table([`SJ ${FILL}`, `HQ H10 ${FILL}`], { elevenBack: true });
    ok(play(g, 0, "SJ"));
    expect(play(g, 1, "HQ")).toBe("weak");
    ok(play(g, 1, "H10"));
    ok(pass(g, 0));
    expect(g.elevenBack).toBe(false);
  });

  it("5s skip one player each, and skipping everyone clears", () => {
    const g = table([`S5 H5 ${FILL}`, FILL, FILL, FILL], { fiveSkip: true });
    ok(play(g, 0, "S5 H5"));
    expect(g.turn).toBe(3);
    const two = table([`S5 ${FILL}`, FILL], { fiveSkip: true });
    expect(types(play(two, 0, "S5"))).toContain("clear");
    expect(two.turn).toBe(0);
  });

  it("9 turns the table around", () => {
    const g = table([`S9 ${FILL}`, FILL, FILL], { nineReverse: true });
    ok(play(g, 0, "S9"));
    expect(g.turn).toBe(2);
  });

  it("7 holds the turn until cards are given, and giving the last one goes out", () => {
    const g = table(["S7 S4", FILL, FILL], { sevenGive: true });
    ok(play(g, 0, "S7"));
    expect(pass(g, 1)).toBe("notYourTurn");
    expect(settlePending(g, 0, cards("S4 S7"))).toBe("badCards");
    expect(types(settlePending(g, 0, cards("S4")))).toEqual(["give", "finish"]);
    expect(g.seats[1].hand).toContain(cards("S4")[0]);
    expect(g.turn).toBe(1);
  });

  it("10 may discard nothing", () => {
    const g = table([`S10 ${FILL}`, FILL], { tenDiscard: true });
    ok(play(g, 0, "S10"));
    expect(ok(settlePending(g, 0, []))).toEqual([]);
    expect(g.turn).toBe(1);
  });
});

describe("passing", () => {
  it("sits you out until the table clears", () => {
    const g = table([`S4 SK ${FILL}`, `S5 ${FILL}`, `S6 ${FILL}`]);
    ok(play(g, 0, "S4"));
    ok(pass(g, 1));
    ok(play(g, 2, "S6"));
    ok(play(g, 0, "SK"));
    expect(g.turn).toBe(2);
  });

  it("lets you back in when that rule is off", () => {
    const g = table([`S4 SK ${FILL}`, `S5 ${FILL}`, `S6 ${FILL}`], { passLock: false });
    ok(play(g, 0, "S4"));
    ok(pass(g, 1));
    ok(play(g, 2, "S6"));
    ok(play(g, 0, "SK"));
    expect(g.turn).toBe(1);
  });

  it("hands the lead on when the winner of the trick has gone out", () => {
    const g = table(["SK", FILL, FILL]);
    ok(play(g, 0, "SK"));
    ok(pass(g, 1));
    ok(pass(g, 2));
    expect(g.turn).toBe(1);
  });
});

describe("going out", () => {
  it("drops the champion to last once somebody else is first", () => {
    const g = table(["SK", FILL, FILL, FILL]);
    g.champion = 2;
    expect(types(play(g, 0, "SK"))).toContain("fallen");
    g.finished.push(1);
    g.seats[3].hand = cards("S4");
    g.turn = 3;
    g.trick = [];
    g.phase = "play";
    ok(play(g, 3, "S4"));
    expect(finalOrder(g)).toEqual(["p0", "p1", "p3", "p2"]);
  });

  /** Last round ended p2, p0, p3, p1; `winner` is about to go out first. */
  function rematch(winner: number, rules: Partial<Rules> = {}) {
    const ids = ["p0", "p1", "p2", "p3"];
    const { game } = startRound(
      ids,
      { ...DEFAULT_RULES, exchange: false, ...rules },
      ["p2", "p0", "p3", "p1"],
      () => 0.5,
    );
    game.seats.forEach((s, i) => (s.hand = cards(i === winner ? "SK" : FILL)));
    game.turn = winner;
    return game;
  }

  it("turns last round's order upside down when its loser wins", () => {
    const g = rematch(1);
    expect(types(play(g, 1, "SK"))).toEqual(["play", "finish", "gekokujo", "over"]);
    expect(finalOrder(g)).toEqual(["p1", "p3", "p0", "p2"]);
    expect(waitingSeats(g)).toEqual([]);
  });

  it("overrides an earlier foul when the loser wins", () => {
    const g = rematch(1);
    g.fallen.push(3);
    ok(play(g, 1, "SK"));
    expect(finalOrder(g)).toEqual(["p1", "p3", "p0", "p2"]);
  });

  it("leaves the round alone for anyone else, a later finish, a foul, or the rule off", () => {
    expect(types(play(rematch(3), 3, "SK"))).toEqual(["play", "finish", "fallen"]);
    expect(types(play(rematch(1, { gekokujo: false }), 1, "SK"))).toEqual(["play", "finish", "fallen"]);
    const late = rematch(1);
    late.finished.push(2);
    expect(types(play(late, 1, "SK"))).not.toContain("gekokujo");
    const foul = rematch(1, { forbiddenFinish: true });
    foul.seats[1].hand = cards("S2");
    expect(types(play(foul, 1, "S2"))).toEqual(["play", "foul"]);
  });

  it("puts a foul finish at the bottom", () => {
    const g = table(["S2", FILL, FILL], { forbiddenFinish: true });
    expect(types(play(g, 0, "S2"))).toContain("foul");
    expect(g.fallen).toEqual([0]);
  });

  it("counts 3 as the forbidden rank under revolution", () => {
    const g = table(["S3", FILL, FILL], { forbiddenFinish: true });
    g.revolution = true;
    expect(types(play(g, 0, "S3"))).toContain("foul");
  });
});

describe("exchange", () => {
  it("moves the poor's best cards and waits for the rich", () => {
    const ids = ["a", "b", "c", "d"];
    const { game } = startRound(ids, DEFAULT_RULES, ["c", "a", "d", "b"], Math.random);
    expect(waitingSeats(game)).toEqual([2, 0]);
    expect(game.seats[2].hand.length - game.seats[1].hand.length).toBeGreaterThanOrEqual(3);
    expect(returnCards(game, 2, game.seats[2].hand.slice(0, 1))).toBe("badCards");
    ok(returnCards(game, 2, game.seats[2].hand.slice(0, 2)));
    expect(returnCards(game, 1, [])).toBe("notYourTurn");
    ok(returnCards(game, 0, game.seats[0].hand.slice(0, 1)));
    expect(game.phase).toBe("play");
    expect(game.turn).toBe(1);
  });
});

describe("whole games", () => {
  const flags = Object.keys(DEFAULT_RULES).filter((k) => k !== "jokers");

  it("always finish with everyone ranked, whatever the rules", () => {
    let seed = 1;
    const rng = () => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 400; round++) {
      const size = 2 + (round % 7);
      const ids = Array.from({ length: size }, (_, i) => `p${i}`);
      const rules = {
        ...Object.fromEntries(flags.map((k) => [k, rng() < 0.6])),
        jokers: round % 3,
      } as unknown as Rules;
      const { game } = startRound(ids, rules, round % 2 ? ids : null, rng);
      for (let steps = 0; game.phase !== "over"; steps++) {
        if (steps > 3000) throw new Error(`round ${round} never ends`);
        const [seat] = waitingSeats(game);
        actForSeat(game, seat, rng);
        const held = game.seats.flatMap((s) => s.hand);
        expect(new Set(held).size).toBe(held.length);
      }
      expect(finalOrder(game).toSorted()).toEqual(ids);
    }
  });
});

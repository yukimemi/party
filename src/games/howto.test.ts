import { describe, expect, it } from "vitest";
import { defaultsOf } from "../game/module.ts";
import { seatsLabel } from "../game/text.ts";
import { GAME_IDS, gameOf } from "./registry.ts";

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

describe.each(GAME_IDS)("how to play %s", (id) => {
  const { howTo, seats, options } = gameOf(id);

  it("says the goal in Japanese", () => {
    expect(howTo.goal).toMatch(JAPANESE);
  });

  it("fits the flow on one screen", () => {
    expect(howTo.flow.length).toBeGreaterThanOrEqual(2);
    expect(howTo.flow.length).toBeLessThanOrEqual(4);
    for (const step of howTo.flow) {
      expect(step).toMatch(JAPANESE);
      expect([...step].length).toBeLessThanOrEqual(60);
    }
  });

  it("counts players from the default settings", () => {
    expect(seatsLabel(seats(defaultsOf(options)))).toMatch(/^\d+(〜\d+)?人用$/);
  });
});

describe("seatsLabel", () => {
  it("gives one number for a fixed table", () => {
    expect(seatsLabel({ min: 4, max: 4 })).toBe("4人用");
  });

  it("gives a range otherwise", () => {
    expect(seatsLabel({ min: 2, max: 8 })).toBe("2〜8人用");
  });
});

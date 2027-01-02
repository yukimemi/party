import { describe, expect, it } from "vitest";
import { defaultsOf } from "../game/module.ts";
import { seatsLabel } from "../game/text.ts";
import { GAME_IDS, gameOf } from "./registry.ts";

const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;

describe("how to play", () => {
  it.each(GAME_IDS)("%s has a short Japanese summary", (id) => {
    const { howTo, seats, options } = gameOf(id);
    expect(howTo.goal).toMatch(JAPANESE);
    expect(howTo.flow.length).toBeGreaterThanOrEqual(2);
    expect(howTo.flow.length).toBeLessThanOrEqual(4);
    for (const step of howTo.flow) {
      expect(step).toMatch(JAPANESE);
      expect([...step].length).toBeLessThanOrEqual(60);
    }
    expect(seatsLabel(seats(defaultsOf(options)))).toMatch(/人用$/);
  });

  it("words a fixed and a ranged seat count", () => {
    expect(seatsLabel({ min: 4, max: 4 })).toBe("4人用");
    expect(seatsLabel({ min: 2, max: 8 })).toBe("2〜8人用");
  });
});

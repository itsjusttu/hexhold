import { describe, expect, it } from "vitest";
import { seasonForSeed, seasonOf, seasons } from "../src/game/seasons.ts";

describe("seasonOf", () => {
  it("splits 96 turns into four quarters", () => {
    expect(seasonOf(1, 96)).toBe("spring");
    expect(seasonOf(24, 96)).toBe("spring");
    expect(seasonOf(25, 96)).toBe("summer");
    expect(seasonOf(49, 96)).toBe("autumn");
    expect(seasonOf(73, 96)).toBe("winter");
    expect(seasonOf(96, 96)).toBe("winter");
  });

  it("clamps turns outside the season", () => {
    expect(seasonOf(0, 96)).toBe("spring");
    expect(seasonOf(200, 96)).toBe("winter");
    expect(seasonOf(5, 0)).toBe("summer");
  });
});

describe("seasonForSeed", () => {
  it("is stable for a seed and uses every season", () => {
    expect(seasonForSeed("showcase")).toBe(seasonForSeed("showcase"));
    const seen = new Set(Array.from({ length: 40 }, (_, k) => seasonForSeed(`map-${k}`)));
    expect([...seen].sort()).toEqual([...seasons].sort());
  });
});

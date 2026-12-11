import { describe, expect, it } from "vitest";
import { lag } from "../src/chain/fresh.ts";

// A season that began at t=0 with 15-minute epochs: at t=3600 epoch 5 is open.
const live = { season: 2, open: 5, resolved: 3, start: 0, epochSeconds: 900 };

describe("lag", () => {
  it("accepts a status that matches the clock", () => {
    expect(lag(live, null, 3600)).toBe("");
  });

  it("allows one epoch behind the clock, for block times", () => {
    expect(lag({ ...live, open: 4 }, null, 3600)).toBe("");
    expect(lag({ ...live, open: 3 }, null, 3600)).toMatch(/clock says 5/);
  });

  it("rejects a status older than one seen", () => {
    const seen = { ...live, open: 37, resolved: 35 };
    const old = { ...live, open: 20, resolved: 18 };
    expect(lag(old, seen, 0)).toMatch(/older/);
    expect(lag({ ...seen, resolved: 34 }, seen, 0)).toMatch(/older/);
  });

  it("takes a new season even though its epochs start again", () => {
    const seen = { ...live, season: 1, open: 98, resolved: 96 };
    expect(lag({ ...live, start: 3000, open: 1, resolved: 0 }, seen, 3100)).toBe("");
  });

  it("skips the clock check before the first season", () => {
    expect(lag({ season: 0, open: 0, resolved: 0, starting: true, start: 0, epochSeconds: 900 }, null, 1e9)).toBe("");
  });
});

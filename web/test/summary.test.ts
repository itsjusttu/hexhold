import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isFight, Kind, type GameEvent } from "../src/game/events.ts";
import { face } from "../src/ui/fightcard.ts";
import { addSummary, emptySummary, summarize } from "../src/game/summary.ts";
import { decodeHex } from "../src/game/world.ts";

const turns = JSON.parse(readFileSync(new URL("./fixtures/arena-demo.json", import.meta.url), "utf8"));

describe("turn summary", () => {
  it("counts captures and fights from the chain's events", () => {
    const all = emptySummary();
    let fights = 0;
    let captures = 0;
    for (const t of turns) {
      if (!t.before) continue;
      const events = t.events as GameEvent[];
      const s = summarize(events, 1, decodeHex(t.before), decodeHex(t.after));
      expect(s.fallen).toBeGreaterThanOrEqual(0);
      addSummary(all, s);
      fights += events.filter((e) => isFight(e) && e.sides?.some((x) => x.player === 1)).length;
      captures += events.filter((e) => e.kind === Kind.Captured && e.player === 1).length;
    }
    expect(all.won + all.beaten).toBe(fights);
    expect(all.taken).toBe(captures);
    expect(all.taken).toBeGreaterThan(0);
  });

  it("maps every luck roll to a die face", () => {
    expect(face(90)).toBe(1);
    expect(face(100)).toBe(3);
    expect(face(110)).toBe(6);
  });
});

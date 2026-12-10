import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildings } from "../src/game/rules.ts";
import { forecast, power, terrainDefense } from "../src/game/forecast.ts";
import { decodeHex } from "../src/game/world.ts";
import type { GameEvent } from "../src/game/events.ts";

const turns = JSON.parse(readFileSync(new URL("./fixtures/arena-demo.json", import.meta.url), "utf8"));

describe("battle forecast", () => {
  it("matches the strength the chain gave every side of a two-sided battle", () => {
    let checked = 0;
    for (const t of turns) {
      if (!t.before) continue;
      const board = decodeHex(t.before);
      for (const e of t.events as GameEvent[]) {
        if (e.kind !== 8 || e.sides?.length !== 2) continue;
        const tile = board.tiles[e.tile];
        const bonus = terrainDefense(tile.terrain) + (buildings[tile.building]?.defense ?? 0);
        for (const [k, s] of e.sides.entries()) {
          const enemy = e.sides[1 - k].before;
          expect(power(board, { player: s.player, units: s.before, defending: s.defending }, enemy, s.luck, bonus)).toBe(s.power);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });

  it("gives odds between 0 and 1 and never more losses than troops sent", () => {
    const board = decodeHex(turns[3].before);
    for (let to = 0; to < board.tiles.length; to++) {
      const f = forecast(board, 1, to, [6, 3, 3]);
      if (!f) continue;
      expect(f.win).toBeGreaterThanOrEqual(0);
      expect(f.win).toBeLessThanOrEqual(1);
      expect(f.lost).toBeLessThanOrEqual(12);
    }
  });
});

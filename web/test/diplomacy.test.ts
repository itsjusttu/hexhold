import { describe, expect, it } from "vitest";
import type { WorldPlayer, WorldStatus } from "../src/chain/realms.ts";
import { partner, relations } from "../src/game/diplomacy.ts";

const player = (p: number): WorldPlayer => ({ player: p, name: `Player ${p}`, bot: false, address: "", seen: 0, hexes: 1, gold: 0, income: 0, upkeep: 0, score: 0, shield: 0 });

const status: WorldStatus = {
  season: 1,
  scope: "s",
  start: 0,
  epochSeconds: 900,
  turns: 96,
  open: 5,
  resolved: 3,
  resolving: false,
  shield: 6,
  players: [1, 2, 3, 4, 5].map(player),
  treaties: [
    [1, 2, 3, 0],
    [3, 1, 4, 6],
  ],
  offers: [
    [4, 1],
    [1, 5],
  ],
  breaches: [],
};

describe("treaties", () => {
  it("sorts one player's treaties and offers", () => {
    const r = relations(status, 1);
    expect(r.pacts).toEqual([
      { other: 2, from: 3, until: 0 },
      { other: 3, from: 4, until: 6 },
    ]);
    expect(r.incoming).toEqual([4]);
    expect(r.outgoing).toEqual([5]);
    expect(r.open).toEqual([]);
    expect(relations(status, 2).open).toEqual([3, 4, 5]);
  });

  it("binds from its first turn to its last", () => {
    expect(partner(status, 1, 2, 2)).toBe(false);
    expect(partner(status, 1, 2, 3)).toBe(true);
    expect(partner(status, 3, 1, 6)).toBe(true);
    expect(partner(status, 3, 1, 7)).toBe(false);
    expect(partner(status, 1, 4, 5)).toBe(false);
  });

  it("reads a status from before treaties existed", () => {
    const { treaties, offers, breaches, ...old } = status;
    expect(relations(old, 1).open).toEqual([2, 3, 4, 5]);
  });
});

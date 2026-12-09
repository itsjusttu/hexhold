import { describe, expect, it } from "vitest";
import { cost, label } from "../src/game/orders.ts";
import { addRules, buildings, recruits, unitTypes, type RulesJson } from "../src/game/rules.ts";

// What world/v4's Rules() returns with the Frontier plugin registered.
const frontier: RulesJson = {
  units: [
    { id: 0, name: "Spearman", class: 0, attack: 8, defense: 12, cost: 10, plugin: "" },
    { id: 1, name: "Rider", class: 1, attack: 20, defense: 12, cost: 16, plugin: "" },
    { id: 2, name: "Archer", class: 2, attack: 14, defense: 10, cost: 12, plugin: "" },
    { id: 3, name: "Pikeman", class: 0, attack: 6, defense: 16, cost: 11, plugin: "gno.land/r/x/hexhold/plugins/frontier/v1" },
  ],
  buildings: [
    { id: 1, name: "Keep", cost: 0, defense: 50, income: 20, barracks: true, plugin: "" },
    { id: 5, name: "Outpost", cost: 70, defense: 30, income: 4, barracks: false, plugin: "gno.land/r/x/hexhold/plugins/frontier/v1" },
    { id: 6, name: "Camp", cost: 90, defense: 0, income: 3, barracks: true, plugin: "gno.land/r/x/hexhold/plugins/frontier/v1" },
  ],
};

describe("plugin types", () => {
  addRules(frontier);

  it("adds plugin units and buildings and keeps the built-in ones", () => {
    expect(unitTypes[3]).toMatchObject({ name: "Pikeman", cls: 0, cost: 11 });
    expect(unitTypes[0].name).toBe("Spearmen");
    expect(buildings[5]).toMatchObject({ name: "Outpost", cost: 70, note: "+30% defence, +4 gold a turn" });
    expect(buildings[1].note).toContain("your home");
    expect(recruits(6)).toBe(true);
    expect(recruits(5)).toBe(false);
  });

  it("prices orders with the player's army", () => {
    const recruit = { kind: "R", tile: 7, cls: 0, count: 2 } as const;
    expect(cost(recruit)).toBe(20);
    expect(cost(recruit, [3, 1, 2])).toBe(22);
    expect(cost({ kind: "B", tile: 7, building: 5 })).toBe(70);
    expect(label({ kind: "B", tile: 7, building: 5 })).toBe("Build an outpost on hex 7");
    expect(cost({ kind: "B", tile: 7, building: 99 })).toBe(0);
  });
});

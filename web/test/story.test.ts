import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Kind, type GameEvent } from "../src/game/events.ts";
import { story } from "../src/game/story.ts";

const battle: { events: GameEvent[] }[] = JSON.parse(readFileSync(new URL("./fixtures/arena-demo.json", import.meta.url), "utf8"));
const names = (p: number) => (p === 1 ? "You" : p === 0 ? "Neutral guards" : `Bot ${p}`);
const events = battle.flatMap((t) => t.events);

describe("turn log", () => {
  it("sums up other players' orders in one line each", () => {
    const turn = battle.find((t) => new Set(t.events.filter((e) => e.kind === Kind.Departed).map((e) => e.player)).size > 1)!;
    const orders = turn.events.filter((e) => e.kind >= Kind.Rejected && e.kind <= Kind.Departed);
    const lines = story(orders, names, 1).filter((l) => !l.fight);
    const others = new Set(orders.filter((e) => e.player !== 1 && e.kind !== Kind.Rejected).map((e) => e.player));
    expect(lines.filter((l) => l.player !== 1)).toHaveLength(others.size);
    expect(lines.length).toBeLessThan(orders.length);
  });

  it("puts the reader first and marks their lines", () => {
    const orders = events.filter((e) => e.kind === Kind.Recruited || e.kind === Kind.Departed);
    const [first] = story(orders, names, 1);
    expect(first.player).toBe(1);
    expect(first.mood).toBe("mine");
  });

  it("says how a fight went for the reader", () => {
    const fights = events.filter((e) => e.kind === Kind.Battle && e.sides?.some((s) => s.player === 1));
    expect(fights.length).toBeGreaterThan(0);
    for (const line of story(fights, names, 1)) {
      expect(["won", "lost"]).toContain(line.mood);
      expect(line.detail).toMatch(/strength/);
    }
    for (const line of story(fights, names, 0)) expect(line.mood).toBe("");
  });
});

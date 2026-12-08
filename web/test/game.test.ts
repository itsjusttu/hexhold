import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { Grid, tileCount } from "../src/game/hex.ts";
import { decodeHex, type Board } from "../src/game/world.ts";
import { describe as text, finish, Kind, steps, type GameEvent } from "../src/game/events.ts";
import { commitment } from "../src/chain/commit.ts";
import { format, parse } from "../src/game/orders.ts";

const load = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

interface Sim {
  turn: number;
  before?: string;
  after: string;
  events: GameEvent[];
  players: { player: number; hexes: number; gold: number; score: number }[];
}
const battle: Sim[] = load("arena-demo.json");
const world: {
  state: string;
  replays: { turn: number; before: string; events: GameEvent[] }[];
  commitment: { scope: string; turn: number; player: number; orders: string; salt: string; hash: string };
} = load("world-replays.json");

const hexes = (b: Board) => b.tiles;

describe("hex grid", () => {
  it("numbers hexes like the engine", () => {
    const g = new Grid(4);
    expect(g.count).toBe(tileCount(4));
    expect(g.coord(0)).toEqual([0, -4]);
    expect(g.coord(g.count - 1)).toEqual([0, 4]);
    for (let i = 0; i < g.count; i++) expect(g.index(...g.coord(i))).toBe(i);
    expect(g.index(5, 0)).toBe(-1);
  });

  it("finds neighbours in the engine's order", () => {
    const g = new Grid(2);
    const centre = g.index(0, 0);
    expect(g.neighbors(centre)).toHaveLength(6);
    expect(g.coord(g.neighbor(centre, 0))).toEqual([1, 0]);
    expect(g.coord(g.neighbor(centre, 2))).toEqual([0, -1]);
    for (const n of g.neighbors(centre)) expect(g.adjacent(centre, n)).toBe(true);
  });
});

describe("world bytes", () => {
  it("decodes an arena world", () => {
    const b = decodeHex(battle[0].after);
    expect(b.radius).toBe(4);
    expect(b.tiles).toHaveLength(61);
    expect(b.players).toHaveLength(4);
    for (const p of battle[0].players) {
      expect(b.players[p.player - 1].gold).toBe(p.gold);
      expect(b.players[p.player - 1].tiles).toBe(p.hexes);
    }
  });

  it("agrees with the totals the realm reports, every turn", () => {
    for (const sim of battle) {
      const b = decodeHex(sim.after);
      for (const p of sim.players) {
        expect(b.players[p.player - 1]).toMatchObject({ gold: p.gold, score: p.score, tiles: p.hexes });
        expect(b.tiles.filter((t) => t.owner === p.player)).toHaveLength(p.hexes);
      }
    }
  });
});

describe("events", () => {
  it("rebuild every arena turn exactly", () => {
    let fights = 0;
    for (const sim of battle.slice(1)) {
      const after = finish(decodeHex(sim.before!), sim.events);
      expect(hexes(after)).toEqual(hexes(decodeHex(sim.after)));
      expect(after.armies).toEqual([]);
      fights += sim.events.filter((e) => e.kind === Kind.Battle || e.kind === Kind.Clash).length;
    }
    expect(fights).toBeGreaterThan(0);
  });

  it("rebuild world turns up to the next turn's start", () => {
    const { replays } = world;
    expect(replays.length).toBeGreaterThan(1);
    for (let k = 0; k + 1 < replays.length; k++) {
      const after = finish(decodeHex(replays[k].before), replays[k].events);
      const next = decodeHex(replays[k + 1].before);
      // Between turns only a respawn or a new player can change hexes; this
      // fixture has none.
      expect(hexes(after)).toEqual(hexes(next));
    }
    const last = replays[replays.length - 1];
    expect(hexes(finish(decodeHex(last.before), last.events))).toEqual(hexes(decodeHex(world.state)));
  });

  it("group into steps that chain", () => {
    const sim = battle[battle.length - 1];
    const list = steps(decodeHex(sim.before!), sim.events);
    expect(list.length).toBeGreaterThan(1);
    for (let k = 1; k < list.length; k++) expect(list[k].before).toBe(list[k - 1].after);
    expect(hexes(list[list.length - 1].after)).toEqual(hexes(decodeHex(sim.after)));
    for (const s of list) for (const e of s.events) expect(text(e, (p) => `P${p}`)).not.toBe("");
  });
});

describe("orders", () => {
  it("hash in the browser as the realm does", async () => {
    const c = world.commitment;
    expect(c.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await commitment(c.scope, c.turn, c.player, c.orders, c.salt)).toBe(c.hash);
  });

  it("read and write the engine's text form", () => {
    const text = "R:5:0:3;B:7:2;M:5:6:2:0:1";
    expect(format(parse(text))).toBe(text);
    expect(parse("")).toEqual([]);
  });
});

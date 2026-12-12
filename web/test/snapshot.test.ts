import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { builtin, remember, snapshot, when, type BuiltIn } from "../src/chain/snapshot.ts";
import { finish, steps } from "../src/game/events.ts";
import { decodeHex } from "../src/game/world.ts";

const file: BuiltIn = JSON.parse(readFileSync(new URL("../src/data/snapshot.json", import.meta.url), "utf8"));

// The snapshot that ships with the app is real chain data: it must decode,
// and its events must rebuild every world exactly, or a fallback page would
// show something the chain never said.
describe("the built-in snapshot", () => {
  it("has a season world whose map and replays decode", () => {
    const w = file.world;
    expect(w.status.players.length).toBeGreaterThan(0);
    expect(w.status.resolved).toBeGreaterThan(0);
    const map = decodeHex(w.state);
    expect(map.tiles.length).toBeGreaterThan(61);
    expect(map.players).toHaveLength(w.status.players.length);
    expect(w.replays.length).toBeGreaterThan(0);
    for (const r of w.replays) {
      const before = decodeHex(r.before);
      expect(finish(before, r.events).tiles).toHaveLength(before.tiles.length);
      expect(r.matches).toBe(true);
    }
  });

  it("has a whole quick battle that its own events rebuild turn by turn", () => {
    const b = file.battle;
    expect(b.turns).toHaveLength(12);
    let before = decodeHex(b.start);
    expect(before.radius).toBe(4);
    let fights = 0;
    for (const turn of b.turns) {
      const after = finish(before, turn.events);
      expect(after.tiles).toEqual(decodeHex(turn.after).tiles);
      expect(steps(before, turn.events).length).toBeGreaterThan(0);
      fights += turn.events.filter((e) => e.sides).length;
      before = decodeHex(turn.after);
    }
    expect(fights).toBeGreaterThan(0);
    // the moves are one entry per turn, "-" for none
    expect(b.moves.split("_")).toHaveLength(12);
    expect(b.rank).toBeGreaterThanOrEqual(1);
  });

  it("is only claimed as recorded on chain when it carries a transaction", () => {
    const r = file.battle.record;
    if (r) {
      expect(r.id).toBeGreaterThan(0);
      expect(r.tx).toMatch(/^[A-Za-z0-9+/=]{20,}$/);
    }
  });
});

// A stand-in for localStorage.
function storage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}

describe("choosing a snapshot", () => {
  beforeEach(() => void vi.stubGlobal("localStorage", storage()));
  afterEach(() => void vi.unstubAllGlobals());

  it("falls back to the built-in one when nothing was saved", async () => {
    const got = await snapshot("world");
    expect(got.source).toBe("built-in");
    expect(got.snap.state).toBe(file.world.state);
  });

  it("prefers a saved read that is newer", async () => {
    const built = (await builtin()).world;
    remember("world", { at: built.at + 600, status: { ...built.status, resolved: built.status.resolved + 4 }, state: built.state });
    const got = await snapshot("world");
    expect(got.source).toBe("saved");
    expect(got.snap.status.resolved).toBe(built.status.resolved + 4);
  });

  it("ignores a saved read that is older than the built-in one", async () => {
    const built = (await builtin()).world;
    remember("world", { at: built.at - 3600, status: built.status, state: built.state });
    expect((await snapshot("world")).source).toBe("built-in");
  });

  it("ignores a saved read that lacks what the page needs", async () => {
    const built = (await builtin()).world;
    remember("title", { at: built.at + 600, status: built.status }); // no replays
    expect((await snapshot("title")).source).toBe("built-in");
    remember("world", { at: built.at + 600, status: built.status }); // no map
    expect((await snapshot("world")).source).toBe("built-in");
  });

  it("survives broken saved data", async () => {
    localStorage.setItem("hexhold:snap:world", "{not json");
    expect((await snapshot("world")).source).toBe("built-in");
    localStorage.setItem("hexhold:snap:world", JSON.stringify({ at: "yesterday" }));
    expect((await snapshot("world")).source).toBe("built-in");
  });
});

describe("telling the time", () => {
  it("says a time of day for today and a date for another day", () => {
    const now = Math.floor(Date.now() / 1000);
    expect(when(now)).toMatch(/^\d{1,2}:\d{2}/);
    expect(when(now - 3 * 86400)).toMatch(/[A-Za-z]/);
  });
});

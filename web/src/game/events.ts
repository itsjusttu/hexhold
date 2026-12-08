// The events of a turn, as the realms return them (view.EventJSON), and how
// each one changes the board. The client never simulates a turn: it applies
// the chain's events in order, the way gno/p/engine/resolve.gno produced them.

import { Building, buildings, classes, total, unitsText, type Units } from "./rules.ts";
import { clone, type Army, type Board } from "./world.ts";

export const Kind = {
  Forfeit: 0,
  ShieldEnded: 1,
  Rejected: 2,
  Recruited: 3,
  Built: 4,
  Departed: 5,
  Clash: 6,
  Reinforced: 7,
  Battle: 8,
  Captured: 9,
} as const;

export interface Side {
  player: number;
  defending: boolean;
  before: Units;
  after: Units;
  power: number; // hundredths of a stat point
  luck: number; // percent
}

export interface GameEvent {
  kind: number;
  player: number;
  prev: number;
  tile: number;
  from: number;
  units: Units;
  building: number;
  gold: number;
  order: number;
  reason?: string;
  sides?: Side[];
}

// winner is the index of the side left standing, or -1 if nobody is.
export function winner(sides: Side[]): number {
  return sides.findIndex((s) => total(s.after) > 0);
}

const add = (a: Units, b: Units): Units => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Units, b: Units): Units => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

const between = (a: Army, x: number, y: number) => (a.from === x && a.to === y) || (a.from === y && a.to === x);

// apply changes the board as event ev did on chain.
export function apply(b: Board, ev: GameEvent): void {
  switch (ev.kind) {
    case Kind.Recruited: {
      const t = b.tiles[ev.tile];
      t.units = add(t.units, ev.units);
      break;
    }
    case Kind.Built:
      b.tiles[ev.tile].building = ev.building;
      break;
    case Kind.Departed: {
      const t = b.tiles[ev.from];
      t.units = sub(t.units, ev.units);
      const same = b.armies.find((a) => a.from === ev.from && a.to === ev.tile);
      if (same) same.units = add(same.units, ev.units);
      else b.armies.push({ player: ev.player, from: ev.from, to: ev.tile, units: [...ev.units] });
      break;
    }
    case Kind.Clash: {
      // The two armies on this edge fight; only the winner marches on.
      for (const side of ev.sides ?? []) {
        const a = b.armies.find((a) => a.player === side.player && between(a, ev.from, ev.tile));
        if (a) a.units = [...side.after];
      }
      b.armies = b.armies.filter((a) => !between(a, ev.from, ev.tile) || total(a.units) > 0);
      break;
    }
    case Kind.Reinforced: {
      const t = b.tiles[ev.tile];
      t.units = add(t.units, ev.units);
      b.armies = b.armies.filter((a) => !(a.to === ev.tile && a.player === t.owner));
      break;
    }
    case Kind.Battle: {
      const sides = ev.sides ?? [];
      const w = winner(sides);
      b.tiles[ev.tile].units = w < 0 ? [0, 0, 0] : [...sides[w].after];
      b.armies = b.armies.filter((a) => a.to !== ev.tile);
      break;
    }
    case Kind.Captured: {
      const t = b.tiles[ev.tile];
      // Without a battle, the army simply walks in.
      const arriving = b.armies.filter((a) => a.to === ev.tile);
      if (arriving.length) {
        t.units = arriving.reduce((u, a) => add(u, a.units), [0, 0, 0] as Units);
        b.armies = b.armies.filter((a) => a.to !== ev.tile);
      }
      t.owner = ev.player;
      if (t.building === Building.Keep) t.building = Building.None;
      break;
    }
  }
}

export type Phase = "notices" | "orders" | "clash" | "arrival";

// A Step is what the client animates at once: every order of the turn, one
// clash on the way, or everything that happens at one destination hex.
export interface Step {
  phase: Phase;
  events: GameEvent[];
  before: Board;
  after: Board;
  tile: number; // the hex the step is about, or -1
}

const phaseOf = (k: number): Phase => {
  if (k <= Kind.ShieldEnded) return "notices";
  if (k <= Kind.Departed) return "orders";
  if (k === Kind.Clash) return "clash";
  return "arrival";
};

// steps splits a turn's events into steps, with the board before and after
// each one.
export function steps(start: Board, events: GameEvent[]): Step[] {
  const out: Step[] = [];
  let board = clone(start);
  board.armies = [];
  let current: Step | undefined;
  for (const ev of events) {
    const phase = phaseOf(ev.kind);
    const tile = phase === "clash" || phase === "arrival" ? ev.tile : -1;
    const joins =
      current &&
      current.phase === phase &&
      (phase === "notices" || phase === "orders" || (phase === "arrival" && current.tile === tile));
    if (!joins) {
      current = { phase, events: [], before: board, after: board, tile };
      out.push(current);
    }
    current!.events.push(ev);
    const next = clone(board);
    apply(next, ev);
    current!.after = next;
    board = next;
  }
  return out;
}

// finish applies every event and returns the board after the turn.
export function finish(start: Board, events: GameEvent[]): Board {
  const b = clone(start);
  b.armies = [];
  for (const ev of events) apply(b, ev);
  return b;
}

export type Names = (p: number) => string;

const powerText = (p: number) => (p / 100).toFixed(0);

// describe is one line of plain text for an event, for the turn log.
export function describe(ev: GameEvent, name: Names): string {
  const who = name(ev.player);
  switch (ev.kind) {
    case Kind.Forfeit:
      return `${who} did not reveal their orders and lost ${ev.gold} gold`;
    case Kind.ShieldEnded:
      return `${who} attacked and gave up the newcomer shield`;
    case Kind.Rejected:
      return `${who}: order ${ev.order + 1} skipped, ${ev.reason}`;
    case Kind.Recruited:
      return `${who} recruited ${unitsText(ev.units)} on hex ${ev.tile} (${ev.gold} gold)`;
    case Kind.Built:
      return `${who} built a ${buildings[ev.building]?.name.toLowerCase() ?? "building"} on hex ${ev.tile} (${ev.gold} gold)`;
    case Kind.Departed:
      return `${who} sent ${unitsText(ev.units)} from hex ${ev.from} to hex ${ev.tile}`;
    case Kind.Clash: {
      const sides = ev.sides ?? [];
      const w = winner(sides);
      const names = sides.map((s) => name(s.player)).join(" and ");
      return `${names} met on the road between hexes ${ev.from} and ${ev.tile}; ${w < 0 ? "nobody" : name(sides[w].player)} marched on`;
    }
    case Kind.Reinforced:
      return `${who} moved ${unitsText(ev.units)} into hex ${ev.tile}`;
    case Kind.Battle: {
      const sides = ev.sides ?? [];
      const w = winner(sides);
      const parts = sides.map((s) => `${name(s.player)} ${total(s.before)}→${total(s.after)} (strength ${powerText(s.power)}, luck ${s.luck}%)`);
      return `Battle for hex ${ev.tile}: ${parts.join(" vs ")}. ${w < 0 ? "Nobody survived." : `${name(sides[w].player)} holds the field.`}`;
    }
    case Kind.Captured:
      return `${who} took hex ${ev.tile}${ev.prev ? ` from ${name(ev.prev)}` : ""}`;
  }
  return "";
}

export const isFight = (ev: GameEvent): boolean => ev.kind === Kind.Battle || ev.kind === Kind.Clash;

export const className = (c: number): string => classes[c].name;

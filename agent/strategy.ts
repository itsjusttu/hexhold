// The scripted strategy of the sample agent. It reads the same board the
// web client draws and proposes up to eight orders: a garrison that counters
// the classes next door, farms while the land is quiet, claims on free hexes
// and attacks only where it clearly outnumbers the defenders.
//
// It is deliberately simple and readable: a starting point to fork, not the
// best possible player. The chain checks every order; a bad guess is refused.

import { distance, grid } from "../web/src/game/hex.ts";
import type { Order } from "../web/src/game/orders.ts";
import { Building, buildings, maxOrders, Terrain, total, unitTypes, type Units } from "../web/src/game/rules.ts";
import type { Board } from "../web/src/game/world.ts";

export interface Situation {
  board: Board; // the world as the chain has it now
  me: number;
  turn: number; // the turn these orders are for
  pending: Order[]; // orders already sealed for the turn before, not yet resolved
  partners: Set<number>; // treaty partners: never march onto their land
}

// A candidate is an order with the reason the agent wants it, so an optional
// language model can choose among them and explain the choice.
export interface Candidate {
  order: Order;
  why: string;
  value: number;
}

const terrainValue = [2, 2, 2, 0, 6, 12];
const terrainDefense = [0, 25, 50, 0, 0, 0];
// beats[c] is the class c is strong against: spear > rider > archer > spear.
const beatenBy = [2, 0, 1];

// neighbours lists the other players by how close their land comes to mine,
// nearest first.
export function neighbours(b: Board, me: number): number[] {
  const g = grid(b.radius);
  const mine = b.tiles.flatMap((t, i) => (t.owner === me ? [g.coord(i)] : []));
  const gap = new Map<number, number>();
  b.tiles.forEach((t, i) => {
    if (t.owner === 0 || t.owner === me) return;
    const [q, r] = g.coord(i);
    const d = Math.min(...mine.map(([mq, mr]) => distance(q, r, mq, mr)));
    gap.set(t.owner, Math.min(gap.get(t.owner) ?? Infinity, d));
  });
  return [...gap.entries()].sort((x, y) => x[1] - y[1]).map(([p]) => p);
}

export function candidates(s: Situation): Candidate[] {
  const b = expect(s);
  const g = grid(b.radius);
  const me = b.players[s.me - 1];
  const army = me.army;
  let gold = me.gold + (me.income - me.upkeep) * Math.max(0, s.turn - 1 - b.epoch);
  const out: Candidate[] = [];
  const mine = b.tiles.flatMap((t, i) => (t.owner === s.me ? [i] : []));
  const keep = mine.find((i) => b.tiles[i].building === Building.Keep) ?? -1;
  const near = (i: number) => [0, 1, 2, 3, 4, 5].map((d) => g.neighbor(i, d)).filter((n) => n >= 0);
  const hostile = (i: number) => b.tiles[i].owner > 0 && b.tiles[i].owner !== s.me && !s.partners.has(b.tiles[i].owner);

  // 1. Garrison: recruit at the keep the class that beats what stands next door.
  if (keep >= 0) {
    const threat: Units = [0, 0, 0];
    for (const n of near(keep)) if (hostile(n)) b.tiles[n].units.forEach((c, k) => (threat[k] += c));
    for (const i of mine) for (const n of near(i)) if (hostile(n)) b.tiles[n].units.forEach((c, k) => (threat[k] += c / 2));
    const worst = threat.indexOf(Math.max(...threat));
    const cls = total(threat) > 0 ? beatenBy[worst] : 0;
    const price = unitTypes[army[cls]]?.cost ?? 10;
    const want = Math.max(0, 6 + Math.ceil(total(threat) / 2) - total(b.tiles[keep].units));
    const count = Math.min(want + 2, Math.floor((gold * 0.6) / price));
    if (count > 0) {
      out.push({ order: { kind: "R", tile: keep, cls, count }, why: `garrison: ${count} to counter the neighbours`, value: 40 + want });
      gold -= count * price;
    }
  }

  // 2. Economy: a farm on a quiet hex while gold allows.
  const farm = buildings[Building.Farm].cost;
  const farms = mine.filter((i) => b.tiles[i].building === Building.Farm).length;
  const quiet = mine.find((i) => b.tiles[i].building === Building.None && b.tiles[i].terrain !== Terrain.Mountain && !near(i).some(hostile));
  if (quiet !== undefined && gold >= farm + 20 && farms < mine.length / 3) {
    out.push({ order: { kind: "B", tile: quiet, building: Building.Farm }, why: "a farm on a quiet hex", value: 30 });
    gold -= farm;
  }

  // 3. Marches: claim free hexes, attack where we clearly win.
  for (const i of mine) {
    const here = b.tiles[i].units;
    const reserve = i === keep ? 4 : 1;
    if (total(here) <= reserve) continue;
    for (const n of near(i)) {
      const t = b.tiles[n];
      if (t.terrain === Terrain.Mountain || t.owner === s.me || s.partners.has(t.owner)) continue;
      const shielded = t.building === Building.Keep && (b.players[t.owner - 1]?.shield ?? 0) > 0;
      if (shielded) continue;
      const send = spare(here, reserve);
      const attack = send.reduce((sum, c, k) => sum + c * (unitTypes[army[k]]?.attack ?? 10), 0);
      const theirs = b.players[t.owner - 1]?.army ?? [0, 1, 2];
      const bonus = terrainDefense[t.terrain] + (buildings[t.building]?.defense ?? 0);
      const defense = (t.units.reduce((sum, c, k) => sum + c * (unitTypes[theirs[k]]?.defense ?? 12), 0) * (100 + bonus)) / 100;
      if (attack < defense * 1.4) continue;
      const value = terrainValue[t.terrain] * 4 + (t.owner > 0 ? 10 : 0) + (t.building === Building.Keep ? 30 : 0) - total(t.units);
      const what = t.owner > 0 ? `attack player ${t.owner}` : total(t.units) ? "take a guarded hex" : "claim a free hex";
      out.push({ order: { kind: "M", tile: i, to: n, units: send }, why: `${what} (${terrainName(t.terrain)})`, value });
    }
  }
  return out.sort((x, y) => y.value - x.value);
}

// choose keeps the best candidates that fit together: one march per source
// hex, at most maxOrders orders.
export function choose(list: Candidate[]): Order[] {
  const used = new Set<number>();
  const out: Order[] = [];
  for (const c of list) {
    if (out.length >= maxOrders) break;
    if (c.order.kind === "M") {
      if (used.has(c.order.tile)) continue;
      used.add(c.order.tile);
    }
    out.push(c.order);
  }
  return out;
}

// expect is the board once the agent's own sealed orders for the turn before
// have run: recruits stand, marching troops have left, buildings are up.
function expect(s: Situation): Board {
  const b: Board = { ...s.board, tiles: s.board.tiles.map((t) => ({ ...t, units: [...t.units] as Units })) };
  const me = { ...b.players[s.me - 1] };
  b.players = b.players.map((p, k) => (k === s.me - 1 ? me : p));
  for (const o of s.pending) {
    const t = b.tiles[o.tile];
    if (!t || t.owner !== s.me) continue;
    if (o.kind === "R") {
      t.units[o.cls] += o.count;
      me.gold -= o.count * (unitTypes[me.army[o.cls]]?.cost ?? 10);
    } else if (o.kind === "B") {
      t.building = o.building;
      me.gold -= buildings[o.building]?.cost ?? 0;
    } else {
      for (let k = 0; k < 3; k++) t.units[k] = Math.max(0, t.units[k] - o.units[k]);
    }
  }
  return b;
}

function spare(u: Units, reserve: number): Units {
  const out = [...u] as Units;
  let keep = reserve;
  for (let k = 0; k < 3 && keep > 0; k++) {
    const stay = Math.min(out[k], keep);
    out[k] -= stay;
    keep -= stay;
  }
  return out;
}

const terrainName = (t: number) => ["plain", "forest", "hill", "mountain", "gold", "crown"][t];

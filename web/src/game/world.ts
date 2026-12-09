// Decodes a world's packed bytes, laid out as in gno/p/engine/world.gno:
//
//   header   19 bytes: version, radius, maxPlayers, numPlayers, epoch(4), mapSeed(8), freeHexes, upkeep, shield
//   players  maxPlayers x 25 bytes: gold(4) score(4) since(4) income(2) points(2) tiles(2) loadout(3) shieldUntil(4)
//   hexes    tileCount(radius) x 9 bytes: terrain, owner, building, spears(2) riders(2) archers(2)

import { tileCount } from "./hex.ts";
import { Building, type Units } from "./rules.ts";

export interface Tile {
  terrain: number;
  owner: number;
  building: number;
  units: Units;
}

export interface Player {
  gold: number;
  score: number;
  income: number;
  upkeep: number;
  tiles: number;
  shield: number; // coming epochs in which the keep is protected
  army: Units; // unit type id for each class
}

// An army on its way from one hex to the next, during a turn.
export interface Army {
  player: number;
  from: number;
  to: number;
  units: Units;
}

export interface Board {
  radius: number;
  epoch: number;
  tiles: Tile[];
  players: Player[]; // players[p - 1]
  armies: Army[];
}

const headerSize = 19;
const playerSize = 25;
const tileSize = 9;

export function fromHex(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) throw new Error("world: not hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function decode(data: Uint8Array): Board {
  if (data.length < headerSize || data[0] !== 1) throw new Error("world: not a world of this version");
  const radius = data[1];
  const maxPlayers = data[2];
  const numPlayers = data[3];
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (o: number) => view.getUint16(o);
  const i32 = (o: number) => view.getUint32(o); // the engine reads these unsigned
  const count = tileCount(radius);
  if (data.length !== headerSize + maxPlayers * playerSize + count * tileSize) throw new Error("world: corrupt");

  const epoch = i32(4);
  const freeHexes = data[16];
  const divisor = data[17];

  const players: Player[] = [];
  for (let p = 1; p <= numPlayers; p++) {
    const o = headerSize + (p - 1) * playerSize;
    const income = u16(o + 12);
    const points = u16(o + 14);
    const tiles = u16(o + 16);
    const elapsed = epoch - i32(o + 8);
    const extra = tiles - freeHexes;
    let upkeep = 0;
    if (divisor > 0 && extra > 0) upkeep = Math.min(Math.floor((extra * extra) / divisor), income - Math.floor(income / 4));
    players.push({
      gold: i32(o) + (income - upkeep) * elapsed,
      score: i32(o + 4) + points * elapsed,
      income,
      upkeep,
      tiles,
      army: [data[o + 18], data[o + 19], data[o + 20]],
      shield: Math.max(0, i32(o + 21) - epoch),
    });
  }

  const tiles: Tile[] = [];
  const base = headerSize + maxPlayers * playerSize;
  for (let i = 0; i < count; i++) {
    const o = base + i * tileSize;
    tiles.push({
      terrain: data[o],
      owner: data[o + 1],
      building: data[o + 2],
      units: [u16(o + 3), u16(o + 5), u16(o + 7)],
    });
  }
  return { radius, epoch, tiles, players, armies: [] };
}

export const decodeHex = (hex: string): Board => decode(fromHex(hex));

export function clone(b: Board): Board {
  return {
    ...b,
    tiles: b.tiles.map((t) => ({ ...t, units: [...t.units] as Units })),
    players: b.players.map((p) => ({ ...p })),
    armies: b.armies.map((a) => ({ ...a, units: [...a.units] as Units })),
  };
}

// keepOf returns the hex of player p's keep, or -1.
export const keepOf = (b: Board, p: number): number =>
  b.tiles.findIndex((t) => t.owner === p && t.building === Building.Keep);

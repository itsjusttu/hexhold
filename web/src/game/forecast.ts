// The battle forecast: how a march onto a held hex would go if nothing else
// moves this turn. It runs the engine's fight (gno/p/engine/combat.gno) for
// every pair of luck rolls, so the odds are exact for that one fight. Other
// marches, clashes on the road and reinforcements can still change the result.

import { Building, buildings, Terrain, total, unitTypes, type Units } from "./rules.ts";
import type { Board } from "./world.ts";

const counterPct = 50;
const minLuck = 90;
const luckSpread = 21;

export interface Forecast {
  win: number; // chance to take the hex, 0..1
  lost: number; // units the march is expected to lose
  sent: number;
  shielded?: boolean; // a newcomer's keep: the march is refused
}

export interface Side {
  player: number;
  units: Units;
  defending: boolean;
}

const beats = (c: number) => (c + 1) % 3;

function stat(board: Board, s: Side, c: number): number {
  const id = s.player > 0 ? (board.players[s.player - 1]?.army[c] ?? c) : c;
  const u = unitTypes[id] ?? unitTypes[c];
  return s.defending ? u.defense : u.attack;
}

function strength(board: Board, s: Side, enemy: Units): number {
  const enemies = total(enemy);
  let power = 0;
  for (let c = 0; c < 3; c++) {
    const n = s.units[c];
    if (n === 0) continue;
    power += Math.floor((n * stat(board, s, c) * (100 * enemies + counterPct * enemy[beats(c)])) / enemies);
  }
  return power;
}

// power is a side's strength in one roll: the engine's Power.
export function power(board: Board, s: Side, enemy: Units, luck: number, bonus: number): number {
  const p = Math.floor((strength(board, s, enemy) * luck) / 100);
  return s.defending ? Math.floor((p * (100 + bonus)) / 100) : p;
}

export function terrainDefense(t: number): number {
  return t === Terrain.Forest ? 25 : t === Terrain.Hill ? 50 : 0;
}

// forecast returns null when the march meets no one: onto your own hex, or
// onto one nobody holds or guards.
export function forecast(board: Board, player: number, to: number, units: Units): Forecast | null {
  const t = board.tiles[to];
  const sent = total(units);
  if (!t || t.owner === player || sent === 0) return null;
  if (t.building === Building.Keep && t.owner > 0 && (board.players[t.owner - 1]?.shield ?? 0) > 0) {
    return { win: 0, lost: 0, sent, shielded: true };
  }
  if (total(t.units) === 0) return t.owner > 0 ? { win: 1, lost: 0, sent } : null;

  const attack: Side = { player, units, defending: false };
  const defend: Side = { player: t.owner, units: t.units, defending: true };
  const bonus = terrainDefense(t.terrain) + (buildings[t.building]?.defense ?? 0);

  let wins = 0;
  let lost = 0;
  for (let la = minLuck; la < minLuck + luckSpread; la++) {
    const a = power(board, attack, t.units, la, bonus);
    for (let ld = minLuck; ld < minLuck + luckSpread; ld++) {
      const d = power(board, defend, units, ld, bonus);
      if (a > d) {
        wins++;
        for (const n of units) lost += n - Math.floor((n * (a - d) + a - 1) / a);
      } else {
        lost += sent;
      }
    }
  }
  const rolls = luckSpread * luckSpread;
  return { win: wins / rolls, lost: lost / rolls, sent };
}

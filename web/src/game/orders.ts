// Orders in the engine's text form (gno/p/engine/orders.gno):
//
//   R:tile:class:count     recruit
//   B:tile:building        build
//   M:from:to:s:r:a        march
//
// separated by ";", at most eight a turn.

import { aBuilding, basicArmy, buildings, classes, maxOrders, total, unitTypes, type Units } from "./rules.ts";

export type Order =
  | { kind: "R"; tile: number; cls: number; count: number }
  | { kind: "B"; tile: number; building: number }
  | { kind: "M"; tile: number; to: number; units: Units };

export function format(orders: Order[]): string {
  return orders
    .map((o) => {
      switch (o.kind) {
        case "R":
          return `R:${o.tile}:${o.cls}:${o.count}`;
        case "B":
          return `B:${o.tile}:${o.building}`;
        case "M":
          return `M:${o.tile}:${o.to}:${o.units.join(":")}`;
      }
    })
    .join(";");
}

export function parse(text: string): Order[] {
  if (text === "") return [];
  const out: Order[] = [];
  for (const part of text.split(";").slice(0, maxOrders)) {
    const [kind, ...rest] = part.split(":");
    const n = rest.map(Number);
    if (n.some((v) => !Number.isInteger(v) || v < 0)) continue;
    if (kind === "R" && n.length === 3) out.push({ kind, tile: n[0], cls: n[1], count: n[2] });
    else if (kind === "B" && n.length === 2) out.push({ kind, tile: n[0], building: n[1] });
    else if (kind === "M" && n.length === 5) out.push({ kind, tile: n[0], to: n[1], units: [n[2], n[3], n[4]] });
  }
  return out;
}

// cost is the gold an order spends if it goes through.
// army is the player's unit type for each class.
export function cost(o: Order, army: Units = basicArmy): number {
  if (o.kind === "R") return (unitTypes[army[o.cls]]?.cost ?? classes[o.cls].cost) * o.count;
  if (o.kind === "B") return buildings[o.building]?.cost ?? 0;
  return 0;
}

export function label(o: Order): string {
  switch (o.kind) {
    case "R":
      return `Recruit ${o.count} ${o.count === 1 ? classes[o.cls].one : classes[o.cls].name.toLowerCase()} on hex ${o.tile}`;
    case "B":
      return `Build ${aBuilding(o.building)} on hex ${o.tile}`;
    case "M":
      return `March ${total(o.units)} from hex ${o.tile} to hex ${o.to}`;
  }
}

// Moves are written in an arena path as one entry per turn, separated by
// "_", with "-" for a turn without orders (gno/r/arena/game.gno).
export const joinMoves = (moves: string[]): string => moves.map((m) => m || "-").join("_");
export const splitMoves = (s: string): string[] => (s === "" ? [] : s.split("_").map((m) => (m === "-" ? "" : m)));

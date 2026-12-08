// The built-in rules of the engine (gno/p/engine/rules.gno), for labels,
// prices and hints. The chain decides everything; these only describe it.

export const Terrain = { Plain: 0, Forest: 1, Hill: 2, Mountain: 3, Gold: 4, Crown: 5 } as const;
export const Building = { None: 0, Keep: 1, Farm: 2, Tower: 3, Barracks: 4 } as const;
export const Class = { Spear: 0, Rider: 1, Archer: 2 } as const;

export type Units = [number, number, number];

export const maxOrders = 8;

export const terrains = [
  { name: "Plain", note: "1 score, 2 gold a turn" },
  { name: "Forest", note: "defenders +25%" },
  { name: "Hill", note: "defenders +50%" },
  { name: "Mountain", note: "cannot be crossed" },
  { name: "Gold", note: "2 score, 10 gold a turn" },
  { name: "Crown", note: "10 score a turn" },
];

export const classes = [
  { name: "Spearmen", one: "spearman", cost: 10, attack: 8, defense: 12, beats: "riders" },
  { name: "Riders", one: "rider", cost: 16, attack: 20, defense: 12, beats: "archers" },
  { name: "Archers", one: "archer", cost: 12, attack: 14, defense: 10, beats: "spearmen" },
];

export const buildings = [
  { name: "", cost: 0, note: "" },
  { name: "Keep", cost: 0, note: "your home: +20 gold, +50% defence, recruits" },
  { name: "Farm", cost: 60, note: "+6 gold a turn" },
  { name: "Tower", cost: 80, note: "+50% defence" },
  { name: "Barracks", cost: 100, note: "recruits units" },
];

export const recruits = (building: number): boolean =>
  building === Building.Keep || building === Building.Barracks;

export const total = (u: Units): number => u[0] + u[1] + u[2];

// playerHue matches PlayerColor in gno/p/view: hsl((p*137+83) % 360, 65%, 48%).
export const playerHue = (p: number): number => (p * 137 + 83) % 360;
export const playerColor = (p: number): string =>
  p === 0 ? "hsl(30, 8%, 52%)" : `hsl(${playerHue(p)}, 65%, 48%)`;

export function unitsText(u: Units): string {
  const parts: string[] = [];
  for (let c = 0; c < 3; c++) {
    if (u[c] > 0) parts.push(`${u[c]} ${u[c] === 1 ? classes[c].one : classes[c].name.toLowerCase()}`);
  }
  return parts.length ? parts.join(", ") : "nobody";
}

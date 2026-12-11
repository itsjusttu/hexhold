// The built-in rules of the engine (gno/p/engine/rules.gno), for labels,
// prices and hints. The chain decides everything; these only describe it.

export const Terrain = { Plain: 0, Forest: 1, Hill: 2, Mountain: 3, Gold: 4, Crown: 5 } as const;
export const Building = { None: 0, Keep: 1, Farm: 2, Tower: 3, Barracks: 4 } as const;
export const Class = { Spear: 0, Rider: 1, Archer: 2 } as const;

export type Units = [number, number, number];

export const maxOrders = 8;

// What each terrain gives its owner a turn (score, gold) and its defenders
// (defense, in per cent).
export const terrains: { name: string; note: string; score?: number; gold?: number; defense?: number }[] = [
  { name: "Plain", note: "1 score, 2 gold a turn", score: 1, gold: 2 },
  { name: "Forest", note: "defenders +25%", defense: 25 },
  { name: "Hill", note: "defenders +50%", defense: 50 },
  { name: "Mountain", note: "cannot be crossed" },
  { name: "Gold", note: "2 score, 10 gold a turn", score: 2, gold: 10 },
  { name: "Crown", note: "10 score a turn", score: 10 },
];

export const classes = [
  { name: "Spearmen", one: "spearman", cost: 10, attack: 8, defense: 12, beats: "riders" },
  { name: "Riders", one: "rider", cost: 16, attack: 20, defense: 12, beats: "archers" },
  { name: "Archers", one: "archer", cost: 12, attack: 14, defense: 10, beats: "spearmen" },
];

export interface BuildingType {
  name: string;
  cost: number;
  note: string;
  defense?: number; // percent added to the defenders
  recruits?: boolean;
  plugin?: string; // the realm that added it; built-in types have none
}

// buildings is indexed by building id. A world's plugins add more: see addRules.
export const buildings: BuildingType[] = [
  { name: "", cost: 0, note: "" },
  { name: "Keep", cost: 0, note: "your home: +20 gold, +50% defence, recruits", defense: 50, recruits: true },
  { name: "Farm", cost: 60, note: "+6 gold a turn" },
  { name: "Tower", cost: 80, note: "+50% defence", defense: 50 },
  { name: "Barracks", cost: 100, note: "recruits units", recruits: true },
];

export interface UnitType {
  name: string;
  cls: number;
  attack: number;
  defense: number;
  cost: number;
  plugin?: string;
}

// unitTypes is indexed by unit type id; ids 0, 1 and 2 are the basic ones.
export const unitTypes: UnitType[] = classes.map((c, cls) => ({ name: c.name, cls, attack: c.attack, defense: c.defense, cost: c.cost }));

export const basicArmy: Units = [0, 1, 2];

// aBuilding names a building with its article: "a farm", "an outpost".
export function aBuilding(id: number): string {
  const name = buildings[id]?.name.toLowerCase() || "building";
  return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name}`;
}

export const recruits = (building: number): boolean => !!buildings[building]?.recruits;

// RulesJson is what the world realm's Rules() returns.
export interface RulesJson {
  units: { id: number; name: string; class: number; attack: number; defense: number; cost: number; plugin: string }[];
  buildings: { id: number; name: string; cost: number; defense: number; income: number; barracks: boolean; plugin: string }[];
}

// addRules adds the types that plugins gave a world.
export function addRules(r: RulesJson): void {
  for (const u of r.units) {
    if (u.plugin) unitTypes[u.id] = { name: u.name, cls: u.class, attack: u.attack, defense: u.defense, cost: u.cost, plugin: u.plugin };
  }
  for (const b of r.buildings) {
    if (!b.plugin) continue;
    const does = [b.defense ? `+${b.defense}% defence` : "", b.income ? `+${b.income} gold a turn` : "", b.barracks ? "recruits units" : ""];
    buildings[b.id] = { name: b.name, cost: b.cost, note: does.filter(Boolean).join(", "), defense: b.defense, recruits: b.barracks, plugin: b.plugin };
  }
}

export const total = (u: Units): number => u[0] + u[1] + u[2];

// Seat colours: muted, earthy and still told apart at a glance. gnoweb draws
// its SVG map with its own hues (PlayerColor in gno/p/view).
export const seatPalette = [
  "#b0503a", // brick red
  "#6f8f3d", // moss green
  "#4f7396", // steel blue
  "#a87a3c", // bronze
  "#67717d", // slate
  "#81507b", // plum
  "#3f8a84", // teal
  "#b59a45", // ochre
  "#8e5a3a", // rust
  "#4d7a58", // pine
  "#a0688c", // heather
  "#6c5c9c", // dusk
];
// The person's own seat is a bright cobalt that no other seat uses: steel
// blue leaves the palette while they play.
export const myColor = "#2f86f0";
let mySeat = 0;
export function setMySeat(p: number): boolean {
  const changed = p !== mySeat;
  mySeat = p;
  return changed;
}
export const playerColor = (p: number): string => {
  if (p === 0) return "#857c70";
  if (colorOverride[p]) return colorOverride[p];
  if (mySeat && p === mySeat) return myColor;
  const list = mySeat ? seatPalette.filter((_, k) => k !== 2) : seatPalette;
  return list[(p - 1) % list.length];
};

// A quick battle paints its seats in the factions' colours; setSeatColors(null)
// goes back to the colours gnoweb uses.
let colorOverride: Record<number, string> = {};
export function setSeatColors(colors: string[] | null): void {
  colorOverride = {};
  colors?.forEach((c, k) => (colorOverride[k + 1] = c));
}

export function unitsText(u: Units): string {
  const parts: string[] = [];
  for (let c = 0; c < 3; c++) {
    if (u[c] > 0) parts.push(`${u[c]} ${u[c] === 1 ? classes[c].one : classes[c].name.toLowerCase()}`);
  }
  return parts.length ? parts.join(", ") : "nobody";
}

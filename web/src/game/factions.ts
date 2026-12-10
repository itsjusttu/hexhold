// The four factions of a quick battle. A faction is a colour, a name and an
// emblem: it changes nothing in the rules. The player is always seat 1 of the
// arena; the other factions go to the house bots in order.

export interface Faction {
  id: string;
  name: string;
  motto: string;
  color: string;
  glyph: string; // SVG drawn in cream on the faction's shield
}

export const factions: Faction[] = [
  {
    id: "ironmug",
    name: "Ironmug Brigade",
    motto: "Steady as a full mug.",
    color: "#4a78b8",
    glyph: `<path d="M8 9h7v9a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2z"/><path d="M15 11h1.5a2 2 0 0 1 0 4H15" fill="none" stroke="#f6ead0" stroke-width="1.6"/><path d="M7.5 9c0-1.6 1.2-2.4 2.4-2 .5-1 2-1.4 3-.6 1.2-.3 2.4.6 2.1 2.6z"/>`,
  },
  {
    id: "copperkettle",
    name: "Copperkettle Clan",
    motto: "Always on the boil.",
    color: "#b0503a",
    glyph: `<path d="M6.5 19.5h11l-1-6a4.5 4.5 0 0 0-9 0z"/><path d="M16.5 14.5l2.5-2" fill="none" stroke="#f6ead0" stroke-width="1.6" stroke-linecap="round"/><path d="M9 9.5a3 3 0 0 1 6 0" fill="none" stroke="#f6ead0" stroke-width="1.5"/><circle cx="12" cy="8.3" r="1"/>`,
  },
  {
    id: "mossbeard",
    name: "Mossbeard Wardens",
    motto: "Slow roots, deep roots.",
    color: "#6f8f3d",
    glyph: `<path d="M5.5 13a6.5 5 0 0 1 13 0z"/><path d="M10.5 13h3v5.5a1.5 1.5 0 0 1-3 0z"/><circle cx="9.5" cy="10.5" r=".9" fill="#6f8f3d"/><circle cx="13.5" cy="9.5" r="1.1" fill="#6f8f3d"/>`,
  },
  {
    id: "starcap",
    name: "Starcap Seers",
    motto: "We saw this coming.",
    color: "#81507b",
    glyph: `<path d="M12 4l5 13H7z"/><path d="M5.5 17.5h13l-1 2h-11z"/><path d="M11.4 10.2l.6-1.4.6 1.4 1.4.1-1.1.9.4 1.4-1.3-.8-1.3.8.4-1.4-1.1-.9z" fill="#81507b"/>`,
  },
];

const key = "hexhold:faction";

export function chosenFaction(): Faction {
  const id = localStorage.getItem(key);
  return factions.find((f) => f.id === id) ?? factions[0];
}

export function chooseFaction(f: Faction): void {
  localStorage.setItem(key, f.id);
}

// seating gives each arena seat its faction: the player's first, then the
// rest in order.
export function seating(mine: Faction): Faction[] {
  return [mine, ...factions.filter((f) => f !== mine)];
}

// emblem draws a faction's shield.
export function emblem(f: Faction, size = 48): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "emblem";
  span.style.width = span.style.height = `${size}px`;
  span.innerHTML =
    `<svg viewBox="0 0 24 24" aria-hidden="true">` +
    `<path d="M12 1.5l9 3v7c0 5.5-3.8 9.6-9 11-5.2-1.4-9-5.5-9-11v-7z" fill="${f.color}" stroke="#2a1c10" stroke-width="1.2"/>` +
    `<path d="M12 3.2l7.4 2.5v5.8c0 4.6-3.1 8-7.4 9.3-4.3-1.3-7.4-4.7-7.4-9.3V5.7z" fill="none" stroke="#f6ead0" stroke-opacity=".45" stroke-width=".8"/>` +
    `<g fill="#f6ead0">${f.glyph}</g></svg>`;
  span.title = f.name;
  return span;
}

// guards are the neutral garrisons on unclaimed hexes: a grey shield with a
// little tower.
export const guards: Faction = {
  id: "guards",
  name: "Neutral guards",
  motto: "",
  color: "#80776a",
  glyph: `<path d="M8 19.5V10h1.6V8h1.4v2h2V8h1.4v2H16v9.5z"/>`,
};

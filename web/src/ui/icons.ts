// A small hand-drawn icon set (24×24). Icons use currentColor where they
// should follow the text, and fixed colours where the colour is the meaning
// (gold is gold).

const paths: Record<string, string> = {
  gold: `<circle cx="12" cy="12" r="9" fill="#f2c14e" stroke="#9a6a14" stroke-width="1.6"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#b9821f" stroke-width="1.4"/><path d="M10 9.5h3.2a1.6 1.6 0 0 1 0 3.2H10.8a1.6 1.6 0 0 0 0 3.2H14" fill="none" stroke="#7a520e" stroke-width="1.4" stroke-linecap="round"/>`,
  turn: `<path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M10 18.5h4l-2-2.2z" fill="#f2c14e"/>`,
  score: `<path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="#ffd37a" stroke="#9a6a14" stroke-width="1.3" stroke-linejoin="round"/>`,
  rank: `<path d="M7 4h10v4a5 5 0 0 1-10 0z" fill="#f2c14e" stroke="#9a6a14" stroke-width="1.4"/><path d="M7 5.5H4.2a3 3 0 0 0 3.3 4M17 5.5h2.8a3 3 0 0 1-3.3 4" fill="none" stroke="#9a6a14" stroke-width="1.4"/><path d="M12 13v4M8.5 20h7l-1-3h-5z" fill="#c8964a" stroke="#9a6a14" stroke-width="1.3" stroke-linejoin="round"/>`,
  log: `<path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 0 2 2H8a2 2 0 0 1-2-2z" fill="#f1e2c0" stroke="#7a5a35" stroke-width="1.4"/><path d="M6 4a2 2 0 0 0-2 2v1h2M9 9h7M9 12h7M9 15h5" fill="none" stroke="#7a5a35" stroke-width="1.4" stroke-linecap="round"/>`,
  pact: `<path d="M2.5 11.5l4-4.5 3.5 2 2-1.5 2 1.5 3.5-2 4 4.5-6.5 6-2-1.5-1.5 1.5-1.5-1.5-1.5 1.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 13l2 2M11.5 11.5l2 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  seal: `<circle cx="12" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8.5 15.5l-2 6 5.5-2.5 5.5 2.5-2-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 7l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5L11 9z" fill="currentColor"/>`,
  wallet: `<rect x="3" y="6" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M3 9.5h13a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2H3" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="15" cy="12.5" r="1.2" fill="currentColor"/>`,
  check: `<path d="M4.5 12.5l5 5 10-11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  menu: `<path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  back: `<path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  close: `<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,
  help: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1.9-1.1 1.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/>`,
  settings: `<path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  play: `<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`,
  endturn: `<path d="M5 12h11M12 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 5v14" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>`,
  undo: `<path d="M9 7L4.5 11.5 9 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 11.5h9a5 5 0 0 1 0 10h-2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  suggest: `<path d="M5 19L15 9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M17 3l.9 2.1L20 6l-2.1.9L17 9l-.9-2.1L14 6l2.1-.9zM8 3l.6 1.4L10 5l-1.4.6L8 7l-.6-1.4L6 5l1.4-.6zM19.5 12l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z" fill="#ffd37a"/>`,
  sound: `<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  mute: `<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  cube: `<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
  flat: `<path d="M7.5 4h9l4.5 8-4.5 8h-9L3 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`,
  share: `<circle cx="6" cy="12" r="2.6" fill="currentColor"/><circle cx="18" cy="6" r="2.6" fill="currentColor"/><circle cx="18" cy="18" r="2.6" fill="currentColor"/><path d="M8.3 10.8l7.4-3.6M8.3 13.2l7.4 3.6" stroke="currentColor" stroke-width="1.8"/>`,
  copy: `<rect x="8.5" y="8.5" width="11" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M15.5 5.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>`,
  save: `<path d="M12 3.5v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  chain: `<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  globe: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  swords: `<path d="M4 4l9 9M20 4l-9 9" stroke="#dfe6ee" stroke-width="2.4" stroke-linecap="round"/><path d="M6.5 14.5l3 3M17.5 14.5l-3 3M5 19l2.5-2.5M19 19l-2.5-2.5" stroke="#c8964a" stroke-width="2.4" stroke-linecap="round"/>`,
  // Units.
  spear: `<path d="M6 20L17 5" stroke="#8a5a2b" stroke-width="2.2" stroke-linecap="round"/><path d="M17 5l3.5-2-1.3 3.9-2.6.6z" fill="#dfe6ee" stroke="#5b6b7a" stroke-width="1.1" stroke-linejoin="round"/><path d="M4 14.5l5 3.5-3.5 3.5L3 17z" fill="currentColor" opacity=".9"/>`,
  rider: `<path d="M6 21v-5.5c0-3 1.5-5.5 4-7.5l1-4 2.2 2.6c2.6.6 4.8 2.4 5.8 5.2l-2.4 1.4-2.8-1.6-1.3 3.4L16 21z" fill="#8a5a2b" stroke="#4a2f14" stroke-width="1.2" stroke-linejoin="round"/><path d="M10.5 8.5c-1.5 1.5-2.4 3.4-2.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="14.6" cy="9" r="1" fill="#1b1306"/>`,
  archer: `<path d="M7 3c6 3 6 15 0 18" fill="none" stroke="#8a5a2b" stroke-width="2.2" stroke-linecap="round"/><path d="M7 3v18" stroke="#efe6d2" stroke-width="1"/><path d="M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M19 12l-3-2v4z" fill="#dfe6ee"/><path d="M5 12l-1.5-1.5M5 12l-1.5 1.5" stroke="#c0392b" stroke-width="1.4" stroke-linecap="round"/>`,
  // Buildings.
  keep: `<path d="M4 21V9h2.5V7H9v2h2V7h2v2h2V7h2.5v2H20v12z" fill="#b9ad98" stroke="#4d4335" stroke-width="1.3" stroke-linejoin="round"/><path d="M10 21v-4a2 2 0 0 1 4 0v4" fill="#4d4335"/><path d="M12 7V2.5l4 1.5-4 1.5" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>`,
  farm: `<path d="M12 21V8" stroke="#9a6a14" stroke-width="1.6" stroke-linecap="round"/><path d="M12 8c-2-1-2.5-3-2-5 2 .8 2.5 3 2 5zm0 0c2-1 2.5-3 2-5-2 .8-2.5 3-2 5zM12 12.5c-2.2-.6-3.4-2.4-3.4-4.4 2.2.5 3.4 2.3 3.4 4.4zm0 0c2.2-.6 3.4-2.4 3.4-4.4-2.2.5-3.4 2.3-3.4 4.4zM12 17c-2.2-.6-3.4-2.4-3.4-4.4 2.2.5 3.4 2.3 3.4 4.4zm0 0c2.2-.6 3.4-2.4 3.4-4.4-2.2.5-3.4 2.3-3.4 4.4z" fill="#f2c14e" stroke="#9a6a14" stroke-width=".9"/>`,
  tower: `<path d="M7 21l1.2-12h7.6L17 21z" fill="#b9ad98" stroke="#4d4335" stroke-width="1.3" stroke-linejoin="round"/><path d="M6.5 9V4.5h2.2V6h2V4.5h2.6V6h2V4.5h2.2V9z" fill="#cfc4b0" stroke="#4d4335" stroke-width="1.3" stroke-linejoin="round"/><rect x="11" y="12" width="2" height="3.5" rx="1" fill="#4d4335"/>`,
  barracks: `<path d="M3 20L12 5l9 15z" fill="#c8964a" stroke="#6b4a1e" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 20v-6l-3 6M12 14l3 6" fill="#6b4a1e" stroke="#6b4a1e" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 5V2l3 1-3 1" fill="currentColor" stroke="currentColor" stroke-width="1"/>`,
  // Terrain.
  plain: `<path d="M3 19h18" stroke="#6f9a3a" stroke-width="2" stroke-linecap="round"/><path d="M7 19c0-3-1-5-3-6M7 19c0-3 1-6 3-7M15 19c0-3-1-5-3-6M15 19c0-3 1-6 3-7" fill="none" stroke="#8fc24f" stroke-width="1.8" stroke-linecap="round"/>`,
  forest: `<path d="M12 2.5l6 8h-3l4 6H5l4-6H6z" fill="#3f8a3a" stroke="#1f4d1d" stroke-width="1.3" stroke-linejoin="round"/><path d="M12 16.5v5" stroke="#6b4a1e" stroke-width="2.4" stroke-linecap="round"/>`,
  hill: `<path d="M2 19c3-7 6-9 9-9s5 3 6 5c1-1 2.5-1.5 5 4z" fill="#a8b85a" stroke="#5f6b2b" stroke-width="1.3" stroke-linejoin="round"/>`,
  mountain: `<path d="M2 20L9.5 6l4 7 2-3.5L22 20z" fill="#9a9184" stroke="#4d4335" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.5 6l2.2 4.1-1.6-.8-1.6 1.4-1.1-1z" fill="#f5f2ea"/>`,
  goldmine: `<path d="M5 9l3-4h8l3 4-7 11z" fill="#f2c14e" stroke="#9a6a14" stroke-width="1.4" stroke-linejoin="round"/><path d="M5 9h14M9 9l3 11 3-11M8 5l1 4M16 5l-1 4" fill="none" stroke="#9a6a14" stroke-width="1.1"/>`,
  crown: `<path d="M3.5 8l4.2 4 4.3-7 4.3 7 4.2-4-1.8 11H5.3z" fill="#ffd37a" stroke="#9a6a14" stroke-width="1.4" stroke-linejoin="round"/><circle cx="12" cy="14.5" r="1.6" fill="#c0392b"/>`,
  music: `<path d="M9 17.5V6l10-2.5V15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><ellipse cx="6.8" cy="17.6" rx="2.6" ry="2.1" fill="currentColor"/><ellipse cx="16.8" cy="15.1" rx="2.6" ry="2.1" fill="currentColor"/><path d="M9 9.2l10-2.5" stroke="currentColor" stroke-width="1.8"/>`,
  nomusic: `<path d="M9 17.5V6l10-2.5V15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" opacity=".55"/><ellipse cx="6.8" cy="17.6" rx="2.6" ry="2.1" fill="currentColor" opacity=".55"/><ellipse cx="16.8" cy="15.1" rx="2.6" ry="2.1" fill="currentColor" opacity=".55"/><path d="M3.5 3.5l17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  shield: `<path d="M12 3l7.5 2.8v5.4c0 4.6-3.2 8.2-7.5 9.8-4.3-1.6-7.5-5.2-7.5-9.8V5.8z" fill="#9fb0bd" stroke="#4e5a63" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 5.5v13" stroke="#4e5a63" stroke-width="1.2"/>`,
  spring: `<path d="M12 21v-9" stroke="#5f8a34" stroke-width="1.8" stroke-linecap="round"/><path d="M12 14C7.5 14 5 11.5 5 7.5c4.5 0 7 2.5 7 6.5z" fill="#8fc24e" stroke="#4f7a2a" stroke-width="1.2"/><path d="M12 11.5c0-4.2 2.6-7 7-7 0 4.2-2.6 7-7 7z" fill="#b0d867" stroke="#4f7a2a" stroke-width="1.2"/>`,
  summer: `<circle cx="12" cy="12" r="4.4" fill="#f6c84c" stroke="#b07a16" stroke-width="1.3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" stroke="#e0a32a" stroke-width="1.8" stroke-linecap="round"/>`,
  autumn: `<path d="M12 3l1.6 3.6 3.4-1.4-.6 3.8 3.6.8-2.6 2.8 2 3-3.8.2-.4 3.6L12 17l-3.2 2.4-.4-3.6-3.8-.2 2-3-2.6-2.8 3.6-.8-.6-3.8 3.4 1.4z" fill="#d9772b" stroke="#8a3f12" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 9v12.5" stroke="#8a3f12" stroke-width="1.4" stroke-linecap="round"/>`,
  winter: `<path d="M12 2.5v19M3.8 7.25l16.4 9.5M3.8 16.75l16.4-9.5M9.5 3.8L12 6l2.5-2.2M9.5 20.2L12 18l2.5 2.2M4.2 10.6l3.2-.4-1-3M19.8 13.4l-3.2.4 1 3M4.2 13.4l3.2.4-1 3M19.8 10.6l-3.2-.4 1-3" fill="none" stroke="#bcd9ee" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
};

export type IconName = keyof typeof paths;

// icon returns an inline SVG icon; title becomes its tooltip and label.
export function icon(name: IconName, title = ""): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `icon icon-${name}`;
  span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
  if (title) {
    span.title = title;
    span.setAttribute("role", "img");
    span.setAttribute("aria-label", title);
  }
  return span;
}

export const unitIcons: IconName[] = ["spear", "rider", "archer"];
export const terrainIcons: IconName[] = ["plain", "forest", "hill", "mountain", "goldmine", "crown"];
// buildingIcon is the icon for a building id; plugin buildings use the tower.
export const buildingIcon = (id: number): IconName => (["plain", "keep", "farm", "tower", "barracks"] as IconName[])[id] ?? "tower";

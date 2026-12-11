// Seasons of the year, as a picture only: the rules do not change with them.
// A world season of 96 turns runs spring, summer, autumn, winter, a quarter
// each; a quick battle keeps one season, summer or autumn, picked from its
// map seed (the clearest seasons for a first game).

export type Season = "spring" | "summer" | "autumn" | "winter";

export const seasons: Season[] = ["spring", "summer", "autumn", "winter"];

export const seasonNames: Record<Season, string> = {
  spring: "Spring",
  summer: "Summer",
  autumn: "Autumn",
  winter: "Winter",
};

// seasonOf is the season of a turn (1-based) in a season of turns turns.
export function seasonOf(turn: number, turns: number): Season {
  if (turns <= 0) return "summer";
  const t = Math.min(Math.max(turn, 1), turns) - 1;
  return seasons[Math.min(3, Math.floor((t * 4) / turns))];
}

// seasonForSeed picks summer or autumn for a quick battle from its map seed.
export function seasonForSeed(seed: number | bigint | string): Season {
  const s = String(seed);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % 2 ? "autumn" : "summer";
}

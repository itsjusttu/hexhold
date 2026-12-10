// Typed reads of the Hexhold realms, all free queries.

import { config } from "../config.ts";
import type { GameEvent } from "../game/events.ts";
import type { RulesJson } from "../game/rules.ts";
import { Rpc, quote } from "./rpc.ts";

export const rpc = new Rpc(config.rpc);

export interface WorldPlayer {
  player: number;
  name: string;
  bot: boolean;
  address: string;
  seen: number;
  hexes: number;
  gold: number;
  income: number;
  upkeep: number;
  score: number;
  shield: number;
  broke?: number; // treaties this player has broken this season
}

export interface WorldStatus {
  season: number;
  scope: string;
  start: number; // unix seconds
  epochSeconds: number;
  turns: number;
  open: number; // the epoch open for orders
  resolved: number;
  resolving: boolean;
  starting?: boolean; // no season yet: the first Crank starts one
  shield: number;
  players: WorldPlayer[];
  treaties?: [a: number, b: number, from: number, until: number][];
  offers?: [from: number, to: number][];
  breaches?: [player: number, victim: number, turn: number][];
}

export interface WorldReplay {
  turn: number;
  hash: string;
  matches: boolean; // the recomputed world matches the stored hash
  seed: string;
  orders: Record<string, string>;
  forfeits: number[];
  before: string;
  events: GameEvent[];
}

export interface PastSeason {
  season: number;
  turns: number;
  players: number; // people, not house bots
  winner: string; // address, empty when a house bot won
  leader: string;
  score: number;
  hash: string;
}

// A badge is [season, rank, score].
export type Badge = [season: number, rank: number, score: number];

export const world = {
  status: () => rpc.json<WorldStatus>(config.world, "Status()"),
  history: () => rpc.json<PastSeason[]>(config.world, "History()"),
  rules: () => rpc.json<RulesJson>(config.world, "Rules()"),
  badges: (addr: string) => rpc.json<Badge[]>(config.world, `Badges(${quote(addr)})`),
  state: () => rpc.eval(config.world, "State()"),
  replay: (turn: number) => rpc.json<WorldReplay>(config.world, `Replay(${turn})`),
};

// badges721 mints season badges as soulbound GRC721 tokens, "S<season>-R<rank>".
export const badgeNFTs = {
  claimed: (addr: string) => rpc.json<string[]>(config.badges, `Claimed(${quote(addr)})`),
};
export const badgeTokenId = (season: number, rank: number): string => `S${season}-R${rank}`;

export interface ArenaPlayer {
  player: number;
  hexes: number;
  gold: number;
  score: number;
}

export interface ArenaTurn {
  seed: string;
  turn: number;
  turns: number;
  over: boolean;
  rank: number;
  players: ArenaPlayer[];
  after: string;
  before?: string;
  events: GameEvent[];
  suggest?: string;
}

export const arena = {
  simulate: (seed: string, moves: string) => rpc.json<ArenaTurn>(config.arena, `Simulate(${quote(seed)}, ${quote(moves)})`),
};

// nextEpoch is when the open epoch ends, in unix seconds.
export const nextEpoch = (s: WorldStatus): number => s.start + s.open * s.epochSeconds;

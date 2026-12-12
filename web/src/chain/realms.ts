// Typed reads of the Hexhold realms, all free queries.

import { config } from "../config.ts";
import type { GameEvent } from "../game/events.ts";
import type { RulesJson } from "../game/rules.ts";
import { readLedger } from "../game/sealed.ts";
import { decodeHex } from "../game/world.ts";
import { lag } from "./fresh.ts";
import { pause, quote, Rpc, setHealth } from "./rpc.ts";
import { simulate } from "./simulate.ts";

export const rpc = new Rpc(config.rpcs);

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

// The newest world status seen, so a lagging node cannot take the map back.
let seen: WorldStatus | null = null;

async function freshStatus(): Promise<WorldStatus> {
  let s = await rpc.json<WorldStatus>(config.world, "Status()");
  for (let k = 0; ; k++) {
    const why = lag(s, seen, Date.now() / 1000);
    if (!why) return (seen = s);
    console.warn(`stale node: ${why}`);
    if (k === 2) break;
    setHealth("slow");
    await pause(1500 * 2 ** k);
    s = await rpc.json<WorldStatus>(config.world, "Status()");
  }
  // Still behind: keep what was seen; with nothing seen, take what there is.
  return seen ?? (seen = s);
}

// freshState reads the map, asking again while it is older than the status.
async function freshState(epoch: number): Promise<string> {
  let hex = await rpc.eval(config.world, "State()");
  for (let k = 0; k < 2 && decodeHex(hex).epoch < epoch; k++) {
    setHealth("slow");
    await pause(1500 * 2 ** k);
    hex = await rpc.eval(config.world, "State()");
  }
  return hex;
}

export const world = {
  status: freshStatus,
  history: () => rpc.json<PastSeason[]>(config.world, "History()"),
  rules: () => rpc.json<RulesJson>(config.world, "Rules()"),
  badges: (addr: string) => rpc.json<Badge[]>(config.world, `Badges(${quote(addr)})`),
  // state returns the map, no older than the given resolved turn.
  state: (resolved = 0) => freshState(resolved),
  // ledger is what players have sealed for the turns not resolved yet. The
  // realm has no function for it, but a query can read its variables.
  ledger: async () => readLedger(await rpc.query("vm/qeval", `${config.world}.current.book`)),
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
  // recordCost measures Record for a finished battle. It costs the same for
  // everyone, so it is simulated as the realm's deployer: a newcomer's
  // account cannot be simulated before its first transaction.
  recordCost: (seed: string, moves: string) => simulate(rpc, config.owner, config.arena, "Record", [seed, moves]),
};

// nextEpoch is when the open epoch ends, in unix seconds.
export const nextEpoch = (s: WorldStatus): number => s.start + s.open * s.epochSeconds;

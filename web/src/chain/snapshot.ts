// Snapshots: real answers from the chain, kept so that a slow or unreachable
// testnet never leaves a page empty. Two kinds, always shown with a tag that
// says they are a fallback:
//
//   saved     the last good read on this browser, in localStorage;
//   built-in  a capture committed with the app (`npm run snapshot`), used when
//             nothing was saved yet, and for the recorded quick battle.
//
// A page asks for a snapshot only when the chain has been slow or down.

import type { GameEvent } from "../game/events.ts";
import type { WorldReplay, WorldStatus } from "./realms.ts";

// How long a read may take before a page puts a snapshot up and keeps waiting.
export const slowAfterMs = 8000;

export interface WorldSnap {
  at: number; // unix seconds when it was read
  status: WorldStatus;
  state?: string; // the map, packed hex (the season world page)
  replays?: WorldReplay[]; // the newest turns (the title page)
}

// A quick battle recorded from the arena realm: the map at the start, then
// each turn's events and the world after it. A turn's "before" is the world
// after the turn before.
export interface BattleSnap {
  at: number;
  seed: string;
  moves: string; // the person's orders, as in a battle link
  start: string;
  turns: { events: GameEvent[]; after: string }[];
  rank: number;
  score: number;
  // Set once the battle was recorded on chain: its number and transaction.
  record?: { id: number; tx: string };
}

export interface BuiltIn {
  chain: string;
  world: WorldSnap & { state: string; replays: WorldReplay[] };
  battle: BattleSnap;
}

export type Kind = "world" | "title";
const key = (kind: Kind) => `hexhold:snap:${kind}`;

// remember keeps a good read for the next time the chain is slow.
export function remember(kind: Kind, snap: WorldSnap): void {
  try {
    localStorage.setItem(key(kind), JSON.stringify(snap));
  } catch {
    // storage full or blocked: go without
  }
}

function saved(kind: Kind): WorldSnap | null {
  try {
    const s = JSON.parse(localStorage.getItem(key(kind)) ?? "null") as WorldSnap | null;
    return s && typeof s.at === "number" && s.status && Array.isArray(s.status.players) ? s : null;
  } catch {
    return null;
  }
}

let builtIn: Promise<BuiltIn> | undefined;

// builtin loads the capture that ships with the app: a separate chunk, read
// only when a snapshot is needed.
export function builtin(): Promise<BuiltIn> {
  builtIn ??= import("../data/snapshot.json").then((m) => m.default as unknown as BuiltIn);
  return builtIn;
}

export interface Shown {
  snap: WorldSnap;
  source: "saved" | "built-in";
}

// snapshot picks what to show for a page: the saved read, unless it lacks
// what the page needs or the built-in capture is newer.
export async function snapshot(kind: Kind): Promise<Shown> {
  const have = saved(kind);
  const ok = have && (kind === "world" ? !!have.state : !!have.replays?.length);
  const built = (await builtin()).world;
  if (ok && have.at >= built.at) return { snap: have, source: "saved" };
  return { snap: built, source: "built-in" };
}

// when says a time of day for a snapshot's tag: "14:32", or "Dec 11, 14:32"
// from another day.
export function when(at: number): string {
  const d = new Date(at * 1000);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

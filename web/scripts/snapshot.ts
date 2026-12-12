// Captures the snapshot that ships with the app, from the live chain:
//
//   npm run snapshot
//   npm run snapshot -- https://rpc.onyx.testnets.gno.land:443
//
// It writes src/data/snapshot.json: the season world's status and map, its
// newest replays (for the title page), and one whole quick battle played with
// the bot's suggestions (for the quick battle page). The pages show it, with a
// tag, only when the chain is slow or down. Capture again before a release so
// it is not old.
//
// HEXHOLD_BATTLE picks the battle's seed. If the file already says the battle
// was recorded on chain, that stays while the seed and moves are unchanged.

import { readFileSync, writeFileSync } from "node:fs";
import type { BattleSnap, BuiltIn } from "../src/chain/snapshot.ts";
import type { ArenaTurn, WorldReplay, WorldStatus } from "../src/chain/realms.ts";
import { Rpc, quote } from "../src/chain/rpc.ts";

const owner = "g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj";
const arena = process.env.HEXHOLD_ARENA ?? `gno.land/r/${owner}/hexhold/arena/v3`;
const world = process.env.HEXHOLD_WORLD ?? `gno.land/r/${owner}/hexhold/world/v5`;
const seed = process.env.HEXHOLD_BATTLE ?? "tavern";
const urls = (process.argv[2] ?? "https://rpc.onyx.testnets.gno.land:443,https://rpc.latest.testnets.gno.land:443").split(",");
const rpc = new Rpc(urls, 150_000); // late turns of a battle take a while on a busy node
const file = "src/data/snapshot.json";

const now = Math.floor(Date.now() / 1000);

// The world: status, map and the newest three resolved turns.
const status = await rpc.json<WorldStatus>(world, "Status()");
if (status.starting || status.resolved < 1) throw new Error("the season world has no resolved turn yet");
const state = await rpc.eval(world, "State()");
const replays: WorldReplay[] = [];
for (let t = Math.max(1, status.resolved - 2); t <= status.resolved; t++) replays.push(await rpc.json<WorldReplay>(world, `Replay(${t})`));

// The battle: the person's orders are the bot's suggestion every turn.
const moves: string[] = [];
const turns: BattleSnap["turns"] = [];
let first: ArenaTurn | undefined;
let last: ArenaTurn;
for (;;) {
  last = await rpc.json<ArenaTurn>(arena, `Simulate(${quote(seed)}, ${quote(moves.map((m) => m || "-").join("_"))})`);
  if (!first) first = last;
  else turns.push({ events: last.events, after: last.after });
  if (last.over) break;
  moves.push(last.suggest ?? "");
}
const joined = moves.map((m) => m || "-").join("_");

let record: BattleSnap["record"];
try {
  const old = (JSON.parse(readFileSync(file, "utf8")) as BuiltIn).battle;
  if (old.seed === seed && old.moves === joined) record = old.record;
} catch {
  // first capture
}

const out: BuiltIn = {
  chain: "onyx-1",
  world: { at: now, status, state, replays },
  battle: {
    at: now,
    seed,
    moves: joined,
    start: first!.after,
    turns,
    rank: last.rank,
    score: last.players.find((p) => p.player === 1)?.score ?? 0,
    ...(record ? { record } : {}),
  },
};
writeFileSync(file, JSON.stringify(out));
console.log(
  `world: season ${status.season}, turn ${status.resolved}, ${replays.length} replays; battle "${seed}": ${turns.length} turns, rank ${last.rank}${record ? `, recorded as #${record.id}` : ", not recorded on chain"}`,
);

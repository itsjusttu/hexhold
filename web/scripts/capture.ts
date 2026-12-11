// Captures real answers from a chain as test fixtures: a whole arena battle
// played with the bot's suggestions, and the replays of a world's turns.
//
//   npm run capture -- http://127.0.0.1:36657
//
// The realm paths default to the deployer's; set HEXHOLD_ARENA and
// HEXHOLD_WORLD to use others.

import { writeFileSync } from "node:fs";
import { Rpc, quote } from "../src/chain/rpc.ts";

const owner = "g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj";
const arena = process.env.HEXHOLD_ARENA ?? `gno.land/r/${owner}/hexhold/arena/v3`;
const world = process.env.HEXHOLD_WORLD ?? `gno.land/r/${owner}/hexhold/world/v5`;
const rpc = new Rpc((process.argv[2] ?? "http://127.0.0.1:36657").split(","));

interface Sim {
  over: boolean;
  suggest?: string;
}

const battle: unknown[] = [];
const moves: string[] = [];
for (;;) {
  const path = moves.map((m) => m || "-").join("_");
  const sim = await rpc.json<Sim>(arena, `Simulate("demo", ${quote(path)})`);
  battle.push(sim);
  if (sim.over) break;
  moves.push(sim.suggest ?? "");
}
writeFileSync("test/fixtures/arena-demo.json", JSON.stringify(battle));
console.log(`arena: ${battle.length - 1} turns`);

const status = await rpc.json<{ resolved: number; scope: string }>(world, "Status()");
const replays: unknown[] = [];
for (let t = Math.max(1, status.resolved - 3); t <= status.resolved; t++) {
  replays.push(await rpc.json(world, `Replay(${t})`));
}
writeFileSync(
  "test/fixtures/world-replays.json",
  JSON.stringify({
    state: await rpc.eval(world, "State()"),
    replays,
    // A commitment computed by the realm, to check the browser's hash.
    commitment: {
      scope: status.scope,
      turn: 3,
      player: 2,
      orders: "R:5:0:3;M:5:6:2:0:0",
      salt: "a1b2c3",
      hash: await rpc.eval(world, 'Commitment(3, 2, "R:5:0:3;M:5:6:2:0:0", "a1b2c3")'),
    },
  }),
);
console.log(`world: ${replays.length} replays`);

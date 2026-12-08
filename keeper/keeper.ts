// Hexhold keeper: keeps the season world moving.
//
// Every interval it reads the world's Status over RPC (a free query) and, when
// a turn is due, is being resolved, or the season is over, calls Crank until
// the world says there is nothing to do. House bots play inside the crank, so
// this is all the world needs.
//
// It signs with gnokey and a key in the local gnokey keybase. The key never
// passes through this program; only its name does.
//
//   npm start       run until stopped
//   npm run once    one round, for cron jobs
//
// Settings come from the environment; see .env.example.

import { spawn } from "node:child_process";

const env = process.env;
const config = {
  rpc: env.HEXHOLD_RPC ?? "https://rpc.onyx.testnets.gno.land:443",
  chainId: env.HEXHOLD_CHAIN_ID ?? "onyx-1",
  world: env.HEXHOLD_WORLD ?? "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v2",
  key: env.KEEPER_KEY ?? "",
  password: env.KEEPER_PASSWORD, // only if the key has one; sent to gnokey on stdin
  gnokey: env.GNOKEY ?? "gnokey",
  gnoHome: env.GNOKEY_HOME, // gnokey's own default if unset
  interval: Number(env.KEEPER_INTERVAL ?? 30) * 1000,
  gas: Number(env.KEEPER_GAS ?? 1_000_000_000), // the most one Crank call may ask for
};

const step = 128; // the most work one Crank call may do
const maxCalls = 40; // per round, so a stuck world cannot drain the key

interface Status {
  season: number;
  turns: number;
  open: number;
  resolved: number;
  resolving: boolean;
}

function log(...parts: unknown[]): void {
  console.log(new Date().toISOString(), ...parts);
}

// query evaluates an expression in a realm with vm/qeval and returns the
// result as gno prints it, such as ("text" string).
async function query(expr: string): Promise<string> {
  const res = await fetch(config.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "abci_query",
      params: { path: "vm/qeval", data: Buffer.from(`${config.world}.${expr}`).toString("base64") },
    }),
  });
  if (!res.ok) throw new Error(`rpc: HTTP ${res.status}`);
  const body = await res.json();
  const out = body.result?.response?.ResponseBase;
  if (!out) throw new Error(`rpc: ${JSON.stringify(body.error ?? body)}`);
  if (out.Error) throw new Error(`query ${expr}: ${out.Log || JSON.stringify(out.Error)}`);
  return Buffer.from(out.Data ?? "", "base64").toString();
}

// stringResult unwraps ("..." string), whose quoting is close enough to JSON
// for the plain text the world returns.
function stringResult(printed: string): string {
  const m = /^\("(.*)" string\)\s*$/s.exec(printed);
  if (!m) throw new Error(`not a string result: ${printed.slice(0, 80)}`);
  return JSON.parse(`"${m[1]}"`);
}

async function status(): Promise<Status> {
  return JSON.parse(stringResult(await query("Status()")));
}

// due reports whether a Crank call would do anything: a turn whose reveal
// epoch is over, a turn half resolved, or a season to roll over.
function due(s: Status): boolean {
  return s.resolving || s.resolved >= s.turns || s.open >= s.resolved + 3;
}

interface Sent {
  answer: string; // what Crank returned
  gas: number; // used
  storage: string; // the storage deposit line, paid or refunded
}

// crank simulates one Crank call, then sends it if it has work to do. A
// transaction pays for the gas it asks for, so it asks for the simulated
// amount and a margin, never more than KEEPER_GAS.
async function crank(): Promise<Sent> {
  const sim = await gnokey(config.gas, true);
  if (sim.answer === "nothing to do") return sim;
  const wanted = Math.ceil(sim.gas * 1.1) + 1_000_000;
  if (wanted > config.gas) throw new Error(`crank needs ${wanted} gas, over KEEPER_GAS ${config.gas}`);
  return gnokey(wanted, false);
}

// gnokey runs one Crank call through gnokey, signed with the keeper's key.
function gnokey(gas: number, simulate: boolean): Promise<Sent> {
  const fee = Math.ceil(gas / 1000) + 1; // 1 ugnot per 1000 gas, the testnet price
  const args = [
    "maketx", "call",
    "-pkgpath", config.world, "-func", "Crank", "-args", String(step),
    "-gas-wanted", String(gas), "-gas-fee", `${fee}ugnot`,
    "-broadcast", "-chainid", config.chainId, "-remote", config.rpc,
  ];
  if (simulate) args.push("-simulate", "only");
  if (config.gnoHome) args.unshift("-home", config.gnoHome);
  if (config.password !== undefined) args.push("-insecure-password-stdin");
  args.push(config.key);

  return new Promise((resolve, reject) => {
    const child = spawn(config.gnokey, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => {
      const answer = /\("(.*)" string\)/.exec(out)?.[1];
      const used = /GAS USED:\s*(\d+)/.exec(out)?.[1];
      if (code !== 0 || answer === undefined || used === undefined) {
        reject(new Error(`gnokey exited ${code}: ${out.trim().split("\n").slice(-3).join(" | ")}`));
        return;
      }
      const storage = /STORAGE (?:FEE|REFUND):\s*\S+/.exec(out)?.[0] ?? "no storage change";
      resolve({ answer, gas: Number(used), storage });
    });
    child.stdin.end(config.password !== undefined ? `${config.password}\n` : "");
  });
}

// round cranks until the world has nothing left to do.
async function round(): Promise<void> {
  const s = await status();
  if (!due(s)) {
    log(`season ${s.season}: epoch ${s.open}, turn ${s.resolved} resolved, nothing due`);
    return;
  }
  for (let calls = 0; calls < maxCalls; calls++) {
    const { answer, gas, storage } = await crank();
    if (answer === "nothing to do") return;
    log(`crank: ${answer} (gas ${gas}, ${storage})`);
  }
  log(`stopped after ${maxCalls} calls; the next round goes on`);
}

async function main(): Promise<void> {
  if (!config.key) {
    console.error("Set KEEPER_KEY to the name of a key in your gnokey keybase.");
    process.exit(2);
  }
  log(`keeper for ${config.world} on ${config.chainId}, key ${config.key}`);
  if (process.argv.includes("--once")) {
    await round();
    return;
  }
  let stopping = false;
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  while (!stopping) {
    try {
      await round();
    } catch (err) {
      log(`error: ${(err as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, config.interval));
  }
  log("stopped");
}

main().catch((err) => {
  log(`error: ${(err as Error).message}`);
  process.exit(1);
});

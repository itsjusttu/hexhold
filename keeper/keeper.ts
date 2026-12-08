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
//   npm start          run until stopped
//   npm run once       one round, for schedulers
//   npm run balances   only check the watched balances; exit 3 if one is low
//
// Settings come from the environment; see .env.example.

import { spawn } from "node:child_process";

const env = process.env;
const config = {
  rpc: env.HEXHOLD_RPC ?? "https://rpc.onyx.testnets.gno.land:443",
  chainId: env.HEXHOLD_CHAIN_ID ?? "onyx-1",
  world: env.HEXHOLD_WORLD ?? "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v3",
  key: env.KEEPER_KEY ?? "",
  password: env.KEEPER_PASSWORD, // only if the key has one; sent to gnokey on stdin
  gnokey: env.GNOKEY ?? "gnokey",
  gnoHome: env.GNOKEY_HOME, // gnokey's own default if unset
  interval: Number(env.KEEPER_INTERVAL ?? 30) * 1000,
  gas: Number(env.KEEPER_GAS ?? 1_000_000_000), // the most one Crank call may ask for
  // Epochs a turn may stay due before this keeper acts: 0 for the main
  // keeper, more for a backup that should only step in when the main one is down.
  grace: Number(env.KEEPER_GRACE_EPOCHS ?? 0),
  watch: parseWatch(env.KEEPER_WATCH ?? ""),
};

const step = 128; // the most work one Crank call may do
const maxCalls = 40; // per round, so a stuck world cannot drain the key
const warnEvery = 3600_000; // repeat a low-balance warning at most hourly

interface Status {
  season: number;
  turns: number;
  open: number;
  resolved: number;
  resolving: boolean;
  starting?: boolean; // no season yet: the first Crank starts one
}

// parseWatch reads "g1abc=100,g1def=20": addresses and the GNOT below which
// their balance is reported as low.
function parseWatch(spec: string): { address: string; min: number }[] {
  return spec
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "")
    .map((s) => {
      const [address, min] = s.split("=");
      if (!address.startsWith("g1") || !(Number(min) > 0)) throw new Error(`KEEPER_WATCH: bad entry ${s}`);
      return { address, min: Number(min) };
    });
}

function log(...parts: unknown[]): void {
  console.log(new Date().toISOString(), ...parts);
}

// abci runs a free query and returns its data as text.
async function abci(path: string, data: string): Promise<string> {
  const res = await fetch(config.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "abci_query",
      params: { path, data: Buffer.from(data).toString("base64") },
    }),
  });
  if (!res.ok) throw new Error(`rpc: HTTP ${res.status}`);
  const body = await res.json();
  const out = body.result?.response?.ResponseBase;
  if (!out) throw new Error(`rpc: ${JSON.stringify(body.error ?? body)}`);
  if (out.Error) throw new Error(`${path}: ${out.Log || JSON.stringify(out.Error)}`);
  return Buffer.from(out.Data ?? "", "base64").toString();
}

// status reads the world's Status(), which vm/qeval prints as ("..." string);
// that quoting is close enough to JSON for the plain text inside.
async function status(): Promise<Status> {
  const printed = await abci("vm/qeval", `${config.world}.Status()`);
  const m = /^\("(.*)" string\)\s*$/s.exec(printed);
  if (!m) throw new Error(`Status: unexpected answer ${printed.slice(0, 80)}`);
  return JSON.parse(JSON.parse(`"${m[1]}"`));
}

// balance returns an account's GNOT.
async function balance(address: string): Promise<number> {
  const coins = JSON.parse((await abci(`bank/balances/${address}`, "")) || '""') as string;
  const ugnot = /(\d+)ugnot/.exec(coins)?.[1] ?? "0";
  return Number(ugnot) / 1e6;
}

const warned = new Map<string, number>();

// checkBalances logs every watched balance that is low, or every one if
// asked, and reports whether any was low.
async function checkBalances(all = false): Promise<boolean> {
  let low = false;
  for (const { address, min } of config.watch) {
    const gnot = await balance(address);
    if (all) log(`${address}: ${gnot.toFixed(2)} GNOT (warn below ${min})`);
    if (gnot >= min) continue;
    low = true;
    if (Date.now() - (warned.get(address) ?? 0) >= warnEvery) {
      log(`WARNING: ${address} has ${gnot.toFixed(2)} GNOT, below ${min}. Top it up from the faucet.`);
      warned.set(address, Date.now());
    }
  }
  return low;
}

// due reports whether a Crank call would do anything: the first season to
// start, a turn whose reveal epoch is over, a turn half resolved, or a season
// to roll over. A backup keeper waits grace epochs longer.
function due(s: Status): boolean {
  if (s.starting || s.resolving) return true;
  if (s.resolved >= s.turns) return s.open >= s.turns + 2 + config.grace;
  return s.open >= s.resolved + 3 + config.grace;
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
  if (process.argv.includes("--balances")) {
    process.exit((await checkBalances(true)) ? 3 : 0);
  }
  if (!config.key) {
    console.error("Set KEEPER_KEY to the name of a key in your gnokey keybase.");
    process.exit(2);
  }
  log(`keeper for ${config.world} on ${config.chainId}, key ${config.key}, grace ${config.grace} epochs`);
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
      await checkBalances();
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

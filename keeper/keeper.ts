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
// Onyx's public RPC is several nodes behind one address, and some lag: a read
// may come back from an older block. The keeper remembers the newest world it
// has seen, asks again when an answer goes backwards or falls behind the
// clock, and tries the next RPC in HEXHOLD_RPC when one is down.
//
//   npm start          run until stopped
//   npm run once       one round, for schedulers
//   npm run balances   only check the watched balances; exit 3 if one is low
//
// Settings come from the environment; see .env.example.

import { spawn } from "node:child_process";

const env = process.env;
const config = {
  // One or more RPC URLs, comma-separated, tried in order.
  rpcs: (env.HEXHOLD_RPC ?? "https://rpc.onyx.testnets.gno.land:443").split(",").map((u) => u.trim()).filter(Boolean),
  timeout: Number(env.KEEPER_RPC_TIMEOUT ?? 20) * 1000, // per read
  chainId: env.HEXHOLD_CHAIN_ID ?? "onyx-1",
  world: env.HEXHOLD_WORLD ?? "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v5",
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
  // The keeper's own key is always watched, at this many GNOT.
  minGnot: Number(env.KEEPER_MIN_GNOT ?? 20),
};

const step = 128; // the most work one Crank call may do
const maxCalls = 40; // per round, so a stuck world cannot drain the key
const warnEvery = 3600_000; // repeat a low-balance warning at most hourly
const tries = 5; // per read or gnokey call, with waits of 2, 4, 8, 16 s between
const maxWait = 5 * 60_000; // the longest pause between rounds while the RPC fails

interface Status {
  season: number;
  turns: number;
  open: number;
  resolved: number;
  resolving: boolean;
  starting?: boolean; // no season yet: the first Crank starts one
  start?: number; // unix seconds
  epochSeconds?: number;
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// RpcDown marks a failure of the node, not of the query: worth another try.
class RpcDown extends Error {}

let current = 0; // the RPC in use: the last one that answered

// retry runs fn against the RPCs, moving to the next one after each failure
// and waiting longer each time. Only RpcDown failures are retried.
async function retry<T>(what: string, fn: (url: string) => Promise<T>): Promise<T> {
  let last = "";
  for (let k = 0; k < tries; k++) {
    if (k > 0) await sleep(2000 * 2 ** (k - 1));
    const i = (current + k) % config.rpcs.length;
    try {
      const out = await fn(config.rpcs[i]);
      current = i;
      return out;
    } catch (err) {
      if (!(err instanceof RpcDown)) throw err;
      last = `${config.rpcs[i]}: ${err.message}`;
      if (k < tries - 1) log(`${what}: ${last}; trying again`);
    }
  }
  throw new RpcDown(`${what} failed ${tries} times, last ${last}`);
}

async function post(url: string, method: string, params: object): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(config.timeout),
    });
  } catch (err) {
    throw new RpcDown((err as Error).name === "TimeoutError" ? "timed out" : `fetch failed (${(err as Error).message})`);
  }
  if (res.status >= 500 || res.status === 429) throw new RpcDown(`HTTP ${res.status}`);
  if (!res.ok) throw new Error(`rpc: HTTP ${res.status}`);
  const body = await res.json().catch(() => null);
  if (!body?.result) throw new RpcDown(`no result: ${JSON.stringify(body?.error ?? body).slice(0, 200)}`);
  return body.result;
}

// abci runs a free query and returns its data as text.
function abci(path: string, data: string): Promise<string> {
  return retry(path, async (url) => {
    const result = await post(url, "abci_query", { path, data: Buffer.from(data).toString("base64") });
    const out = result.response?.ResponseBase;
    if (!out) throw new RpcDown("no answer");
    if (out.Error) {
      const why = out.Log || JSON.stringify(out.Error);
      if (/deadline exceeded|timeout/i.test(why)) throw new RpcDown(why.slice(0, 200));
      throw new Error(`${path}: ${why}`);
    }
    return Buffer.from(out.Data ?? "", "base64").toString();
  });
}

// checkNodes drops RPCs that serve another chain, so a URL such as
// rpc.latest.testnets.gno.land cannot crank the wrong network after it moves.
async function checkNodes(): Promise<void> {
  const keep: string[] = [];
  for (const url of config.rpcs) {
    try {
      const network = (await post(url, "status", {})).node_info?.network;
      if (network && network !== config.chainId) {
        log(`WARNING: ${url} serves ${network}, not ${config.chainId}; not using it`);
        continue;
      }
    } catch (err) {
      log(`WARNING: ${url} did not answer status (${(err as Error).message}); keeping it`);
    }
    keep.push(url);
  }
  if (!keep.length) throw new Error(`no RPC in HEXHOLD_RPC serves ${config.chainId}`);
  config.rpcs = keep;
}

// readStatus reads the world's Status(), which vm/qeval prints as ("..." string);
// that quoting is close enough to JSON for the plain text inside.
async function readStatus(): Promise<Status> {
  const printed = await abci("vm/qeval", `${config.world}.Status()`);
  const m = /^\("(.*)" string\)\s*$/s.exec(printed);
  if (!m) throw new Error(`Status: unexpected answer ${printed.slice(0, 80)}`);
  return JSON.parse(JSON.parse(`"${m[1]}"`));
}

// lag says why a status looks older than the newest one seen or than the
// clock, or "" when it looks current. One epoch behind the clock is allowed.
function lag(s: Status, seen: Status | null, now: number): string {
  if (seen && (s.season < seen.season || (s.season === seen.season && (s.open < seen.open || s.resolved < seen.resolved)))) {
    return `season ${s.season} epoch ${s.open} turn ${s.resolved}, older than season ${seen.season} epoch ${seen.open} turn ${seen.resolved} seen before`;
  }
  if (!s.starting && s.start !== undefined && s.epochSeconds) {
    const expected = Math.floor((now - s.start) / s.epochSeconds) + 1;
    if (s.open < expected - 1) return `epoch ${s.open}, but the clock says ${expected}`;
  }
  return "";
}

class Stale extends Error {}
let seen: Status | null = null;

// status reads Status until an answer is not older than what was seen.
async function status(): Promise<Status> {
  for (let k = 0; k < tries; k++) {
    if (k > 0) await sleep(2000 * 2 ** (k - 1));
    const s = await readStatus();
    const why = lag(s, seen, Date.now() / 1000);
    if (!why) return (seen = s);
    log(`stale answer: ${why}; asking again`);
    current = (current + 1) % config.rpcs.length;
  }
  throw new Stale(`the RPC keeps serving an old world (newest seen: season ${seen?.season} epoch ${seen?.open} turn ${seen?.resolved})`);
}

// balance returns an account's GNOT.
async function balance(address: string): Promise<number> {
  const coins = JSON.parse((await abci(`bank/balances/${address}`, "")) || '""') as string;
  const ugnot = /(\d+)ugnot/.exec(coins)?.[1] ?? "0";
  return Number(ugnot) / 1e6;
}

const warned = new Map<string, number>();
let own = ""; // the keeper key's address, once known

// watchOwnKey finds the keeper key's address with gnokey list (public data
// only) and watches its balance at minGnot.
async function watchOwnKey(): Promise<void> {
  const { out } = await run(["list"], "");
  const line = out.split("\n").find((l) => l.includes(` ${config.key} `));
  own = /addr: (g1[0-9a-z]{38})/.exec(line ?? "")?.[1] ?? "";
  if (!own) throw new Error(`no address for key ${config.key} in gnokey list`);
  config.watch = config.watch.filter((w) => w.address !== own);
  config.watch.push({ address: own, min: config.minGnot });
}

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
      const who = address === own ? `the keeper key ${config.key} (${address})` : address;
      log(`WARNING: LOW BALANCE: ${who} has ${gnot.toFixed(2)} GNOT, below ${min}. Send it GNOT soon, or cranks will fail.`);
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
// amount and a margin, never more than KEEPER_GAS. When the status said work
// is due, a "nothing to do" may come from a lagging node: simulate again.
async function crank(expectWork: boolean): Promise<Sent> {
  let sim = await gnokey(config.gas, true);
  for (let k = 1; expectWork && sim.answer === "nothing to do" && k < tries; k++) {
    log(`crank simulation says nothing to do, but a turn is due; the node may lag, asking again`);
    await sleep(2000 * 2 ** (k - 1));
    current = (current + 1) % config.rpcs.length;
    sim = await gnokey(config.gas, true);
  }
  if (sim.answer === "nothing to do") {
    if (expectWork) log(`WARNING: RPC looks STALE: a turn is due but every simulation says nothing to do`);
    return sim;
  }
  const wanted = Math.ceil(sim.gas * 1.1) + 1_000_000;
  if (wanted > config.gas) throw new Error(`crank needs ${wanted} gas, over KEEPER_GAS ${config.gas}`);
  return gnokey(wanted, false);
}

// gnokey runs one Crank call through gnokey, signed with the keeper's key,
// against the RPC in use. A failure that looks like the network is retried
// on the next RPC; a transaction is simulated again first, so a retry never
// repeats work that went through.
function gnokey(gas: number, simulate: boolean): Promise<Sent> {
  return retry(simulate ? "crank simulation" : "crank transaction", (url) => gnokeyAt(url, gas, simulate));
}

const networkTrouble = /deadline exceeded|timed? ?out|connection refused|connection reset|EOF|50[234]|no such host|i\/o timeout|tls|unavailable/i;

async function gnokeyAt(url: string, gas: number, simulate: boolean): Promise<Sent> {
  const fee = Math.ceil(gas / 1000) + 1; // 1 ugnot per 1000 gas, the testnet price
  const args = [
    "maketx", "call",
    "-pkgpath", config.world, "-func", "Crank", "-args", String(step),
    "-gas-wanted", String(gas), "-gas-fee", `${fee}ugnot`,
    "-broadcast", "-chainid", config.chainId, "-remote", url,
  ];
  if (simulate) args.push("-simulate", "only");
  if (config.password !== undefined) args.push("-insecure-password-stdin");
  args.push(config.key);

  const { code, out } = await run(args, config.password !== undefined ? `${config.password}\n` : "");
  const answer = /\("(.*)" string\)/.exec(out)?.[1];
  const used = /GAS USED:\s*(\d+)/.exec(out)?.[1];
  if (code !== 0 || answer === undefined || used === undefined) {
    if (networkTrouble.test(out)) throw new RpcDown(out.trim().split("\n").slice(-3).join(" | ").slice(0, 300));
    // The whole output: the reason is often several lines above the end.
    throw new Error(`gnokey ${simulate ? "simulation" : "transaction"} failed (exit ${code}):\n${out.trim()}`);
  }
  const storage = /STORAGE (?:FEE|REFUND):\s*\S+/.exec(out)?.[0] ?? "no storage change";
  return { answer, gas: Number(used), storage };
}

// run runs gnokey and returns its exit code and its output, stdout and
// stderr together.
function run(args: string[], stdin: string): Promise<{ code: number | null; out: string }> {
  const all = config.gnoHome ? ["-home", config.gnoHome, ...args] : args;
  return new Promise((resolve, reject) => {
    const child = spawn(config.gnokey, all, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, out }));
    child.stdin.end(stdin);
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
    const { answer, gas, storage } = await crank(calls === 0);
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
  log(`keeper for ${config.world} on ${config.chainId}, key ${config.key}, grace ${config.grace} epochs, RPC ${config.rpcs.join(", ")}`);
  await checkNodes();
  try {
    await watchOwnKey();
    await checkBalances(true);
  } catch (err) {
    log(`WARNING: cannot check the keeper's balance: ${(err as Error).message}`);
  }
  if (process.argv.includes("--once")) {
    await round();
    return;
  }
  let stopping = false;
  process.on("SIGINT", () => (stopping = true));
  process.on("SIGTERM", () => (stopping = true));
  // After failed rounds the keeper waits longer, up to maxWait, and says
  // clearly when the RPC is down or stale and when it is back.
  let failures = 0;
  while (!stopping) {
    try {
      await round();
      await checkBalances();
      if (failures > 0) log(`RPC OK again after ${failures} failed round${failures === 1 ? "" : "s"}`);
      failures = 0;
    } catch (err) {
      failures++;
      const kind = err instanceof Stale ? "STALE" : err instanceof RpcDown ? "DOWN" : "";
      log(kind ? `WARNING: RPC looks ${kind}: ${(err as Error).message}` : `error: ${(err as Error).message}`);
    }
    const wait = Math.min(config.interval * 2 ** Math.min(failures, 8), Math.max(maxWait, config.interval));
    if (failures > 0) log(`next round in ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
  log("stopped");
}

main().catch((err) => {
  log(`error: ${(err as Error).message}`);
  process.exit(1);
});

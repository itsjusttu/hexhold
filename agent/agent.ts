// A sample AI agent for the Hexhold season world. It talks to the chain only
// through gnomcp, the gno.land MCP server: it reads the world with gno_eval
// and plays with gno_call, signed by gnomcp's own agent key. Each epoch it
// reveals last turn's orders and seals the next ones, like a person would.
//
//   node --experimental-strip-types agent.ts          play until stopped
//   node --experimental-strip-types agent.ts --once   play one epoch and exit
//   node --experimental-strip-types agent.ts --setup  make and fund a testnet key
//   node --experimental-strip-types agent.ts --claim  mint the agent's season
//                                                      badges as GRC721 tokens
//
// Settings (environment):
//   GNOMCP          path of the gnomcp binary (default "gnomcp")
//   AGENT_PROFILE   gnomcp profile: "testnet" (Onyx) or "local" (gnodev)
//   AGENT_KEY       gnomcp key name on that profile (default: its default key)
//   AGENT_NAME      the name shown on the agent leaderboard
//   AGENT_ARMY      unit type ids to join with, e.g. "3,1,4" (default: basic)
//   AGENT_LLM=1     let Claude choose among the scripted orders (see llm.ts)
//   WORLD_REALM, AGENTS_REALM, BADGES_REALM   realm paths, if not the defaults below

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { commitment, newSalt, tooLong } from "../web/src/chain/commit.ts";
import { format, parse } from "../web/src/game/orders.ts";
import { addRules, maxOrders, type RulesJson } from "../web/src/game/rules.ts";
import { decodeHex, type Board } from "../web/src/game/world.ts";
import { pick } from "./llm.ts";
import { Mcp, ToolError } from "./mcp.ts";
import { candidates, choose, neighbours } from "./strategy.ts";

const ns = "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold";
const world = process.env.WORLD_REALM ?? `${ns}/world/v5`;
const agents = process.env.AGENTS_REALM ?? `${ns}/agents/v2`;
const badges = process.env.BADGES_REALM ?? `${ns}/badges721/v1`;
const profile = process.env.AGENT_PROFILE ?? "testnet";
const key = process.env.AGENT_KEY;
const memoryFile = new URL("./.agent-memory.json", import.meta.url);

interface Player {
  player: number;
  address: string;
  hexes: number;
  score: number;
  broke?: number;
}

interface Status {
  season: number;
  scope: string;
  open: number;
  turns: number;
  resolved: number;
  starting?: boolean;
  players: Player[];
  treaties?: number[][];
  offers?: number[][];
}

// Memory keeps sealed orders and salts until they are revealed.
type Memory = Record<string, { orders: string; salt: string; revealed?: boolean }>;
const memory: Memory = existsSync(memoryFile) ? JSON.parse(readFileSync(memoryFile, "utf8")) : {};
const remember = () => writeFileSync(memoryFile, JSON.stringify(memory, null, 1));

const log = (...parts: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...parts);

// unquote reads the string a gno_eval answer holds: ("..." string).
function unquote(text: string): string {
  const start = text.indexOf('("');
  const end = text.lastIndexOf('" string)');
  if (start < 0 || end < 0) throw new Error(`unexpected eval answer: ${text.slice(0, 200)}`);
  return JSON.parse(text.slice(start + 1, end + 1));
}

// result is the return value in a gno_call answer, such as ("signed" string).
const result = (text: string): string => text.match(/^\((.*)\)$/m)?.[1] ?? text.split("\n")[0];

// gnomcp shows at most about 4 KB of an answer, so long strings are read in
// slices.
const slice = 3000;

async function main(): Promise<void> {
  const mcp = await Mcp.start(process.env.GNOMCP ?? "gnomcp");
  const as = key ? { key } : {};
  const evaluate = (expr: string, path = world) => mcp.call("gno_eval", { profile, path, expr });
  const read = async (expr: string) => {
    const size = Number((await evaluate(`len(${expr})`)).match(/\((\d+) int\)/)?.[1]);
    if (!size) return unquote(await evaluate(expr));
    let out = "";
    for (let at = 0; at < size; at += slice) out += unquote(await evaluate(`${expr}[${at}:${Math.min(size, at + slice)}]`));
    return out;
  };
  const call = async (realm: string, func: string, args: string[]) =>
    result(await mcp.call("gno_call", { profile, realm, func, args, ...as }));

  if (process.argv.includes("--setup")) {
    // gnomcp keeps the key in its own store; this program never sees it.
    log(await mcp.call("gno_key_generate", { profile, ...as }).catch((e: Error) => e.message));
    log(await mcp.call("gno_faucet_fund", { profile, ...as }).catch((e: Error) => e.message));
    return mcp.close();
  }
  const me = (await mcp.call("gno_key_address", { profile, ...as })).match(/g1[0-9a-z]{38}/)?.[0];
  if (!me) throw new Error("gnomcp has no agent key on this profile: run with --setup first");
  log(`agent ${me} on ${profile}, world ${world}`);
  if (process.argv.includes("--claim")) {
    await claim(me, async (path, expr) => unquote(await evaluate(expr, path)), call);
    return mcp.close();
  }
  try {
    addRules(JSON.parse(await read("Rules()")) as RulesJson);
  } catch {
    // a world without plugins: the built-in types are enough
  }

  const once = process.argv.includes("--once");
  let last = "";
  for (;;) {
    try {
      const done = await epoch(me, read, call);
      if (done !== last) log(done);
      last = done;
    } catch (err) {
      log(err instanceof ToolError ? err.message : err);
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, 30_000));
  }
  mcp.close();
}

type Read = (expr: string) => Promise<string>;
type Call = (realm: string, func: string, args: string[]) => Promise<string>;

// epoch does what this epoch still needs and says what it did.
async function epoch(me: string, read: Read, call: Call): Promise<string> {
  const s = JSON.parse(await read("Status()")) as Status;
  if (s.starting) return "the first season has not started yet";
  let seat = s.players.find((p) => p.address === me);
  if (!seat) {
    const army = process.env.AGENT_ARMY?.split(",");
    log(await call(world, army ? "JoinWith" : "Join", army ?? []));
    await register(call);
    return "joined; orders start next check";
  }

  const sealedKey = (turn: number) => `${s.scope}:${turn}`;
  const open = s.open;
  if (memory[sealedKey(open)]) return `turn ${open} is sealed; waiting for the next epoch`;
  const before = memory[sealedKey(open - 1)];
  const reveal = before && !before.revealed ? before : undefined;

  await answerOffers(s, seat.player, call);

  let next: { orders: string; salt: string } | undefined;
  let hash = "";
  if (open <= s.turns) {
    const board = decodeHex(await read("State()"));
    const partners = new Set((s.treaties ?? []).flatMap(([a, b]) => (a === seat.player ? [b] : b === seat.player ? [a] : [])));
    await offerPeace(s, seat.player, board, partners, call);
    const list = candidates({ board, me: seat.player, turn: open, pending: reveal ? parse(reveal.orders) : [], partners });
    let orders = choose(list);
    if (process.env.AGENT_LLM === "1" && list.length) {
      const summary = `Turn ${open} of ${s.turns}. You are player ${seat.player} with ${seat.hexes} hexes and ${seat.score} points; ` +
        `the leader has ${Math.max(...s.players.map((p) => p.score))} points.`;
      const chosen = await pick(summary, list, maxOrders).catch((err) => log("LLM hook failed, using the script:", err.message));
      if (chosen) {
        orders = choose(chosen.picks.map((i) => list[i]));
        log(`Claude: ${chosen.reason}`);
      }
    }
    next = { orders: format(orders), salt: newSalt() };
    const long = tooLong(next.orders, next.salt);
    if (long) throw new Error(`not sent: ${long}`);
    hash = await commitment(s.scope, open, seat.player, next.orders, next.salt);
    memory[sealedKey(open)] = next; // stored before sending, so a crash cannot lose it
    remember();
  }
  if (!next && !reveal) return "the season takes no more orders";
  const longReveal = reveal && tooLong(reveal.orders, reveal.salt);
  if (longReveal) throw new Error(`not revealed: ${longReveal}`);

  try {
    await call(world, "Play", [String(open), hash, reveal?.orders ?? "", reveal?.salt ?? ""]);
  } catch (err) {
    delete memory[sealedKey(open)];
    remember();
    throw err;
  }
  if (reveal) reveal.revealed = true;
  // Only this turn and the last one can still be needed.
  for (const k of Object.keys(memory)) if (k !== sealedKey(open) && k !== sealedKey(open - 1)) delete memory[k];
  remember();
  return `turn ${open}: sealed ${next ? next.orders || "no orders" : "nothing"}${reveal ? `, revealed turn ${open - 1}` : ""}`;
}

// answerOffers signs treaties offered by players who have never broken one.
async function answerOffers(s: Status, me: number, call: Call): Promise<void> {
  for (const [from, to] of s.offers ?? []) {
    if (to !== me) continue;
    const honest = !s.players[from - 1]?.broke;
    log(await call(world, honest ? "Propose" : "Cancel", [String(from)]));
  }
}

// offerPeace keeps one treaty: with no partner and no offer out, it offers
// peace to the nearest player who has never broken a treaty. House bots
// accept while they have room.
async function offerPeace(s: Status, me: number, board: Board, partners: Set<number>, call: Call): Promise<void> {
  if (partners.size > 0 || (s.offers ?? []).some(([from]) => from === me)) return;
  const other = neighbours(board, me).find((p) => !s.players[p - 1]?.broke);
  if (other) log(await call(world, "Propose", [String(other)]));
}

// claim turns each season badge the world keeps for the agent into a
// soulbound GRC721 token in badges721, skipping those already minted.
async function claim(me: string, evalAt: (path: string, expr: string) => Promise<string>, call: Call): Promise<void> {
  const who = JSON.stringify(me);
  const earned = JSON.parse(await evalAt(world, `Badges(${who})`)) as [season: number, rank: number, score: number][];
  if (!earned.length) {
    log("this agent has no season badge yet");
    return;
  }
  const minted = JSON.parse(await evalAt(badges, `Claimed(${who})`)) as string[];
  for (const [season, rank, score] of earned) {
    const id = `S${season}-R${rank}`;
    if (minted.includes(id)) {
      log(`badge ${id} is already a GRC721 token`);
      continue;
    }
    log(`claiming badge ${id}: season ${season}, rank ${rank}, ${score} points`);
    log(await call(badges, "Claim", [String(season)]));
  }
  log(`GRC721 badges of ${me}: ${await evalAt(badges, `Claimed(${who})`)}`);
}

// register puts the agent on the agent leaderboard, once per address.
async function register(call: Call): Promise<void> {
  const name = process.env.AGENT_NAME ?? "Sample agent";
  try {
    log(await call(agents, "Register", [name, "https://github.com/itsjusttu/hexhold/tree/main/agent"]));
  } catch (err) {
    log("leaderboard:", (err as Error).message);
  }
}

await main();

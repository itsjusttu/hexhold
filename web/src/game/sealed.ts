// Sealed orders, kept in this browser until they are revealed. The chain has
// only their hash: without the orders and the salt nobody, the player
// included, can reveal them. So they can be backed up as a small JSON text,
// and a backup is checked against the hash on chain before it is used.

import { commitment, tooLong } from "../chain/commit.ts";
import { unquote } from "../chain/rpc.ts";

export interface Sealed {
  orders: string;
  salt: string;
  revealed?: boolean;
  // unsent is set until the transaction is known to be on chain.
  unsent?: boolean;
}

const key = (scope: string, who: string, turn: number) => `hexhold:sealed:${scope}:${who}:${turn}`;

export function readSealed(scope: string, who: string, turn: number): Sealed | undefined {
  const raw = localStorage.getItem(key(scope, who, turn));
  return raw ? (JSON.parse(raw) as Sealed) : undefined;
}

export const writeSealed = (scope: string, who: string, turn: number, v: Sealed): void => localStorage.setItem(key(scope, who, turn), JSON.stringify(v));
export const dropSealed = (scope: string, who: string, turn: number): void => localStorage.removeItem(key(scope, who, turn));

// ---- what the chain knows ----

export interface Commitment {
  hash: string;
  revealed: boolean;
}

// Ledger is the world's open commitments by "turn:player".
export type Ledger = Map<string, Commitment>;

// readLedger reads a printed commit.Book: a struct of the scope and the text,
// which has one line per commitment, "turn player hash", and after a reveal
// also the orders and the salt (gno/p/commit/book.gno).
export function readLedger(printed: string): Ledger {
  const m = /^\(struct\{\("(?:[^"\\]|\\.)*" string\),\((?:"((?:[^"\\]|\\.)*)")? string\)\}/s.exec(printed);
  if (!m) throw new Error("The world's sealed orders could not be read");
  const out: Ledger = new Map();
  for (const line of unquote(m[1] ?? "").split("\n")) {
    const [turn, player, hash, revealed] = line.split(" ");
    if (hash) out.set(`${turn}:${player}`, { hash, revealed: revealed !== undefined });
  }
  return out;
}

// ---- backups ----

interface Backup {
  hexhold: "sealed orders";
  scope: string; // the world and its season
  address: string;
  player: number;
  turns: { turn: number; orders: string; salt: string }[];
}

// Seat is the connected player, in the season being played.
export interface Seat {
  scope: string;
  address: string;
  player: number;
  open: number; // the turn open for orders
}

// unrevealed lists this browser's sealed orders that still need a reveal.
export function unrevealed(seat: Seat): { turn: number; orders: string; salt: string }[] {
  return [seat.open - 1, seat.open].flatMap((turn) => {
    const s = readSealed(seat.scope, seat.address, turn);
    return s && !s.revealed && !s.unsent ? [{ turn, orders: s.orders, salt: s.salt }] : [];
  });
}

export function backupText(seat: Seat): string {
  const b: Backup = { hexhold: "sealed orders", scope: seat.scope, address: seat.address, player: seat.player, turns: unrevealed(seat) };
  return JSON.stringify(b);
}

// restore stores a backup's orders again and returns their turns. Orders that
// are not what the player sealed on chain are refused, with the reason.
export async function restore(text: string, seat: Seat, ledger: Ledger): Promise<number[]> {
  let b: Backup;
  try {
    b = JSON.parse(text.trim()) as Backup;
  } catch {
    throw new Error("This is not a Hexhold backup: paste the whole text, from { to }.");
  }
  if (b?.hexhold !== "sealed orders" || !Array.isArray(b.turns)) throw new Error("This is not a Hexhold backup of sealed orders.");
  if (b.scope !== seat.scope) throw new Error("This backup is from another season. Its orders can no longer be used.");
  if (b.address !== seat.address) throw new Error(`This backup belongs to account ${String(b.address).slice(0, 10)}…: connect that account in Adena first.`);
  const done: number[] = [];
  let why = "This backup holds no orders.";
  for (const { turn, orders, salt } of b.turns) {
    const sealed = ledger.get(`${turn}:${seat.player}`);
    if (typeof orders !== "string" || typeof salt !== "string" || !salt) why = `The orders for turn ${turn} are damaged.`;
    else if (tooLong(orders, salt)) why = tooLong(orders, salt);
    else if (turn < seat.open - 1) why = `Turn ${turn} is over: its orders had to be revealed during turn ${turn + 1}.`;
    else if (!sealed) why = `You have nothing sealed on chain for turn ${turn}.`;
    else if (sealed.revealed) why = `Your orders for turn ${turn} are already revealed.`;
    else if ((await commitment(seat.scope, turn, seat.player, orders, salt)) !== sealed.hash) why = `These are not the orders you sealed on chain for turn ${turn}.`;
    else {
      writeSealed(seat.scope, seat.address, turn, { orders, salt });
      done.push(turn);
    }
  }
  if (!done.length) throw new Error(why);
  return done;
}

// settle compares this browser's copies with the chain: a send that looked
// failed may have landed. It returns the turns sealed on chain, not revealed,
// whose orders this browser does not have.
export async function settle(seat: Seat, ledger: Ledger): Promise<number[]> {
  const lost: number[] = [];
  for (const turn of [seat.open - 1, seat.open]) {
    const sealed = ledger.get(`${turn}:${seat.player}`);
    if (!sealed) continue;
    const mine = readSealed(seat.scope, seat.address, turn);
    const same = !!mine && (await commitment(seat.scope, turn, seat.player, mine.orders, mine.salt)) === sealed.hash;
    // A node may lag behind a reveal this browser already knows of.
    if (same) writeSealed(seat.scope, seat.address, turn, { orders: mine.orders, salt: mine.salt, revealed: sealed.revealed || mine.revealed });
    if (!same && !sealed.revealed) lost.push(turn);
  }
  return lost;
}

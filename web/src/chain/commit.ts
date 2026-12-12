// The world's commitment hash, computed in the browser so that hidden orders
// never leave it before the reveal. Same message as commit.Hash in
// gno/p/commit: scope, epoch and player, then orders and salt, each preceded
// by its length.

import { maxOrders } from "../game/rules.ts";

// The engine skips orders longer than this, but the world only finds out when
// the turn resolves: Play itself stores any length. So everything that sends
// orders checks them first, with tooLong.
const maxOrdersBytes = maxOrders * 32;
const maxSaltBytes = 64;

// tooLong says why orders or a salt must not be sent, or returns "".
export function tooLong(orders: string, salt: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  if (size(orders) > maxOrdersBytes) return `These orders are ${size(orders)} bytes long; a turn takes at most ${maxOrdersBytes}.`;
  if (size(salt) > maxSaltBytes) return `This salt is ${size(salt)} bytes long; the limit is ${maxSaltBytes}.`;
  return "";
}

export async function commitment(scope: string, turn: number, player: number, orders: string, salt: string): Promise<string> {
  const enc = new TextEncoder();
  const len = (s: string) => enc.encode(s).length;
  const msg = `${scope}\x00${turn}\x00${player}\x00${len(orders)}:${orders}${len(salt)}:${salt}`;
  const sum = await crypto.subtle.digest("SHA-256", enc.encode(msg));
  return [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newSalt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

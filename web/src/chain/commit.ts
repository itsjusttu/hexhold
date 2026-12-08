// The world's commitment hash, computed in the browser so that hidden orders
// never leave it before the reveal. Same message as commit.Hash in
// gno/p/commit: scope, epoch and player, then orders and salt, each preceded
// by its length.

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

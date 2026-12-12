// Transaction hashes, as people and explorers want them. Nodes write a hash in
// base64, Adena and Gnoscan's pages in hex: both are read here.

import { config } from "../config.ts";
import { rpc } from "./realms.ts";

export function hashHex(hash: string): string {
  if (/^(0x)?[0-9a-f]{64}$/i.test(hash)) return hash.replace(/^0x/i, "").toLowerCase();
  return [...atob(hash)].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
}

export function hashBase64(hash: string): string {
  return btoa(hashHex(hash).replace(/../g, (b) => String.fromCharCode(parseInt(b, 16))));
}

export const shortHash = (hash: string): string => `${hashHex(hash).slice(0, 6)}…${hashHex(hash).slice(-4)}`;

// explorerUrl is the transaction's page on Gnoscan.
export const explorerUrl = (hash: string): string =>
  `${config.explorer}/transactions/details?txhash=${encodeURIComponent(hashBase64(hash))}&chainId=${encodeURIComponent(config.chainId)}`;

// recordedGame is the number the arena gave a battle, read from the Recorded
// event of the transaction.
export async function recordedGame(hash: string): Promise<number> {
  const { events } = await rpc.tx(hashBase64(hash));
  const event = events.find((e) => e.type === "Recorded" && e.pkg_path === config.arena);
  return Number(event?.attrs?.find((a) => a.key === "game")?.value ?? 0);
}

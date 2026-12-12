// Sealed orders: the size limits, the ledger read from the chain, and backups.

import { beforeEach, expect, test, vi } from "vitest";
import { commitment, newSalt, tooLong } from "../src/chain/commit.ts";
import { explorerUrl, hashBase64, hashHex, shortHash } from "../src/chain/tx.ts";
import { backupText, readLedger, readSealed, restore, settle, unrevealed, writeSealed, type Ledger, type Seat } from "../src/game/sealed.ts";

const seat: Seat = { scope: "world#3", address: "g1me", player: 9, open: 42 };
const orders = "R:150:0:10;M:150:136:16:0:3";

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});

const onChain = async (turn: number, text: string, salt: string, revealed = false): Promise<Ledger> =>
  new Map([[`${turn}:9`, { hash: await commitment(seat.scope, turn, 9, text, salt), revealed }]]);

test("orders over 256 bytes and salts over 64 are refused", () => {
  expect(tooLong(orders, newSalt())).toBe("");
  expect(tooLong("x".repeat(256), "s".repeat(64))).toBe("");
  expect(tooLong("x".repeat(257), "s")).toContain("at most 256");
  expect(tooLong("é".repeat(129), "s")).toContain("258 bytes");
  expect(tooLong("", "s".repeat(65))).toContain("limit is 64");
});

test("the ledger is read as vm/qeval prints it", () => {
  // Captured on Onyx, 2026-12-12.
  const printed = String.raw`(struct{("gno.land/r/x/hexhold/world/v5#3" string),("41 9 e89802086469d6c39dc2b88a04c0d4336fe49bb8f8fca0c0556077e880cce318 27:R:150:0:10;M:150:136:16:0:324:2a8d6fa5cc14d981d65088b0\n42 9 c79007309138fe8220f1832dd5412cb82e0a926ef0e2c90ddcfb649f474c1920\n" string)} gno.land/p/x/hexhold/commit/v3.Book)`;
  const ledger = readLedger(printed);
  expect(ledger.get("41:9")).toEqual({ hash: "e89802086469d6c39dc2b88a04c0d4336fe49bb8f8fca0c0556077e880cce318", revealed: true });
  expect(ledger.get("42:9")?.revealed).toBe(false);
  expect(readLedger(`(struct{("world/v5#1" string),( string)} commit/v3.Book)`).size).toBe(0);
  expect(() => readLedger("(undefined)")).toThrow();
});

test("a backup brings sealed orders back after the browser lost them", async () => {
  const salt = newSalt();
  writeSealed(seat.scope, seat.address, 42, { orders, salt });
  const text = backupText(seat);
  localStorage.removeItem("hexhold:sealed:world#3:g1me:42");
  expect(unrevealed(seat)).toEqual([]);
  // The reveal happens in the next epoch.
  const next = { ...seat, open: 43 };
  expect(await restore(text, next, await onChain(42, orders, salt))).toEqual([42]);
  expect(unrevealed(next)).toEqual([{ turn: 42, orders, salt }]);
});

test("a backup that does not fit the chain is refused", async () => {
  const salt = newSalt();
  writeSealed(seat.scope, seat.address, 42, { orders, salt });
  const text = backupText(seat);
  const ledger = await onChain(42, orders, salt);
  const refused = async (b: string, s: Seat, l: Ledger) => restore(b, s, l).then(() => "accepted", (e: Error) => e.message);
  expect(await refused("{", seat, ledger)).toContain("not a Hexhold backup");
  expect(await refused(text.replace("world#3", "world#2"), seat, ledger)).toContain("another season");
  expect(await refused(text.replace("g1me", "g1you"), seat, ledger)).toContain("account");
  expect(await refused(text.replace("R:150:0:10", "R:150:0:99"), seat, ledger)).toContain("not the orders you sealed");
  expect(await refused(text, seat, new Map())).toContain("nothing sealed on chain");
  expect(await refused(text, seat, await onChain(42, orders, salt, true))).toContain("already revealed");
  expect(await refused(text, { ...seat, open: 44 }, ledger)).toContain("is over");
});

test("settle finds orders that landed after a failed send, and orders that are lost", async () => {
  const salt = newSalt();
  writeSealed(seat.scope, seat.address, 42, { orders, salt, unsent: true });
  expect(unrevealed(seat)).toEqual([]);
  expect(await settle(seat, new Map())).toEqual([]);
  expect(readSealed(seat.scope, seat.address, 42)?.unsent).toBe(true);
  expect(await settle(seat, await onChain(42, orders, salt))).toEqual([]);
  expect(unrevealed(seat)).toEqual([{ turn: 42, orders, salt }]);
  expect(await settle(seat, await onChain(41, "R:1:0:1", "gone"))).toEqual([41]);
});

test("a transaction hash reads the same in hex and base64", () => {
  const hex = "2909d0a73f83c1e4b2e1404db6596e3d927f4341967c616b87f6f949ca5f384a";
  const b64 = "KQnQpz+DweSy4UBNtlluPZJ/Q0GWfGFrh/b5ScpfOEo=";
  expect(hashHex(b64)).toBe(hex);
  expect(hashBase64(hex.toUpperCase())).toBe(b64);
  expect(shortHash(b64)).toBe("2909d0…384a");
  expect(explorerUrl(hex)).toContain("txhash=KQnQpz%2BDweSy4UBNtlluPZJ%2FQ0GWfGFrh%2Fb5ScpfOEo%3D&chainId=");
});

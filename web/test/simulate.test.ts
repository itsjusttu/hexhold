// The cost of a Record call, read from answers captured on Onyx
// (2026-12-12, a battle on seed "oak-77" without any orders).

import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Rpc } from "../src/chain/rpc.ts";
import { leastFee, readResult, simulate } from "../src/chain/simulate.ts";

const captured = JSON.parse(readFileSync(new URL("./fixtures/record-cost.json", import.meta.url), "utf8")) as Record<"tx" | "ok" | "refused", string>;
const bytes = (s: string) => Uint8Array.from(Buffer.from(s, "base64"));

test("simulate sends the transaction the node accepted and reads its cost", async () => {
  const owner = "g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj";
  const sent: [string, string][] = [];
  const rpc = {
    raw: async (path: string, data: Uint8Array) => {
      sent.push([path, Buffer.from(data).toString("base64")]);
      return bytes(captured.ok);
    },
  } as unknown as Rpc;
  const cost = await simulate(rpc, owner, `gno.land/r/${owner}/hexhold/arena/v3`, "Record", ["oak-77", Array(12).fill("-").join("_")]);
  expect(sent).toEqual([[".app/simulate", captured.tx]]);
  expect(cost).toEqual({ gas: 564_986_547, deposit: 97_300 });
});

test("a call the realm refuses throws the realm's own words", () => {
  expect(() => readResult(bytes(captured.refused))).toThrow("the battle is not over: play all 12 turns first");
});

test("the least fee is 1 ugnot per 1000 gas, rounded up", () => {
  expect(leastFee(677_983_857)).toBe(677_984);
});

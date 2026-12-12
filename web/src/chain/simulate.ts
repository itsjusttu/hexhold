// What a realm call costs, asked from the chain before anybody signs.
//
// The node runs a whole transaction on ".app/simulate" and throws the result
// away. It does not check the signature of a plain call, so the transaction
// here carries an empty one: no key and no wallet are needed. Transactions
// are protobuf; the few messages used are written out by hand below (gno:
// tm2/pkg/std/std.proto, gno.land/pkg/sdk/vm/vm.proto, tm2/pkg/sdk/sdk.proto).

import { ChainError, type Rpc } from "./rpc.ts";

export interface Cost {
  gas: number; // used
  deposit: number; // ugnot locked for the bytes the call stores
}

// leastFee is the testnet's least fee, in ugnot, for a gas limit.
export const leastFee = (gas: number): number => Math.ceil(gas / 1000);

const blockGas = 3_000_000_000; // the most a block, and so a simulation, may use

// simulate runs the call as caller, whose account must have sent a
// transaction before and hold enough for the storage deposit.
export async function simulate(rpc: Rpc, caller: string, pkg: string, func: string, args: string[]): Promise<Cost> {
  const call = join(text(1, caller), text(4, pkg), text(5, func), ...args.map((a) => text(6, a)));
  const tx = join(
    bytes(1, join(text(1, "/vm.m_call"), bytes(2, call))),
    bytes(2, join(sint(1, blockGas), text(2, "1ugnot"))),
    bytes(3, new Uint8Array()),
  );
  return readResult(await rpc.raw(".app/simulate", tx));
}

// readResult reads the node's Result: the response (error, events), and the
// gas used. The deposit is the sum of the storage events, less what is freed.
export function readResult(data: Uint8Array): Cost {
  const result = fields(data);
  const base = fields(result.find((f) => f.no === 1)?.bytes ?? new Uint8Array());
  const log = decode(base.find((f) => f.no === 4)?.bytes);
  if (base.some((f) => f.no === 1)) throw new ChainError(/panic: ([^\n]+)/.exec(log)?.[1] ?? "The chain refused this call");
  let deposit = 0;
  for (const event of base.filter((f) => f.no === 3)) {
    const any = fields(event.bytes!);
    if (!decode(any[0]?.bytes).endsWith("StorageDepositEvent")) continue;
    const fee = fields(any[1].bytes!).find((f) => f.no === 2);
    deposit += Number(/^(\d+)ugnot$/.exec(decode(fee?.bytes))?.[1] ?? 0);
  }
  return { gas: zigzag(result.find((f) => f.no === 3)?.value ?? 0n), deposit };
}

// ---- protobuf ----

interface Field {
  no: number;
  value?: bigint;
  bytes?: Uint8Array;
}

const decode = (b?: Uint8Array): string => new TextDecoder().decode(b);
const zigzag = (v: bigint): number => Number(v & 1n ? -(v >> 1n) - 1n : v >> 1n);

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function varint(n: bigint): Uint8Array {
  const out: number[] = [];
  for (; n > 127n; n >>= 7n) out.push(Number(n & 127n) | 128);
  out.push(Number(n));
  return Uint8Array.from(out);
}

const bytes = (no: number, b: Uint8Array): Uint8Array => join(varint(BigInt(no * 8 + 2)), varint(BigInt(b.length)), b);
const text = (no: number, s: string): Uint8Array => bytes(no, new TextEncoder().encode(s));
const sint = (no: number, n: number): Uint8Array => join(varint(BigInt(no * 8)), varint(BigInt(n) * 2n));

function fields(data: Uint8Array): Field[] {
  const out: Field[] = [];
  let at = 0;
  const read = (): bigint => {
    let v = 0n;
    for (let shift = 0n; at < data.length; shift += 7n) {
      const b = data[at++];
      v |= BigInt(b & 127) << shift;
      if (b < 128) return v;
    }
    throw new ChainError("Unexpected answer from the simulation");
  };
  while (at < data.length) {
    const key = Number(read());
    const no = key >> 3;
    if ((key & 7) === 0) out.push({ no, value: read() });
    else if ((key & 7) === 2) {
      const n = Number(read());
      out.push({ no, bytes: data.subarray(at, at + n) });
      at += n;
    } else throw new ChainError("Unexpected answer from the simulation");
  }
  return out;
}

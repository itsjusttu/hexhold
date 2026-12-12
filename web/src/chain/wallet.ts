// Adena, the gno.land browser wallet. Only transactions go through it; every
// read goes straight to the RPC node.
//
// DoContract's gasWanted and gasFee (ugnot) are numbers, as the extension
// reads them (adena-extension services/transaction createDocument). The client
// sets them because Adena's default fee is below the testnet minimum.

import { config } from "../config.ts";
import { leastFee } from "./simulate.ts";

interface AdenaResponse<T = unknown> {
  code: number;
  status: "success" | "failure";
  type: string;
  message: string;
  data: T;
}

interface Adena {
  AddEstablish(name: string): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse<{ address: string; chainId: string; coins: string }>>;
  SwitchNetwork(chainId: string): Promise<AdenaResponse>;
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<AdenaResponse>;
  DoContract(tx: {
    messages: { type: string; value: Record<string, unknown> }[];
    gasWanted: number;
    gasFee: number;
    memo?: string;
  }): Promise<AdenaResponse<{ hash: string; height: string; deliverTx?: { ResponseBase?: { Data?: string } } }>>;
  On(event: "changedAccount" | "changedNetwork", cb: (value: string) => void): void;
}

declare global {
  interface Window {
    adena?: Adena;
  }
}

export class WalletError extends Error {
  // cancelled is set when the person said no: nothing was sent.
  readonly cancelled: boolean;

  constructor(message: string, cancelled = false) {
    super(message);
    this.cancelled = cancelled;
  }
}

export const hasWallet = (): boolean => typeof window !== "undefined" && !!window.adena;

let account = "";
const listeners = new Set<(address: string) => void>();

export const address = (): string => account;

export function onAccount(cb: (address: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function setAccount(a: string) {
  account = a;
  for (const cb of listeners) cb(a);
}

function adena(): Adena {
  if (!window.adena) throw new WalletError("Install the Adena wallet to send transactions.");
  return window.adena;
}

// connect asks Adena for the account and makes sure it is on our chain.
export async function connect(): Promise<string> {
  const w = adena();
  const est = await w.AddEstablish("Hexhold");
  if (est.status !== "success" && est.type !== "ALREADY_CONNECTED") throw new WalletError(est.message);
  let acc = await w.GetAccount();
  if (acc.status !== "success") throw new WalletError(acc.message);
  if (acc.data.chainId !== config.chainId) {
    let sw = await w.SwitchNetwork(config.chainId);
    if (sw.type === "UNADDED_NETWORK") {
      await w.AddNetwork({ chainId: config.chainId, chainName: config.chainName, rpcUrl: config.rpc });
      sw = await w.SwitchNetwork(config.chainId);
    }
    if (sw.status !== "success") throw new WalletError(`Switch Adena to ${config.chainName} (${config.chainId}).`);
    acc = await w.GetAccount();
  }
  w.On("changedAccount", (a) => setAccount(a));
  w.On("changedNetwork", (id) => {
    if (id !== config.chainId) setAccount("");
  });
  setAccount(acc.data.address);
  return acc.data.address;
}

export interface Sent {
  hash: string;
  height: string;
  result: string; // the call's return value as printed by the VM, if Adena passed it on
}

// call sends one realm function call. gas is what the call may use; the fee
// (ugnot) follows the testnet price, with a margin, unless the caller has
// already told the person another one.
export async function call(pkg: string, func: string, args: string[], gas: number, fee = Math.ceil(leastFee(gas) * 1.1)): Promise<Sent> {
  const caller = account || (await connect());
  const res = await adena().DoContract({
    messages: [{ type: "/vm.m_call", value: { caller, send: "", pkg_path: pkg, func, args } }],
    gasWanted: gas,
    gasFee: fee,
  });
  if (res.status !== "success") {
    if (res.type === "TRANSACTION_REJECTED") throw new WalletError("You cancelled the transaction.", true);
    const log = (res.data as { log?: string } | undefined)?.log ?? "";
    throw new WalletError(friendlyLog(log) || res.message);
  }
  const data = res.data.deliverTx?.ResponseBase?.Data;
  return { hash: res.data.hash, height: res.data.height, result: data ? atob(data) : "" };
}

function friendlyLog(log: string): string {
  const m = /panic: ([^\n]+)/.exec(log) ?? /msg:\s*([^\n]+)/.exec(log);
  return (m?.[1] ?? log.split("\n")[0] ?? "").slice(0, 240);
}

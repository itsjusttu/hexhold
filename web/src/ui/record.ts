// The "Record on chain" box under a finished battle. Recording replays all
// twelve turns inside one transaction, which is the dearest call in the game:
// 560M to 710M gas, depending on the battle. So the chain is asked first what
// this battle costs, and the person sees the price before Adena opens.

import { config, gnowebUrl } from "../config.ts";
import { arena, rpc } from "../chain/realms.ts";
import { ChainError, pause } from "../chain/rpc.ts";
import { leastFee, type Cost } from "../chain/simulate.ts";
import { call, connect, hasWallet, WalletError } from "../chain/wallet.ts";
import { external, h, replace } from "./dom.ts";
import { icon } from "./icons.ts";

// Asked for when the simulation does not answer: well above any battle seen.
const unmeasured: Cost = { gas: 800_000_000, deposit: 200_000 };
const patienceMs = 20_000; // how long to wait for the simulation
const margin = 1.2; // on the simulated gas; unused gas is not paid back

const gnot = (ugnot: number): string => (ugnot / 1e6).toFixed(2);

// recordPanel fills box with the button and, step by step, with the price,
// the wait for Adena and the outcome.
export function recordPanel(box: HTMLElement, seed: string, moves: string): void {
  const note = (text: string) => h("p.muted.small", text);
  const button = (name: Parameters<typeof icon>[0], text: string, act: () => unknown) =>
    h("button.btn-wood", { onclick: () => void act() }, icon(name), h("span", text));

  function offer(error?: string): void {
    replace(
      box,
      error ? h("p.error", error) : null,
      button("chain", "Record on chain", price),
      note("Optional: one testnet transaction makes this the official replay on Gno.land. You see the cost before you sign."),
    );
  }

  async function price(): Promise<void> {
    if (!hasWallet()) {
      replace(box, h("p.muted", "Recording needs the ", external("https://adena.app", "Adena wallet"), ` on ${config.chainName}. The link already replays this exact battle.`));
      return;
    }
    replace(box, h("span.spinner"), " Asking the chain what this battle costs…");
    try {
      const account = await connect();
      const [measured, balance] = await Promise.all([
        Promise.race([
          arena.recordCost(seed, moves).catch((err: unknown) => {
            if (err instanceof ChainError && err.network) return null;
            throw err; // the realm itself refuses this battle
          }),
          pause(patienceMs).then(() => null),
        ]),
        rpc.balance(account).catch(() => null),
      ]);
      const cost = measured ?? unmeasured;
      const gas = Math.ceil(cost.gas * margin);
      const fee = leastFee(gas);
      const total = fee + cost.deposit;
      const short = balance !== null && balance * 1e6 < total;
      replace(
        box,
        h("p", h("b", `Cost: about ${gnot(total)} test GNOT`)),
        note(`${gnot(fee)} network fee for up to ${Math.ceil(gas / 1e6)}M gas + ${gnot(cost.deposit)} storage deposit.${measured ? "" : " An estimate: the chain did not answer in time."}`),
        short
          ? h("p.error", `Your account holds ${balance.toFixed(2)} GNOT. Get free test GNOT from the `, external(config.faucet, "faucet"), ", then try again.")
          : button("chain", "Sign in Adena", () => sign(gas, fee)),
        short ? button("chain", "Check again", price) : null,
      );
    } catch (err) {
      offer(`Recording failed: ${(err as Error).message}`);
    }
  }

  async function sign(gas: number, fee: number): Promise<void> {
    replace(box, h("span.spinner"), " Confirm the transaction in Adena…");
    try {
      const sent = await call(config.arena, "Record", [seed, moves], gas, fee);
      const id = /\((\d+) int\)/.exec(sent.result)?.[1];
      replace(
        box,
        h("p.ok", id ? `Recorded as battle #${id}.` : "Recorded on chain."),
        external(gnowebUrl(config.arena, id ? `game/${id}` : ""), id ? "See the official replay" : "See the arena on gnoweb"),
        note(`Transaction ${sent.hash}`),
      );
    } catch (err) {
      offer(err instanceof WalletError ? err.message : `Recording failed: ${(err as Error).message}`);
    }
  }

  offer();
}

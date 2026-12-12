// The "Record on chain" box under a finished battle. Recording replays all
// twelve turns inside one transaction, which is the dearest call in the game:
// 560M to 710M gas, depending on the battle. So the chain is asked first what
// this battle costs, and the person sees the price before Adena opens.

import { config, gnowebUrl } from "../config.ts";
import { arena, rpc } from "../chain/realms.ts";
import { ChainError, pause } from "../chain/rpc.ts";
import { leastFee, type Cost } from "../chain/simulate.ts";
import { explorerUrl, hashHex, recordedGame, shortHash } from "../chain/tx.ts";
import { call, connect, hasWallet, WalletError } from "../chain/wallet.ts";
import { copy, external, h, replace } from "./dom.ts";
import { icon } from "./icons.ts";

// Asked for when the simulation does not answer: well above any battle seen.
const unmeasured: Cost = { gas: 800_000_000, deposit: 200_000 };
const patienceMs = 20_000; // how long to wait for the simulation
const margin = 1.2; // on the simulated gas; unused gas is not paid back

interface Price {
  gas: number; // the limit to ask for
  fee: number; // ugnot
  deposit: number; // ugnot
  measured: boolean;
}

const gnot = (ugnot: number): string => (ugnot / 1e6).toFixed(2);

// recordPanel fills box with the price and the button and, after it, the wait
// for Adena and the outcome.
export function recordPanel(box: HTMLElement, seed: string, moves: string): void {
  async function measure(): Promise<Price> {
    const answer = await Promise.race([
      arena.recordCost(seed, moves).catch((err: unknown) => {
        if (err instanceof ChainError && err.network) return null;
        throw err; // the realm itself refuses this battle
      }),
      pause(patienceMs).then(() => null),
    ]);
    const cost = answer ?? unmeasured;
    const gas = Math.ceil(cost.gas * margin);
    return { gas, fee: leastFee(gas), deposit: cost.deposit, measured: answer !== null };
  }

  // offer shows the button, with the price as soon as it is known.
  async function offer(error?: string): Promise<void> {
    const price = h("p.muted.small");
    const button = h("button.btn-wood", {}, icon("chain"), h("span", "Record on chain", h("small", "signs in Adena")));
    replace(box, error ? h("p.error", error) : null, button, price);
    if (!hasWallet()) {
      button.onclick = () =>
        replace(box, h("p.muted", "Recording needs the ", external("https://adena.app", "Adena wallet"), ` on ${config.chainName}. The link already replays this exact battle.`));
      replace(price, "Optional: one testnet transaction makes this the official replay on Gno.land.");
      return;
    }
    button.disabled = true;
    replace(price, h("span.spinner"), " Asking the chain what this battle costs…");
    try {
      const p = await measure();
      button.disabled = false;
      button.onclick = () => void record(p);
      replace(
        price,
        h("b", `Costs about ${gnot(p.fee + p.deposit)} test GNOT`),
        `: ${gnot(p.fee)} fee for up to ${Math.ceil(p.gas / 1e6)}M gas + ${gnot(p.deposit)} storage deposit.`,
        p.measured ? "" : " An estimate: the chain did not answer in time.",
        " Makes this the official replay on Gno.land.",
      );
    } catch (err) {
      replace(box, h("p.error", `This battle cannot be recorded: ${(err as Error).message}`));
    }
  }

  async function record({ gas, fee, deposit }: Price): Promise<void> {
    replace(box, h("span.spinner"), " Confirm the transaction in Adena…");
    try {
      const balance = await rpc.balance(await connect()).catch((err: unknown) => {
        if (err instanceof ChainError) return null;
        throw err;
      });
      if (balance !== null && balance * 1e6 < fee + deposit) {
        replace(
          box,
          h("p.error", `Recording costs ${gnot(fee + deposit)} GNOT and your account holds ${balance.toFixed(2)}. Get free test GNOT from the `, external(config.faucet, "faucet"), ", then try again."),
          h("button.btn-wood", { onclick: () => void offer() }, icon("undo"), h("span", "Try again")),
        );
        return;
      }
      const sent = await call(config.arena, "Record", [seed, moves], gas, fee);
      await recorded(sent.hash);
    } catch (err) {
      void offer(err instanceof WalletError ? err.message : `Recording failed: ${(err as Error).message}`);
    }
  }

  // recorded shows the transaction at once, and the battle's number when the
  // node has indexed it.
  async function recorded(hash: string): Promise<void> {
    const tx = h(
      "p.muted.small.tx-line",
      "Transaction ",
      external(explorerUrl(hash), shortHash(hash)),
      h("button.iconbtn", { onclick: () => void copy(hashHex(hash), "Transaction hash copied."), title: "Copy the transaction hash", "aria-label": "Copy the transaction hash" }, icon("copy")),
    );
    replace(box, h("p.ok", "Recorded on chain. ", h("span.muted", "Reading its number…")), tx);
    const game = await recordedGame(hash).catch(() => 0);
    replace(
      box,
      h("p.ok", h("b", game ? `Recorded as battle #${game}` : "Recorded on chain")),
      external(gnowebUrl(config.arena, game ? `game/${game}` : ""), game ? `Open battle #${game} on gnoweb` : "Find it in the arena on gnoweb"),
      tx,
    );
  }

  void offer();
}

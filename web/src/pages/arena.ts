// Quick mode: one person against three house bots, twelve turns. Every turn
// is a free query (arena Simulate); one transaction records the battle.

import { arena, type ArenaTurn } from "../chain/realms.ts";
import { call, hasWallet, WalletError } from "../chain/wallet.ts";
import { config, gnowebUrl } from "../config.ts";
import { format, joinMoves, parse, splitMoves } from "../game/orders.ts";
import { playerColor } from "../game/rules.ts";
import { decodeHex, type Board } from "../game/world.ts";
import { BoardHost } from "../ui/board.ts";
import { dot, external, h, replace, toast } from "../ui/dom.ts";
import { OrderEditor } from "../ui/orders.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

const you = 1;
const names = (p: number) => (p === you ? "You" : p === 0 ? "Neutral guards" : `Bot ${p}`);
const places = ["", "1st", "2nd", "3rd", "4th"];

export const dailySeed = (): string => `day-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;

function randomSeed(): string {
  const words = ["amber", "basalt", "cedar", "dune", "ember", "fjord", "glade", "heath", "isle", "jade", "kelp", "loch", "mesa", "north", "opal", "pine"];
  const w = words[Math.floor(Math.random() * words.length)];
  return `${w}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

export async function arenaPage(root: HTMLElement, args: string[]): Promise<() => void> {
  const seed = args[0] || dailySeed();
  let moves = splitMoves(args[1] ?? "");
  let sim: ArenaTurn | undefined;
  let board: Board | undefined;
  let busy = false;

  const host = await BoardHost.create();
  host.setNames(names);
  const log = new TurnLog("Your turns will be told here.");
  log.me = you;
  const player = new TurnPlayer(host, log);
  const editor = new OrderEditor(host);
  host.onPick = (tile) => editor.pick(tile);
  log.onFocus = (tile) => host.view.focus(tile);

  const title = h("div.panel-sub");
  const scores = h("div.scores");
  const endButton = h("button.primary.big", { onclick: () => void endTurn() }, "End turn");
  const suggestButton = h("button", { onclick: () => suggest(), title: "Fill in what a house bot would do in your place" }, "Suggest");
  const clearButton = h("button", { onclick: () => editor.set([]) }, "Clear");
  const status = h("div.status");
  const lastTurn = h("div.panel-actions");
  const links = h("div.links");

  const left = h(
    "aside.panel.left",
    h("div.panel-head", h("h2", "Quick battle"), title),
    scores,
    editor.el,
    h("div.turn-actions", suggestButton, clearButton, endButton),
    status,
  );
  const right = h("aside.panel.right", h("div.panel-head", h("h3", "Turn log"), player.controls()), lastTurn, log.el, links);
  const stage = h("section.stage", host.el, left, right);
  replace(root, stage);
  host.cover(left, right);

  function url(): string {
    return moves.length ? `#/arena/${seed}/${joinMoves(moves)}` : `#/arena/${seed}`;
  }

  function setBusy(on: boolean, text = ""): void {
    busy = on;
    editor.enabled = !on;
    for (const b of [endButton, suggestButton, clearButton]) b.disabled = on || !!sim?.over;
    replace(status, on ? h("span.spinner") : null, text);
  }

  function renderScores(): void {
    if (!sim) return;
    const rows = [...sim.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    replace(
      scores,
      h(
        "table",
        h("thead", h("tr", h("th", "#"), h("th", ""), h("th", "Hexes"), h("th", "Gold"), h("th", "Score"))),
        h(
          "tbody",
          ...rows.map((p, k) =>
            h(
              "tr",
              { class: p.player === you ? "me" : undefined, style: `--c: ${playerColor(p.player)}` },
              h("td.rank", k + 1),
              h("td", dot(playerColor(p.player)), names(p.player)),
              h("td", p.hexes),
              h("td", p.gold),
              h("td", h("b", p.score)),
            ),
          ),
        ),
      ),
    );
    replace(title, `Map “${seed}” · `, sim.over ? "finished" : `turn ${sim.turn + 1} of ${sim.turns}`);
    replace(
      links,
      h("button.link", { onclick: () => copyLink() }, "Copy link to this battle"),
      external(gnowebUrl(config.arena, moves.length ? `play/${seed}/${joinMoves(moves)}` : `play/${seed}`), "Open in gnoweb"),
    );
  }

  function copyLink(): void {
    void navigator.clipboard?.writeText(location.href.split("#")[0] + url());
    toast("Link copied. Anyone who opens it sees this exact battle.", "ok");
  }

  function settle(next: ArenaTurn): void {
    sim = next;
    board = decodeHex(next.after);
    history.replaceState(null, "", url());
    renderScores();
    editor.reset(board, you);
    setBusy(false, next.over ? "" : "Plan your orders, then end the turn.");
    if (next.over) finished();
  }

  function suggest(): void {
    if (!sim?.suggest) return;
    editor.set(parse(sim.suggest));
    toast("These are the orders a house bot would give. Change them or end the turn.");
  }

  async function load(): Promise<void> {
    setBusy(true, "Reading the battle from the chain…");
    try {
      const next = await arena.simulate(seed, joinMoves(moves));
      host.show(decodeHex(next.after));
      settle(next);
      if (next.before && moves.length) {
        replace(lastTurn, h("button.chip", { onclick: () => void watchLast(next) }, `▶ Watch turn ${moves.length}`));
        log.start(`Turn ${moves.length}`);
        log.note("Press “Watch” to see it again.");
      }
      if (!moves.length && !localStorage.getItem("hexhold:intro")) intro();
    } catch (err) {
      setBusy(false);
      replace(status, h("span.error", `Could not load the battle: ${(err as Error).message}`));
    }
  }

  async function watchLast(t: ArenaTurn): Promise<void> {
    if (busy || !t.before) return;
    setBusy(true, "");
    editor.reset(decodeHex(t.after), you);
    await player.play(`Turn ${t.turn}`, decodeHex(t.before), t.events, names, decodeHex(t.after));
    setBusy(false, "");
    editor.render();
  }

  async function endTurn(): Promise<void> {
    if (busy || !sim || sim.over) return;
    const orders = format(editor.orders);
    const next = [...moves, orders];
    editor.deselect();
    host.view.setPlan([], you);
    setBusy(true, `The Gno VM is resolving turn ${next.length}…`);
    let result: ArenaTurn;
    try {
      result = await arena.simulate(seed, joinMoves(next));
    } catch (err) {
      setBusy(false);
      editor.render();
      replace(status, h("span.error", (err as Error).message));
      return;
    }
    moves = next;
    // The scores and the turn counter follow the chain's answer at once; the
    // board catches up as the turn plays.
    sim = result;
    renderScores();
    replace(status, `Turn ${moves.length} is playing on the map. `, h("button.link", { onclick: () => player.skip() }, "Skip to the end"));
    replace(lastTurn, h("button.chip", { onclick: () => void watchLast(result) }, `▶ Watch turn ${moves.length} again`));
    await player.play(`Turn ${moves.length}`, decodeHex(result.before!), result.events, names, decodeHex(result.after));
    settle(result);
  }

  // watchAll replays the whole battle from the first turn.
  async function watchAll(): Promise<void> {
    closeModal();
    if (busy) return;
    setBusy(true, "");
    for (let t = 1; t <= moves.length; t++) {
      const turn = await arena.simulate(seed, joinMoves(moves.slice(0, t)));
      await player.play(`Turn ${t} of ${moves.length}`, decodeHex(turn.before!), turn.events, names, decodeHex(turn.after));
    }
    if (sim) settle(sim);
  }

  let modal: HTMLElement | undefined;
  function closeModal(): void {
    modal?.remove();
    modal = undefined;
  }

  function intro(): void {
    modal = h(
      "div.modal",
      h(
        "div.card.intro",
        h("h2", "Quick battle"),
        h("p", "You are ", h("b.you", "blue"), ". Three house bots share this island. Twelve turns; the highest score wins."),
        h(
          "ul",
          h("li", "Every hex you hold scores each turn: 1 on most land, 2 on gold, 10 on the crown in the middle."),
          h("li", "Recruit at your keep, march one hex a turn, and win fights to take land."),
          h("li", "Spearmen beat riders, riders beat archers, archers beat spearmen. Hills, forests and towers help defenders."),
        ),
        h("p.muted", "Each turn is computed by the Hexhold engine on Gno.land as a free query: no wallet needed. When the battle ends, one transaction records it on chain."),
        h("p.muted", "Stuck? Press ", h("b", "Suggest"), " to let a bot plan your turn."),
        h("button.primary.big", {
          onclick: () => {
            localStorage.setItem("hexhold:intro", "1");
            closeModal();
          },
        }, "Start"),
      ),
    );
    stage.append(modal);
  }

  function finished(): void {
    if (!sim) return;
    const me = sim.players.find((p) => p.player === you)!;
    const headline = me.hexes === 0 ? "Your realm has fallen" : sim.rank === 1 ? "Victory!" : `${places[sim.rank]} place`;
    const recordBox = h("div.record");
    const record = async () => {
      if (!hasWallet()) {
        replace(recordBox, h("p.muted", "Recording needs the ", external("https://adena.app", "Adena wallet"), ` on ${config.chainName}. You can still share the link: it replays this exact battle.`));
        return;
      }
      replace(recordBox, h("span.spinner"), " Confirm the transaction in Adena…");
      try {
        const sent = await call(config.arena, "Record", [seed, joinMoves(moves)], 300_000_000);
        const id = /\((\d+) int\)/.exec(sent.result)?.[1];
        replace(
          recordBox,
          h("p.ok", id ? `Recorded as battle #${id}.` : "Recorded on chain."),
          external(gnowebUrl(config.arena, id ? `game/${id}` : ""), id ? "See the official replay" : "See the arena on gnoweb"),
          h("p.muted.small", `Transaction ${sent.hash}`),
        );
      } catch (err) {
        replace(recordBox, h("p.error", err instanceof WalletError ? err.message : `Recording failed: ${(err as Error).message}`), recordButton());
      }
    };
    const recordButton = () => h("button.primary", { onclick: () => void record() }, "Record on chain");
    recordBox.append(recordButton());
    modal = h(
      "div.modal",
      h(
        "div.card.result",
        h("h2", headline),
        h("p", `Score ${me.score} · ${me.hexes} hexes · ${me.gold} gold, after ${moves.length} turns on map “${seed}”.`),
        recordBox,
        h(
          "div.row.wrap",
          h("button", { onclick: () => void watchAll() }, "▶ Watch the whole battle"),
          h("button", { onclick: () => copyLink() }, "Copy link"),
          h("a.button", { href: `#/arena/${randomSeed()}` }, "New map"),
          h("button.link", { onclick: () => closeModal() }, "Close"),
        ),
      ),
    );
    stage.append(modal);
  }

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (modal) closeModal();
      else editor.deselect();
    }
  };
  window.addEventListener("keydown", keys);

  editor.onChange = () => {
    if (!busy) replace(status, editor.orders.length ? `${editor.orders.length} order${editor.orders.length > 1 ? "s" : ""} ready.` : "Plan your orders, then end the turn.");
  };

  await load();

  return () => {
    window.removeEventListener("keydown", keys);
    host.dispose();
  };
}

// Quick mode: one person against three house bots, twelve turns. Every turn
// is a free query (arena Simulate); one transaction records the battle.
//
// The screen is a game HUD over the map: a slim top bar, drawers for the
// standings and the turn log, a bottom bar for the tapped hex, and End turn.

import { arena, type ArenaTurn } from "../chain/realms.ts";
import { call, hasWallet, WalletError } from "../chain/wallet.ts";
import { config, gnowebUrl } from "../config.ts";
import { chosenFaction, emblem, seating } from "../game/factions.ts";
import { grid } from "../game/hex.ts";
import { format, joinMoves, parse, splitMoves } from "../game/orders.ts";
import { Building, setSeatColors } from "../game/rules.ts";
import { decodeHex, type Board } from "../game/world.ts";
import { CommandBar } from "../ui/bar.ts";
import { BoardHost } from "../ui/board.ts";
import { external, h, replace, toast } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import { openHowTo, openSettings, sheet } from "../ui/menus.ts";
import { sfx } from "../ui/sfx.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

const you = 1;
const places = ["", "1st", "2nd", "3rd", "4th"];

export const dailySeed = (): string => `day-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}`;

export function randomSeed(): string {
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

  const seats = seating(chosenFaction());
  setSeatColors(seats.map((f) => f.color));
  const names = (p: number) => (p === you ? "You" : p === 0 ? "Neutral guards" : (seats[p - 1]?.name.split(" ")[0] ?? `Bot ${p}`));

  const host = await BoardHost.create();
  host.setNames(names);
  const log = new TurnLog("Your turns will be told here.");
  log.me = you;
  const player = new TurnPlayer(host, log);
  const bar = new CommandBar(host);
  host.onPick = (tile) => {
    if (!busy) sfx("tap");
    bar.pick(tile);
  };
  host.onRemount = () => bar.render();
  log.onFocus = (tile) => host.view.focus(tile);

  // Top bar.
  const goldChip = h("span.chip-stat", { title: "Gold left this turn" });
  const turnChip = h("span.chip-stat", { title: "Turn" });
  const scoreChip = h("span.chip-stat", { title: "Your score" });
  const rankChip = h("span.chip-stat", { title: "Your place" });
  const top = h(
    "header.hud-top",
    h("button.iconbtn", { onclick: () => pause(), title: "Menu", "aria-label": "Menu" }, icon("menu")),
    h("div.hud-stats", emblem(seats[0], 30), goldChip, turnChip, scoreChip, rankChip),
    h(
      "div.hud-right",
      h("button.iconbtn", { onclick: () => drawer("standings"), title: "Standings", "aria-label": "Standings" }, icon("rank")),
      h("button.iconbtn", { onclick: () => drawer("log"), title: "Turn log", "aria-label": "Turn log" }, icon("log")),
    ),
  );

  // Drawers.
  const standings = h("div.standings");
  const lastTurn = h("div.drawer-actions");
  const drawers = {
    standings: h("aside.drawer", h("div.drawer-head", h("h3", "Standings"), closeButton()), standings),
    log: h("aside.drawer", h("div.drawer-head", h("h3", "Turn log"), closeButton()), player.controls(), lastTurn, log.el),
  };
  function closeButton(): HTMLElement {
    return h("button.iconbtn", { onclick: () => drawer(null), title: "Close", "aria-label": "Close" }, icon("close"));
  }
  let open: keyof typeof drawers | null = null;
  function drawer(name: keyof typeof drawers | null): void {
    open = open === name ? null : name;
    for (const [k, el] of Object.entries(drawers)) el.classList.toggle("open", k === open);
  }

  // Bottom: the contextual bar and End turn.
  const count = h("span.endturn-count");
  const endButton = h("button.endturn", { onclick: () => void endTurn(), title: "End the turn" }, icon("endturn"), h("span.endturn-label", "End turn"), count);
  const status = h("div.hud-status");
  bar.onSuggest = () => suggest();

  const stage = h(
    "section.screen.game",
    host.el,
    top,
    status,
    drawers.standings,
    drawers.log,
    h("div.hud-bottom", bar.el, endButton),
  );
  replace(root, stage);
  host.dock(true);
  host.cover(top);
  host.reserve({ bottom: matchMedia("(max-width: 520px)").matches ? 150 : 104 });

  function url(): string {
    return moves.length ? `#/arena/${seed}/${joinMoves(moves)}` : `#/arena/${seed}`;
  }

  function say(text: string | null, spin = false, action?: HTMLElement): void {
    replace(status, spin ? h("span.spinner") : null, text, action);
    status.classList.toggle("on", !!text);
  }

  function setBusy(on: boolean, text = ""): void {
    busy = on;
    bar.enabled = !on;
    endButton.disabled = on || !!sim?.over;
    say(on ? text : null, on);
  }

  function renderStats(): void {
    if (!sim || !board) return;
    const me = sim.players.find((p) => p.player === you);
    const income = board.players[you - 1]?.income ?? 0;
    replace(goldChip, icon("gold"), h("b", String(bar.gold)), income ? h("span.plus", `+${income}`) : null);
    replace(turnChip, icon("turn"), h("b", sim.over ? "end" : `${sim.turn + 1}/${sim.turns}`));
    replace(scoreChip, icon("score"), h("b", String(me?.score ?? 0)));
    replace(rankChip, icon("rank"), h("b", places[sim.rank] ?? "–"));
    replace(count, bar.orders.length ? String(bar.orders.length) : "");
    const rows = [...sim.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    replace(
      standings,
      ...rows.map((p, k) =>
        h(
          "div.standing",
          { class: p.player === you ? "me" : undefined },
          h("span.standing-rank", String(k + 1)),
          emblem(seats[p.player - 1], 28),
          h("span.standing-name", names(p.player)),
          h("span.standing-stat", { title: "Hexes" }, icon("plain"), String(p.hexes)),
          h("span.standing-stat", { title: "Gold" }, icon("gold"), String(p.gold)),
          h("span.standing-stat.score", { title: "Score" }, icon("score"), String(p.score)),
        ),
      ),
    );
  }

  function copyLink(): void {
    void navigator.clipboard?.writeText(location.href.split("#")[0] + url());
    toast("Link copied. Anyone who opens it sees this exact battle.", "ok");
  }

  function pause(): void {
    const close = sheet(
      "Menu",
      h(
        "div.menu-list",
        h("button.btn-wood", { onclick: () => close() }, icon("play"), h("span", "Resume")),
        h("button.btn-wood", { onclick: () => (close(), openHowTo()) }, icon("help"), h("span", "How to play")),
        h("button.btn-wood", { onclick: () => (close(), openSettings()) }, icon("settings"), h("span", "Settings")),
        h("button.btn-wood", { onclick: () => (close(), copyLink()) }, icon("share"), h("span", "Copy link to this battle")),
        h(
          "a.btn-wood",
          { href: gnowebUrl(config.arena, moves.length ? `play/${seed}/${joinMoves(moves)}` : `play/${seed}`), target: "_blank", rel: "noopener" },
          icon("chain"),
          h("span", "Open in gnoweb"),
        ),
        h("a.btn-wood", { href: "#/", onclick: () => close() }, icon("back"), h("span", "Quit to title")),
      ),
      h("p.muted.small", `Map “${seed}”`),
    );
  }

  function settle(next: ArenaTurn): void {
    sim = next;
    board = decodeHex(next.after);
    history.replaceState(null, "", url());
    bar.reset(board, you);
    setBusy(false);
    renderStats();
    if (next.over) finished();
  }

  function suggest(): void {
    if (!sim?.suggest || busy) return;
    bar.set(parse(sim.suggest));
    sfx("order");
    toast("A house bot planned your turn. Change it or end the turn.");
  }

  async function load(): Promise<void> {
    setBusy(true, "Reading the battle from the chain…");
    try {
      const next = await arena.simulate(seed, joinMoves(moves));
      const first = decodeHex(next.after);
      host.anchor(first.tiles.findIndex((t) => t.owner === you && t.building === Building.Keep));
      host.show(first);
      settle(next);
      if (next.before && moves.length) {
        replace(lastTurn, h("button.chip", { onclick: () => void watchLast(next) }, `▶ Watch turn ${moves.length}`));
      }
      if (!moves.length && !localStorage.getItem("hexhold:intro")) {
        localStorage.setItem("hexhold:intro", "1");
        openHowTo();
      }
    } catch (err) {
      setBusy(false);
      say(`Could not load the battle: ${(err as Error).message}`);
    }
  }

  async function watchLast(t: ArenaTurn): Promise<void> {
    if (busy || !t.before) return;
    drawer(null);
    setBusy(true, "");
    say(`Turn ${t.turn} again`, false, h("button.link", { onclick: () => player.skip() }, "Skip"));
    await player.play(`Turn ${t.turn}`, decodeHex(t.before), t.events, names, decodeHex(t.after));
    setBusy(false);
    bar.render();
  }

  async function endTurn(): Promise<void> {
    if (busy || !sim || sim.over) return;
    sfx("turn");
    const orders = format(bar.orders);
    const next = [...moves, orders];
    bar.deselect();
    host.view.setPlan([], you);
    setBusy(true, `Gno is resolving turn ${next.length}…`);
    let result: ArenaTurn;
    try {
      result = await arena.simulate(seed, joinMoves(next));
    } catch (err) {
      setBusy(false);
      bar.render();
      say((err as Error).message);
      return;
    }
    moves = next;
    sim = result;
    say(`Turn ${moves.length}`, false, h("button.link", { onclick: () => player.skip() }, "Skip"));
    replace(lastTurn, h("button.chip", { onclick: () => void watchLast(result) }, `▶ Watch turn ${moves.length} again`));
    await player.play(`Turn ${moves.length}`, decodeHex(result.before!), result.events, names, decodeHex(result.after));
    settle(result);
  }

  // watchAll replays the whole battle from the first turn.
  async function watchAll(): Promise<void> {
    if (busy) return;
    setBusy(true, "");
    for (let t = 1; t <= moves.length; t++) {
      const turn = await arena.simulate(seed, joinMoves(moves.slice(0, t)));
      say(`Turn ${t} of ${moves.length}`, false, h("button.link", { onclick: () => player.skip() }, "Skip"));
      await player.play(`Turn ${t} of ${moves.length}`, decodeHex(turn.before!), turn.events, names, decodeHex(turn.after));
    }
    if (sim) settle(sim);
  }

  function finished(): void {
    if (!sim) return;
    const me = sim.players.find((p) => p.player === you)!;
    const won = me.hexes > 0 && sim.rank === 1;
    sfx(won ? "win" : "lose");
    const headline = me.hexes === 0 ? "Your realm has fallen" : won ? "Victory!" : `${places[sim.rank]} place`;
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
    const recordButton = () => h("button.btn-play.small", { onclick: () => void record() }, icon("chain"), h("span", "Record on chain"));
    recordBox.append(recordButton());
    const close = sheet(
      headline,
      h(
        "div.result-stats",
        emblem(seats[0], 56),
        h("span.chip-stat", icon("score"), h("b", String(me.score))),
        h("span.chip-stat", icon("plain"), h("b", String(me.hexes))),
        h("span.chip-stat", icon("gold"), h("b", String(me.gold))),
      ),
      recordBox,
      h(
        "div.menu-list",
        h("button.btn-wood", { onclick: () => (close(), void watchAll()) }, icon("play"), h("span", "Watch the whole battle")),
        h("button.btn-wood", { onclick: () => copyLink() }, icon("share"), h("span", "Copy link")),
        h("a.btn-wood", { href: `#/arena/${randomSeed()}`, onclick: () => close() }, icon("swords"), h("span", "Play again")),
      ),
    );
  }

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (open) drawer(null);
      else bar.deselect();
    }
    if (e.key === "Enter" && !document.querySelector(".sheet")) void endTurn();
  };
  window.addEventListener("keydown", keys);

  bar.onChange = () => renderStats();
  if (import.meta.env.DEV) Object.assign(window, { hexhold: { host, bar, board: () => board, grid } });

  await load();

  return () => {
    window.removeEventListener("keydown", keys);
    setSeatColors(null);
    host.dispose();
    document.querySelector(".sheet")?.remove();
  };
}

// The season world on the game HUD: the live map shared by every player, a
// status line in the top bar that says what to do now (seal, wait for the
// reveal, results), one main button for it, the bottom bar for orders, and
// drawers for the standings, the replays and treaties. Orders are hashed in the browser and kept here until they are
// revealed in the next epoch.

import { commitment, newSalt, tooLong } from "../chain/commit.ts";
import { badgeNFTs, badgeTokenId, nextEpoch, rpc, world, type Badge, type PastSeason, type WorldPlayer, type WorldReplay, type WorldStatus } from "../chain/realms.ts";
import { ChainError, pause as sleep } from "../chain/rpc.ts";
import { remember, slowAfterMs, snapshot, when } from "../chain/snapshot.ts";
import { address, call, connect, hasWallet, onAccount, WalletError } from "../chain/wallet.ts";
import { config, gnowebUrl } from "../config.ts";
import { partner, relations } from "../game/diplomacy.ts";
import { format } from "../game/orders.ts";
import { backupText, dropSealed, readSealed, restore, settle, unrevealed, writeSealed, type Seat, type Sealed } from "../game/sealed.ts";
import { seasonNames, seasonOf } from "../game/seasons.ts";
import { addRules, basicArmy, Building, classes, playerColor, setMySeat, unitTypes, type Units } from "../game/rules.ts";
import { decodeHex, type Board } from "../game/world.ts";
import { CommandBar } from "../ui/bar.ts";
import { BoardHost } from "../ui/board.ts";
import { clock, dot, external, h, replace, toast } from "../ui/dom.ts";
import { icon, type IconName } from "../ui/icons.ts";
import { hudTop, rail, trackTop } from "../ui/hud.ts";
import { FallbackTag } from "../ui/fallback.ts";
import { sfx } from "../ui/sfx.ts";
import { openHowTo, openSettings, sheet } from "../ui/menus.ts";
import { backupSheet, restoreSheet } from "../ui/sealed.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

// NotStarted means the realm is live but its first season has not begun.
class NotStarted extends Error {}

// sealedFor is what this browser holds for a turn that is sealed on chain.
function sealedFor(s: WorldStatus, who: string, turn: number): Sealed | undefined {
  const v = readSealed(s.scope, who, turn);
  return v?.unsent ? undefined : v;
}

// What the player can do right now.
type Phase = "stale" | "replay" | "connect" | "join" | "seal" | "reveal" | "sealed" | "over";

const places = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export async function worldPage(root: HTMLElement, args: string[]): Promise<() => void> {
  const host = await BoardHost.create();
  const log = new TurnLog("Pick a turn to watch it.");
  const player = new TurnPlayer(host, log);
  player.follow = true;
  const bar = new CommandBar(host);
  bar.onSuggest = null;
  log.onFocus = (tile) => host.view.focus(tile);
  bar.breaks = (owner) => {
    const mine = me();
    return !!status && !!mine && partner(status, mine.player, owner, status.open);
  };

  let status: WorldStatus | undefined;
  let current: Board | undefined;
  let watching = 0; // the turn being shown, 0 for the live map
  let alive = true;
  let busy = false;
  let sending = false;
  let slotKey = "";
  let pactKey = "";
  let honorSeason = 0;
  let lastRefresh = 0;
  let gnot = -1; // the connected account's balance, -1 until known
  // While the chain is slow or down the page shows a snapshot of it, read
  // only and tagged, and keeps asking. stale says which one, and since when.
  let stale: { at: number; source: "saved" | "built-in" } | null = null;
  let down = false; // the chain has failed to answer, not just been slow
  let inflight: Promise<void> | null = null;
  const tag = new FallbackTag();

  // ---- the screen ----

  const goldChip = h("span.chip-stat", { title: "Your gold" });
  const turnChip = h("span.chip-stat", { title: "Turn open for orders" });
  const scoreChip = h("span.chip-stat", { title: "Your score" });
  const rankChip = h("span.chip-stat", { title: "Your place" });
  const seatChip = h("span.chip-stat.seat-chip");
  const walletButton = h("button.chip-stat.wallet-chip", { onclick: () => void connectWallet() });
  const setupChip = h("button.chip-stat.setup-chip", { onclick: () => showSetup(true), title: "Steps to play" });
  const statusLine = h("div.hud-status");
  const top = hudTop(() => pause(), [seatChip, goldChip, turnChip, scoreChip, rankChip], statusLine, setupChip, walletButton);
  const side = rail({
    home: () => flyHome(),
    standings: () => drawer("standings"),
    log: () => drawer("replays"),
    logLabel: "Replays",
    pacts: () => drawer("pacts"),
  });

  const standings = h("div.standings");
  const honors = h("div.honors");
  const timeline = h("div.timeline");
  const verdict = h("div.verdict");
  const pact = h("div.pact");
  const closeButton = () => h("button.iconbtn", { onclick: () => drawer(null), title: "Close", "aria-label": "Close" }, icon("close"));
  const drawers = {
    standings: h("aside.drawer", h("div.drawer-head", h("h3", "Standings"), closeButton()), standings, honors),
    replays: h("aside.drawer", h("div.drawer-head", h("h3", "Replays"), closeButton()), player.controls(), timeline, verdict, log.el),
    pacts: h("aside.drawer", h("div.drawer-head", h("h3", "Treaties"), closeButton()), pact),
  };
  let open: keyof typeof drawers | null = null;
  function drawer(name: keyof typeof drawers | null): void {
    open = open === name ? null : name;
    for (const [k, el] of Object.entries(drawers)) el.classList.toggle("open", k === open);
  }

  const extra = h("div.hud-extra"); // beside the main button: Undo, or the army picker
  const action = h("button.endturn", { onclick: () => void act() });
  const setup = h("div.setup-card");
  const note = h("div.seal-note", { role: "status" });

  const stage = h(
    "section.screen.game.world",
    host.el,
    top,
    side.el,
    setup,
    note,
    drawers.standings,
    drawers.replays,
    drawers.pacts,
    h("div.hud-bottom", bar.el, h("div.hud-act", extra, action)),
  );
  replace(root, stage);
  host.cover(top, side.el);
  host.reserve({ bottom: matchMedia("(max-width: 520px)").matches ? 150 : 104 });
  host.dock(true);
  trackTop(stage, top);

  const names = (p: number): string => {
    const pl = status?.players[p - 1];
    if (p === 0) return "Neutral guards";
    if (pl && address() && pl.address === address()) return "You";
    return pl?.name ?? `Player ${p}`;
  };
  host.setNames(names);

  const me = (): WorldPlayer | undefined => status?.players.find((p) => address() && p.address === address());

  host.onPick = (tile) => {
    if (watching === 0 && phase() === "seal") bar.pick(tile);
  };
  bar.onChange = () => renderAction();
  host.onRemount = () => bar.render();

  // Plugin types are read alongside the season; the names that need them are
  // drawn again when they arrive. Without them the built-in types are used.
  const rulesRead = world.rules().then((r) => (addRules(r), true), () => false);
  const army: Units = [...basicArmy];

  // ---- reading the chain ----

  // refresh reads the season and the map. Only one read runs at a time: a
  // slow node is asked once, not once every poll.
  function refresh(): Promise<void> {
    return (inflight ??= read().finally(() => (inflight = null)));
  }

  async function read(): Promise<void> {
    lastRefresh = Date.now();
    const s = await world.status();
    if (s.starting) throw new NotStarted();
    const hex = await world.state(s.resolved);
    remember("world", { at: Math.floor(Date.now() / 1000), status: s, state: hex });
    status = s;
    current = decodeHex(hex);
    if (stale) {
      stale = null;
      down = false;
      tag.clear();
      slotKey = "";
    }
    if (watching === 0 && !busy) host.show(current);
    syncSeat();
    await checkSealed();
    renderAll();
    if (status.season !== honorSeason) {
      honorSeason = status.season;
      void renderHonors();
    }
  }

  // seat is the connected player as the sealed orders know them.
  function seat(): Seat | undefined {
    const mine = me();
    return status && mine ? { scope: status.scope, address: address(), player: mine.player, open: status.open } : undefined;
  }

  // checkSealed asks the chain what this player has sealed, when this browser
  // cannot tell: it has no orders for a turn still to reveal, or it has some
  // whose transaction did not come back.
  let lost: number[] = []; // turns sealed on chain, whose orders are not here
  async function checkSealed(): Promise<void> {
    const at = seat();
    const known = (turn: number) => !!at && !!sealedFor(status!, at.address, turn);
    if (!at || (known(at.open - 1) && known(at.open))) {
      lost = [];
      return;
    }
    try {
      lost = await settle(at, await world.ledger());
    } catch (err) {
      console.warn("sealed orders:", (err as Error).message);
    }
  }

  // poll refreshes in the background. A failure shows as the slow-testnet
  // banner; the next poll tries again.
  function poll(): void {
    refresh().catch((err) => {
      console.warn("refresh:", (err as Error).message);
      if (stale && alive) {
        down = true;
        showTag();
      }
    });
  }

  function showTag(): void {
    if (!stale) return tag.clear();
    tag.set(
      h("b", `Snapshot from ${when(stale.at)}`),
      stale.source === "built-in" ? " (saved with the app)" : "",
      down ? ` — ${config.chainName} is not answering, retrying…` : " — live data loading…",
      " Read only.",
    );
  }

  // showSnapshot puts the last good read up (or the one saved with the app)
  // while the live read goes on; the live read replaces it when it arrives.
  async function showSnapshot(failed: boolean, live: Promise<void>): Promise<void> {
    down = failed;
    const shown = await snapshot("world");
    status = shown.snap.status;
    current = decodeHex(shown.snap.state!);
    stale = { at: shown.snap.at, source: shown.source };
    host.show(current);
    syncSeat();
    renderAll();
    showTag();
    live.catch(() => {
      if (stale && alive) {
        down = true;
        showTag();
      }
    });
  }

  // syncSeat gives the person's seat its own colour, marks their keep and,
  // the first time it is found (on load or right after joining), flies there.
  let homeTile = -1;
  let loaded = false;
  function syncSeat(): void {
    const seat = me()?.player ?? 0;
    if (setMySeat(seat)) host.view.repaint();
    const keep = seat && current ? current.tiles.findIndex((t) => t.owner === seat && t.building === Building.Keep) : -1;
    side.home.classList.toggle("off", keep < 0);
    if (keep !== homeTile) {
      homeTile = keep;
      host.home(keep);
      if (keep >= 0) {
        host.anchor(keep);
        // The first load still runs the fly-in over the island: wait for it.
        const wait = loaded ? 0 : 2600;
        window.setTimeout(() => alive && watching === 0 && host.view.flyTo(keep), wait);
      }
    }
    loaded = true;
  }

  function flyHome(): void {
    if (homeTile < 0) {
      toast(address() ? "Join the season to get a realm." : "Connect Adena and join the season to get a realm.");
      return;
    }
    if (watching) void watch(0);
    host.view.flyTo(homeTile);
  }

  async function readBalance(): Promise<void> {
    const who = address();
    gnot = -1;
    if (!who) return;
    try {
      gnot = await rpc.balance(who);
    } catch {
      gnot = -1;
    }
    slotKey = "";
    renderSlot();
  }

  // ---- sealed orders: the warning, the backup ----

  // The note over the map says that only this browser can reveal what is
  // sealed, or that the orders are missing. Closed, it stays away for the turn.
  let noteFolded = 0;
  function renderNote(): void {
    const at = seat();
    const missing = lost.filter((t) => t >= (status?.open ?? 0) - 1);
    const held = at ? unrevealed(at).map((u) => u.turn) : [];
    const on = !!at && !stale && watching === 0 && noteFolded !== at.open && (missing.length > 0 || held.length > 0);
    note.classList.toggle("on", on);
    note.classList.toggle("lost", missing.length > 0);
    if (!on || !at) return;
    const turns = (list: number[]) => `Turn ${list.join(" and ")}`;
    replace(
      note,
      h(
        "div.seal-note-text",
        missing.length
          ? h("span", h("b", `${turns(missing)}: sealed on chain, but the orders are not in this browser.`), missing.includes(at.open) && !missing.includes(at.open - 1) ? " Restore your backup, or seal new orders before this epoch ends." : " Restore your backup this epoch, or they are void and cost a quarter of your gold.")
          : h("span", h("b", `${turns(held)} sealed. Keep this browser until you reveal.`), " The orders and their secret salt are stored only here; clearing the site's data loses them."),
        h("button.iconbtn", { onclick: () => ((noteFolded = at.open), renderNote()), title: "Close", "aria-label": "Close" }, icon("close")),
      ),
      h(
        "div.seal-note-acts",
        held.length ? h("button.btn-wood", { onclick: () => backUp() }, icon("save"), h("span", "Back up orders")) : null,
        missing.length ? h("button.btn-wood", { onclick: () => bringBack() }, icon("undo"), h("span", "Restore orders")) : null,
      ),
    );
  }

  function backUp(): void {
    const at = seat();
    if (!at || !unrevealed(at).length) return toast("Nothing to back up: you have no sealed orders waiting for a reveal.");
    backupSheet(backupText(at), `hexhold-turn-${at.open}.json`);
  }

  function bringBack(): void {
    if (!seat()) return toast("Connect Adena with the account that sealed the orders first.");
    restoreSheet(async (text) => {
      const at = seat();
      if (!at) throw new Error("Connect Adena with the account that sealed the orders first.");
      const turns = await restore(text, at, await world.ledger());
      lost = lost.filter((t) => !turns.includes(t));
      slotKey = "";
      renderAll();
      toast(`Orders for turn ${turns.join(" and ")} restored: they match what you sealed on chain.`, "ok", 7000);
    });
  }

  function renderAll(): void {
    renderNote();
    renderStats();
    renderStandings();
    renderTimeline();
    renderPact();
    renderSlot();
    renderAction();
    tick();
  }

  // ---- what to do now ----

  function phase(): Phase {
    const s = status;
    const who = address();
    if (stale) return "stale";
    if (watching) return "replay";
    if (!s || !who) return "connect";
    if (!me()) return "join";
    const pending = sealedFor(s, who, s.open - 1);
    const unrevealed = !!pending && !pending.revealed;
    if (s.open > s.turns) return unrevealed ? "reveal" : "over";
    if (sealedFor(s, who, s.open)) return unrevealed ? "reveal" : "sealed";
    return unrevealed ? "reveal" : "seal";
  }

  // results is the newest turn the player revealed that the chain has not
  // resolved yet, and when it becomes due.
  function results(): { turn: number; at: number } | null {
    const s = status;
    const who = address();
    if (!s || !who) return null;
    for (let t = s.open - 1; t > s.resolved; t--) {
      if (sealedFor(s, who, t)?.revealed) return { turn: t, at: s.start + (t + 1) * s.epochSeconds };
    }
    return null;
  }

  function tick(): void {
    const s = status;
    if (!s) return;
    const left = nextEpoch(s) - Date.now() / 1000;
    const p = phase();
    const timer = left > 0 ? clock(left) : "now";
    const line = (name: IconName, title: string, sub: string, kind = "") => {
      if (sending) return;
      statusLine.className = `hud-status ${kind}`;
      statusLine.title = sub;
      replace(statusLine, icon(name), h("b", title), h("small", sub));
    };
    const r = results();
    const due = r ? (r.at > Date.now() / 1000 ? `Turn ${r.turn} results in ${clock(r.at - Date.now() / 1000)}` : `Turn ${r.turn} results any moment`) : "";
    switch (p) {
      case "stale":
        line("chain", "Snapshot · read only", `Saved ${stale ? when(stale.at) : ""}; the live season loads when the chain answers`, "wait");
        break;
      case "replay":
        line("play", `Replay · turn ${watching}`, verdict.dataset.ok === "1" ? "✓ recomputed, matches the chain" : "read from the chain", "replay");
        break;
      case "connect":
        line("wallet", "Watching the live season", `Season ${s.season}, turn ${Math.min(s.open, s.turns)} of ${s.turns} · connect Adena to play`);
        break;
      case "join":
        line("keep", "Join the season", "Free: a keep, a few hexes and a newcomer shield");
        break;
      case "seal":
        line("seal", `Seal orders · ${timer} left`, due || `Orders for turn ${s.open}, hidden until you reveal them`, "go");
        break;
      case "reveal":
        line("seal", `Reveal your orders · ${timer} left`, `Turn ${s.open - 1}: reveal this epoch or they are void and cost a quarter of your gold`, "warn");
        break;
      case "sealed":
        if (r) line("turn", r.at > Date.now() / 1000 ? `Results in ${clock(r.at - Date.now() / 1000)} · turn ${s.open} sealed` : `Turn ${r.turn} results any moment`, `Turn ${r.turn} results arrive then; reveal turn ${s.open} in the next epoch`, "wait");
        else line("turn", `Turn ${s.open} sealed · reveal in ${timer}`, "Come back next epoch to reveal it; watch the replays meanwhile", "wait");
        break;
      case "over":
        line("crown", "The season's last turn is played", due || "The next season starts after the final crank");
        break;
    }
    if (p === "sealed") renderAction();
    // Once the epoch is over, look for the next one every ten seconds.
    if (left < 0 && !busy && Date.now() - lastRefresh > 10_000) poll();
  }

  function renderStats(): void {
    const s = status;
    if (!s) return;
    const mine = me();
    const rows = [...s.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    const shown = watching || Math.min(s.open, s.turns);
    const time = seasonOf(shown, s.turns);
    host.season(time);
    replace(turnChip, icon("turn"), h("b", `${Math.min(s.open, s.turns)}/${s.turns}`), icon(time));
    turnChip.title = `Turn open for orders · ${seasonNames[time]} on the map (turn ${shown})`;
    if (mine) {
      replace(seatChip, dot(playerColor(mine.player)), h("b", "You"));
      replace(goldChip, icon("gold"), h("b", String(mine.gold)));
      replace(scoreChip, icon("score"), h("b", String(mine.score)));
      scoreChip.title = "Your score";
      replace(rankChip, icon("rank"), h("b", places(rows.indexOf(mine) + 1)));
    } else {
      replace(seatChip, icon("globe"), h("b", `S${s.season}`));
      replace(goldChip);
      replace(scoreChip, icon("plain"), h("b", String(s.players.length)));
      scoreChip.title = `${s.players.length} realms in this season`;
      replace(rankChip);
    }
    const who = address();
    walletButton.title = who ? `Connected to ${config.chainName}` : "Connect the Adena wallet to play";
    walletButton.classList.toggle("connected", !!who);
    replace(walletButton, icon("wallet"), h("b", who ? `${who.slice(0, 5)}…${who.slice(-4)}` : "Connect"));
    side.pacts.classList.toggle("off", !mine || !s.treaties);
  }

  function renderStandings(): void {
    const s = status;
    if (!s) return;
    const rows = [...s.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    const mine = me();
    const shown = rows.slice(0, 12);
    if (mine && !shown.includes(mine)) shown.push(mine);
    const people = s.players.filter((p) => !p.bot).length;
    const allies = new Set(mine ? relations(s, mine.player).pacts.map((p) => p.other) : []);
    replace(
      standings,
      ...shown.map((p) =>
        h(
          "div.standing",
          { class: p === mine ? "me" : undefined },
          h("span.standing-rank", String(rows.indexOf(p) + 1)),
          dot(playerColor(p.player)),
          h(
            "span.standing-name",
            names(p.player),
            p.shield > 0 ? h("span.badge", { title: "Newcomer shield" }, "◇") : null,
            allies.has(p.player) ? h("span.badge", { title: "Your treaty partner" }, "🤝") : null,
            p.broke ? h("span.badge.warn", { title: `Broke ${p.broke === 1 ? "a treaty" : `${p.broke} treaties`} this season` }, "⚠") : null,
          ),
          h("span.standing-stat", { title: "Hexes" }, icon("plain"), String(p.hexes)),
          h("span.standing-stat.score", { title: "Score" }, icon("score"), String(p.score)),
        ),
      ),
      h("p.muted.small", `${people} ${people === 1 ? "person" : "people"}, ${s.players.length - people} house bots. `, external(gnowebUrl(config.world), "Full standings on gnoweb")),
    );
  }

  // ---- the bottom of the screen ----

  // renderSlot sets up the order bar when the player can seal, and fills the
  // space above the main button: Undo while sealing, the army picker before
  // joining.
  function renderSlot(): void {
    const s = status;
    if (!s) return;
    const p = phase();
    const who = address();
    const key = [p, who, gnot, s.open, me()?.player, hasWallet(), watching].join("|");
    if (key === slotKey) return;
    slotKey = key;
    renderSetup();
    if (p === "seal" && current) {
      bar.enabled = true;
      bar.reset(current, me()!.player, bar.orders);
      replace(extra, bar.tools);
      return;
    }
    bar.enabled = false;
    bar.deselect();
    replace(extra, p === "join" ? armyPicker() : null);
  }

  // ---- first steps ----

  // The setup card shows once. Closed, or once two steps are done, it folds
  // into a small chip in the top bar; it goes away when all three are done.
  const setupKey = "hexhold:setup";
  function setupSteps(): boolean[] {
    return [hasWallet(), !!address(), gnot >= 1];
  }

  function needsSetup(): boolean {
    const p = phase();
    return p === "connect" || (p === "join" && gnot >= 0 && gnot < 1);
  }

  function showSetup(on: boolean): void {
    if (on) localStorage.removeItem(setupKey);
    else localStorage.setItem(setupKey, "folded");
    renderSetup();
  }

  function renderSetup(): void {
    const steps = setupSteps();
    const done = steps.filter(Boolean).length;
    const need = needsSetup();
    const folded = !!localStorage.getItem(setupKey);
    setup.classList.toggle("on", need && !folded);
    setupChip.hidden = !need || !folded;
    replace(setupChip, icon("help"), h("b", `Setup ${done}/3`));
    if (need && !folded) replace(setup, ...onboarding(steps));
  }

  function onboarding([adena, connected, funded]: boolean[]): HTMLElement[] {
    const who = address();
    const step = (n: number, done: boolean, title: string, body: HTMLElement | string) =>
      h("li.onboard-step", { class: done ? "done" : undefined }, h("span.onboard-n", done ? icon("check") : String(n)), h("div", h("b", title), h("small", body)));
    return [
      h("div.setup-head", h("b", "Play the season in three steps"), h("button.iconbtn", { onclick: () => showSetup(false), title: "Fold", "aria-label": "Fold" }, icon("close"))),
      h(
        "ol.onboard-steps",
        step(1, adena, "Install Adena", adena ? "Found in this browser." : external("https://adena.app", "adena.app: the Gno.land wallet")),
        step(2, connected, "Connect on Onyx", who ? `Connected: ${who.slice(0, 8)}…` : h("span", "Adena asks to add and switch to ", h("b", config.chainName), ` (${config.chainId}). Approve it.`)),
        step(3, funded, "Get test GNOT", funded ? `${gnot.toFixed(1)} GNOT, enough to play.` : h("span", external(config.faucet, "faucet.gno.land"), ": choose Onyx, paste your address.")),
      ),
      h("p.onboard-note", icon("help"), h("span", "New Adena account? It must send one transaction before fees work: send yourself 1 GNOT in Adena first.")),
    ];
  }

  function renderAction(): void {
    const s = status;
    const p = phase();
    const look = (name: IconName, label: string, opts: { disabled?: boolean; count?: string; kind?: string; time?: string } = {}) => {
      action.className = `endturn ${opts.kind ?? ""}`;
      action.disabled = !!opts.disabled || sending;
      replace(action, icon(name), h("span.endturn-label", label), opts.time ? h("span.endturn-time", opts.time) : null, opts.count ? h("span.endturn-count", opts.count) : null);
    };
    action.hidden = false;
    switch (p) {
      case "stale":
        look("chain", "Read only", { disabled: true });
        break;
      case "replay":
        look("globe", "Live");
        break;
      case "connect":
        look("wallet", hasWallet() ? "Connect" : "Get Adena");
        break;
      case "join":
        look("keep", "Join", { disabled: gnot >= 0 && gnot < 1 });
        break;
      case "seal":
        look("seal", "Seal orders", { count: bar.orders.length ? String(bar.orders.length) : "" });
        break;
      case "reveal":
        look("seal", s && s.open <= s.turns && !sealedFor(s, address(), s.open) ? "Reveal + seal" : "Reveal", { kind: "warn" });
        break;
      case "sealed": {
        const r = results();
        const at = r && r.at > Date.now() / 1000 ? r.at : s ? nextEpoch(s) : 0;
        look("check", "Sealed", { disabled: true, time: at > Date.now() / 1000 ? clock(at - Date.now() / 1000) : "soon" });
        break;
      }
      default:
        action.hidden = true;
    }
  }

  async function act(): Promise<void> {
    switch (phase()) {
      case "replay":
        return watch(0);
      case "connect":
        return connectWallet();
      case "join":
        return join();
      case "seal":
        return play(true);
      case "reveal": {
        const s = status!;
        return play(s.open <= s.turns && !sealedFor(s, address(), s.open));
      }
    }
  }

  // ---- replays ----

  function renderTimeline(): void {
    const s = status;
    if (!s) return;
    const options = [h("option", { value: "0" }, "Live map")];
    for (let t = s.resolved; t >= 1; t--) options.push(h("option", { value: String(t), selected: t === watching }, `Turn ${t}`));
    const select = h("select", { onchange: () => void watch(Number(select.value)) }, ...options);
    select.value = String(watching);
    replace(
      timeline,
      h("button.chip", { disabled: watching <= 1 && watching !== 0, onclick: () => void watch(watching === 0 ? s.resolved : watching - 1), title: "Previous turn" }, "◀"),
      select,
      h("button.chip", { disabled: watching === 0, onclick: () => void watch(watching >= s.resolved ? 0 : watching + 1), title: "Next turn" }, "▶"),
      watching > 0 ? h("button.chip", { onclick: () => void watch(watching) }, "↻ Again") : null,
    );
  }

  async function watch(turn: number): Promise<void> {
    if (!status || busy) return;
    watching = turn;
    // A phone drawer covers the whole map: let the replay play in the open.
    if (turn && matchMedia("(max-width: 520px)").matches && open === "replays") drawer(null);
    history.replaceState(null, "", turn ? `#/world/turn/${turn}` : "#/world");
    host.view.setPlan([], 0);
    host.view.select(-1, []);
    delete verdict.dataset.ok;
    renderAll();
    if (turn === 0) {
      replace(verdict);
      log.clear();
      if (current) host.show(current);
      bar.render();
      return;
    }
    busy = true;
    try {
      const r: WorldReplay = await world.replay(turn);
      verdict.dataset.ok = r.matches ? "1" : "0";
      replace(
        verdict,
        r.matches ? h("span.ok", "✓ Recomputed from its inputs; matches the hash stored on chain.") : h("span.error", "✗ Does not match the stored hash."),
        " ",
        external(gnowebUrl(config.world, `turn/${turn}`), "gnoweb"),
        h("button.link", { onclick: () => copy(turn) }, "Copy link"),
      );
      tick();
      player.me = me()?.player ?? 0;
      await player.play(`Turn ${turn}`, decodeHex(r.before), r.events, names);
    } catch (err) {
      replace(verdict, h("span.error", (err as Error).message));
    } finally {
      busy = false;
    }
  }

  function copy(turn: number): void {
    void navigator.clipboard?.writeText(`${location.href.split("#")[0]}#/world/turn/${turn}`);
    toast("Link copied.", "ok");
  }

  // ---- treaties ----

  function renderPact(): void {
    const s = status;
    const mine = me();
    const key = mine && s ? JSON.stringify([address(), mine.player, s.treaties, s.offers, s.players.length]) : "";
    if (key === pactKey) return;
    pactKey = key;
    if (!s || !mine || !s.treaties) {
      replace(pact, h("p.muted", "Join the season to make treaties."));
      return;
    }
    const r = relations(s, mine.player);
    const row = (text: (string | HTMLElement)[], ...buttons: HTMLElement[]) => h("div.pact-row", h("span", ...text), ...buttons);
    const choose = h("select", ...r.open.map((p) => h("option", { value: String(p) }, names(p))));
    replace(
      pact,
      h("p.muted.small", "Partners may not march onto each other's land. Breaking a treaty is allowed, but it ends the treaty and marks you ⚠ for the season."),
      ...r.pacts.map((t) =>
        row(
          [dot(playerColor(t.other)), names(t.other), h("span.muted", t.until ? ` · ends after turn ${t.until}` : ` · from turn ${t.from}`)],
          t.until ? h("span") : h("button.chip", { onclick: () => void treaty("Cancel", t.other, "Notice given.") }, "Cancel"),
        ),
      ),
      ...r.incoming.map((p) =>
        row(
          [dot(playerColor(p)), names(p), h("span.muted", " offers peace")],
          h("button.chip.primary", { onclick: () => void treaty("Propose", p, "Treaty signed.") }, "Accept"),
          h("button.chip", { onclick: () => void treaty("Cancel", p, "Offer declined.") }, "Decline"),
        ),
      ),
      ...r.outgoing.map((p) => row([dot(playerColor(p)), names(p), h("span.muted", " · offer sent")], h("button.chip", { onclick: () => void treaty("Cancel", p, "Offer withdrawn.") }, "Withdraw"))),
      r.open.length ? h("div.pact-row", choose, h("button.chip", { onclick: () => void treaty("Propose", Number(choose.value), "Offer sent.") }, "Offer peace")) : null,
    );
  }

  async function treaty(func: "Propose" | "Cancel", other: number, done: string): Promise<void> {
    pactKey = "";
    await send(func, [String(other)], 20_000_000, done);
  }

  // ---- past seasons and badges ----

  const medal = (rank: number) => ["🏆", "🥈", "🥉"][rank - 1] ?? "🎖";

  async function renderHonors(): Promise<void> {
    const who = address();
    let past: PastSeason[] = [];
    let mine: Badge[] = [];
    try {
      [past, mine] = await Promise.all([world.history(), who ? world.badges(who) : Promise.resolve([])]);
    } catch {
      replace(honors);
      return;
    }
    // Which badges are already GRC721 tokens; null while badges721 is not live.
    let nfts: string[] | null = null;
    if (who && mine.length) nfts = await badgeNFTs.claimed(who).catch(() => null);
    const nft = ([season, rank]: Badge) => {
      if (!nfts) return null;
      const id = badgeTokenId(season, rank);
      if (nfts.includes(id)) return external(gnowebUrl(config.badges), `NFT ${id}`);
      return h(
        "button.chip",
        {
          title: "Mint this badge as a soulbound GRC721 token",
          onclick: async () => {
            if (await send("Claim", [String(season)], 20_000_000, `Badge ${id} is now a GRC721 token.`, config.badges)) void renderHonors();
          },
        },
        "Claim NFT",
      );
    };
    if (!past.length && !mine.length) {
      replace(honors);
      return;
    }
    replace(
      honors,
      h("div.group-title", "Past seasons ", external(gnowebUrl(config.world, "badges"), "Badges")),
      mine.length
        ? h(
            "div.my-badges",
            h("span", "Your badges:"),
            ...mine.map((bg) => h("span.my-badge", h("span.badge", { title: `Rank ${bg[1]}, ${bg[2]} points` }, `${medal(bg[1])} S${bg[0]}`), nft(bg))),
          )
        : null,
      ...past.slice(0, 3).map((r) =>
        h(
          "div.pact-row",
          h("span", external(gnowebUrl(config.world, `season/${r.season}`), `Season ${r.season}`), h("span.muted", ` · ${r.turns} turns`)),
          h("span.muted", `won by ${r.winner && r.winner === address() ? "you" : r.leader}, ${r.score} pts`),
        ),
      ),
    );
  }

  // ---- sending ----

  async function connectWallet(): Promise<void> {
    if (!hasWallet()) {
      window.open("https://adena.app", "_blank", "noopener");
      return;
    }
    try {
      await connect();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  // send reports whether the call is on chain; "cancelled" means the person
  // said no, and false that it failed, or that its outcome is not known.
  async function send(func: string, args: string[], gas: number, done: string, pkg = config.world): Promise<boolean | "cancelled"> {
    sending = true;
    renderAction();
    statusLine.className = "hud-status wait";
    replace(statusLine, h("span.spinner"), h("b", "Confirm in Adena…"), h("small", "One transaction, a fraction of a test GNOT"));
    try {
      await call(pkg, func, args, gas);
      sfx("turn");
      toast(done, "ok");
      return true;
    } catch (err) {
      toast((err as Error).message, "error", 7000);
      return err instanceof WalletError && err.cancelled ? "cancelled" : false;
    } finally {
      sending = false;
      slotKey = "";
      tick();
      await refresh().catch(() => {}); // the next poll tries again
    }
  }

  // armyPicker lets a newcomer swap in unit types that plugins added, one
  // per class. Without plugin units there is nothing to choose.
  function armyPicker(): HTMLElement | null {
    if (!unitTypes.some((u) => u.plugin)) return null;
    return h(
      "div.army",
      ...classes.map((c, k) => {
        const ids = unitTypes.flatMap((u, id) => (u.cls === k ? [id] : []));
        const select = h(
          "select",
          { onchange: () => (army[k] = Number(select.value)), title: `${c.name}: built-in or a plugin's type` },
          ...ids.map((id) => {
            const u = unitTypes[id];
            return h("option", { value: String(id), selected: id === army[k] }, `${u.name} ${u.attack}/${u.defense} · ${u.cost}g`);
          }),
        );
        return select;
      }),
      external(gnowebUrl(config.world, "plugins"), "Plugins"),
    );
  }

  async function join(): Promise<void> {
    const basic = army.every((id, k) => id === basicArmy[k]);
    await send(basic ? "Join" : "JoinWith", basic ? [] : army.map(String), 80_000_000, "Welcome! Your keep is on the map.");
  }

  async function play(seal: boolean): Promise<void> {
    const s = status;
    const who = address();
    const mine = me();
    if (!s || !who || !mine) return;
    const open = s.open;
    const pending = sealedFor(s, who, open - 1);
    const reveal = pending && !pending.revealed ? pending : undefined;
    let hash = "";
    let next: Sealed | undefined;
    if (seal) {
      next = { orders: format(bar.orders), salt: newSalt(), unsent: true };
      hash = await commitment(s.scope, open, mine.player, next.orders, next.salt);
    }
    const long = (next && tooLong(next.orders, next.salt)) || (reveal && tooLong(reveal.orders, reveal.salt));
    if (long) {
      toast(`Not sent. ${long}`, "error", 7000);
      return;
    }
    // The orders are stored before sending, so a closed tab cannot lose them.
    if (next) writeSealed(s.scope, who, open, next);
    const ok = await send("Play", [String(open), hash, reveal?.orders ?? "", reveal?.salt ?? ""], 80_000_000, seal ? `Orders for turn ${open} sealed.` : "Orders revealed.");
    if (ok === true) {
      if (reveal) writeSealed(s.scope, who, open - 1, { ...reveal, revealed: true });
      if (next) writeSealed(s.scope, who, open, { ...next, unsent: false });
      lost = lost.filter((t) => t !== open);
      bar.orders = [];
      noteFolded = 0;
    } else if (ok === "cancelled") {
      if (next) dropSealed(s.scope, who, open);
    } else if (next && sealedFor(s, who, open)) {
      // send has read the chain again since: the transaction did land.
      toast(`Turn ${open} is sealed after all: the transaction is on chain.`, "ok", 7000);
      bar.orders = [];
    }
    slotKey = "";
    renderAll();
  }

  function pause(): void {
    const close = sheet(
      "Menu",
      h(
        "div.menu-list",
        h("button.btn-wood", { onclick: () => close() }, icon("play"), h("span", "Resume")),
        h("button.btn-wood", { onclick: () => (close(), openHowTo()) }, icon("help"), h("span", "How to play")),
        h("button.btn-wood", { onclick: () => (close(), openSettings()) }, icon("settings"), h("span", "Settings")),
        h("button.btn-wood", { onclick: () => (close(), backUp()) }, icon("save"), h("span", "Back up sealed orders")),
        h("button.btn-wood", { onclick: () => (close(), bringBack()) }, icon("undo"), h("span", "Restore sealed orders")),
        h("a.btn-wood", { href: gnowebUrl(config.world), target: "_blank", rel: "noopener" }, icon("chain"), h("span", "Open in gnoweb")),
        h("a.btn-wood", { href: "#/play/quick" }, icon("swords"), h("span", "Quick battle")),
        h("a.btn-wood", { href: "#/", onclick: () => close() }, icon("back"), h("span", "Quit to title")),
      ),
    );
  }

  const stopAccount = onAccount(() => {
    bar.orders = [];
    slotKey = "";
    syncSeat();
    void readBalance();
    lost = [];
    renderAll();
    void checkSealed().then(renderAll);
    void renderHonors();
  });

  try {
    const first = refresh();
    first.catch(() => {}); // seen below, or by the snapshot
    const outcome = await Promise.race([first.then(() => "live" as const, (err: unknown) => err), sleep(slowAfterMs).then(() => "slow" as const)]);
    if (outcome === "slow") await showSnapshot(false, first);
    else if (outcome !== "live") {
      if (outcome instanceof ChainError && outcome.network) await showSnapshot(true, first);
      else throw outcome;
    }
    void rulesRead.then((ok) => ok && alive && renderAll());
  } catch (err) {
    stopAccount();
    tag.dispose();
    host.dispose();
    const starting = err instanceof NotStarted;
    if (!starting && !(err instanceof ChainError && err.missing)) throw err;
    replace(
      root,
      h(
        "div.fatal",
        h("h2", starting ? "The first season starts soon" : "The season world is not live yet"),
        h(
          "p.muted",
          starting
            ? "The keeper starts season 1 within a minute or two. Quick battles work now and use the same engine."
            : `Its realm is waiting for activation on ${config.chainName}. Quick battles work now and use the same engine.`,
        ),
        h("a.button.primary", { href: "#/play/quick" }, "Play a quick battle"),
        starting ? h("button", { onclick: () => location.reload() }, "Check again") : null,
      ),
    );
    return () => {};
  }
  void readBalance();
  const clockTimer = window.setInterval(tick, 1000);
  const pollTimer = window.setInterval(() => {
    if (alive && !busy && !sending) poll();
  }, 20_000);

  const keys = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      if (open) drawer(null);
      else bar.deselect();
    }
  };
  window.addEventListener("keydown", keys);
  if (import.meta.env.DEV) Object.assign(window, { hexhold: { host, bar, board: () => current } });

  const requested = args[0] === "turn" ? Number(args[1]) : 0;
  if (requested > 0 && status && requested <= status.resolved) {
    drawer("replays");
    void watch(requested);
  } else log.clear(status && status.resolved > 0 ? "Pick a turn above to watch it, step by step." : "No turn has been resolved yet this season.");

  return () => {
    alive = false;
    tag.dispose();
    setMySeat(0);
    clearInterval(clockTimer);
    clearInterval(pollTimer);
    window.removeEventListener("keydown", keys);
    stopAccount();
    player.skip();
    host.dispose();
    document.querySelector(".sheet")?.remove();
  };
}

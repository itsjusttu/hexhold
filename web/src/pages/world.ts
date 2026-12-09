// The season world: the live map, the standings, every resolved turn as a
// replay, and playing through Adena. Orders are hashed in the browser and
// kept here until they are revealed in the next epoch.

import { commitment, newSalt } from "../chain/commit.ts";
import { nextEpoch, world, type Badge, type PastSeason, type WorldPlayer, type WorldReplay, type WorldStatus } from "../chain/realms.ts";
import { ChainError } from "../chain/rpc.ts";
import { address, call, connect, hasWallet, onAccount, WalletError } from "../chain/wallet.ts";
import { config, gnowebUrl } from "../config.ts";
import { partner, relations } from "../game/diplomacy.ts";
import { format } from "../game/orders.ts";
import { addRules, basicArmy, classes, playerColor, unitTypes, type Units } from "../game/rules.ts";
import { decodeHex, type Board } from "../game/world.ts";
import { BoardHost } from "../ui/board.ts";
import { clock, dot, external, h, replace, toast } from "../ui/dom.ts";
import { OrderEditor } from "../ui/orders.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

interface Sealed {
  orders: string;
  salt: string;
  revealed?: boolean;
}

// NotStarted means the realm is live but its first season has not begun.
class NotStarted extends Error {}

const sealedKey = (s: WorldStatus, who: string, turn: number) => `hexhold:sealed:${s.scope}:${who}:${turn}`;

function readSealed(s: WorldStatus, who: string, turn: number): Sealed | undefined {
  const raw = localStorage.getItem(sealedKey(s, who, turn));
  return raw ? (JSON.parse(raw) as Sealed) : undefined;
}

function writeSealed(s: WorldStatus, who: string, turn: number, v: Sealed): void {
  localStorage.setItem(sealedKey(s, who, turn), JSON.stringify(v));
}

export async function worldPage(root: HTMLElement, args: string[]): Promise<() => void> {
  const host = await BoardHost.create();
  const log = new TurnLog("Pick a turn to watch it.");
  const player = new TurnPlayer(host, log);
  player.follow = true;
  const editor = new OrderEditor(host);
  log.onFocus = (tile) => host.view.focus(tile);
  editor.breaks = (owner) => {
    const mine = me();
    return !!status && !!mine && partner(status, mine.player, owner, status.open);
  };

  let status: WorldStatus | undefined;
  let current: Board | undefined;
  let watching = 0; // the turn being shown, 0 for the live map
  let alive = true;
  let busy = false;
  let seatKey = "";
  let pactKey = "";
  let honorSeason = 0;
  let lastRefresh = 0;

  const head = h("div.panel-sub");
  const countdown = h("div.countdown");
  const standings = h("div.scores");
  const seat = h("div.seat");
  const pact = h("div.pact");
  const honors = h("div.honors");
  const timeline = h("div.timeline");
  const verdict = h("div.verdict");

  const left = h("aside.panel.left", h("div.panel-head", h("h2", "Season world"), head), countdown, standings, seat, pact, honors);
  const right = h("aside.panel.right", h("div.panel-head", h("h3", "Replays"), player.controls()), timeline, verdict, log.el);
  replace(root, h("section.stage", host.el, left, right));
  host.cover(left, right);

  const names = (p: number): string => {
    const pl = status?.players[p - 1];
    if (p === 0) return "Neutral guards";
    if (pl && address() && pl.address === address()) return "You";
    return pl?.name ?? `Player ${p}`;
  };
  host.setNames(names);

  const me = (): WorldPlayer | undefined => status?.players.find((p) => address() && p.address === address());

  host.onPick = (tile) => {
    if (watching === 0 && me()) editor.pick(tile);
  };

  // Plugin types come first, so every name and price below knows them.
  // Realms before world/v4 have only the built-in types.
  try {
    addRules(await world.rules());
  } catch {
    // keep the built-in types
  }
  const army: Units = [...basicArmy];

  async function refresh(): Promise<void> {
    lastRefresh = Date.now();
    status = await world.status();
    if (status.starting) throw new NotStarted();
    current = decodeHex(await world.state());
    renderHead();
    renderStandings();
    renderTimeline();
    renderSeat();
    renderPact();
    if (status.season !== honorSeason) {
      honorSeason = status.season;
      void renderHonors();
    }
    if (watching === 0 && !busy) {
      host.show(current);
      editor.render();
    }
  }

  function renderHead(): void {
    if (!status) return;
    replace(head, `Season ${status.season} · ${status.resolved} of ${status.turns} turns resolved`);
  }

  function tick(): void {
    if (!status) return;
    const left = nextEpoch(status) - Date.now() / 1000;
    const due = status.open - 2; // the newest turn that may be resolved now
    replace(
      countdown,
      h("div", h("span.muted", "Epoch "), h("b", status.open), h("span.muted", " is open for orders")),
      h("div.big-clock", left > 0 ? clock(left) : "now"),
      h(
        "div.muted.small",
        status.resolving
          ? "A turn is being resolved right now."
          : due > status.resolved
            ? "A turn is due; the keeper will resolve it within a minute."
            : `Turn ${status.open} results arrive two epochs from now.`,
      ),
    );
    // Once the epoch is over, look for the next one every ten seconds.
    if (left < 0 && !busy && Date.now() - lastRefresh > 10_000) void refresh();
  }

  function renderStandings(): void {
    if (!status) return;
    const rows = [...status.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    const top = rows.slice(0, 10);
    const mine = me();
    if (mine && !top.includes(mine)) top.push(mine);
    const allies = new Set(mine ? relations(status, mine.player).pacts.map((p) => p.other) : []);
    replace(
      standings,
      h(
        "table",
        h("thead", h("tr", h("th", "#"), h("th", ""), h("th", "Hexes"), h("th", "Score"))),
        h(
          "tbody",
          ...top.map((p) =>
            h(
              "tr",
              { class: p === mine ? "me" : undefined, style: `--c: ${playerColor(p.player)}` },
              h("td.rank", rows.indexOf(p) + 1),
              h("td", dot(playerColor(p.player)), names(p.player), p.shield > 0 ? h("span.badge", { title: "Newcomer shield" }, "◇") : null,
                allies.has(p.player) ? h("span.badge", { title: "Your treaty partner" }, "🤝") : null,
                p.broke ? h("span.badge.warn", { title: `Broke ${p.broke === 1 ? "a treaty" : `${p.broke} treaties`} this season` }, "⚠") : null,
              ),
              h("td", p.hexes),
              h("td", h("b", p.score)),
            ),
          ),
        ),
      ),
      h("div.muted.small", `${status.players.filter((p) => !p.bot).length} people, ${status.players.filter((p) => p.bot).length} house bots. `, external(gnowebUrl(config.world), "Full standings on gnoweb")),
    );
  }

  function renderTimeline(): void {
    if (!status) return;
    const s = status;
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
    history.replaceState(null, "", turn ? `#/world/turn/${turn}` : "#/world");
    renderTimeline();
    host.view.setPlan([], 0);
    host.view.select(-1, []);
    if (turn === 0) {
      replace(verdict);
      log.clear();
      if (current) host.show(current);
      editor.render();
      return;
    }
    busy = true;
    try {
      const r: WorldReplay = await world.replay(turn);
      replace(
        verdict,
        r.matches ? h("span.ok", "✓ Recomputed from its inputs; matches the hash stored on chain.") : h("span.error", "✗ Does not match the stored hash."),
        " ",
        external(gnowebUrl(config.world, `turn/${turn}`), "gnoweb"),
        h("button.link", { onclick: () => copy(turn) }, "Copy link"),
      );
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

  // ---- playing ----

  function renderSeat(force = false): void {
    if (!status) return;
    const s = status;
    const who = address();
    log.me = me()?.player ?? 0;
    const key = [who, me()?.player, me()?.gold, s.open, readSealed(s, who, s.open - 1)?.revealed, !!readSealed(s, who, s.open)].join("|");
    if (key === seatKey && !force) return;
    seatKey = key;
    if (!who) {
      replace(
        seat,
        h("div.group-title", "Play"),
        h("p.muted", "Join with the Adena wallet. Each epoch you send one transaction: it seals your next orders and reveals the last ones."),
        h("button.primary", { onclick: () => void connectAndRefresh() }, hasWallet() ? "Connect Adena" : "Get Adena"),
        h("p.muted.small", "Need test GNOT? ", external(config.faucet, "Faucet")),
      );
      return;
    }
    const mine = me();
    if (!mine) {
      replace(
        seat,
        h("div.group-title", "Play"),
        h("p", "You have no seat yet. Joining gives you a keep and a few hexes, shielded for the first epochs."),
        armyPicker(),
        h("button.primary", { onclick: () => void join() }, "Join the world"),
      );
      return;
    }
    const open = s.open;
    const pending = readSealed(s, who, open - 1);
    const sealedNow = readSealed(s, who, open);
    const parts: (HTMLElement | string)[] = [h("div.group-title", "Your seat", h("span.gold", `${mine.gold} gold`))];
    if (pending && !pending.revealed) parts.push(h("p.warn", `Your orders for turn ${open - 1} are sealed. Reveal them this epoch, or they are void and you lose a quarter of your gold.`));
    if (sealedNow) {
      parts.push(h("p.ok", `Orders for turn ${open} are sealed. Come back next epoch to reveal them.`));
      if (pending && !pending.revealed) parts.push(h("button.primary", { onclick: () => void play(false) }, `Reveal turn ${open - 1}`));
      replace(seat, ...parts);
      return;
    }
    if (open > s.turns) {
      parts.push(h("p.muted", "The season's last turn has been played."));
      if (pending && !pending.revealed) parts.push(h("button.primary", { onclick: () => void play(false) }, `Reveal turn ${open - 1}`));
      replace(seat, ...parts);
      return;
    }
    parts.push(h("p.muted.small", `Orders for turn ${open}. They are hidden until you reveal them next epoch.`));
    parts.push(editor.el);
    parts.push(
      h(
        "div.turn-actions",
        pending && !pending.revealed ? h("button", { onclick: () => void play(false) }, "Only reveal") : null,
        h("button.primary", { onclick: () => void play(true) }, pending && !pending.revealed ? "Reveal and seal" : "Seal orders"),
      ),
    );
    replace(seat, ...parts);
    if (current && watching === 0) editor.reset(current, mine.player, editor.orders);
  }

  // ---- treaties ----

  function renderPact(): void {
    const s = status;
    const mine = me();
    const key = mine && s ? JSON.stringify([address(), mine.player, s.treaties, s.offers, s.players.length]) : "";
    if (key === pactKey) return;
    pactKey = key;
    // Realms before world/v4 have no treaties.
    if (!s || !mine || !s.treaties) {
      replace(pact);
      return;
    }
    const r = relations(s, mine.player);
    const row = (text: (string | HTMLElement)[], ...buttons: HTMLElement[]) => h("div.pact-row", h("span", ...text), ...buttons);
    const choose = h("select", ...r.open.map((p) => h("option", { value: String(p) }, names(p))));
    replace(
      pact,
      h("div.group-title", "Treaties"),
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
      ...r.outgoing.map((p) =>
        row([dot(playerColor(p)), names(p), h("span.muted", " · offer sent")], h("button.chip", { onclick: () => void treaty("Cancel", p, "Offer withdrawn.") }, "Withdraw")),
      ),
      r.open.length ? h("div.pact-row", choose, h("button.chip", { onclick: () => void treaty("Propose", Number(choose.value), "Offer sent.") }, "Offer peace")) : null,
    );
  }

  async function treaty(func: "Propose" | "Cancel", other: number, done: string): Promise<void> {
    pactKey = "";
    await send(func, [String(other)], 20_000_000, done);
  }

  // ---- past seasons and badges ----

  const medal = (rank: number) => ["🏆", "🥈", "🥉"][rank - 1] ?? "🎖";

  // renderHonors shows the last seasons and the badges of the connected
  // address. Realms before world/v4 have neither, and show nothing.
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
    if (!past.length && !mine.length) {
      replace(honors);
      return;
    }
    replace(
      honors,
      h("div.group-title", "Past seasons", external(gnowebUrl(config.world, "badges"), "Badges")),
      mine.length ? h("p", "Your badges: ", ...mine.map(([season, rank, score]) => h("span.badge", { title: `Rank ${rank}, ${score} points` }, `${medal(rank)} S${season}`))) : null,
      ...past.slice(0, 3).map((r) =>
        h(
          "div.pact-row",
          h("span", external(gnowebUrl(config.world, `season/${r.season}`), `Season ${r.season}`), h("span.muted", ` · ${r.turns} turns`)),
          h("span.muted", `won by ${r.winner === address() ? "you" : r.leader}, ${r.score} pts`),
        ),
      ),
    );
  }

  async function connectAndRefresh(): Promise<void> {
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

  async function send(func: string, args: string[], gas: number, done: string): Promise<boolean> {
    try {
      replace(seat, h("span.spinner"), " Confirm in Adena…");
      await call(config.world, func, args, gas);
      toast(done, "ok");
      return true;
    } catch (err) {
      toast(err instanceof WalletError ? err.message : (err as Error).message, "error", 7000);
      return false;
    } finally {
      seatKey = "";
      await refresh();
    }
  }

  // armyPicker lets a newcomer swap in unit types that plugins added, one
  // per class. Without plugin units there is nothing to choose.
  function armyPicker(): HTMLElement | null {
    if (!unitTypes.some((u) => u.plugin)) return null;
    return h(
      "div.army",
      h("div.group-title", "Your army", external(gnowebUrl(config.world, "plugins"), "Plugins")),
      ...classes.map((c, k) => {
        const ids = unitTypes.flatMap((u, id) => (u.cls === k ? [id] : []));
        const select = h(
          "select",
          { onchange: () => (army[k] = Number(select.value)) },
          ...ids.map((id) => {
            const u = unitTypes[id];
            return h("option", { value: String(id), selected: id === army[k] }, `${u.name} · ${u.attack}/${u.defense} · ${u.cost}g`);
          }),
        );
        return h("div.pact-row", h("span.muted", c.name), select);
      }),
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
    const pending = readSealed(s, who, open - 1);
    const reveal = pending && !pending.revealed ? pending : undefined;
    let hash = "";
    let next: Sealed | undefined;
    if (seal) {
      next = { orders: format(editor.orders), salt: newSalt() };
      hash = await commitment(s.scope, open, mine.player, next.orders, next.salt);
    }
    // The orders are stored before sending, so a closed tab cannot lose them.
    if (next) writeSealed(s, who, open, next);
    const ok = await send("Play", [String(open), hash, reveal?.orders ?? "", reveal?.salt ?? ""], 80_000_000, seal ? `Orders for turn ${open} sealed.` : "Orders revealed.");
    if (ok) {
      if (reveal) writeSealed(s, who, open - 1, { ...reveal, revealed: true });
      editor.orders = [];
    } else if (next) {
      localStorage.removeItem(sealedKey(s, who, open));
    }
    renderSeat(true);
  }

  const stopAccount = onAccount(() => {
    editor.orders = [];
    renderStandings();
    renderSeat(true);
    renderPact();
    void renderHonors();
  });

  try {
    await refresh();
  } catch (err) {
    stopAccount();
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
        h("a.button.primary", { href: "#/arena" }, "Play a quick battle"),
        starting ? h("button", { onclick: () => location.reload() }, "Check again") : null,
      ),
    );
    return () => {};
  }
  const clockTimer = window.setInterval(tick, 1000);
  const pollTimer = window.setInterval(() => {
    if (alive && !busy) void refresh();
  }, 20_000);
  tick();

  const requested = args[0] === "turn" ? Number(args[1]) : 0;
  if (requested > 0 && status && requested <= status.resolved) void watch(requested);
  else log.clear(status && status.resolved > 0 ? "Pick a turn above to watch it, step by step." : "No turn has been resolved yet this season.");

  return () => {
    alive = false;
    clearInterval(clockTimer);
    clearInterval(pollTimer);
    stopAccount();
    player.skip();
    host.dispose();
  };
}

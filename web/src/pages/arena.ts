// Quick mode: one person against three house bots, twelve turns. Every turn
// is a free query (arena Simulate); one transaction records the battle.
//
// The screen is a game HUD over the map: a top bar with the stats and the
// turn status, a rail of drawers on the right, a bar for the tapped hex at the
// bottom, and End turn in the corner.

import { arena, type ArenaTurn } from "../chain/realms.ts";
import { ChainError } from "../chain/rpc.ts";
import { builtin, slowAfterMs, when } from "../chain/snapshot.ts";
import { call, hasWallet, WalletError } from "../chain/wallet.ts";
import { config, gnowebUrl } from "../config.ts";
import { isFight, type GameEvent, type Step } from "../game/events.ts";
import { chosenFaction, emblem, guards, seating } from "../game/factions.ts";
import { grid } from "../game/hex.ts";
import { format, joinMoves, parse, splitMoves } from "../game/orders.ts";
import { seasonForSeed, seasonNames } from "../game/seasons.ts";
import { Building, setSeatColors } from "../game/rules.ts";
import { addSummary, emptySummary, summarize, type TurnSummary } from "../game/summary.ts";
import { decodeHex, type Board } from "../game/world.ts";
import { CommandBar } from "../ui/bar.ts";
import { BoardHost } from "../ui/board.ts";
import { Coach } from "../ui/coach.ts";
import { fightCard } from "../ui/fightcard.ts";
import { external, h, replace, toast } from "../ui/dom.ts";
import { icon, unitIcons } from "../ui/icons.ts";
import { hudTop, rail, trackTop } from "../ui/hud.ts";
import { openHowTo, openSettings, sheet } from "../ui/menus.ts";
import { resultScreen } from "../ui/result.ts";
import { FallbackTag } from "../ui/fallback.ts";
import { playRecorded } from "../ui/recorded.ts";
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

const retryMs = 15_000;

export async function arenaPage(root: HTMLElement, args: string[]): Promise<() => void> {
  const seed = args[0] || dailySeed();
  let moves = splitMoves(args[1] ?? "");
  let sim: ArenaTurn | undefined;
  let board: Board | undefined;
  let busy = false;
  // Totals for the result screen, kept only when the battle is played from
  // its first turn in this page.
  let totals: TurnSummary | null = moves.length === 0 ? emptySummary() : null;
  let turnsDone = 0; // turns ended in this page, for the tutorial

  const seats = seating(chosenFaction());
  setSeatColors(seats.map((f) => f.color));
  const names = (p: number) => (p === you ? "You" : p === 0 ? "Neutral guards" : (seats[p - 1]?.name.split(" ")[0] ?? `Bot ${p}`));

  const host = await BoardHost.create();
  const time = seasonForSeed(seed);
  host.season(time);
  host.setNames(names);
  const log = new TurnLog("Your turns will be told here.");
  log.me = you;
  const player = new TurnPlayer(host, log);
  player.me = you;
  const bar = new CommandBar(host);
  host.onPick = (tile) => {
    if (!busy) sfx("tap");
    bar.pick(tile);
  };
  host.onRemount = () => bar.render();
  log.onFocus = (tile) => host.view.focus(tile);

  // Top bar.
  const goldChip = h("span.chip-stat", { title: "Gold left this turn" });
  const turnChip = h("span.chip-stat", { title: `Turn · ${seasonNames[time]} on this map` });
  const scoreChip = h("span.chip-stat", { title: "Your score" });
  const rankChip = h("span.chip-stat", { title: "Your place" });
  const status = h("div.hud-status");
  const top = hudTop(() => pause(), [emblem(seats[0], 30), goldChip, turnChip, scoreChip, rankChip], status);
  const side = rail({
    home: () => {
      const keep = board?.tiles.findIndex((t) => t.owner === you && t.building === Building.Keep) ?? -1;
      if (keep >= 0) host.view.flyTo(keep);
    },
    standings: () => drawer("standings"),
    log: () => drawer("log"),
    logLabel: "Turn log",
    pacts: () => toast("Treaties are part of the season world."),
  });
  side.pacts.classList.add("off");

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
  const cards = h("div.cards");
  const banner = h("div.turn-summary");
  bar.onSuggest = () => suggest();

  const stage = h(
    "section.screen.game",
    host.el,
    top,
    side.el,
    cards,
    banner,
    drawers.standings,
    drawers.log,
    h("div.hud-bottom", bar.el, h("div.hud-act", bar.tools, endButton)),
  );
  replace(root, stage);
  host.dock(true);
  host.cover(top, side.el);
  trackTop(stage, top);
  host.reserve({ bottom: matchMedia("(max-width: 520px)").matches ? 150 : 104 });

  function url(): string {
    return moves.length ? `#/arena/${seed}/${joinMoves(moves)}` : `#/arena/${seed}`;
  }

  // say puts a line in the top bar; with no text it tells what to do next.
  function say(text: string | null, spin = false, action?: HTMLElement): void {
    status.title = "";
    if (text) {
      replace(status, spin ? h("span.spinner") : null, h("b", text), action);
      return;
    }
    const n = bar.orders.length;
    if (sim?.over) replace(status, icon("crown"), h("b", "The battle is over"));
    else if (n) {
      status.title = "End the turn when you are ready";
      replace(status, icon("check"), h("b", `${n} order${n === 1 ? "" : "s"} planned`));
    } else {
      status.title = "Tap your troops or your keep";
      replace(status, icon("play"), h("b", "Your turn"));
    }
  }

  // failure words a failed Simulate: a slow testnet, or the chain's reason.
  function failure(what: string, err: unknown): string {
    if (err instanceof ChainError && err.network) return `Onyx testnet did not answer, so we could not ${what}.`;
    return `Could not ${what}: ${(err as Error).message}`;
  }

  function setBusy(on: boolean, text = ""): void {
    busy = on;
    bar.enabled = !on;
    bar.el.classList.toggle("off", on);
    endButton.disabled = on || !!sim?.over;
    say(on ? text : null, on);
  }

  function renderStats(): void {
    if (!sim || !board) return;
    const me = sim.players.find((p) => p.player === you);
    const income = board.players[you - 1]?.income ?? 0;
    replace(goldChip, icon("gold"), h("b", String(bar.gold)), income ? h("span.plus", `+${income}`) : null);
    showTurn(sim);
    replace(scoreChip, icon("score"), h("b", String(me?.score ?? 0)));
    replace(rankChip, icon("rank"), h("b", places[sim.rank] ?? "–"));
    replace(count, bar.orders.length ? String(bar.orders.length) : "");
    if (!busy) say(null);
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

  // showTurn moves the turn counter on as soon as a result arrives, before
  // the turn has played on the map.
  function showTurn(t: ArenaTurn): void {
    replace(turnChip, icon("turn"), h("b", t.over ? "end" : `${t.turn + 1}/${t.turns}`), icon(time));
  }

  // ---- turn results ----

  // A fight card waits its time, or less if the person skips.
  let skipWait: (() => void) | null = null;
  const wait = (ms: number) =>
    new Promise<void>((ok) => {
      const done = () => {
        clearTimeout(timer);
        skipWait = null;
        ok();
      };
      const timer = setTimeout(done, ms);
      skipWait = done;
    });
  player.onSkip = () => {
    skipWait?.();
    replace(cards);
  };
  player.onFight = async (step: Step, speed: number) => {
    for (const ev of step.events) {
      if (!isFight(ev) || !ev.sides?.some((side) => side.player === you)) continue;
      const card = fightCard(ev, { me: you, names, faction: (p) => seats[p - 1], board: step.before, speed });
      replace(cards, card.el);
      await wait(card.ms);
      card.el.classList.add("out");
      await wait(220 / speed);
      card.el.remove();
    }
  };

  // showSummary tells what the turn meant for the player, in one line.
  function showSummary(turn: number, t: TurnSummary): void {
    const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const parts: string[] = [];
    if (t.taken) parts.push(`took ${plural(t.taken, "hex", "hexes")}`);
    if (t.lost) parts.push(`lost ${plural(t.lost, "hex", "hexes")}`);
    if (t.won + t.beaten) parts.push(`won ${t.won} of ${plural(t.won + t.beaten, "fight")}`);
    if (t.recruited) parts.push(`trained ${t.recruited}`);
    if (t.built) parts.push(`built ${plural(t.built, "building")}`);
    if (t.rejected) parts.push(`${plural(t.rejected, "order")} refused`);
    const line = parts.length ? `You ${parts.join(", ")}.` : "A quiet turn for you.";
    const chip = (name: Parameters<typeof icon>[0], v: number, title: string) =>
      v ? h("span.sum-chip", { class: v > 0 ? "up" : "down", title }, icon(name), `${v > 0 ? "+" : ""}${v}`) : null;
    replace(
      banner,
      h("b.sum-title", `Turn ${turn}`),
      h("span.sum-line", line),
      h("span.sum-chips", chip("score", t.score, "Score this turn"), chip("plain", t.taken - t.lost, "Hexes"), chip("gold", t.gold, "Gold"), t.fallen ? h("span.sum-chip.down", { title: "Troops lost" }, icon(unitIcons[0]), `−${t.fallen}`) : null),
    );
    banner.classList.remove("on");
    void banner.offsetWidth;
    banner.classList.add("on");
    clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => banner.classList.remove("on"), 5200);
  }
  let bannerTimer = 0;
  banner.addEventListener("click", () => banner.classList.remove("on"));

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

  // settle shows a turn's result; the last one opens the result screen after
  // a moment on the final map (longer on a fresh page, while the camera flies in).
  function settle(next: ArenaTurn, fresh = false): void {
    sim = next;
    board = decodeHex(next.after);
    history.replaceState(null, "", url());
    bar.reset(board, you);
    setBusy(false);
    renderStats();
    if (next.over) window.setTimeout(finished, fresh ? 3000 : 900);
  }

  function suggest(): void {
    if (!sim?.suggest || busy) return;
    bar.set(parse(sim.suggest));
    sfx("order");
    toast("A house bot planned your turn. Change it or end the turn.");
  }

  // ---- while the testnet is slow ----

  // After slowAfterMs without an answer, a recorded battle plays behind the
  // loading screen, under a tag that says so. The chain keeps being asked; as
  // soon as it answers, the recorded battle stops and the real one opens.
  const tag = new FallbackTag();
  let recording: Promise<void> | null = null;
  let recordingOn = false;
  let down = false; // the chain has failed to answer: the tag says so
  let alive = true; // the page is still open
  let retry = 0; // the timer of the next try after a failed one

  function recordedTag(b: Awaited<ReturnType<typeof builtin>>["battle"]): void {
    const why = down ? "Onyx testnet is not answering" : "Onyx testnet is slow";
    const hold = down ? "Showing it until the chain answers." : "Your battle opens as soon as the chain answers.";
    if (b.record) {
      tag.set(
        h("b", why),
        " — watching a recorded on-chain battle (",
        external(gnowebUrl(config.arena, `game/${b.record.id}`), `battle #${b.record.id}`),
        `, tx ${b.record.tx.slice(0, 8)}…). ${hold}`,
      );
    } else {
      tag.set(h("b", why), ` — watching a real battle captured from the arena realm (${when(b.at)}), not yet recorded on chain. ${hold}`);
    }
  }

  // A recorded battle is nobody's own: every seat is named by its faction.
  const recordedNames = (p: number) => (p === 0 ? "Neutral guards" : (seats[p - 1]?.name.split(" ")[0] ?? `Bot ${p}`));

  function showRecorded(): void {
    if (!alive) return;
    if (recording) {
      void builtin().then((m) => recordingOn && recordedTag(m.battle));
      return;
    }
    recordingOn = true;
    recording = (async () => {
      let b;
      try {
        b = (await builtin()).battle;
      } catch {
        recordingOn = false;
        return; // no snapshot: the loading screen stays
      }
      if (!recordingOn) return;
      recordedTag(b);
      host.season(seasonForSeed(b.seed));
      host.setNames(recordedNames);
      while (recordingOn) {
        await playRecorded(host, player, b, recordedNames, () => !recordingOn);
      }
    })();
  }

  // stopRecorded ends the recorded battle and waits until it has let go of the board.
  async function stopRecorded(): Promise<void> {
    if (!recording) return;
    recordingOn = false;
    tag.clear();
    player.skip();
    await recording;
    recording = null;
    host.season(time);
    host.setNames(names);
    log.clear("Your turns will be told here.");
  }

  // load opens the battle. While the testnet does not answer it tries again
  // every retryMs, so the page needs no click to recover.
  async function load(): Promise<void> {
    clearTimeout(retry);
    setBusy(true, "Reading the battle from the chain…");
    const slow = window.setTimeout(showRecorded, slowAfterMs);
    try {
      const next = await arena.simulate(seed, joinMoves(moves)).finally(() => clearTimeout(slow));
      down = false;
      await stopRecorded();
      if (!alive) return;
      const first = decodeHex(next.after);
      host.anchor(first.tiles.findIndex((t) => t.owner === you && t.building === Building.Keep));
      host.show(first);
      settle(next, true);
      if (next.before && moves.length) {
        replace(lastTurn, h("button.chip", { onclick: () => void watchLast(next) }, `▶ Watch turn ${moves.length}`));
      }
      if (!moves.length && !localStorage.getItem("hexhold:tutorial")) tutorial(first);
    } catch (err) {
      if (!alive) return;
      const again = h("button.link", { onclick: () => void load() }, "Try now");
      if (err instanceof ChainError && err.network) {
        // No answer at all: the recorded battle plays instead of a dead page.
        down = true;
        showRecorded();
        say("Onyx testnet is not answering, retrying…", true, again);
        retry = window.setTimeout(() => void load(), retryMs);
        return;
      }
      await stopRecorded();
      setBusy(false);
      endButton.disabled = true; // there is no battle to play
      say(failure("load the battle", err), false, again);
    }
  }

  // tutorial walks a first battle through one turn with coach marks.
  function tutorial(start: Board): void {
    const keep = start.tiles.findIndex((t) => t.owner === you && t.building === Building.Keep);
    if (keep < 0) return;
    const onMap = (tile: number): [number, number] | null => {
      const p = host.view.screenOf(tile);
      const r = host.el.getBoundingClientRect();
      return p ? [r.left + p[0], r.top + p[1]] : null;
    };
    const has = (kind: string) => bar.orders.some((o) => o.kind === kind);
    const atKeep = () => bar.current === keep;
    const goal = () => bar.goals(keep).find((t) => !t.foe)?.tile ?? -1;
    const coach = new Coach(
      [
        { text: "These are your troops, at your keep. Tap them.", at: () => onMap(keep), done: atKeep },
        {
          text: "The glowing hexes are where they can march. Tap one to send them.",
          at: () => (atKeep() ? onMap(goal()) : onMap(keep)),
          done: () => has("M"),
        },
        {
          text: "Your keep trains new troops. Tap a soldier to recruit one; the coin is its price.",
          at: () => (atKeep() ? stage.querySelector<HTMLElement>(".bar .act") : onMap(keep)),
          done: () => has("R"),
        },
        { text: "Done for this turn? Everyone moves at once when you end it.", at: () => endButton, done: () => turnsDone > 0 && !busy },
        {
          text: "Hexes you hold score every turn; the gold ones and the crown in the middle score more. Red hexes are attacks, and they show your chance to win. 11 turns to go!",
          at: () => null,
        },
      ],
      () => localStorage.setItem("hexhold:tutorial", "done"),
    );
    stage.append(coach.el);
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
    banner.classList.remove("on");
    const orders = format(bar.orders);
    const next = [...moves, orders];
    bar.deselect();
    host.view.setPlan([], you);
    setBusy(true, `Gno is resolving turn ${next.length}…`);
    let result: ArenaTurn;
    // The turn is a free query on a public node: when it is slow, say so.
    const slow = window.setTimeout(() => busy && say(`Onyx testnet is slow — still resolving turn ${next.length}…`, true), slowAfterMs);
    try {
      result = await arena.simulate(seed, joinMoves(next));
      clearTimeout(slow);
    } catch (err) {
      clearTimeout(slow);
      setBusy(false);
      bar.render();
      say(failure(`resolve turn ${next.length}; your orders are kept`, err), false, h("button.link", { onclick: () => void endTurn() }, "Try again"));
      return;
    }
    moves = next;
    sim = result;
    showTurn(result);
    replace(count, "");
    say(`Turn ${moves.length}`, false, h("button.link", { onclick: () => player.skip() }, "Skip"));
    replace(lastTurn, h("button.chip", { onclick: () => void watchLast(result) }, `▶ Watch turn ${moves.length} again`));
    const before = decodeHex(result.before!);
    const after = decodeHex(result.after);
    await player.play(`Turn ${moves.length}`, before, result.events, names, after);
    const sum = summarize(result.events as GameEvent[], you, before, after);
    if (totals) addSummary(totals, sum);
    turnsDone++;
    showSummary(moves.length, sum);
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
    const fallen = me.hexes === 0;
    sfx(!fallen && sim.rank === 1 ? "win" : "lose");
    const record = (box: HTMLElement): HTMLElement => {
      const button = () => h("button.btn-wood", { onclick: () => void go() }, icon("chain"), h("span", "Record on chain"));
      const go = async () => {
        if (!hasWallet()) {
          replace(box, h("p.muted", "Recording needs the ", external("https://adena.app", "Adena wallet"), ` on ${config.chainName}. The link already replays this exact battle.`));
          return;
        }
        replace(box, h("span.spinner"), " Confirm the transaction in Adena…");
        try {
          const sent = await call(config.arena, "Record", [seed, joinMoves(moves)], 300_000_000);
          const id = /\((\d+) int\)/.exec(sent.result)?.[1];
          replace(
            box,
            h("p.ok", id ? `Recorded as battle #${id}.` : "Recorded on chain."),
            external(gnowebUrl(config.arena, id ? `game/${id}` : ""), id ? "See the official replay" : "See the arena on gnoweb"),
            h("p.muted.small", `Transaction ${sent.hash}`),
          );
        } catch (err) {
          replace(box, h("p.error", err instanceof WalletError ? err.message : `Recording failed: ${(err as Error).message}`), button());
        }
      };
      return h("div", button(), h("p.muted.small", "Optional: one testnet transaction makes this the official replay on Gno.land."));
    };
    const standings = [...sim.players].sort((a, b) => b.score - a.score || b.hexes - a.hexes);
    const screen = resultScreen({
      place: sim.rank,
      fallen,
      turns: sim.turns,
      seed,
      score: me.score,
      hexes: me.hexes,
      gold: me.gold,
      totals,
      standings,
      me: you,
      faction: (p) => seats[p - 1] ?? guards,
      names,
      link: location.href.split("#")[0] + url(),
      map: host.view.snapshot(),
      again: `#/arena/${randomSeed()}`,
      record,
      watch: () => void watchAll(),
    });
    stage.append(screen.el);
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

  void load(); // not awaited: the page can be left while the chain is slow

  return () => {
    alive = false;
    clearTimeout(retry);
    recordingOn = false;
    player.skip();
    tag.dispose();
    window.removeEventListener("keydown", keys);
    setSeatColors(null);
    host.dispose();
    document.querySelector(".sheet")?.remove();
  };
}

// The title screen. Behind it plays a real turn from the chain: the latest
// resolved turns of the season world, or, if the world cannot be read, a
// quick battle played by the house bots.

import { arena, nextEpoch, world, type WorldReplay, type WorldStatus } from "../chain/realms.ts";
import { ChainError } from "../chain/rpc.ts";
import { builtin, remember, slowAfterMs, snapshot, when } from "../chain/snapshot.ts";
import { config } from "../config.ts";
import { isFight, Kind, type GameEvent } from "../game/events.ts";
import { joinMoves } from "../game/orders.ts";
import { seasonForSeed, seasonOf } from "../game/seasons.ts";
import { decodeHex } from "../game/world.ts";
import { BoardHost } from "../ui/board.ts";
import { clock, h, replace } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import { openHowTo, openSettings } from "../ui/menus.ts";
import { playRecorded } from "../ui/recorded.ts";
import { setMapSounds, sfx } from "../ui/sfx.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

function summary(events: GameEvent[]): string {
  const fights = events.filter(isFight).length;
  const taken = events.filter((e) => e.kind === Kind.Captured).length;
  const parts = [`${fights} ${fights === 1 ? "fight" : "fights"}`, `${taken} ${taken === 1 ? "hex" : "hexes"} taken`];
  return parts.join(", ");
}

// wordmark is the game's title, drawn as a hex badge and lettering.
export function wordmark(): HTMLElement {
  return h(
    "div.wordmark",
    h("span.wordmark-hex", icon("swords")),
    h("h1", "Hexhold"),
    h("p.wordmark-sub", "the war table of the Gnome Tavern"),
  );
}

export async function landingPage(root: HTMLElement): Promise<() => void> {
  const host = await BoardHost.create();
  host.view.setAutoRotate(true);
  setMapSounds(false); // the replay behind the title plays in silence
  const log = new TurnLog("");
  const player = new TurnPlayer(host, log);
  const live = h("div.live-chip");
  const caption = h("div.title-caption");
  let alive = true;
  let timer = 0;

  const menu = h(
    "div.title-menu",
    wordmark(),
    h(
      "div.title-modes",
      h("a.btn-play", { href: "#/play/quick", onclick: () => sfx("tap") }, icon("swords"), h("span.mode-label", "Quick battle", h("small", "No wallet · instant turns"))),
      h("a.btn-wood", { href: "#/world", onclick: () => sfx("tap") }, icon("globe"), h("span.mode-label", "Season world", h("small", "Adena wallet · 15-minute turns"))),
    ),
    h(
      "div.title-row",
      h("button.btn-wood", { onclick: () => openHowTo() }, icon("help"), h("span", "How to play")),
      h("button.btn-wood", { onclick: () => openSettings() }, icon("settings"), h("span", "Settings")),
    ),
  );
  replace(root, h("section.screen.title", host.el, h("div.vignette"), menu, h("div.title-foot", live, caption)));

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // What plays behind the title: the newest turns of the season world. They
  // come from the chain ("live"), or, while it is slow or down, from a
  // snapshot of it, which the chip says in so many words.
  interface Feed {
    status: WorldStatus;
    replays: WorldReplay[];
    state?: string; // the map, when the season has no resolved turn yet
    at: number;
    live: boolean;
  }
  let feed: Feed | null = null;
  let down = false; // the chain has failed to answer

  function showStatus(): void {
    if (!alive || !feed) return;
    const s = feed.status;
    live.classList.toggle("stale", !feed.live);
    if (feed.live) {
      const left = nextEpoch(s) - Date.now() / 1000;
      replace(
        live,
        h("span.pulse"),
        `Live on ${config.chainName} · season ${s.season} · turn ${s.resolved}/${s.turns}`,
        h("span.dim", left > 0 ? ` · next in ${clock(left)}` : " · next turn starting"),
      );
    } else {
      replace(
        live,
        h("span.pulse.off"),
        `Snapshot from ${when(feed.at)} · season ${s.season} · turn ${s.resolved}/${s.turns}`,
        h("span.dim", down ? ` · ${config.chainName} is not answering, retrying…` : " · live data loading…"),
      );
    }
  }

  async function readLive(): Promise<Feed | null> {
    const s = await world.status();
    if (s.starting) return null;
    const replays: WorldReplay[] = [];
    for (let t = Math.max(1, s.resolved - 2); t <= s.resolved; t++) replays.push(await world.replay(t));
    const state = s.resolved === 0 ? await world.state() : undefined;
    const at = Math.floor(Date.now() / 1000);
    if (replays.length) remember("title", { at, status: s, replays });
    return { status: s, replays, state, at, live: true };
  }

  // playFeed plays the feed's turns again and again; when a better feed
  // arrives it starts over with it at the end of the turn.
  async function playFeed(): Promise<void> {
    while (alive && feed) {
      const f = feed;
      const s = f.status;
      const names = (p: number) => s.players[p - 1]?.name ?? (p === 0 ? "Neutral guards" : `Player ${p}`);
      host.setNames(names);
      host.season(seasonOf(Math.max(1, s.resolved), s.turns));
      if (f.replays.length === 0) {
        if (f.state) host.show(decodeHex(f.state));
        replace(caption, `Season ${s.season} has just begun.`);
        while (alive && feed === f) await sleep(500);
        continue;
      }
      for (const r of f.replays) {
        if (!alive || feed !== f) break;
        replace(
          caption,
          f.live
            ? `Behind you: season ${s.season}, turn ${r.turn}, replayed from the chain (${summary(r.events)})`
            : `Behind you: season ${s.season}, turn ${r.turn}, replayed from a snapshot of the chain (${summary(r.events)})`,
          f.live && r.matches ? h("span.ok", " ✓") : null,
        );
        await player.play(`Turn ${r.turn}`, decodeHex(r.before), r.events, names);
        await sleep(2500);
      }
    }
  }

  // useSnapshot puts the saved (or built-in) snapshot up while the live read
  // goes on, and swaps to the live feed the moment it arrives. A read that
  // fails is tried again every twenty seconds.
  async function useSnapshot(first: Promise<Feed | null>): Promise<void> {
    const shown = await snapshot("title");
    feed = { status: shown.snap.status, replays: shown.snap.replays ?? [], at: shown.snap.at, live: false };
    showStatus();
    timer = window.setInterval(showStatus, 1000);
    void (async () => {
      let attempt = first;
      while (alive) {
        try {
          const f = await attempt;
          if (f) {
            feed = f;
            down = false;
            showStatus();
          }
          return;
        } catch {
          down = true;
          showStatus();
          await sleep(20_000);
          attempt = readLive();
        }
      }
    })();
    await playFeed();
  }

  // playArena is the fallback: the house bots play a battle among
  // themselves, one free query per turn.
  async function playArena(): Promise<void> {
    const names = (p: number) => (p === 0 ? "Neutral guards" : `Bot ${p}`);
    host.setNames(names);
    while (alive) {
      const seed = "showcase";
      host.season(seasonForSeed(seed));
      const moves: string[] = [];
      let turn = await arena.simulate(seed, "");
      host.show(decodeHex(turn.after));
      while (alive && !turn.over) {
        moves.push(turn.suggest ?? "");
        turn = await arena.simulate(seed, joinMoves(moves));
        replace(caption, `Behind you: house bots fight a quick battle, turn ${turn.turn} of ${turn.turns} (${summary(turn.events)})`);
        await player.play(`Turn ${turn.turn}`, decodeHex(turn.before!), turn.events, names, decodeHex(turn.after));
        await sleep(900);
      }
      await sleep(3000);
    }
  }

  // playRecordedBattle is the last resort: a battle recorded from the arena
  // realm, said to be one.
  async function playRecordedBattle(): Promise<void> {
    const { battle } = await builtin();
    live.classList.add("stale");
    replace(live, h("span.pulse.off"), `Recorded battle from ${when(battle.at)}`, h("span.dim", ` · ${config.chainName} is not answering`));
    const names = (p: number) => (p === 0 ? "Neutral guards" : `Bot ${p}`);
    host.setNames(names);
    host.season(seasonForSeed(battle.seed));
    replace(caption, battle.record
        ? `Behind you: arena battle #${battle.record.id}, recorded on chain, shown until the chain answers.`
        : "Behind you: a battle captured from the arena realm, shown until the chain answers.");
    while (alive) await playRecorded(host, player, battle, names, () => !alive);
  }

  void (async () => {
    const first = readLive();
    first.catch(() => {}); // seen below, or by useSnapshot
    const outcome = await Promise.race([first.then((f) => ({ f }), (err: unknown) => ({ err })), sleep(slowAfterMs).then(() => null)]);
    try {
      if (outcome && "f" in outcome && outcome.f) {
        feed = outcome.f;
        showStatus();
        timer = window.setInterval(showStatus, 1000);
        return await playFeed();
      }
      if (outcome === null || (outcome && "err" in outcome && outcome.err instanceof ChainError && outcome.err.network)) {
        down = outcome !== null;
        return await useSnapshot(first);
      }
      if (outcome && "f" in outcome) replace(live, "The season world starts in a minute or two");
      else replace(live, "The season world is not reachable right now");
    } catch {
      // no snapshot to show: try the arena below
    }
    try {
      await playArena();
    } catch {
      try {
        await playRecordedBattle();
      } catch (err) {
        if (alive) replace(caption, `Could not reach ${config.chainName}: ${(err as Error).message}`);
      }
    }
  })();

  return () => {
    alive = false;
    clearInterval(timer);
    player.skip();
    host.dispose();
    setMapSounds(true);
  };
}

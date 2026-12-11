// The title screen. Behind it plays a real turn from the chain: the latest
// resolved turns of the season world, or, if the world cannot be read, a
// quick battle played by the house bots.

import { arena, nextEpoch, world, type WorldStatus } from "../chain/realms.ts";
import { config } from "../config.ts";
import { isFight, Kind, type GameEvent } from "../game/events.ts";
import { joinMoves } from "../game/orders.ts";
import { seasonForSeed, seasonOf } from "../game/seasons.ts";
import { decodeHex } from "../game/world.ts";
import { BoardHost } from "../ui/board.ts";
import { clock, h, replace } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import { openHowTo, openSettings } from "../ui/menus.ts";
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
    h("a.btn-play", { href: "#/play", onclick: () => sfx("tap") }, icon("play"), h("span", "Play")),
    h(
      "div.title-row",
      h("button.btn-wood", { onclick: () => openHowTo() }, icon("help"), h("span", "How to play")),
      h("button.btn-wood", { onclick: () => openSettings() }, icon("settings"), h("span", "Settings")),
    ),
  );
  replace(root, h("section.screen.title", host.el, h("div.vignette"), menu, h("div.title-foot", live, caption)));

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function showStatus(s: WorldStatus): void {
    const tick = () => {
      if (!alive) return;
      const left = nextEpoch(s) - Date.now() / 1000;
      replace(
        live,
        h("span.pulse"),
        `Live on ${config.chainName} · season ${s.season} · turn ${s.resolved}/${s.turns}`,
        h("span.dim", left > 0 ? ` · next in ${clock(left)}` : " · next turn starting"),
      );
    };
    tick();
    timer = window.setInterval(tick, 1000);
  }

  async function playWorld(): Promise<boolean> {
    const s = await world.status();
    if (s.starting) return false;
    showStatus(s);
    const names = (p: number) => s.players[p - 1]?.name ?? (p === 0 ? "Neutral guards" : `Player ${p}`);
    host.setNames(names);
    host.season(seasonOf(Math.max(1, s.resolved), s.turns));
    if (s.resolved === 0) {
      host.show(decodeHex(await world.state()));
      replace(caption, `Season ${s.season} has just begun.`);
      return true;
    }
    const first = Math.max(1, s.resolved - 2);
    const turns = [];
    for (let t = first; t <= s.resolved; t++) turns.push(await world.replay(t));
    while (alive) {
      for (const r of turns) {
        if (!alive) return true;
        replace(
          caption,
          `Behind you: season ${s.season}, turn ${r.turn}, replayed from the chain (${summary(r.events)})`,
          r.matches ? h("span.ok", " ✓") : null,
        );
        await player.play(`Turn ${r.turn}`, decodeHex(r.before), r.events, names);
        await sleep(2500);
      }
    }
    return true;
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

  void (async () => {
    try {
      if (await playWorld()) return;
      replace(live, "The season world starts in a minute or two");
    } catch {
      replace(live, "The season world is not reachable right now");
    }
    try {
      await playArena();
    } catch (err) {
      if (alive) replace(caption, `Could not reach ${config.chainName}: ${(err as Error).message}`);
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

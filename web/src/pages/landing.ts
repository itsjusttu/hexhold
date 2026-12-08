// The landing page plays a real turn from the chain behind the title: the
// latest resolved turn of the season world, or, if the world cannot be read,
// a quick battle played by the house bots.

import { arena, nextEpoch, world, type WorldStatus } from "../chain/realms.ts";
import { config, gnowebUrl } from "../config.ts";
import { isFight, Kind, type GameEvent } from "../game/events.ts";
import { joinMoves } from "../game/orders.ts";
import { decodeHex } from "../game/world.ts";
import { BoardHost } from "../ui/board.ts";
import { clock, external, h, replace } from "../ui/dom.ts";
import { TurnLog, TurnPlayer } from "../ui/turn.ts";

function summary(events: GameEvent[]): string {
  const fights = events.filter(isFight).length;
  const taken = events.filter((e) => e.kind === Kind.Captured).length;
  const parts = [`${fights} ${fights === 1 ? "fight" : "fights"}`, `${taken} ${taken === 1 ? "hex" : "hexes"} changed hands`];
  return parts.join(", ");
}

export async function landingPage(root: HTMLElement): Promise<() => void> {
  const host = await BoardHost.create();
  host.view.setAutoRotate(true);
  const log = new TurnLog("");
  const player = new TurnPlayer(host, log);
  const live = h("div.live");
  const caption = h("div.caption");
  let alive = true;
  let timer = 0;

  const hero = h(
    "div.hero",
    h("h1", "Hexhold"),
    h("p.tagline", "A territory war on an island shared by everyone. Every battle is fought by an open engine on Gno.land, and anyone can replay it."),
    h(
      "div.cta",
      h("a.button.primary.big", { href: "#/arena" }, "Play a quick battle"),
      h("a.button.big", { href: "#/world" }, "Enter the season world"),
    ),
    h("p.cta-note", "Quick battles need no wallet: your first result is about a minute away."),
    h(
      "ul.points",
      h("li", h("b", "On chain."), " Turns are resolved by a deterministic Gno engine, a few hexes per transaction, cranked by anyone."),
      h("li", h("b", "Hidden orders."), " In the season world, orders are committed as hashes and revealed one epoch later."),
      h("li", h("b", "Replayable."), " Every turn is rebuilt from its inputs and checked against the stored hash."),
    ),
    live,
  );
  replace(root, h("section.stage.landing", host.el, hero, caption));
  host.cover(hero);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function showStatus(s: WorldStatus): void {
    const tick = () => {
      if (!alive) return;
      const left = nextEpoch(s) - Date.now() / 1000;
      const people = s.players.filter((p) => !p.bot).length;
      const bots = s.players.length - people;
      const who = people ? `${people} ${people === 1 ? "player" : "players"} and ${bots} house bots` : `${bots} house bots waiting for players`;
      replace(
        live,
        h("span.pulse"),
        `Live on ${config.chainName} · season ${s.season} · turn ${s.resolved} of ${s.turns} resolved · ${who} · `,
        left > 0 ? `next epoch in ${clock(left)}` : "next epoch starting",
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
    if (s.resolved === 0) {
      host.show(decodeHex(await world.state()));
      replace(caption, `Season ${s.season} has just begun. The first turn resolves soon.`);
      return true;
    }
    // Loop over the last few turns, newest last.
    const first = Math.max(1, s.resolved - 2);
    const turns = [];
    for (let t = first; t <= s.resolved; t++) turns.push(await world.replay(t));
    while (alive) {
      for (const r of turns) {
        if (!alive) return true;
        replace(
          caption,
          h("span", `Replaying season ${s.season}, turn ${r.turn}: ${summary(r.events)}. `),
          r.matches ? h("span.ok", "✓ matches the chain's hash. ") : null,
          h("a", { href: `#/world/turn/${r.turn}` }, "Watch it closely"),
          " · ",
          external(gnowebUrl(config.world, `turn/${r.turn}`), "on gnoweb"),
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
      const moves: string[] = [];
      let turn = await arena.simulate(seed, "");
      host.show(decodeHex(turn.after));
      while (alive && !turn.over) {
        moves.push(turn.suggest ?? "");
        turn = await arena.simulate(seed, joinMoves(moves));
        replace(caption, `A quick battle among house bots, turn ${turn.turn} of ${turn.turns}: ${summary(turn.events)}. `, h("a", { href: "#/arena" }, "Play one yourself"));
        await player.play(`Turn ${turn.turn}`, decodeHex(turn.before!), turn.events, names, decodeHex(turn.after));
        await sleep(900);
      }
      await sleep(3000);
    }
  }

  void (async () => {
    try {
      if (await playWorld()) return;
      replace(live, `The first season world starts in a minute or two; meanwhile, a quick battle.`);
    } catch {
      replace(live, `The season world is not reachable right now; showing a quick battle instead.`);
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
  };
}

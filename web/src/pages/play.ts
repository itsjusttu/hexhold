// After Play: choose a mode, then, for a quick battle, a faction.

import { world } from "../chain/realms.ts";
import { config } from "../config.ts";
import { chooseFaction, chosenFaction, emblem, factions } from "../game/factions.ts";
import { h, replace } from "../ui/dom.ts";
import { icon } from "../ui/icons.ts";
import { openSettings } from "../ui/menus.ts";
import { sfx } from "../ui/sfx.ts";
import { dailySeed, randomSeed } from "./arena.ts";

function screen(title: string, back: string, ...body: HTMLElement[]): HTMLElement {
  return h(
    "section.screen.table",
    h(
      "header.screen-head",
      h("a.iconbtn", { href: back, title: "Back", "aria-label": "Back" }, icon("back")),
      h("h2", title),
      h("button.iconbtn", { onclick: () => openSettings(), title: "Settings", "aria-label": "Settings" }, icon("settings")),
    ),
    h("div.screen-body", ...body),
  );
}

export async function playPage(root: HTMLElement, args: string[]): Promise<() => void> {
  if (args[0] === "quick") return factionPage(root);

  const live = h("span.mode-live", "Reading the live world…");
  replace(
    root,
    screen(
      "Choose a mode",
      "#/",
      h(
        "div.modes",
        h(
          "a.mode-card.quick",
          { href: "#/play/quick", onclick: () => sfx("tap") },
          h("div.mode-art", icon("swords")),
          h("h3", "Quick Battle"),
          h("p", "You against three house bots on a small island. 12 turns, about five minutes."),
          h("ul.mode-facts", h("li", icon("play"), "No wallet needed"), h("li", icon("turn"), "Instant turns")),
        ),
        h(
          "a.mode-card.season",
          { href: "#/world", onclick: () => sfx("tap") },
          h("div.mode-art", icon("globe")),
          h("h3", "Season World"),
          h("p", "One map shared by every player on Gno.land. A turn every 15 minutes, all day long."),
          h("ul.mode-facts", h("li", icon("chain"), "Plays with the Adena wallet"), h("li", live)),
        ),
      ),
    ),
  );

  let alive = true;
  world
    .status()
    .then((s) => {
      if (!alive) return;
      const people = s.players.filter((p) => !p.bot).length;
      replace(live, h("span.pulse"), s.starting ? "Season starting" : `Season ${s.season}, turn ${s.resolved}/${s.turns}, ${people} ${people === 1 ? "player" : "players"}`);
    })
    .catch(() => alive && replace(live, `${config.chainName} not reachable`));
  return () => {
    alive = false;
  };
}

async function factionPage(root: HTMLElement): Promise<() => void> {
  let mine = chosenFaction();
  let random = false;
  const cards = factions.map((f) =>
    h(
      "button.faction",
      {
        style: `--fc: ${f.color}`,
        onclick: () => {
          mine = f;
          sfx("tap");
          draw();
        },
      },
      emblem(f, 72),
      h("b", f.name),
      h("span.motto", f.motto),
    ),
  );
  const mapChoice = [
    h("button.seg", { onclick: () => setMap(false) }, icon("turn"), h("span", "Today's map")),
    h("button.seg", { onclick: () => setMap(true) }, icon("suggest"), h("span", "Random map")),
  ];
  const setMap = (r: boolean) => {
    random = r;
    sfx("tap");
    draw();
  };
  const go = h(
    "button.btn-play",
    {
      onclick: () => {
        chooseFaction(mine);
        sfx("turn");
        location.hash = `#/arena/${random ? randomSeed() : dailySeed()}`;
      },
    },
    icon("swords"),
    h("span", "To battle"),
  );
  const note = h("p.faction-note");
  function draw(): void {
    cards.forEach((c, k) => c.classList.toggle("on", factions[k] === mine));
    mapChoice.forEach((b, k) => b.classList.toggle("on", (k === 1) === random));
    note.textContent = random ? "A fresh island nobody has played yet." : "Everyone gets the same island today: compare your score.";
  }
  draw();
  replace(
    root,
    screen(
      "Choose your faction",
      "#/play",
      h("div.factions", ...cards),
      h("div.map-choice", h("div.segs", ...mapChoice), note),
      h("div.go-row", go),
    ),
  );
  return () => {};
}

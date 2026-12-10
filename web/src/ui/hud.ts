// The parts of the game HUD that every game screen shares: the top bar (menu,
// stats with the turn status under them, wallet) and the rail of drawers on
// the right edge, always in the same order.

import { h } from "./dom.ts";
import { icon, type IconName } from "./icons.ts";

export function hudTop(menu: () => void, stats: (HTMLElement | null)[], status: HTMLElement, ...right: HTMLElement[]): HTMLElement {
  return h(
    "header.hud-top",
    h("div.hud-left", h("button.iconbtn", { onclick: menu, title: "Menu", "aria-label": "Menu" }, icon("menu"))),
    h("div.hud-center", h("div.hud-stats", ...stats), status),
    h("div.hud-right", ...right),
  );
}

interface RailActions {
  home: () => void;
  standings: () => void;
  log: () => void;
  logLabel: string;
  pacts: () => void;
}

export interface Rail {
  el: HTMLElement;
  home: HTMLButtonElement;
  standings: HTMLButtonElement;
  log: HTMLButtonElement;
  pacts: HTMLButtonElement;
}

// rail builds the right-edge buttons: My realm, Standings, Replays or the turn
// log, Treaties. Labels show on hover.
export function rail(on: RailActions): Rail {
  const button = (name: IconName, label: string, click: () => void) =>
    h("button.iconbtn.rail-btn", { onclick: click, "aria-label": label, "data-label": label }, icon(name)) as HTMLButtonElement;
  const r = {
    home: button("keep", "My realm", on.home),
    standings: button("rank", "Standings", on.standings),
    log: button("log", on.logLabel, on.log),
    pacts: button("pact", "Treaties", on.pacts),
  };
  return { el: h("nav.hud-rail", r.home, r.standings, r.log, r.pacts), ...r };
}

// trackTop keeps --hud-top equal to the top bar's height, so cards and
// banners open just under it.
export function trackTop(stage: HTMLElement, top: HTMLElement): void {
  new ResizeObserver(() => stage.style.setProperty("--hud-top", `${top.offsetHeight}px`)).observe(top);
}

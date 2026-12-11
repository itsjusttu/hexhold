// The parts of the game HUD that every game screen shares: the top bar (menu,
// stats with the turn status under them, wallet) and the rail of drawers on
// the right edge, always in the same order.

import { h, replace } from "./dom.ts";
import { icon, type IconName } from "./icons.ts";
import { musicOn, setMusic, setSound, sfx, soundOn } from "./sfx.ts";

export function hudTop(menu: () => void, stats: (HTMLElement | null)[], status: HTMLElement, ...right: HTMLElement[]): HTMLElement {
  return h(
    "header.hud-top",
    h("div.hud-left", h("button.iconbtn", { onclick: menu, title: "Menu", "aria-label": "Menu" }, icon("menu")), soundButton(), musicButton()),
    h("div.hud-center", h("div.hud-stats", ...stats), status),
    h("div.hud-right", ...right),
  );
}

// switchButton turns sound or music on and off, and follows the choice made
// elsewhere (Settings).
function switchButton(what: string, get: () => boolean, set: (on: boolean) => void, on: IconName, off: IconName): HTMLElement {
  const b = h("button.iconbtn.sound-btn");
  const draw = () => {
    if (!b.isConnected && b.dataset.shown) return window.removeEventListener("hexhold:sound", draw);
    if (b.isConnected) b.dataset.shown = "1";
    const now = get();
    replace(b, icon(now ? on : off));
    b.title = `${what} ${now ? "on" : "off"}`;
    b.setAttribute("aria-label", b.title);
    b.setAttribute("aria-pressed", String(now));
    b.classList.toggle("off", !now);
  };
  b.onclick = () => {
    set(!get());
    sfx("tap");
  };
  window.addEventListener("hexhold:sound", draw);
  draw();
  return b;
}

const soundButton = () => switchButton("Sound", soundOn, setSound, "sound", "mute");
const musicButton = () => switchButton("Music", musicOn, setMusic, "music", "nomusic");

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

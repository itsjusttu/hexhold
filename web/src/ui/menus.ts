// Menus shared by every screen: a modal sheet, Settings and How to play.

import { classes } from "../game/rules.ts";
import { setViewPreference, viewPreference } from "./board.ts";
import { h } from "./dom.ts";
import { icon, unitIcons } from "./icons.ts";
import { musicOn, setMusic, setSound, sfx, soundOn } from "./sfx.ts";
import { webglAvailable } from "../render/view.ts";

// sheet opens a modal card; it closes on the × button, Escape or a click
// outside the card, and returns its close function.
export function sheet(title: string, ...body: (Node | string | null)[]): () => void {
  const card = h("div.sheet-card", { role: "dialog", "aria-label": title });
  const back = h("div.sheet", card);
  const close = () => {
    back.remove();
    window.removeEventListener("keydown", keys);
  };
  const keys = (e: KeyboardEvent) => e.key === "Escape" && close();
  card.append(
    h("div.sheet-head", h("h2", title), h("button.iconbtn", { onclick: close, title: "Close", "aria-label": "Close" }, icon("close"))),
    ...body.filter((b): b is Node | string => b !== null),
  );
  back.addEventListener("click", (e) => e.target === back && close());
  window.addEventListener("keydown", keys);
  document.body.append(back);
  return close;
}

function toggle(label: string, options: { value: string; text: string; icon: Parameters<typeof icon>[0] }[], current: string, set: (v: string) => void): HTMLElement {
  const buttons = options.map((o) =>
    h("button.seg", { class: o.value === current ? "on" : undefined, onclick: () => pick(o.value) }, icon(o.icon), h("span", o.text)),
  );
  const pick = (v: string) => {
    buttons.forEach((b, k) => b.classList.toggle("on", options[k].value === v));
    set(v);
  };
  return h("div.setting", h("span.setting-label", label), h("div.segs", ...buttons));
}

export function openSettings(): void {
  const view = webglAvailable()
    ? toggle("Map", [{ value: "3d", text: "3D", icon: "cube" }, { value: "2d", text: "Flat", icon: "flat" }], viewPreference(), (v) => setViewPreference(v as "3d" | "2d"))
    : h("div.setting", h("span.setting-label", "Map"), h("span.muted", "Flat (this browser has no WebGL)"));
  sheet(
    "Settings",
    toggle("Sound", [{ value: "on", text: "On", icon: "sound" }, { value: "off", text: "Off", icon: "mute" }], soundOn() ? "on" : "off", (v) => {
      setSound(v === "on");
      sfx("tap");
    }),
    toggle("Music", [{ value: "on", text: "On", icon: "music" }, { value: "off", text: "Off", icon: "nomusic" }], musicOn() ? "on" : "off", (v) => {
      setMusic(v === "on");
      sfx("tap");
    }),
    view,
  );
}

const step = (pic: HTMLElement, title: string, text: string) => h("li.howto-step", h("div.howto-pic", pic), h("div", h("b", title), h("p", text)));

export function openHowTo(): void {
  sheet(
    "How to play",
    h(
      "ol.howto",
      step(h("span.pics", icon("plain"), icon("goldmine"), icon("crown")), "Hold land", "Every hex you hold scores each turn. Gold hexes score 2, the crown in the middle scores 10."),
      step(h("span.pics", icon("keep"), icon("gold")), "Recruit at your keep", "Tap your keep and spend gold on troops. Farms add gold, towers make a hex hard to take."),
      step(
        h("span.pics.triangle", ...unitIcons.map((n, k) => icon(n, classes[k].name))),
        "March and fight",
        "Tap your troops, then a gold hex to move or a red one to attack: it shows your chance to win and the troops you would lose. − and + split a stack. Spearmen beat riders, riders beat archers, archers beat spearmen; hills and forests help defenders.",
      ),
      step(h("span.pics", icon("endturn")), "End the turn", "Everyone moves at the same time. Tap an order's label on the map to cancel it. After 12 turns, the highest score wins. Drag to move the map, pinch or scroll to zoom."),
    ),
    h("p.howto-chain", icon("chain"), h("span", "Every turn is resolved by the Hexhold engine on Gno.land, and every battle can be replayed and checked from the chain.")),
  );
}

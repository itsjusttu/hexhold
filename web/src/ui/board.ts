// A board on the page: the 3D view where WebGL works, the flat one
// otherwise, a hover card, and a switch between the two.

import { grid } from "../game/hex.ts";
import { buildings, classes, playerColor, terrains, total } from "../game/rules.ts";
import { seasons, type Season } from "../game/seasons.ts";
import type { Board as BoardState } from "../game/world.ts";
import { FlatView } from "../render/flat/view2d.ts";
import { webglAvailable, type BoardView } from "../render/view.ts";
import { dot, h, replace } from "./dom.ts";
import { buildingIcon, icon, terrainIcons, unitIcons } from "./icons.ts";

const preference = () => localStorage.getItem("hexhold:view");

// setViewPreference stores the map kind and tells every board on the page.
export function setViewPreference(kind: "3d" | "2d"): void {
  localStorage.setItem("hexhold:view", kind);
  window.dispatchEvent(new CustomEvent("hexhold:view", { detail: kind }));
}
export const viewPreference = (): "3d" | "2d" => (preference() === "2d" || !webglAvailable() ? "2d" : "3d");

export class BoardHost {
  readonly el: HTMLDivElement;
  view!: BoardView;
  private card = h("div.hexcard");
  private toggle: HTMLButtonElement;
  private state?: BoardState;
  private names: (p: number) => string = (p) => `Player ${p}`;
  private pick: (tile: number) => void = () => {};
  private unplan: (k: number) => void = () => {};
  private covers: HTMLElement[] = [];
  private reserved = { top: 0, bottom: 0 };
  private anchored = -1;
  private homeTile = -1;
  private time: Season = "summer";
  private watcher = new ResizeObserver(() => this.measure());
  private follow = (e: Event) => {
    const kind = (e as CustomEvent<"3d" | "2d">).detail;
    if (kind !== this.view.kind && (kind === "2d" || webglAvailable())) void this.remount(kind);
  };

  private constructor() {
    this.el = h("div.board");
    this.toggle = h("button.viewswitch", { title: "Switch between the 3D and the flat map", onclick: () => this.switch() });
    this.el.append(this.card, this.toggle);
    this.watcher.observe(this.el);
    window.addEventListener("hexhold:view", this.follow);
  }

  // cover names panels that float over the board; the map keeps clear of them.
  cover(...els: HTMLElement[]): void {
    this.covers = els;
    for (const el of els) this.watcher.observe(el);
    this.measure();
  }

  // reserve keeps a fixed strip clear at the top or bottom, for a bar whose
  // height changes as it is used: the map should not jump with it.
  reserve(strip: { top?: number; bottom?: number }): void {
    this.reserved = { top: strip.top ?? 0, bottom: strip.bottom ?? 0 };
    this.measure();
  }

  // measure finds how far the covering panels reach in from each edge. A
  // panel wider than most of the board is a top or bottom bar.
  private measure(): void {
    const box = this.el.getBoundingClientRect();
    const insets = { left: 0, right: 0, ...this.reserved };
    for (const el of this.covers) {
      const r = el.getBoundingClientRect();
      const overlaps = r.width > 0 && r.top < box.bottom && r.bottom > box.top && r.left < box.right && r.right > box.left;
      if (!overlaps) continue;
      if (r.width > box.width * 0.6) {
        if (r.top + r.height / 2 < box.top + box.height / 2) insets.top = Math.max(insets.top, r.bottom - box.top);
        else insets.bottom = Math.max(insets.bottom, box.bottom - r.top);
      } else if (r.left + r.width / 2 < box.left + box.width / 2) insets.left = Math.max(insets.left, r.right - box.left);
      else insets.right = Math.max(insets.right, box.right - r.left);
    }
    this.view?.setInsets(insets);
  }

  // create picks the 3D view unless WebGL is missing or the person chose flat.
  static async create(): Promise<BoardHost> {
    const host = new BoardHost();
    const flat = preference() === "2d" || !webglAvailable();
    await host.mount(flat ? "2d" : "3d");
    return host;
  }

  private async mount(kind: "3d" | "2d"): Promise<void> {
    if (kind === "3d") {
      // three.js loads only when it is used.
      const { ThreeView } = await import("../render/three/view3d.ts");
      this.view = new ThreeView(this.el);
    } else {
      this.view = new FlatView(this.el);
    }
    this.view.onHover = (tile, x, y) => this.hover(tile, x, y);
    this.view.onPick = (tile) => this.pick(tile);
    this.view.onUnplan = (k) => this.unplan(k);
    if (this.anchored >= 0) this.view.anchor(this.anchored);
    if (this.homeTile >= 0) this.view.markHome(this.homeTile);
    this.view.setSeason(this.time);
    this.toggle.textContent = kind === "3d" ? "2D map" : "3D map";
    this.toggle.hidden = kind === "2d" && !webglAvailable();
    this.measure();
  }

  private switch(): void {
    setViewPreference(this.view.kind === "3d" ? "2d" : "3d");
  }

  private async remount(kind: "3d" | "2d"): Promise<void> {
    this.view.dispose();
    await this.mount(kind);
    if (this.state) this.view.show(this.state);
    this.onRemount();
  }

  // onRemount runs after the map changed between 3D and flat, so a page can
  // put back what it drew on the old view.
  onRemount: () => void = () => {};

  set onPick(cb: (tile: number) => void) {
    this.pick = cb;
  }

  set onUnplan(cb: (k: number) => void) {
    this.unplan = cb;
  }

  // home marks the person's keep on this view and on any it switches to.
  home(i: number): void {
    this.homeTile = i;
    this.view.markHome(i);
  }

  // season dresses the map for a time of year, on this view and any it
  // switches to.
  season(s: Season): void {
    // In development, ?season=winter (before the #) shows one season everywhere.
    const forced = import.meta.env.DEV ? new URLSearchParams(location.search).get("season") : null;
    if (forced && (seasons as string[]).includes(forced)) s = forced as Season;
    if (s === this.time) return;
    this.time = s;
    this.view.setSeason(s);
  }

  // anchor keeps hex i in view on a screen narrower than the map.
  anchor(i: number): void {
    this.anchored = i;
    this.view.anchor(i);
  }

  // dock pins the hover card to the top left corner, below a top bar,
  // instead of following the pointer.
  dock(on: boolean): void {
    this.el.classList.toggle("card-docked", on);
  }

  setNames(names: (p: number) => string): void {
    this.names = names;
  }

  show(board: BoardState): void {
    this.state = board;
    this.view.show(board);
    // Until now the page shows a still picture; the live map fades in.
    this.el.classList.add("ready");
  }

  // track keeps the hover card in step with a board the page is animating.
  track(board: BoardState): void {
    this.state = board;
  }

  private hover(tile: number, x: number, y: number): void {
    const b = this.state;
    if (tile < 0 || !b || !b.tiles[tile]) {
      this.card.classList.remove("on");
      return;
    }
    const t = b.tiles[tile];
    const [q, r] = grid(b.radius).coord(tile);
    const kind = buildings[t.building];
    const land = terrains[t.terrain];
    const gives = [
      land.score ? h("span.count", { title: "Score a turn" }, icon("score"), `+${land.score}`) : null,
      land.gold ? h("span.count", { title: "Gold a turn" }, icon("gold"), `+${land.gold}`) : null,
      land.defense ? h("span.count", { title: "Defenders" }, icon("shield"), `+${land.defense}%`) : null,
    ].filter((x) => x);
    replace(
      this.card,
      h(
        "div.hexcard-title",
        icon(terrainIcons[t.terrain]),
        h("b", terrains[t.terrain].name),
        h("span.muted", { title: `(${q}, ${r})` }, ` #${tile}`),
      ),
      gives.length ? h("div.hexcard-units", { title: land.note }, ...gives) : h("div.muted", land.note),
      t.owner > 0 ? h("div", dot(playerColor(t.owner)), this.names(t.owner)) : h("div.muted", "Unclaimed"),
      t.building > 0 && h("div", icon(buildingIcon(t.building)), h("b", kind?.name ?? `Building ${t.building}`), h("span.muted", ` ${kind?.note ?? ""}`)),
      total(t.units) > 0 &&
        h(
          "div.hexcard-units",
          h("span.muted", t.owner === 0 ? "Guards" : "Troops"),
          ...classes.map((c, k) => (t.units[k] > 0 ? h("span.count", { title: c.name }, icon(unitIcons[k]), String(t.units[k])) : null)),
        ),
    );
    if (!this.el.classList.contains("card-docked")) {
      // Beside the pointer, on the side with more room, clear of the hex.
      const w = this.el.clientWidth;
      const cw = this.card.offsetWidth || 220;
      const left = x > w / 2 ? x - cw - 48 : x + 48;
      this.card.style.left = `${Math.max(8, Math.min(left, w - cw - 8))}px`;
      this.card.style.top = `${Math.max(8, y - 40)}px`;
    }
    this.card.classList.add("on");
  }

  dispose(): void {
    window.removeEventListener("hexhold:view", this.follow);
    this.watcher.disconnect();
    this.view.dispose();
    this.el.remove();
  }
}

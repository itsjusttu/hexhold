// A board on the page: the 3D view where WebGL works, the flat one
// otherwise, a hover card, and a switch between the two.

import { grid } from "../game/hex.ts";
import { buildings, playerColor, terrains, total, unitsText } from "../game/rules.ts";
import type { Board as BoardState } from "../game/world.ts";
import { FlatView } from "../render/flat/view2d.ts";
import { webglAvailable, type BoardView } from "../render/view.ts";
import { dot, h, replace } from "./dom.ts";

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
  private covers: HTMLElement[] = [];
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

  private measure(): void {
    const box = this.el.getBoundingClientRect();
    let left = 0;
    let right = 0;
    for (const el of this.covers) {
      const r = el.getBoundingClientRect();
      const overlaps = r.width > 0 && r.top < box.bottom && r.bottom > box.top && r.left < box.right && r.right > box.left;
      if (!overlaps || r.width > box.width * 0.6) continue;
      if (r.left + r.width / 2 < box.left + box.width / 2) left = Math.max(left, r.right - box.left);
      else right = Math.max(right, box.right - r.left);
    }
    this.view?.setInsets(left, right);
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

  setNames(names: (p: number) => string): void {
    this.names = names;
  }

  show(board: BoardState): void {
    this.state = board;
    this.view.show(board);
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
    replace(
      this.card,
      h("div.hexcard-title", `Hex ${tile}`, h("span.muted", ` (${q}, ${r})`)),
      h("div", h("b", terrains[t.terrain].name), h("span.muted", ` · ${terrains[t.terrain].note}`)),
      t.owner > 0 ? h("div", dot(playerColor(t.owner)), this.names(t.owner)) : h("div.muted", "Unclaimed"),
      t.building > 0 && h("div", h("b", buildings[t.building]?.name ?? `Building ${t.building}`), h("span.muted", ` · ${buildings[t.building]?.note ?? ""}`)),
      total(t.units) > 0 && h("div", t.owner === 0 ? "Guards: " : "Troops: ", unitsText(t.units)),
    );
    const w = this.el.clientWidth;
    this.card.style.left = `${Math.min(x + 16, w - 250)}px`;
    this.card.style.top = `${y + 16}px`;
    this.card.classList.add("on");
  }

  dispose(): void {
    window.removeEventListener("hexhold:view", this.follow);
    this.watcher.disconnect();
    this.view.dispose();
    this.el.remove();
  }
}

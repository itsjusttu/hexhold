// The order editor: click your hex, then recruit, build or march. Orders are
// only planned here; the chain checks every one when the turn resolves.

import { forecast } from "../game/forecast.ts";
import { grid } from "../game/hex.ts";
import { cost, label, type Order } from "../game/orders.ts";
import { basicArmy, Building, buildings, classes, maxOrders, recruits, Terrain, terrains, total, unitsText, unitTypes, type Units } from "../game/rules.ts";
import type { Board } from "../game/world.ts";
import type { PlanMark, Target } from "../render/view.ts";
import type { BoardHost } from "./board.ts";
import { h, replace } from "./dom.ts";

export class OrderEditor {
  readonly el = h("div.orders");
  orders: Order[] = [];
  onChange: () => void = () => {};
  // breaks says whether marching onto a hex of the given owner breaks a treaty.
  breaks: (owner: number) => boolean = () => false;

  protected host: BoardHost;
  protected board?: Board;
  protected player = 0;
  protected selected = -1;
  protected march: Units = [0, 0, 0];
  private recruitCounts: number[] = [1, 1, 1];
  enabled = true;

  constructor(host: BoardHost) {
    this.host = host;
    host.onUnplan = (k) => {
      if (this.enabled) this.remove(k);
    };
  }

  // reset starts a new turn's orders on a board.
  reset(board: Board, player: number, orders: Order[] = []): void {
    this.board = board;
    this.player = player;
    this.orders = orders;
    this.selected = -1;
    this.render();
  }

  // current is the hex the player has selected, or -1.
  get current(): number {
    return this.selected;
  }

  get gold(): number {
    const p = this.board?.players[this.player - 1];
    return (p?.gold ?? 0) - this.orders.reduce((s, o) => s + cost(o, this.army), 0);
  }

  protected get army(): Units {
    return this.board?.players[this.player - 1]?.army ?? basicArmy;
  }

  // units is what stands on hex i once the planned orders before it run.
  protected unitsAt(i: number): Units {
    const u = [...this.board!.tiles[i].units] as Units;
    for (const o of this.orders) {
      if (o.kind === "R" && o.tile === i) u[o.cls] += o.count;
      if (o.kind === "M" && o.tile === i) for (let c = 0; c < 3; c++) u[c] -= o.units[c];
    }
    return u;
  }

  protected targets(i: number): number[] {
    const b = this.board!;
    if (total(this.unitsAt(i)) === 0) return [];
    return grid(b.radius)
      .neighbors(i)
      .filter((n) => b.tiles[n].terrain !== Terrain.Mountain && !this.orders.some((o) => o.kind === "M" && o.tile === i && o.to === n));
  }

  // goals marks where the selected troops can go; a foe's hex shows the
  // battle forecast for the troops chosen to march.
  goals(i: number): Target[] {
    const b = this.board!;
    return this.targets(i).map((n) => {
      const t = b.tiles[n];
      const foe = t.owner !== this.player && (t.owner > 0 || total(t.units) > 0);
      if (!foe) return { tile: n };
      const f = forecast(b, this.player, n, this.march);
      if (!f) return { tile: n, foe };
      const pact = t.owner > 0 && this.breaks(t.owner) ? "⚠ " : "";
      if (f.shielded) return { tile: n, foe, text: "shielded" };
      const lost = Math.round(f.lost);
      return { tile: n, foe, text: `${pact}${Math.round(f.win * 100)}%${lost ? ` · −${lost}` : ""}` };
    });
  }

  pick(tile: number): void {
    if (!this.enabled || !this.board) return;
    const b = this.board;
    if (this.selected >= 0 && this.targets(this.selected).includes(tile) && total(this.march) > 0) {
      this.add({ kind: "M", tile: this.selected, to: tile, units: [...this.march] as Units });
      return;
    }
    this.selected = b.tiles[tile].owner === this.player ? tile : -1;
    this.march = this.selected >= 0 ? this.unitsAt(tile) : [0, 0, 0];
    this.render();
  }

  deselect(): void {
    this.selected = -1;
    this.render();
  }

  protected add(o: Order): void {
    if (this.orders.length >= maxOrders) return;
    this.orders = [...this.orders, o];
    if (this.selected >= 0) this.march = this.unitsAt(this.selected);
    this.render();
    this.onChange();
  }

  remove(k: number): void {
    this.orders = this.orders.filter((_, n) => n !== k);
    if (this.selected >= 0) this.march = this.unitsAt(this.selected);
    this.render();
    this.onChange();
  }

  set(orders: Order[]): void {
    this.orders = orders.slice(0, maxOrders);
    this.selected = -1;
    this.render();
    this.onChange();
  }

  private marks(): PlanMark[] {
    return this.orders.map((o) => {
      if (o.kind === "M") return { kind: "M", tile: o.tile, to: o.to, text: String(total(o.units)) };
      if (o.kind === "R") return { kind: "R", tile: o.tile, text: `+${o.count} ${classes[o.cls].name.toLowerCase()}` };
      return { kind: "B", tile: o.tile, text: `+ ${buildings[o.building].name.toLowerCase()}` };
    });
  }

  render(): void {
    if (!this.board) return;
    const view = this.host.view;
    view.setPlan(this.marks(), this.player);
    view.select(this.selected, this.selected >= 0 ? this.goals(this.selected) : []);
    this.draw();
  }

  // draw fills the editor's element; the HUD's bottom bar draws its own.
  protected draw(): void {
    replace(this.el, this.selected >= 0 ? this.actions(this.selected) : h("p.hint", "Click one of your hexes to give it orders."), this.list());
  }

  private actions(i: number): HTMLElement {
    const b = this.board!;
    const t = b.tiles[i];
    const here = this.unitsAt(i);
    const full = this.orders.length >= maxOrders;
    const parts: HTMLElement[] = [
      h(
        "div.sel-title",
        h("b", `Hex ${i}`),
        ` · ${terrains[t.terrain].name}`,
        t.building ? ` · ${buildings[t.building].name}` : "",
        h("button.close", { title: "Deselect (Esc)", onclick: () => this.deselect() }, "×"),
      ),
      h("div.muted", total(here) ? `Here: ${unitsText(here)}` : "No troops here"),
    ];

    if (recruits(t.building)) {
      parts.push(h("div.group-title", "Recruit"));
      classes.forEach((c, k) => {
        const n = this.recruitCounts[k];
        const u = unitTypes[this.army[k]] ?? unitTypes[k];
        const price = u.cost * n;
        parts.push(
          h(
            "div.row",
            h("span.cls", h("b", u.plugin ? u.name : c.name), h("span.muted", ` ${u.attack}/${u.defense}, beat ${c.beats}`)),
            stepper(n, 1, 99, (v) => {
              this.recruitCounts[k] = v;
              this.render();
            }),
            h("button.small", {
              disabled: full || price > this.gold,
              onclick: () => this.add({ kind: "R", tile: i, cls: k, count: n }),
              title: `${u.cost} gold each`,
            }, `+ ${price}g`),
          ),
        );
      });
    }

    if (t.building === Building.None) {
      parts.push(h("div.group-title", "Build"));
      parts.push(
        h(
          "div.row.wrap",
          ...buildings.map((_, k) => k).filter((k) => k >= Building.Farm).map((k) =>
            h("button.small", {
              disabled: full || buildings[k].cost > this.gold || this.orders.some((o) => o.kind === "B" && o.tile === i),
              title: buildings[k].note,
              onclick: () => this.add({ kind: "B", tile: i, building: k }),
            }, `${buildings[k].name} ${buildings[k].cost}g`),
          ),
        ),
      );
    }

    if (total(here) > 0) {
      parts.push(h("div.group-title", "March"));
      parts.push(
        h(
          "div.row.wrap",
          ...classes.map((c, k) =>
            here[k] > 0
              ? h("span.cls", h("span.muted", `${c.name} `), stepper(Math.min(this.march[k], here[k]), 0, here[k], (v) => {
                  this.march[k] = v;
                  this.render();
                }))
              : null,
          ),
        ),
      );
      parts.push(h("p.hint", total(this.march) > 0 ? "Click a highlighted neighbour to march there." : "Choose who marches."));
    }
    return h("div.selection", ...parts);
  }

  private list(): HTMLElement {
    return h(
      "div.planned",
      h("div.group-title", `Your orders (${this.orders.length}/${maxOrders})`, h("span.gold", `${this.gold} gold left`)),
      this.orders.length === 0
        ? h("p.hint", "None yet.")
        : h("ol", ...this.orders.map((o, k) => h("li", label(o), this.breach(o), h("button.close", { title: "Remove", onclick: () => this.remove(k) }, "×")))),
    );
  }

  private breach(o: Order): HTMLElement | null {
    if (o.kind !== "M") return null;
    const owner = this.board!.tiles[o.to].owner;
    return owner !== this.player && owner > 0 && this.breaks(owner) ? h("span.warn", { title: "Marching onto a treaty partner's land breaks the treaty and marks you for the season." }, " ⚠ breaks a treaty") : null;
  }
}

function stepper(value: number, min: number, max: number, set: (v: number) => void): HTMLElement {
  const clamp = (v: number) => Math.max(min, Math.min(max, v));
  return h(
    "span.stepper",
    h("button", { onclick: () => set(clamp(value - 1)), disabled: value <= min, "aria-label": "less" }, "−"),
    h("span.num", String(value)),
    h("button", { onclick: () => set(clamp(value + 1)), disabled: value >= max, "aria-label": "more" }, "+"),
  );
}

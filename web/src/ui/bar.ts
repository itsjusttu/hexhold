// The HUD's bottom bar: the same orders as the order editor, drawn as large
// icon buttons for the hex the player tapped. Words live in tooltips.

import type { Order } from "../game/orders.ts";
import { Building, buildings, classes, maxOrders, recruits, terrains, total, unitTypes } from "../game/rules.ts";
import { h, replace } from "./dom.ts";
import { buildingIcon, icon, terrainIcons, unitIcons } from "./icons.ts";
import { OrderEditor } from "./orders.ts";
import { sfx } from "./sfx.ts";

export class CommandBar extends OrderEditor {
  onSuggest: () => void = () => {};

  constructor(host: ConstructorParameters<typeof OrderEditor>[0]) {
    super(host);
    this.el.className = "bar";
  }

  undo(): void {
    if (!this.orders.length) return;
    sfx("undo");
    this.remove(this.orders.length - 1);
  }

  // recruit adds one unit, merged into the last order when it is the same.
  private recruit(tile: number, cls: number): void {
    const last = this.orders[this.orders.length - 1];
    if (last?.kind === "R" && last.tile === tile && last.cls === cls) {
      this.orders = [...this.orders.slice(0, -1), { ...last, count: last.count + 1 }];
      this.render();
      this.onChange();
    } else {
      this.add({ kind: "R", tile, cls, count: 1 });
    }
    sfx("order");
  }

  protected override add(o: Order): void {
    super.add(o);
    if (o.kind !== "R") sfx("order");
  }

  private planned(tile: number, cls: number): number {
    return this.orders.reduce((n, o) => n + (o.kind === "R" && o.tile === tile && o.cls === cls ? o.count : 0), 0);
  }

  private price = (gold: number, can: boolean) => h("span.price", { class: can ? undefined : "short" }, icon("gold"), String(gold));

  protected override draw(): void {
    const tools = h(
      "div.bar-tools",
      h("button.iconbtn", { onclick: () => this.onSuggest(), title: "Suggest: let a house bot plan this turn", "aria-label": "Suggest" }, icon("suggest")),
      h("button.iconbtn", { onclick: () => this.undo(), disabled: !this.orders.length, title: "Undo the last order", "aria-label": "Undo" }, icon("undo")),
    );
    if (this.selected < 0 || !this.board) {
      replace(this.el, h("div.bar-hint", icon("play"), h("span", "Tap your troops or your keep")), tools);
      return;
    }
    const i = this.selected;
    const t = this.board.tiles[i];
    const here = this.unitsAt(i);
    const full = this.orders.length >= maxOrders;
    const gold = this.gold;

    const info = h(
      "div.bar-info",
      icon(terrainIcons[t.terrain], `${terrains[t.terrain].name}: ${terrains[t.terrain].note}`),
      t.building ? icon(buildingIcon(t.building), `${buildings[t.building]?.name}: ${buildings[t.building]?.note}`) : null,
      ...classes.map((c, k) => (here[k] > 0 ? h("span.count", { title: `${here[k]} ${c.name.toLowerCase()}` }, icon(unitIcons[k]), String(here[k])) : null)),
    );

    const groups: HTMLElement[] = [];
    if (recruits(t.building)) {
      groups.push(
        h(
          "div.bar-group",
          ...classes.map((c, k) => {
            const u = unitTypes[this.army[k]] ?? unitTypes[k];
            const can = !full && u.cost <= gold;
            const n = this.planned(i, k);
            return h(
              "button.act",
              { disabled: !can, onclick: () => this.recruit(i, k), title: `Recruit one ${u.plugin ? u.name : c.one}: attack ${u.attack}, defence ${u.defense}, beats ${c.beats}` },
              icon(unitIcons[k]),
              this.price(u.cost, can),
              n ? h("span.badge", `+${n}`) : null,
            );
          }),
        ),
      );
    }
    if (t.building === Building.None && t.terrain !== 3) {
      const queued = this.orders.some((o) => o.kind === "B" && o.tile === i);
      groups.push(
        h(
          "div.bar-group",
          ...buildings
            .map((_, k) => k)
            .filter((k) => k >= Building.Farm)
            .map((k) => {
              const can = !full && !queued && buildings[k].cost <= gold;
              return h(
                "button.act",
                { disabled: !can, onclick: () => this.add({ kind: "B", tile: i, building: k }), title: `Build ${buildings[k].name.toLowerCase()}: ${buildings[k].note}` },
                icon(buildingIcon(k)),
                this.price(buildings[k].cost, can),
              );
            }),
        ),
      );
    }
    if (total(here) > 0) groups.push(h("div.bar-hint.small", icon("endturn"), h("span", `Tap a glowing hex to march ${total(here)}`)));

    replace(this.el, info, ...groups, tools);
  }
}

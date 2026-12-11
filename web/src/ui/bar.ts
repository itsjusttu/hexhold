// The HUD's bottom bar: the same orders as the order editor, drawn as large
// icon buttons for the hex the player tapped. Words live in tooltips.

import type { Order } from "../game/orders.ts";
import { Building, buildings, classes, maxOrders, recruits, terrains, total, unitTypes } from "../game/rules.ts";
import { h, replace } from "./dom.ts";
import { buildingIcon, icon, terrainIcons, unitIcons } from "./icons.ts";
import { OrderEditor } from "./orders.ts";
import { sfx } from "./sfx.ts";

export class CommandBar extends OrderEditor {
  onSuggest: (() => void) | null = () => {};
  // tools (Suggest, Undo) live beside the main button, not in the bar: the
  // bar shows only while a hex is selected.
  readonly tools = h("div.bar-tools");

  constructor(host: ConstructorParameters<typeof OrderEditor>[0]) {
    super(host);
    this.el.className = "bar idle";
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
    sfx("recruit");
  }

  protected override add(o: Order): void {
    super.add(o);
    if (o.kind !== "R") sfx(o.kind === "B" ? "build" : "order");
  }

  private planned(tile: number, cls: number): number {
    return this.orders.reduce((n, o) => n + (o.kind === "R" && o.tile === tile && o.cls === cls ? o.count : 0), 0);
  }

  // split chooses how many of each class march: all by default, fewer to
  // leave some behind or send them elsewhere.
  private split(here: [number, number, number]): HTMLElement {
    const set = (k: number, v: number) => {
      this.march[k] = Math.max(0, Math.min(here[k], v));
      sfx("tap");
      this.render();
    };
    const all = here.every((n, k) => this.march[k] === n);
    return h(
      "div.bar-group.split",
      { title: "Who marches: tap a gold hex to send them, a red one to attack" },
      ...classes.map((c, k) =>
        here[k] > 0
          ? h(
              "span.splitter",
              h("button.step", { onclick: () => set(k, this.march[k] - 1), disabled: this.march[k] <= 0, "aria-label": `Fewer ${c.name.toLowerCase()}` }, "−"),
              h("span.split-n", { title: `${this.march[k]} of ${here[k]} ${c.name.toLowerCase()} march` }, icon(unitIcons[k]), h("b", String(this.march[k])), h("small", `/${here[k]}`)),
              h("button.step", { onclick: () => set(k, this.march[k] + 1), disabled: this.march[k] >= here[k], "aria-label": `More ${c.name.toLowerCase()}` }, "+"),
            )
          : null,
      ),
      h(
        "button.step.half",
        {
          title: all ? "Send half" : "Send all",
          onclick: () => {
            here.forEach((n, k) => (this.march[k] = all ? Math.ceil(n / 2) : n));
            sfx("tap");
            this.render();
          },
        },
        all ? "½" : "All",
      ),
    );
  }

  private price = (gold: number, can: boolean) => h("span.price", { class: can ? undefined : "short" }, icon("gold"), String(gold));

  protected override draw(): void {
    replace(
      this.tools,
      this.onSuggest ? h("button.iconbtn", { onclick: () => this.onSuggest?.(), title: "Suggest: let a house bot plan this turn", "aria-label": "Suggest" }, icon("suggest")) : null,
      h("button.iconbtn", { onclick: () => this.undo(), disabled: !this.orders.length, title: "Undo the last order", "aria-label": "Undo" }, icon("undo")),
    );
    this.el.classList.toggle("idle", this.selected < 0 || !this.board);
    if (this.selected < 0 || !this.board) {
      replace(this.el);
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
    if (total(here) > 0) groups.push(this.split(here));

    replace(
      this.el,
      info,
      ...groups,
      h("button.iconbtn.bar-close", { onclick: () => this.deselect(), title: "Close (Esc)", "aria-label": "Close" }, icon("close")),
    );
  }
}

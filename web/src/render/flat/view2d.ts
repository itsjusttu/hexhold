// The flat view: the same board on a 2D canvas, for browsers without WebGL.
// It animates the same steps with simpler effects.

import { Kind, winner, type GameEvent, type Step } from "../../game/events.ts";
import { grid, type Grid } from "../../game/hex.ts";
import { Building, buildings, playerColor, total, type Units } from "../../game/rules.ts";
import type { Board } from "../../game/world.ts";
import { Animator, ease } from "../anim.ts";
import type { BoardView, Insets, PlanMark, Target } from "../view.ts";

// The same natural ground colours as the 3D land.
const terrainFill = ["#8a9f55", "#5e7a3c", "#9f9566", "#878279", "#a48f68", "#b1a794"];
const builtInLetters = ["", "♜", "F", "T", "B"];
// A plugin building shows the first letter of its name.
const buildingLetter = (b: number): string => builtInLetters[b] ?? buildings[b]?.name[0] ?? "?";

interface Token {
  x: number;
  y: number;
  units: Units;
  owner: number;
  alpha: number;
}

interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
}

export class FlatView implements BoardView {
  readonly kind = "2d";
  onPick: (tile: number) => void = () => {};
  onHover: (tile: number, x: number, y: number) => void = () => {};
  onUnplan: (k: number) => void = () => {};

  private readonly host: HTMLElement;
  private readonly canvas = document.createElement("canvas");
  private readonly ctx: CanvasRenderingContext2D;
  private readonly anim = new Animator();
  private readonly resize: ResizeObserver;
  private frame = 0;
  private last = performance.now();
  private g?: Grid;
  private board?: Board;
  private scale = 30;
  private ox = 0;
  private oy = 0;
  private hovered = -1;
  private selected = -1;
  private targets: Target[] = [];
  private plan: PlanMark[] = [];
  private home = { tile: -1, text: "YOU" };
  private planPlayer = 1;
  private tokens = new Map<string, Token>(); // armies on the road, by "from-to"
  private floats: Float[] = [];
  private flashes: { x: number; y: number; r: number; alpha: number }[] = [];
  private tint = new Map<number, { owner: number; k: number }>();
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(host: HTMLElement) {
    this.host = host;
    this.canvas.className = "board-canvas";
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
    this.canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const tile = this.hit(e.offsetX, e.offsetY);
      this.hovered = tile;
      this.onHover(tile, e.offsetX, e.offsetY);
    });
    this.canvas.addEventListener("pointerleave", () => {
      this.hovered = -1;
      this.onHover(-1, 0, 0);
    });
    this.canvas.addEventListener("click", (e) => {
      const tile = this.hit(e.offsetX, e.offsetY);
      if (tile >= 0) this.onPick(tile);
    });
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(host);
    this.fit();
    this.loop();
  }

  get instant(): boolean {
    return this.anim.instant;
  }
  set instant(on: boolean) {
    this.anim.instant = on;
  }
  get speed(): number {
    return this.anim.speed;
  }
  set speed(s: number) {
    this.anim.speed = s;
  }

  show(board: Board): void {
    const first = !this.board || this.board.radius !== board.radius;
    this.board = board;
    this.g = grid(board.radius);
    this.tint.clear();
    this.tokens.clear();
    for (const a of board.armies) {
      const [x, y] = this.road(a.from, a.to, 0.42);
      this.tokens.set(`${a.from}-${a.to}`, { x, y, units: a.units, owner: a.player, alpha: 1 });
    }
    if (first) this.fit();
  }

  async play(step: Step): Promise<void> {
    if (!this.board) this.show(step.before);
    this.show(step.before);
    if (step.phase === "orders") await this.playOrders(step.events);
    else if (step.phase === "clash") await this.playFight(this.road(step.events[0].from, step.events[0].tile, 0.5), step.events[0]);
    else if (step.phase === "arrival") await this.playArrival(step);
    else await this.anim.wait(200);
    this.show(step.after);
  }

  private async playOrders(events: GameEvent[]): Promise<void> {
    const runs: Promise<void>[] = [this.anim.wait(500)];
    for (const ev of events) {
      if (ev.kind === Kind.Recruited) runs.push(this.float(ev.tile, `+${total(ev.units)}`, "#3fbf6f"));
      if (ev.kind === Kind.Rejected) runs.push(this.float(ev.tile, "✕", "#e5484d"));
      if (ev.kind === Kind.Built) runs.push(this.float(ev.tile, buildingLetter(ev.building), "#fff"));
      if (ev.kind === Kind.Departed) {
        const [sx, sy] = this.center(ev.from);
        const [ex, ey] = this.road(ev.from, ev.tile, 0.42);
        const tok: Token = { x: sx, y: sy, units: ev.units, owner: ev.player, alpha: 1 };
        this.tokens.set(`${ev.from}-${ev.tile}`, tok);
        runs.push(this.anim.tween(650, (k) => {
          tok.x = sx + (ex - sx) * k;
          tok.y = sy + (ey - sy) * k;
        }));
      }
    }
    await Promise.all(runs);
  }

  private async playArrival(step: Step): Promise<void> {
    const [cx, cy] = this.center(step.tile);
    const moving = this.board!.armies
      .filter((a) => a.to === step.tile)
      .map((a) => this.tokens.get(`${a.from}-${a.to}`))
      .filter((t): t is Token => !!t);
    await Promise.all(
      moving.map((tok) => {
        const sx = tok.x;
        const sy = tok.y;
        return this.anim.tween(450, (k) => {
          tok.x = sx + (cx - sx) * k;
          tok.y = sy + (cy - sy) * k;
        });
      }),
    );
    const battle = step.events.find((e) => e.kind === Kind.Battle);
    if (battle) await this.playFight([cx, cy], battle);
    const captured = step.events.find((e) => e.kind === Kind.Captured);
    if (captured) {
      for (const t of moving) t.alpha = 0;
      const tint = { owner: captured.player, k: 0 };
      this.tint.set(step.tile, tint);
      await this.anim.tween(400, (k) => (tint.k = k));
    }
  }

  private async playFight([x, y]: [number, number], ev: GameEvent): Promise<void> {
    const flash = { x, y, r: 0, alpha: 1 };
    this.flashes.push(flash);
    const sides = ev.sides ?? [];
    const w = winner(sides);
    const floats = sides.map((s, k) => {
      const lost = total(s.before) - total(s.after);
      return lost > 0 ? this.floatAt(x + (k - (sides.length - 1) / 2) * 22, y - 10, `−${lost}`, k === w ? "#f0a030" : "#e5484d") : Promise.resolve();
    });
    await Promise.all([
      this.anim.tween(550, (k) => {
        flash.r = 8 + k * 26;
        flash.alpha = 1 - k;
      }, ease.out),
      ...floats,
    ]);
    this.flashes = this.flashes.filter((f) => f !== flash);
  }

  private float(tile: number, text: string, color: string): Promise<void> {
    const [x, y] = this.center(tile);
    return this.floatAt(x, y - 6, text, color);
  }

  private floatAt(x: number, y: number, text: string, color: string): Promise<void> {
    const f: Float = { x, y, text, color, alpha: 1 };
    this.floats.push(f);
    return this.anim
      .tween(1000, (k) => {
        f.y = y - k * 24;
        f.alpha = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
      }, ease.out)
      .then(() => {
        this.floats = this.floats.filter((g) => g !== f);
      });
  }

  setPlan(marks: PlanMark[], player: number): void {
    this.plan = marks;
    this.planPlayer = player;
  }

  select(tile: number, targets: Target[]): void {
    this.selected = tile;
    this.targets = targets;
  }

  setAutoRotate(): void {}
  setSeason(): void {}

  setInsets(insets: Insets): void {
    this.insets = { ...insets };
    this.fit();
  }

  anchor(): void {}

  snapshot(): HTMLCanvasElement {
    const c = document.createElement("canvas");
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    c.getContext("2d")!.drawImage(this.canvas, 0, 0);
    return c;
  }

  screenOf(i: number): [number, number] | null {
    return this.board && this.g && i >= 0 && i < this.board.tiles.length ? this.center(i) : null;
  }

  // The flat map always shows all of itself: nothing to fly to, and it is
  // drawn every frame, so new seat colours show without help.
  flyTo(): void {}
  repaint(): void {}
  markHome(tile: number, text = "YOU"): void {
    this.home = { tile, text };
  }

  focus(): void {}
  closeUp(): void {}
  overview(): void {}

  // ---- geometry ----

  private center(i: number): [number, number] {
    const [x, y] = this.g!.position(i);
    return [this.ox + x * this.scale, this.oy + y * this.scale];
  }

  private road(from: number, to: number, f: number): [number, number] {
    const [ax, ay] = this.center(from);
    const [bx, by] = this.center(to);
    return [ax + (bx - ax) * f, ay + (by - ay) * f];
  }

  private hit(x: number, y: number): number {
    if (!this.g) return -1;
    let best = -1;
    let dist = this.scale * 0.9;
    for (let i = 0; i < this.g.count; i++) {
      const [cx, cy] = this.center(i);
      const d = Math.hypot(cx - x, cy - y);
      if (d < dist) {
        dist = d;
        best = i;
      }
    }
    return best;
  }

  private fit(): void {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const radius = this.board?.radius ?? 4;
    const across = Math.sqrt(3) * (2 * radius + 1);
    const tall = 1.5 * (2 * radius) + 2;
    const visible = Math.max(w * 0.4, w - this.insets.left - this.insets.right);
    const room = Math.max(h * 0.4, h - this.insets.top - this.insets.bottom);
    this.scale = Math.min(visible / (across + 1), room / (tall + 1));
    this.ox = this.insets.left + visible / 2;
    this.oy = this.insets.top + room / 2;
  }

  // ---- drawing ----

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    this.anim.update(Math.min(now - this.last, 100));
    this.last = now;
    this.draw(now / 1000);
  };

  // realmEdges draws the edges of hex i that border another owner or the sea.
  private realmEdges(i: number, x: number, y: number, s: number, owner: number): void {
    const c = this.ctx;
    const near = this.g!.neighbors(i).map((j) => {
      const [nx, ny] = this.center(j);
      return { j, a: Math.atan2(ny - y, nx - x) };
    });
    const corner = (k: number, r: number): [number, number] => {
      const a = ((60 * k - 90) * Math.PI) / 180;
      return [x + r * Math.cos(a), y + r * Math.sin(a)];
    };
    c.strokeStyle = playerColor(owner);
    c.lineWidth = Math.max(3, s * 0.14);
    c.lineCap = "round";
    for (let e = 0; e < 6; e++) {
      const a = ((60 * e - 60) * Math.PI) / 180;
      const across = near.find((n) => Math.abs(Math.atan2(Math.sin(n.a - a), Math.cos(n.a - a))) < 0.2);
      if (across && this.board!.tiles[across.j].owner === owner) continue;
      const [ax, ay] = corner(e, s * 0.86);
      const [bx, by] = corner(e + 1, s * 0.86);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
    }
  }

  private hexPath(cx: number, cy: number, r: number): void {
    const c = this.ctx;
    c.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = ((60 * k - 90) * Math.PI) / 180;
      const x = cx + r * Math.cos(a);
      const y = cy + r * Math.sin(a);
      if (k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
  }

  private draw(time: number): void {
    const c = this.ctx;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const sea = c.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, "#2f7ea6");
    sea.addColorStop(1, "#1f5c7e");
    c.fillStyle = sea;
    c.fillRect(0, 0, w, h);
    const b = this.board;
    if (!b || !this.g) return;
    const s = this.scale;

    b.tiles.forEach((t, i) => {
      const [x, y] = this.center(i);
      this.hexPath(x, y, s * 0.97);
      c.fillStyle = terrainFill[t.terrain] ?? terrainFill[0];
      c.fill();
      const tint = this.tint.get(i);
      const owner = tint ? tint.owner : t.owner;
      if (owner > 0) {
        // A light wash, and a thick line where the realm ends.
        c.globalAlpha = tint ? 0.16 + 0.3 * tint.k : 0.16;
        c.fillStyle = playerColor(owner);
        c.fill();
        c.globalAlpha = 1;
        this.realmEdges(i, x, y, s, owner);
      }
      if (t.terrain === 3) this.glyph(x, y - s * 0.1, "▲", "#5f5a54", s * 0.6);
      if (t.terrain === 5) this.glyph(x + s * 0.4, y - s * 0.35, "♛", "#8a5a00", s * 0.45);
      if (t.terrain === 4) this.glyph(x + s * 0.42, y - s * 0.38, "⛏", "#4a4136", s * 0.38);
      if (t.building > 0) this.glyph(x, y - s * 0.3, buildingLetter(t.building), t.building === Building.Keep ? playerColor(t.owner) : "#3b3127", s * 0.5);
      if (total(t.units) > 0) this.badge(x, y + s * 0.32, t.units, t.owner, 1);
    });

    if (this.home.tile >= 0 && this.home.tile < (this.board?.tiles.length ?? 0)) {
      const [x, y] = this.center(this.home.tile);
      this.hexPath(x, y, s * 0.98);
      c.strokeStyle = `rgba(255, 244, 194, ${0.6 + 0.35 * Math.sin(time * 2.4)})`;
      c.lineWidth = Math.max(3, s * 0.16);
      c.stroke();
      this.glyph(x, y - s * 0.95, this.home.text, "#fff4c2", s * 0.5);
    }
    for (const m of this.plan) this.drawPlan(m);
    const glow = 0.7 + 0.3 * Math.sin(time * 3.2);
    for (const t of this.targets) {
      const [x, y] = this.center(t.tile);
      this.hexPath(x, y, s * 0.82);
      c.fillStyle = t.foe ? "rgba(255,70,50,0.22)" : "rgba(255,205,90,0.2)";
      c.fill();
      c.strokeStyle = t.foe ? `rgba(255,59,46,${glow})` : `rgba(255,194,58,${glow})`;
      c.lineWidth = Math.max(3, s * 0.1);
      c.stroke();
      if (t.text) this.glyph(x, y - s * 0.62, t.text, t.foe ? "#ffdcd5" : "#fff3d0", Math.max(11, s * 0.3), true);
    }
    if (this.selected >= 0) {
      const [x, y] = this.center(this.selected);
      this.hexPath(x, y, s * 0.92);
      c.strokeStyle = `rgba(255,213,106,${0.65 + 0.35 * Math.sin(time * 5)})`;
      c.lineWidth = 3;
      c.stroke();
    }
    if (this.hovered >= 0) {
      const [x, y] = this.center(this.hovered);
      this.hexPath(x, y, s * 0.92);
      c.strokeStyle = "rgba(255,255,255,0.7)";
      c.lineWidth = 2;
      c.stroke();
    }
    for (const tok of this.tokens.values()) if (tok.alpha > 0) this.badge(tok.x, tok.y, tok.units, tok.owner, tok.alpha);
    for (const f of this.flashes) {
      c.beginPath();
      c.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      c.fillStyle = `rgba(255,170,60,${0.6 * f.alpha})`;
      c.fill();
    }
    for (const f of this.floats) {
      c.globalAlpha = f.alpha;
      this.glyph(f.x, f.y, f.text, f.color, Math.max(13, s * 0.45), true);
      c.globalAlpha = 1;
    }
  }

  private drawPlan(m: PlanMark): void {
    const c = this.ctx;
    const color = playerColor(this.planPlayer);
    if (m.kind === "M" && m.to !== undefined) {
      const [ax, ay] = this.road(m.tile, m.to, 0.2);
      const [bx, by] = this.road(m.tile, m.to, 0.8);
      c.strokeStyle = color;
      c.lineWidth = Math.max(3, this.scale * 0.12);
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(bx, by);
      c.stroke();
      const a = Math.atan2(by - ay, bx - ax);
      const head = this.scale * 0.3;
      c.beginPath();
      c.moveTo(bx + Math.cos(a) * head * 0.6, by + Math.sin(a) * head * 0.6);
      c.lineTo(bx + Math.cos(a + 2.4) * head, by + Math.sin(a + 2.4) * head);
      c.lineTo(bx + Math.cos(a - 2.4) * head, by + Math.sin(a - 2.4) * head);
      c.closePath();
      c.fillStyle = color;
      c.fill();
    } else {
      const [x, y] = this.center(m.tile);
      this.glyph(x, y - this.scale * 0.75, m.text, color, Math.max(11, this.scale * 0.32), true);
    }
  }

  private badge(x: number, y: number, units: Units, owner: number, alpha: number): void {
    const c = this.ctx;
    const r = Math.max(9, this.scale * 0.3);
    c.globalAlpha = alpha;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = "#1b2430";
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = owner ? playerColor(owner) : "#a39a8e";
    c.stroke();
    this.glyph(x, y + 1, String(total(units)), "#fff", r * 1.05);
    c.globalAlpha = 1;
  }

  private glyph(x: number, y: number, text: string, color: string, size: number, outline = false): void {
    const c = this.ctx;
    c.font = `700 ${Math.round(size)}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    if (outline) {
      c.lineWidth = 3;
      c.strokeStyle = "rgba(10,14,20,0.8)";
      c.strokeText(text, x, y);
    }
    c.fillStyle = color;
    c.fillText(text, x, y);
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.anim.instant = true; // a turn still playing on this view runs to its end
    this.canvas.remove();
  }
}

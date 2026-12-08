import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { Kind, winner, type GameEvent, type Step } from "../../game/events.ts";
import { grid, type Grid } from "../../game/hex.ts";
import { Building, total, unitsText, type Units } from "../../game/rules.ts";
import type { Army, Board } from "../../game/world.ts";
import { Animator, ease } from "../anim.ts";
import type { BoardView, PlanMark } from "../view.ts";
import { building, heights, mat, palette, playerColor, scenery, standard, troops } from "./models.ts";
import { Sea } from "./water.ts";

const capHeight = 0.07;
const buildingSpot = new THREE.Vector2(0, -0.3);
const troopSpot = new THREE.Vector2(0, 0.36);
// Bands this big always show their number; smaller ones only on hover.
const bigBand = 15;

interface Band {
  key: string; // owner and units, to know when to rebuild
  obj: THREE.Group;
  label: CSS2DObject;
}

interface Hex {
  top: number;
  owner: number;
  building: number;
  props: THREE.Group;
  house?: THREE.Group;
  band?: Band;
}

const unitsKey = (owner: number, u: Units) => `${owner}:${u.join(",")}`;

function labelElement(className: string, text: string, color?: THREE.Color): HTMLDivElement {
  const el = document.createElement("div");
  el.className = className;
  el.textContent = text;
  if (color) el.style.setProperty("--c", `#${color.getHexString()}`);
  return el;
}

export class ThreeView implements BoardView {
  readonly kind = "3d";
  onPick: (tile: number) => void = () => {};
  onHover: (tile: number, x: number, y: number) => void = () => {};

  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight(0xffe2b5, 3.1);
  private readonly anim = new Animator();
  private readonly timer = new THREE.Timer();
  private readonly ray = new THREE.Raycaster();
  private readonly resize: ResizeObserver;
  private frame = 0;

  private g: Grid | undefined;
  private terrainKey = "";
  private island = new THREE.Group();
  private hexes: Hex[] = [];
  private columns?: THREE.InstancedMesh;
  private caps?: THREE.InstancedMesh;
  private borders?: THREE.InstancedMesh;
  private sea?: Sea;
  private armies = new Map<string, { army: Army; band: Band }>();
  private plan = new THREE.Group();
  private planLabels: CSS2DObject[] = [];
  private selection: THREE.Mesh;
  private hover: THREE.Mesh;
  private targets = new THREE.Group();
  private board?: Board;
  private hovered = -1;
  private pointer = { x: 0, y: 0, inside: false, downX: 0, downY: 0 };
  private jolt = new THREE.Vector3(); // camera shake, added while drawing
  private cameraMove = 0; // the latest camera glide; older ones stop
  private manual = false; // the person moved the camera during this turn
  private home = { target: new THREE.Vector3(), distance: 1 };
  private insets = { left: 0, right: 0 };
  private visibleAspect = 1;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = "board-canvas";
    host.appendChild(this.renderer.domElement);

    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "board-labels";
    host.appendChild(this.labels.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 1.2;
    this.controls.minPolarAngle = 0.25;
    this.controls.screenSpacePanning = false;
    this.controls.autoRotateSpeed = 0.35;
    this.controls.addEventListener("start", () => {
      this.manual = true;
      this.cameraMove++;
    });

    // A warm low sun and a cool sky fill: long soft shadows, readable shapes.
    this.scene.add(new THREE.HemisphereLight(0xc4e4ff, 0x5c4a33, 1.05));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 3;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    this.scene.background = skyTexture();

    const ring = new THREE.RingGeometry(0.8, 0.97, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    this.selection = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffd56a, transparent: true, depthWrite: false }));
    this.hover = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    this.selection.visible = this.hover.visible = false;
    this.scene.add(this.island, this.plan, this.targets, this.selection, this.hover);

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", (e) => {
      const r = canvas.getBoundingClientRect();
      this.pointer.x = e.clientX - r.left;
      this.pointer.y = e.clientY - r.top;
      this.pointer.inside = true;
    });
    canvas.addEventListener("pointerleave", () => {
      this.pointer.inside = false;
    });
    canvas.addEventListener("pointerdown", (e) => {
      this.pointer.downX = e.clientX;
      this.pointer.downY = e.clientY;
    });
    canvas.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - this.pointer.downX, e.clientY - this.pointer.downY) > 6) return;
      const r = canvas.getBoundingClientRect();
      const tile = this.pick(e.clientX - r.left, e.clientY - r.top);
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

  // ---- drawing a board ----

  show(board: Board): void {
    this.board = board;
    this.build(board);
    board.tiles.forEach((t, i) => {
      this.setOwner(i, t.owner);
      this.setBuilding(i, t.building, t.owner);
      this.setTroops(i, t.owner, t.units);
    });
    this.borders!.instanceMatrix.needsUpdate = true;
    this.caps!.instanceColor!.needsUpdate = true;
    this.borders!.instanceColor!.needsUpdate = true;
    this.syncArmies(board.armies);
  }

  // build makes the island the first time, and again only if the map changes.
  private build(board: Board): void {
    const key = `${board.radius}:${board.tiles.map((t) => t.terrain).join("")}`;
    if (key === this.terrainKey) return;
    const first = this.terrainKey === "";
    this.terrainKey = key;
    this.clearIsland();
    const g = (this.g = grid(board.radius));
    const n = g.count;

    const column = new THREE.CylinderGeometry(0.985, 0.985, 1, 6).translate(0, 0.5, 0);
    const cap = new THREE.CylinderGeometry(0.95, 0.95, capHeight, 6).translate(0, -capHeight / 2, 0);
    const ring = new THREE.RingGeometry(0.8, 0.95, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    this.columns = new THREE.InstancedMesh(column, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.95 }), n);
    this.caps = new THREE.InstancedMesh(cap, new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.9 }), n);
    this.borders = new THREE.InstancedMesh(ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9 }), n);
    this.columns.receiveShadow = this.caps.receiveShadow = true;
    this.columns.castShadow = true;

    const m = new THREE.Matrix4();
    const bottom = -1.4;
    this.hexes = [];
    for (let i = 0; i < n; i++) {
      const t = board.tiles[i];
      const top = heights[t.terrain] ?? 0.12;
      const [x, z] = g.position(i);
      m.makeScale(1, top - capHeight - bottom, 1).setPosition(x, bottom, z);
      this.columns.setMatrixAt(i, m);
      this.columns.setColorAt(i, new THREE.Color(palette.side[t.terrain] ?? palette.side[0]));
      m.makeTranslation(x, top, z);
      this.caps.setMatrixAt(i, m);
      this.caps.setColorAt(i, new THREE.Color(palette.top[t.terrain] ?? palette.top[0]));
      m.makeScale(0, 0, 0);
      this.borders.setMatrixAt(i, m);
      this.borders.setColorAt(i, new THREE.Color(0xffffff));

      const props = scenery(t.terrain, i);
      props.position.set(x, top, z);
      this.island.add(props);
      this.hexes.push({ top, owner: -1, building: 0, props });
    }
    this.island.add(this.columns, this.caps, this.borders);

    // The sea and the light are sized to the map.
    const extent = Math.sqrt(3) * (board.radius + 1);
    const shore: [number, number][] = [];
    for (let i = 0; i < n; i++) if (g.neighbors(i).length < 6) shore.push(g.position(i));
    this.sea = new Sea(1.6 * board.radius + 1, shore);
    this.island.add(this.sea.group);

    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -extent * 1.2;
    cam.right = cam.top = extent * 1.2;
    cam.near = 1;
    cam.far = extent * 6;
    cam.updateProjectionMatrix();
    this.sun.position.set(-extent * 1.3, extent * 1.7, extent * 0.8);
    this.frameCamera();
    if (first) this.flyIn();
  }

  // flyIn swings the camera down onto the island from high up and to the
  // side. It runs on the page clock, not the turn clock: Skip and the speed
  // buttons leave it alone.
  private flyIn(): void {
    const target = this.controls.target.clone();
    const offset = this.camera.position.clone().sub(target);
    const up = new THREE.Vector3(0, 1, 0);
    // at places the camera a fraction f of the way back out along the swing.
    const at = (f: number) => {
      const scale = 1 + 0.5 * f;
      this.camera.position
        .copy(offset)
        .applyAxisAngle(up, 1.1 * f)
        .multiplyScalar(scale)
        .add(target)
        .setY(target.y + offset.y * scale + offset.length() * 0.45 * f);
    };
    const id = ++this.cameraMove;
    // The clock starts at the first frame drawn: compiling shaders for the
    // new island can take a moment, and the flight should not be over by then.
    let began = -1;
    at(1);
    const step = () => {
      if (id !== this.cameraMove) return;
      if (began < 0) began = performance.now();
      const k = Math.min(1, (performance.now() - began) / 2400);
      at(1 - ease.inOut(k));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private clearIsland(): void {
    this.sea?.dispose();
    this.sea = undefined;
    for (const h of this.hexes) {
      if (h.band) h.band.label.element.remove();
    }
    for (const { band } of this.armies.values()) band.label.element.remove();
    this.armies.clear();
    this.island.clear();
    this.hexes = [];
  }

  private frameCamera(): void {
    if (!this.board) return;
    const bound = Math.sqrt(3) * this.board.radius + 1.2;
    const aspect = this.visibleAspect;
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
    const dist = (bound / Math.sin(Math.min(vfov, hfov) / 2)) * 1.02;
    const elev = 0.95;
    this.camera.position.set(0, Math.sin(elev) * dist, Math.cos(elev) * dist);
    this.controls.target.set(0, 0, 0.2);
    this.home = { target: this.controls.target.clone(), distance: dist };
    this.controls.minDistance = bound * 0.6;
    this.controls.maxDistance = dist * 1.8;
    this.camera.far = dist * 6;
    this.scene.fog = new THREE.Fog(0xcfe6ee, dist * 1.4, dist * 3.2);
    this.camera.updateProjectionMatrix();
  }

  private pos(i: number, spot = new THREE.Vector2()): THREE.Vector3 {
    const [x, z] = this.g!.position(i);
    return new THREE.Vector3(x + spot.x, this.hexes[i].top, z + spot.y);
  }

  private setOwner(i: number, owner: number, blend = 1): void {
    const h = this.hexes[i];
    const t = this.board!.tiles[i];
    const base = new THREE.Color(palette.top[t.terrain] ?? palette.top[0]);
    const m = new THREE.Matrix4();
    const [x, z] = this.g!.position(i);
    if (owner > 0) {
      const c = playerColor(owner);
      // The owner's hue, with the terrain's lightness: red land stays red on
      // sand and on grass, and the terrain still shows through.
      const hue = c.getHSL({ h: 0, s: 0, l: 0 });
      const land = base.getHSL({ h: 0, s: 0, l: 0 });
      const tint = new THREE.Color().setHSL(hue.h, hue.s * 0.75, Math.min(0.75, land.l * 0.8 + 0.12));
      this.caps!.setColorAt(i, base.clone().lerp(tint, blend));
      this.borders!.setColorAt(i, c);
      m.makeTranslation(x, h.top + 0.006, z);
    } else {
      this.caps!.setColorAt(i, base);
      m.makeScale(0, 0, 0);
    }
    this.borders!.setMatrixAt(i, m);
    h.owner = owner;
  }

  private setBuilding(i: number, kind: number, owner: number): void {
    const h = this.hexes[i];
    if (h.building === kind && h.house?.userData.owner === owner) return;
    if (h.house) this.island.remove(h.house);
    h.house = undefined;
    h.building = kind;
    if (kind === Building.None) return;
    const house = building(kind, playerColor(owner));
    house.userData.owner = owner;
    house.position.copy(this.pos(i, buildingSpot));
    this.island.add(house);
    h.house = house;
  }

  private makeBand(owner: number, units: Units): Band {
    const color = playerColor(owner);
    const obj = troops(units, color);
    const el = labelElement("troop-label", String(total(units)), color);
    el.title = unitsText(units);
    el.hidden = total(units) < bigBand;
    const label = new CSS2DObject(el);
    label.position.set(0, 0.55, 0);
    obj.add(label);
    return { key: unitsKey(owner, units), obj, label };
  }

  private dropBand(band: Band | undefined): void {
    if (!band) return;
    band.label.element.remove();
    band.obj.removeFromParent();
  }

  private setTroops(i: number, owner: number, units: Units): void {
    const h = this.hexes[i];
    const key = unitsKey(owner, units);
    if (h.band?.key === key) return;
    this.dropBand(h.band);
    h.band = undefined;
    if (total(units) === 0) return;
    const band = this.makeBand(owner, units);
    band.obj.position.copy(this.pos(i, troopSpot));
    this.island.add(band.obj);
    h.band = band;
  }

  // An army on the road stands this far along its way.
  private roadPoint(from: number, to: number, f: number): THREE.Vector3 {
    const a = this.pos(from);
    const b = this.pos(to);
    const p = a.lerp(b, f);
    p.y = Math.max(this.hexes[from].top, this.hexes[to].top) + 0.02;
    return p;
  }

  private syncArmies(list: Army[]): void {
    const keep = new Set<string>();
    for (const army of list) {
      const key = `${army.from}-${army.to}`;
      keep.add(key);
      let cur = this.armies.get(key);
      if (cur?.band.key !== unitsKey(army.player, army.units)) {
        if (cur) this.dropBand(cur.band);
        cur = { army, band: this.makeBand(army.player, army.units) };
        this.island.add(cur.band.obj);
        this.armies.set(key, cur);
      }
      const obj = cur.band.obj;
      obj.position.copy(this.roadPoint(army.from, army.to, 0.42));
      obj.lookAt(this.pos(army.to).setY(obj.position.y));
    }
    for (const [key, cur] of this.armies) {
      if (!keep.has(key)) {
        this.dropBand(cur.band);
        this.armies.delete(key);
      }
    }
  }

  // ---- turn animation ----

  async play(step: Step): Promise<void> {
    if (!this.board) this.show(step.before);
    this.board = step.before;
    switch (step.phase) {
      case "notices":
        await this.anim.wait(250);
        break;
      case "orders":
        await this.playOrders(step.events);
        break;
      case "clash":
        await this.playClash(step.events[0]);
        break;
      case "arrival":
        await this.playArrival(step);
        break;
    }
    this.show(step.after);
  }

  private async playOrders(events: GameEvent[]): Promise<void> {
    const runs: Promise<void>[] = [];
    for (const ev of events) {
      switch (ev.kind) {
        case Kind.Recruited: {
          const t = this.board!.tiles[ev.tile];
          const after: Units = [t.units[0] + ev.units[0], t.units[1] + ev.units[1], t.units[2] + ev.units[2]];
          this.setTroops(ev.tile, t.owner, after);
          const band = this.hexes[ev.tile].band;
          if (band) runs.push(this.anim.tween(450, (k) => band.obj.scale.setScalar(Math.max(0.01, k)), ease.back));
          runs.push(this.float(this.pos(ev.tile, troopSpot), `+${total(ev.units)}`, "gain"));
          break;
        }
        case Kind.Built: {
          this.setBuilding(ev.tile, ev.building, ev.player);
          const house = this.hexes[ev.tile].house;
          if (house) runs.push(this.anim.tween(600, (k) => house.scale.set(1, Math.max(0.01, k), 1), ease.back));
          runs.push(this.dust(this.pos(ev.tile, buildingSpot)));
          break;
        }
        case Kind.Departed: {
          const t = this.board!.tiles[ev.from];
          this.setTroops(ev.from, t.owner, [t.units[0] - ev.units[0], t.units[1] - ev.units[1], t.units[2] - ev.units[2]]);
          const band = this.makeBand(ev.player, ev.units);
          const start = this.pos(ev.from, troopSpot);
          const end = this.roadPoint(ev.from, ev.tile, 0.42);
          band.obj.position.copy(start);
          band.obj.lookAt(this.pos(ev.tile).setY(start.y));
          this.island.add(band.obj);
          runs.push(
            this.anim.tween(700, (k) => {
              band.obj.position.lerpVectors(start, end, k);
              band.obj.position.y += Math.sin(k * Math.PI) * 0.15;
            }).then(() => this.dropBand(band)),
          );
          break;
        }
        case Kind.Rejected:
          runs.push(this.float(this.pos(ev.tile).setY(this.hexes[ev.tile].top + 0.4), "✕", "loss"));
          break;
      }
    }
    runs.push(this.anim.wait(400));
    await Promise.all(runs);
  }

  private async playClash(ev: GameEvent): Promise<void> {
    const mid = this.roadPoint(ev.from, ev.tile, 0.5);
    const fighters = [`${ev.from}-${ev.tile}`, `${ev.tile}-${ev.from}`]
      .map((k) => this.armies.get(k))
      .filter((a) => !!a)
      .map((a) => ({ obj: a.band.obj, player: a.army.player }));
    await this.volley(mid, fighters, ev);
    await Promise.all(
      fighters.map(({ obj }) => {
        const start = obj.position.clone();
        const end = start.clone().lerp(mid, 0.75);
        return this.anim.tween(350, (k) => obj.position.lerpVectors(start, end, k));
      }),
    );
    await this.fight(mid, fighters.map((f) => f.obj), ev);
  }

  private async playArrival(step: Step): Promise<void> {
    const dest = step.tile;
    const center = this.pos(dest, troopSpot);
    const arriving = [...this.armies.values()].filter((a) => a.army.to === dest);
    const moving = arriving.map((a) => a.band);
    const battle = step.events.find((e) => e.kind === Kind.Battle);
    const home = this.hexes[dest].band;
    if (battle) {
      // The defenders shoot first, while the attackers are still on the road.
      const fighters = arriving.map((a) => ({ obj: a.band.obj, player: a.army.player }));
      if (home) fighters.push({ obj: home.obj, player: this.board!.tiles[dest].owner });
      await this.volley(center, fighters, battle);
    }
    await Promise.all(
      moving.map((b) => {
        const start = b.obj.position.clone();
        return this.anim.tween(500, (k) => {
          b.obj.position.lerpVectors(start, center, k);
          b.obj.position.y += Math.sin(k * Math.PI) * 0.25;
        });
      }),
    );
    if (battle) await this.fight(center, [...moving.map((b) => b.obj), ...(home ? [home.obj] : [])], battle);
    const captured = step.events.find((e) => e.kind === Kind.Captured);
    if (captured) {
      for (const b of moving) b.obj.visible = false;
      const t = this.board!.tiles[dest];
      if (t.building === Building.Keep) {
        const house = this.hexes[dest].house;
        if (house) await this.anim.tween(400, (k) => house.scale.set(1, Math.max(0.01, 1 - k), 1), ease.out);
      }
      this.setTroops(dest, captured.player, step.after.tiles[dest].units);
      await Promise.all([this.claim(dest, captured.player), this.wave(dest, captured.player), this.swapFlag(dest, captured.prev, captured.player)]);
    } else {
      await this.anim.wait(150);
    }
  }

  // volley: every side with archers looses a flight of arrows at the fight.
  private volley(at: THREE.Vector3, fighters: { obj: THREE.Object3D; player: number }[], ev: GameEvent): Promise<void> {
    const flights: Promise<void>[] = [];
    for (const side of ev.sides ?? []) {
      const archers = side.before[2];
      if (archers === 0) continue;
      const from = fighters.find((f) => f.player === side.player)?.obj.position;
      if (!from) continue;
      const count = Math.min(8, 2 + Math.floor(archers / 3));
      for (let k = 0; k < count; k++) {
        const start = from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3));
        const end = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.05, (Math.random() - 0.5) * 0.5));
        flights.push(this.anim.wait(k * 45).then(() => this.arrow(start, end)));
      }
    }
    return Promise.all(flights).then(() => {});
  }

  // arrow flies one arrow along an arc, pointing where it goes.
  private arrow(start: THREE.Vector3, end: THREE.Vector3): Promise<void> {
    const mesh = new THREE.Mesh(arrowGeometry, arrowMaterial);
    this.scene.add(mesh);
    const lift = 0.35 + start.distanceTo(end) * 0.35;
    const point = (k: number) => new THREE.Vector3().lerpVectors(start, end, k).setY(start.y + (end.y - start.y) * k + Math.sin(k * Math.PI) * lift);
    return this.anim
      .tween(480, (k) => {
        mesh.position.copy(point(k));
        mesh.lookAt(point(Math.min(1, k + 0.05)));
      }, ease.linear)
      .then(() => {
        mesh.removeFromParent();
      });
  }

  // swapFlag lowers the old owner's flag on a hex and raises the new one's.
  private async swapFlag(i: number, from: number, to: number): Promise<void> {
    const spot = this.pos(i).add(new THREE.Vector3(-0.4, 0, 0.05));
    const pole = (owner: number) => {
      const f = standard(playerColor(owner));
      f.position.copy(spot);
      this.island.add(f);
      return f;
    };
    if (from > 0) {
      const old = pole(from);
      await this.anim.tween(300, (k) => old.scale.set(1, Math.max(0.01, 1 - k), 1), ease.out);
      old.removeFromParent();
    }
    const flag = pole(to);
    await this.anim.tween(450, (k) => flag.scale.set(1, Math.max(0.01, k), 1), ease.back);
    await this.anim.wait(600);
    await this.anim.tween(250, (k) => flag.scale.setScalar(Math.max(0.01, 1 - k)), ease.out);
    flag.removeFromParent();
  }

  // shake jolts the camera for a moment; the jolt is added only while
  // drawing, so it never fights the camera controls.
  private shake(strength: number): Promise<void> {
    return this.anim.tween(320, (k) => {
      const a = strength * (1 - k);
      this.jolt.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a * 0.6, (Math.random() - 0.5) * a);
    }, ease.linear).then(() => {
      this.jolt.set(0, 0, 0);
    });
  }

  // fight shakes the fighters, throws sparks and shows the losses.
  private async fight(at: THREE.Vector3, fighters: THREE.Object3D[], ev: GameEvent): Promise<void> {
    const homes = fighters.map((f) => f.position.clone());
    const sides = ev.sides ?? [];
    const w = winner(sides);
    const floats = sides.map((s, k) => {
      const lost = total(s.before) - total(s.after);
      const p = at.clone().add(new THREE.Vector3((k - (sides.length - 1) / 2) * 0.45, 0.35, 0));
      return lost > 0 ? this.float(p, `−${lost}`, k === w ? "hurt" : "loss") : Promise.resolve();
    });
    const fallen = sides.reduce((n, s) => n + total(s.before) - total(s.after), 0);
    await Promise.all([
      this.sparks(at.clone().setY(at.y + 0.2)),
      this.shake(Math.min(0.12, 0.03 + fallen * 0.004)),
      this.anim.tween(550, (k) => {
        const amp = 0.05 * (1 - k);
        fighters.forEach((f, n) => {
          f.position.x = homes[n].x + Math.sin(k * 40 + n) * amp;
          f.position.z = homes[n].z + Math.cos(k * 37 + n * 2) * amp;
        });
      }, ease.linear),
      ...floats,
    ]);
  }

  private claim(i: number, owner: number): Promise<void> {
    return this.anim.tween(450, (k) => {
      this.setOwner(i, owner, k);
      this.caps!.instanceColor!.needsUpdate = true;
      this.borders!.instanceColor!.needsUpdate = true;
      this.borders!.instanceMatrix.needsUpdate = true;
    });
  }

  private wave(i: number, owner: number): Promise<void> {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: playerColor(owner), transparent: true, depthWrite: false }),
    );
    ring.position.copy(this.pos(i)).setY(this.hexes[i].top + 0.02);
    this.scene.add(ring);
    return this.anim
      .tween(600, (k) => {
        ring.scale.setScalar(1 + k * 0.6);
        (ring.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      }, ease.out)
      .then(() => {
        ring.removeFromParent();
        ring.geometry.dispose();
      });
  }

  private sparks(at: THREE.Vector3): Promise<void> {
    const group = new THREE.Group();
    const bits: { m: THREE.Mesh; v: THREE.Vector3 }[] = [];
    for (let k = 0; k < 16; k++) {
      const m = new THREE.Mesh(sparkGeometry, k % 3 ? sparkHot : sparkWhite);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.3, Math.random() - 0.5).multiplyScalar(1.3);
      bits.push({ m, v });
      group.add(m);
    }
    group.position.copy(at);
    this.scene.add(group);
    const flash = new THREE.PointLight(0xffb347, 0, 3);
    flash.position.copy(at).setY(at.y + 0.3);
    this.scene.add(flash);
    return this.anim
      .tween(600, (k) => {
        for (const { m, v } of bits) {
          m.position.set(v.x * k, v.y * k - 1.2 * k * k, v.z * k);
          m.scale.setScalar(1 - k);
        }
        flash.intensity = 6 * Math.sin(Math.min(1, k * 2) * Math.PI);
      }, ease.linear)
      .then(() => {
        group.removeFromParent();
        flash.removeFromParent();
      });
  }

  private dust(at: THREE.Vector3): Promise<void> {
    const puff = new THREE.Mesh(dustGeometry, dustMaterial.clone());
    puff.position.copy(at);
    this.scene.add(puff);
    return this.anim
      .tween(600, (k) => {
        puff.scale.set(0.3 + k * 0.5, 0.1 + k * 0.2, 0.3 + k * 0.5);
        (puff.material as THREE.MeshStandardMaterial).opacity = 0.7 * (1 - k);
      }, ease.out)
      .then(() => {
        puff.removeFromParent();
      });
  }

  private float(at: THREE.Vector3, text: string, kind: "gain" | "loss" | "hurt"): Promise<void> {
    const label = new CSS2DObject(labelElement(`float float-${kind}`, text));
    label.position.copy(at);
    this.scene.add(label);
    const y = at.y;
    return this.anim
      .tween(1100, (k) => {
        label.position.y = y + 0.2 + k * 0.5;
        label.element.style.opacity = String(k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3);
      }, ease.out)
      .then(() => {
        label.element.remove();
        label.removeFromParent();
      });
  }

  // ---- planning and selection ----

  setPlan(marks: PlanMark[], player: number): void {
    this.plan.clear();
    for (const l of this.planLabels) l.element.remove();
    this.planLabels = [];
    if (!this.g) return;
    const color = playerColor(player);
    for (const m of marks) {
      if (m.kind === "M" && m.to !== undefined) {
        const arrow = arrowMesh(this.pos(m.tile), this.pos(m.to), color);
        this.plan.add(arrow);
      }
      const label = new CSS2DObject(labelElement("plan-label", m.text, color));
      const at = m.kind === "M" && m.to !== undefined ? this.roadPoint(m.tile, m.to, 0.5) : this.pos(m.tile);
      label.position.copy(at).setY(at.y + (m.kind === "M" ? 0.35 : 0.9));
      this.plan.add(label);
      this.planLabels.push(label);
    }
  }

  select(tile: number, targets: number[]): void {
    this.targets.clear();
    this.selection.visible = tile >= 0 && !!this.g;
    if (!this.selection.visible) return;
    this.selection.position.copy(this.pos(tile)).setY(this.hexes[tile].top + 0.012);
    const ring = new THREE.RingGeometry(0.62, 0.9, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
    for (const t of targets) {
      const m = new THREE.Mesh(ring, material);
      m.position.copy(this.pos(t)).setY(this.hexes[t].top + 0.012);
      this.targets.add(m);
    }
  }

  setAutoRotate(on: boolean): void {
    this.controls.autoRotate = on;
  }

  // focus glides the camera's aim towards a hex, partway, to follow a replay
  // on a big map without losing the overview.
  focus(tile: number): void {
    if (!this.g || tile < 0) return;
    const target = this.pos(tile).setY(0).multiplyScalar(0.45);
    this.glide(target, this.camera.position.distanceTo(this.controls.target), 700);
  }

  // closeUp brings the camera in on a fight, unless the person is steering.
  closeUp(tile: number): void {
    if (!this.g || tile < 0 || this.manual) return;
    this.glide(this.pos(tile).setY(0), Math.max(this.controls.minDistance, this.home.distance * 0.55), 650);
  }

  // overview pulls back to the whole map after a turn. If the person moved
  // the camera, it stays where they left it.
  overview(): void {
    if (this.manual) {
      this.manual = false;
      return;
    }
    this.glide(this.home.target, this.home.distance, 800);
  }

  // glide moves the camera's aim and distance, keeping its direction.
  private glide(target: THREE.Vector3, distance: number, ms: number): void {
    const fromTarget = this.controls.target.clone();
    const fromDistance = this.camera.position.distanceTo(fromTarget);
    const id = ++this.cameraMove;
    void this.anim.tween(ms, (k) => {
      if (id !== this.cameraMove) return;
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      this.controls.target.lerpVectors(fromTarget, target, k);
      this.camera.position.copy(this.controls.target).addScaledVector(dir, fromDistance + (distance - fromDistance) * k);
    });
  }

  // ---- frame loop ----

  private pick(x: number, y: number): number {
    if (!this.caps || !this.columns) return -1;
    const size = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1), this.camera);
    const hit = this.ray.intersectObjects([this.caps, this.columns], false)[0];
    return hit?.instanceId ?? -1;
  }

  private fit(): void {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.labels.setSize(w, h);
    // Panels cover the sides: centre the map in the space between them by
    // rendering part of a wider frame.
    const { left, right } = this.insets;
    const visible = Math.max(w * 0.4, w - left - right);
    const shift = left + visible / 2 - w / 2;
    const full = w + 2 * Math.abs(shift);
    this.camera.aspect = full / h;
    this.camera.setViewOffset(full, h, shift < 0 ? 2 * -shift : 0, 0, w, h);
    this.visibleAspect = visible / h;
    this.camera.updateProjectionMatrix();
    this.frameCamera();
  }

  setInsets(left: number, right: number): void {
    if (left === this.insets.left && right === this.insets.right) return;
    this.insets = { left, right };
    this.fit();
  }

  private loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const time = this.timer.getElapsed();
    this.anim.update(dt * 1000);
    this.controls.update();
    this.sea?.update(time);
    this.island.traverse((o) => {
      if (o.userData.wave) o.rotation.y = Math.sin(time * 3 + o.id) * 0.35;
      if (o.userData.spin) o.rotation.y = time * 0.6;
    });
    const pulse = 0.55 + 0.35 * Math.sin(time * 5);
    (this.selection.material as THREE.MeshBasicMaterial).opacity = pulse + 0.1;
    this.updateHover();
    this.camera.position.add(this.jolt);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.camera.position.sub(this.jolt);
  };

  private updateHover(): void {
    const tile = this.pointer.inside ? this.pick(this.pointer.x, this.pointer.y) : -1;
    if (tile !== this.hovered) {
      this.reveal(this.hovered, false);
      this.reveal(tile, true);
    }
    if (tile >= 0) {
      this.hover.visible = true;
      this.hover.position.copy(this.pos(tile)).setY(this.hexes[tile].top + 0.01);
    } else {
      this.hover.visible = false;
    }
    if (tile !== this.hovered || tile >= 0) {
      this.hovered = tile;
      this.onHover(tile, this.pointer.x, this.pointer.y);
    }
  }

  // reveal shows or hides the number of a small band on hex i.
  private reveal(i: number, on: boolean): void {
    const band = i >= 0 ? this.hexes[i]?.band : undefined;
    if (!band) return;
    const el = band.label.element;
    el.hidden = !on && Number(el.textContent) < bigBand;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.anim.instant = true; // a turn still playing on this view runs to its end
    this.controls.dispose();
    this.clearIsland();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}

const sparkGeometry = new THREE.TetrahedronGeometry(0.05);
// An arrow along +z, so lookAt points it where it flies.
const arrowGeometry = new THREE.BoxGeometry(0.02, 0.02, 0.24);
const arrowMaterial = new THREE.MeshBasicMaterial({ color: 0x3a2a1c });
const sparkHot = new THREE.MeshBasicMaterial({ color: 0xffa630 });
const sparkWhite = new THREE.MeshBasicMaterial({ color: 0xfff4d6 });
const dustGeometry = new THREE.IcosahedronGeometry(1, 0);
const dustMaterial = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, transparent: true, flatShading: true, depthWrite: false });

function arrowMesh(a: THREE.Vector3, b: THREE.Vector3, color: THREE.Color): THREE.Mesh {
  const len = a.distanceTo(new THREE.Vector3(b.x, a.y, b.z));
  const shape = new THREE.Shape();
  const w = 0.09;
  const head = 0.26;
  const start = 0.35;
  const end = len - 0.3;
  shape.moveTo(start, -w);
  shape.lineTo(end - head, -w);
  shape.lineTo(end - head, -w * 2.6);
  shape.lineTo(end, 0);
  shape.lineTo(end - head, w * 2.6);
  shape.lineTo(end - head, w);
  shape.lineTo(start, w);
  const geo = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat(color, { emissive: color.getHex() }));
  mesh.position.set(a.x, Math.max(a.y, b.y) + 0.05, a.z);
  mesh.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
  mesh.renderOrder = 2;
  return mesh;
}

function skyTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#5d9fd0");
  grad.addColorStop(0.55, "#a9d2ea");
  grad.addColorStop(1, "#e5f1f2");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { Kind, winner, type GameEvent, type Step } from "../../game/events.ts";
import { grid, type Grid } from "../../game/hex.ts";
import { Building, Terrain, total, unitsText, type Units } from "../../game/rules.ts";
import type { Army, Board } from "../../game/world.ts";
import { Animator, ease } from "../anim.ts";
import type { BoardView, Insets, PlanMark, Target } from "../view.ts";
import { building, mat, playerColor, scenery, standard, troops } from "./models.ts";
import { Life } from "./life.ts";
import { applySeason } from "./season.ts";
import type { Season } from "../../game/seasons.ts";
import { ground, Land, scenery as landScenery, sideMaterial, tileHeight } from "./terrain.ts";
import { Sea } from "./water.ts";
import { mapSfx } from "../../ui/sfx.ts";

const buildingSpot = new THREE.Vector2(0, -0.3);
const troopSpot = new THREE.Vector2(0, 0.36);
// Target rings: gold for a march, red for an attack. They pulse together.
const ringShape = new THREE.RingGeometry(0.7, 0.93, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
const fillShape = new THREE.CircleGeometry(0.7, 6, Math.PI / 2).rotateX(-Math.PI / 2);
const ringOptions = { transparent: true, depthWrite: false, toneMapped: false } as const;
const goldRing = new THREE.MeshBasicMaterial({ color: 0xffb81f, ...ringOptions });
const goldFill = new THREE.MeshBasicMaterial({ color: 0xffd04a, ...ringOptions, opacity: 0.28 });
const redRing = new THREE.MeshBasicMaterial({ color: 0xff2a1a, ...ringOptions });
const redFill = new THREE.MeshBasicMaterial({ color: 0xff3a24, ...ringOptions, opacity: 0.3 });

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
  mine?: HTMLElement; // the gold-mine icon, shown when zoomed in or hovered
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
  onUnplan: (k: number) => void = () => {};

  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels: CSS2DRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight(0xffc690, 3.4);
  private readonly sky = new THREE.HemisphereLight(0xb3c4d0, 0x544a3c, 1.0);
  private fogColor = 0xb0bcc6;
  private readonly anim = new Animator();
  private readonly timer = new THREE.Timer();
  private readonly ray = new THREE.Raycaster();
  private readonly resize: ResizeObserver;
  private frame = 0;
  private readonly life = new Life();
  private keepsDirty = true;

  private g: Grid | undefined;
  private terrainKey = "";
  private island = new THREE.Group();
  private hexes: Hex[] = [];
  private columns?: THREE.InstancedMesh;
  private land?: Land;
  // Territory: one mesh of border lines along the edges of each realm, with
  // a soft glow on the inside. Rebuilt in the next frame after a change.
  private territory = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }),
  );
  private territoryDirty = false;
  private sea?: Sea;
  private armies = new Map<string, { army: Army; band: Band }>();
  private plan = new THREE.Group();
  private planLabels: CSS2DObject[] = [];
  private targetLabels: CSS2DObject[] = [];
  private rim: THREE.Vector3[] = []; // points around the island's edge, for framing
  private bound = 1; // how far the camera's aim may wander from the centre
  private anchorTile = -1;
  private selection: THREE.Mesh;
  private hover: THREE.Mesh;
  private targets = new THREE.Group();
  private board?: Board;
  private hovered = -1;
  private pointer = { x: 0, y: 0, inside: false, downX: 0, downY: 0 };
  private jolt = new THREE.Vector3(); // camera shake, added while drawing
  private cameraMove = 0; // the latest camera glide; older ones stop
  private manual = false; // the person moved the camera during this turn
  private home = { target: new THREE.Vector3(), distance: 1, dir: new THREE.Vector3(0, 1, 0) };
  // The person's own keep: a ring that breathes and a banner over it.
  private homeTile = -1;
  private homeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.76, 1.02, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false }),
  );
  private homeLabel = new CSS2DObject(labelElement("home-label", "YOU"));
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    // Like a map: drag to move, pinch or scroll to zoom, two fingers or the
    // right button to turn.
    this.controls.zoomToCursor = true;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.addEventListener("change", () => {
      const t = this.controls.target;
      const far = Math.hypot(t.x, t.z);
      if (far > this.bound) {
        const k = this.bound / far;
        this.camera.position.x -= t.x * (1 - k);
        this.camera.position.z -= t.z * (1 - k);
        t.x *= k;
        t.z *= k;
      }
    });
    this.controls.addEventListener("start", () => {
      this.manual = true;
      this.cameraMove++;
    });

    // A warm low sun and a cool, dim sky fill: long soft shadows, a late
    // afternoon in the north.
    this.scene.add(this.sky);
    this.setSeason("summer");
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 3;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target, this.life.group);
    this.scene.background = skyTexture();

    const ring = new THREE.RingGeometry(0.8, 0.97, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    this.selection = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, depthWrite: false, toneMapped: false }));
    this.hover = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    this.selection.visible = this.hover.visible = false;
    this.scene.add(this.island, this.plan, this.targets, this.selection, this.hover, this.homeRing, this.homeLabel);
    this.homeRing.renderOrder = 2;
    this.homeRing.visible = this.homeLabel.visible = false;

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", (e) => {
      // A finger has no hover: the bottom bar shows the tapped hex.
      if (e.pointerType !== "mouse") return;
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
      // a finger wobbles more than a mouse before it lifts
      if (Math.hypot(e.clientX - this.pointer.downX, e.clientY - this.pointer.downY) > (e.pointerType === "touch" ? 12 : 6)) return;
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
    this.syncArmies(board.armies);
    this.placeHome();
  }

  // markHome puts the ring and the banner on the person's keep; -1 takes
  // them away.
  markHome(tile: number, text = "YOU"): void {
    this.homeTile = tile;
    this.homeLabel.element.textContent = text;
    this.placeHome();
  }

  private placeHome(): void {
    const h = this.hexes[this.homeTile];
    this.homeRing.visible = this.homeLabel.visible = !!h;
    if (!h) return;
    this.homeRing.position.copy(this.pos(this.homeTile)).setY(this.ringY(this.homeTile) + 0.005);
    this.homeLabel.position.copy(this.pos(this.homeTile)).setY(h.top + 1.75);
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

    // One ground surface for the whole island; under it, a column of rock per
    // hex, which only shows as cliffs along the coast.
    const tops = board.tiles.map((t, i) => tileHeight(t.terrain, i));
    this.land?.dispose();
    const land = (this.land = new Land(board.tiles, (i) => g.position(i), tops));
    const column = new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
    this.columns = new THREE.InstancedMesh(column, sideMaterial(), n);
    this.columns.receiveShadow = this.columns.castShadow = true;

    const m = new THREE.Matrix4();
    const bottom = -1.4;
    this.hexes = [];
    this.keepsDirty = true;
    for (let i = 0; i < n; i++) {
      const t = board.tiles[i];
      const top = tops[i];
      const [x, z] = g.position(i);
      m.makeScale(1, land.lowest(i, top) - 0.01 - bottom, 1).setPosition(x, bottom, z);
      this.columns.setMatrixAt(i, m);
      this.columns.setColorAt(i, new THREE.Color(g.neighbors(i).length < 6 ? ground.cliff : ground.side));

      const props = scenery(t.terrain, i);
      props.position.set(x, top, z);
      let mine: HTMLElement | undefined;
      if (t.terrain === Terrain.Gold) {
        // A gold mine is told by a small icon, not by gold paint.
        const mark = new CSS2DObject(labelElement("mine-mark", ""));
        mark.element.title = "Gold mine: more gold every turn";
        mark.position.set(0.42, 0.3, -0.5);
        props.add(mark);
        mine = mark.element;
      }
      this.island.add(props);
      this.hexes.push({ top, owner: -1, building: 0, props, mine });
    }
    this.island.add(this.columns, land.mesh, land.grid, this.territory);
    this.island.add(landScenery(board.tiles, (i) => g.position(i), tops, land));
    this.territory.renderOrder = 1;
    this.territoryDirty = true;

    // The sea and the light are sized to the map.
    const extent = Math.sqrt(3) * (board.radius + 1);
    const shore: [number, number][] = [];
    this.rim = [];
    for (let i = 0; i < n; i++) {
      if (g.neighbors(i).length === 6) continue;
      const [x, z] = g.position(i);
      shore.push([x, z]);
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6;
        this.rim.push(new THREE.Vector3(x + Math.cos(a) * 0.95, this.hexes[i].top + 0.3, z + Math.sin(a) * 0.95));
      }
    }
    this.bound = Math.sqrt(3) * board.radius * 0.8;
    this.life.setSpan(extent);
    this.sea = new Sea(1.6 * board.radius + 1, shore);
    this.island.add(this.sea.group);

    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -extent * 1.2;
    cam.right = cam.top = extent * 1.2;
    cam.near = 1;
    cam.far = extent * 6;
    cam.updateProjectionMatrix();
    // About 30 degrees above the horizon: long shadows that still leave the
    // valleys readable.
    this.sun.position.set(-extent * 1.6, extent * 1.1, extent * 0.9);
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

  // frameCamera finds the closest view that still shows the whole island in
  // the part of the screen that no bar or panel covers.
  private frameCamera(): void {
    if (!this.board || !this.rim.length) return;
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const { left, right, top, bottom } = this.insets;
    const room = { w: Math.max(0.4, 1 - (left + right) / w) * 2, h: Math.max(0.4, 1 - (top + bottom) / h) * 2 };
    // A tall screen looks down more steeply, so the island uses its height,
    // and lets the island run past the sides: a drag shows the rest.
    const tall = room.w * w < room.h * h * 0.8;
    const elev = tall ? 1.08 : 0.95;
    const wide = tall ? Math.min(1.45, (room.h * h) / (room.w * w)) : 0.96;
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev));
    const target = new THREE.Vector3();
    const box = (d: number) => {
      this.camera.position.copy(target).addScaledVector(dir, d);
      this.camera.lookAt(target);
      this.camera.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const p = new THREE.Vector3();
      for (const r of this.rim) {
        p.copy(r).project(this.camera);
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y);
        y1 = Math.max(y1, p.y);
      }
      return { w: x1 - x0, h: y1 - y0, mid: (y0 + y1) / 2, x0, x1 };
    };
    const fit = () => {
      let lo = 1;
      let hi = 400;
      for (let k = 0; k < 28; k++) {
        const d = (lo + hi) / 2;
        const b = box(d);
        if (b.w <= room.w * wide && b.h <= room.h * 0.94) hi = d;
        else lo = d;
      }
      return hi;
    };
    let dist = fit();
    // The near shore looks bigger than the far one: slide the aim so the
    // island sits in the middle of the free space, then fit again.
    for (let k = 0; k < 3; k++) {
      const off = box(dist).mid;
      target.z += 0.5;
      const moved = box(dist).mid;
      target.z -= 0.5;
      const slope = (moved - off) / 0.5;
      if (Math.abs(slope) > 1e-6) target.z -= (off - (bottom - top) / h) / slope;
    }
    dist = fit();
    // When the island is wider than the screen, slide sideways towards the
    // anchor hex, but never so far that open sea shows beside the island.
    if (this.anchorTile >= 0 && this.hexes[this.anchorTile]) {
      const b = box(dist);
      const spare = (b.w - room.w) / 2;
      if (spare > 0) {
        const p = this.pos(this.anchorTile).project(this.camera);
        target.x += 0.5;
        box(dist);
        const q = this.pos(this.anchorTile).project(this.camera);
        target.x -= 0.5;
        const slope = (q.x - p.x) / 0.5;
        if (Math.abs(slope) > 1e-6) {
          const shift = Math.max(-spare, Math.min(spare, p.x));
          target.x += -shift / slope;
        }
      }
    }
    box(dist);
    this.controls.target.copy(target);
    this.home = { target: target.clone(), distance: dist, dir: dir.clone() };
    this.controls.minDistance = dist * 0.3;
    this.controls.maxDistance = dist * 1.5;
    this.camera.far = dist * 6;
    // Haze swallows the far sea, so the island floats in its own light.
    this.scene.fog = new THREE.Fog(this.fogColor, dist * 1.2, dist * 3.2);
    this.camera.updateProjectionMatrix();
  }

  private pos(i: number, spot = new THREE.Vector2()): THREE.Vector3 {
    const [x, z] = this.g!.position(i);
    return new THREE.Vector3(x + spot.x, this.hexes[i].top, z + spot.y);
  }

  // ringY is how high a flat ring over hex i must lie to clear its slopes.
  private ringY(i: number): number {
    return (this.land?.highest(i, this.hexes[i].top) ?? this.hexes[i].top) + 0.01;
  }

  // setOwner hands hex i to a player. The land keeps its own colours; the
  // realm shows by its border. flash (0 to 1) washes the hex in the owner's
  // colour for a moment, when it is taken.
  private setOwner(i: number, owner: number, flash = 0): void {
    const h = this.hexes[i];
    this.land!.flash(i, owner > 0 ? playerColor(owner) : null, flash);
    if (h.owner !== owner) this.territoryDirty = true;
    h.owner = owner;
  }

  // buildTerritory draws, for every owned hex, the edges it shares with
  // another owner, with the sea or with no one: a dark rim, a band in the
  // owner's colour and a glow fading towards the middle of the hex. Each band
  // is the strip between two copies of the hexagon scaled towards its centre,
  // so the corners meet without gaps.
  private buildTerritory(): void {
    this.territoryDirty = false;
    const g = this.g!;
    const pos: number[] = [];
    const col: number[] = [];
    const corner = (k: number): [number, number] => [Math.sin((k * Math.PI) / 3), Math.cos((k * Math.PI) / 3)];
    // A big map is mostly seen whole, from far: its borders are wider, so
    // the realms stay easy to tell apart.
    const big = (this.board?.radius ?? 0) >= 6;
    const line = big ? 0.8 : 0.86;
    const bands: [number, number, number, number, "dark" | "paint"][] = [
      // outer scale, inner scale, outer alpha, inner alpha
      [1, 0.97, 0.6, 0.6, "dark"],
      [0.97, line, 1, 1, "paint"],
      [line, 0.35, big ? 0.6 : 0.5, 0, "paint"],
    ];
    const dark = new THREE.Color(0x1a120a);
    this.hexes.forEach((h, i) => {
      if (h.owner <= 0) return;
      const [x, z] = g.position(i);
      const paint = playerColor(h.owner);
      const near = g.neighbors(i).map((j) => {
        const [nx, nz] = g.position(j);
        return { j, a: Math.atan2(nx - x, nz - z) };
      });
      for (let e = 0; e < 6; e++) {
        const a = ((e + 0.5) * Math.PI) / 3;
        const across = near.find((n) => Math.abs(Math.atan2(Math.sin(n.a - a), Math.cos(n.a - a))) < 0.2);
        if (across && this.hexes[across.j].owner === h.owner) continue;
        const [ax, az] = corner(e);
        const [bx, bz] = corner(e + 1);
        for (const [so, si, ao, ai, kind] of bands) {
          const c = kind === "dark" ? dark : paint;
          // [corner, scale, alpha]: the band follows the slope of the land
          const quad = [
            [e, so, ao],
            [e + 1, so, ao],
            [e + 1, si, ai],
            [e, so, ao],
            [e + 1, si, ai],
            [e, si, ai],
          ];
          for (const [k, sc, qa] of quad) {
            const [cx, cz] = k === e ? [ax, az] : [bx, bz];
            pos.push(x + cx * sc, this.land!.heightAt(i, k, sc, h.top) + 0.012, z + cz * sc);
            col.push(c.r, c.g, c.b, qa);
          }
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    this.territory.geometry.dispose();
    this.territory.geometry = geo;
  }

  private setBuilding(i: number, kind: number, owner: number): void {
    const h = this.hexes[i];
    if (h.building === kind && h.house?.userData.owner === owner) return;
    if (kind === Building.Keep || h.building === Building.Keep) this.keepsDirty = true;
    if (h.house) this.island.remove(h.house);
    h.house = undefined;
    h.building = kind;
    if (kind === Building.None) return;
    const house = building(kind, playerColor(owner));
    house.userData.owner = owner;
    house.userData.hex = i;
    house.position.copy(this.pos(i, buildingSpot));
    this.island.add(house);
    h.house = house;
  }

  private makeBand(owner: number, units: Units): Band {
    const color = playerColor(owner);
    // Bigger figures on a big map, where the camera stands further back.
    const obj = troops(units, color, (this.board?.radius ?? 0) >= 6 ? 2.6 : 2.2);
    const el = labelElement("troop-label", String(total(units)), color);
    // A band of one or two is common and says little: a small, quiet badge.
    if (total(units) <= 2) el.classList.add("small");
    el.title = unitsText(units);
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
    band.obj.userData.hex = i;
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
    if (!this.anim.instant) {
      // one sound for each kind of order, however many there are
      const kinds = new Set(events.map((e) => e.kind));
      if (kinds.has(Kind.Recruited)) mapSfx("recruit");
      if (kinds.has(Kind.Built)) setTimeout(() => mapSfx("build"), 120);
      if (kinds.has(Kind.Departed)) setTimeout(() => mapSfx("march"), 240);
    }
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
      if (!this.anim.instant) mapSfx("capture");
      // The flag finishes on its own while the turn goes on.
      void this.swapFlag(dest, captured.prev, captured.player);
      await Promise.all([this.claim(dest, captured.player), this.wave(dest, captured.player)]);
    } else {
      await this.anim.wait(150);
    }
  }

  // volley: every side with archers looses a flight of arrows at the fight.
  private volley(at: THREE.Vector3, fighters: { obj: THREE.Object3D; player: number }[], ev: GameEvent): Promise<void> {
    const flights: Promise<void>[] = [];
    if (!this.anim.instant && (ev.sides ?? []).some((s) => s.before[2] > 0)) mapSfx("arrows");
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
    await this.anim.wait(400);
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
    if (!this.anim.instant) mapSfx("fight");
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
    return this.anim.tween(650, (k) => {
      this.setOwner(i, owner, Math.sin(k * Math.PI));
    });
  }

  private wave(i: number, owner: number): Promise<void> {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: playerColor(owner), transparent: true, depthWrite: false }),
    );
    ring.position.copy(this.pos(i)).setY(this.ringY(i) + 0.01);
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
    this.plan.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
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
      const el = labelElement(`plan-label plan-${m.kind}`, m.text, color);
      const k = marks.indexOf(m);
      el.append(Object.assign(document.createElement("span"), { className: "plan-x", textContent: "×" }));
      el.title = "Tap to cancel this order";
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onUnplan(k);
      });
      const label = new CSS2DObject(el);
      // A march's label sits just past the arrow's head, low, so the whole
      // path stays in sight.
      const at = m.kind === "M" && m.to !== undefined ? this.roadPoint(m.tile, m.to, 1.2) : this.pos(m.tile);
      label.position.copy(at).setY(at.y + (m.kind === "M" ? 0.2 : 1.0));
      this.plan.add(label);
      this.planLabels.push(label);
    }
  }

  select(tile: number, targets: Target[]): void {
    this.targets.clear();
    for (const l of this.targetLabels) l.element.remove();
    this.targetLabels = [];
    this.selection.visible = tile >= 0 && !!this.g;
    if (!this.selection.visible) return;
    this.selection.position.copy(this.pos(tile)).setY(this.ringY(tile) + 0.002);
    for (const t of targets) {
      const at = this.pos(t.tile).setY(this.ringY(t.tile) + 0.004);
      const ring = new THREE.Mesh(ringShape, t.foe ? redRing : goldRing);
      const fill = new THREE.Mesh(fillShape, t.foe ? redFill : goldFill);
      ring.position.copy(at);
      fill.position.copy(at);
      ring.renderOrder = fill.renderOrder = 3;
      this.targets.add(ring, fill);
      if (t.text) {
        const label = new CSS2DObject(labelElement(t.foe ? "target-label foe" : "target-label", t.text));
        label.position.copy(at).setY(at.y + 0.75);
        this.targets.add(label);
        this.targetLabels.push(label);
      }
    }
  }

  // setSeason dresses the map for a time of year: light, grass, leaves, snow.
  setSeason(season: Season): void {
    const l = applySeason(season);
    this.sun.color.set(l.sun);
    this.sun.intensity = l.sunPower;
    this.sky.color.set(l.sky);
    this.sky.groundColor.set(l.floor);
    this.sky.intensity = l.fill;
    this.fogColor = l.fog;
    if (this.scene.fog) (this.scene.fog as THREE.Fog).color.set(l.fog);
    this.life.setSnow(season === "winter");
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

  // flyTo brings the camera in on a hex from the usual angle, and leaves it
  // there: the next turn does not pull back to the whole map.
  flyTo(tile: number): void {
    if (!this.g || tile < 0) return;
    this.manual = true;
    this.glide(this.pos(tile).setY(0), Math.max(this.controls.minDistance, this.home.distance * 0.6), 1100, this.home.dir);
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
  // With a direction it also swings round to look from there.
  private glide(target: THREE.Vector3, distance: number, ms: number, toDir?: THREE.Vector3): void {
    const fromTarget = this.controls.target.clone();
    const fromDistance = this.camera.position.distanceTo(fromTarget);
    const fromDir = this.camera.position.clone().sub(fromTarget).normalize();
    const id = ++this.cameraMove;
    void this.anim.tween(ms, (k) => {
      if (id !== this.cameraMove) return;
      const dir = toDir ? fromDir.clone().lerp(toDir, k).normalize() : this.camera.position.clone().sub(this.controls.target).normalize();
      this.controls.target.lerpVectors(fromTarget, target, k);
      this.camera.position.copy(this.controls.target).addScaledVector(dir, fromDistance + (distance - fromDistance) * k);
    });
  }

  // repaint draws every house and band again, after the seat colours change.
  repaint(): void {
    for (const h of this.hexes) {
      this.dropBand(h.band);
      h.band = undefined;
      if (h.house) this.island.remove(h.house);
      h.house = undefined;
      h.building = -1;
    }
    for (const { band } of this.armies.values()) this.dropBand(band);
    this.armies.clear();
    if (this.board) this.show(this.board);
  }

  snapshot(): HTMLCanvasElement {
    // Drawn from the usual spot, wherever the camera is: it may still be
    // flying in, or be close to a fight.
    const camera = this.camera.clone();
    camera.position.copy(this.home.target).addScaledVector(this.home.dir, this.home.distance);
    camera.lookAt(this.home.target);
    camera.updateMatrixWorld();
    // Copy right after drawing: the WebGL buffer is cleared once shown.
    this.renderer.render(this.scene, camera);
    const src = this.renderer.domElement;
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    c.getContext("2d")!.drawImage(src, 0, 0);
    return c;
  }

  anchor(i: number): void {
    if (i === this.anchorTile) return;
    this.anchorTile = i;
    this.frameCamera();
  }

  screenOf(i: number): [number, number] | null {
    if (!this.g || !this.hexes[i]) return null;
    const p = this.pos(i).project(this.camera);
    return [((p.x + 1) / 2) * this.host.clientWidth, ((1 - p.y) / 2) * this.host.clientHeight];
  }

  // ---- frame loop ----

  private pick(x: number, y: number): number {
    if (!this.land || !this.columns) return -1;
    const size = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1), this.camera);
    const hit = this.ray.intersectObjects([this.land.mesh, this.columns], false)[0];
    // A keep or a band of troops stands up off its hex and covers the hexes
    // behind it on screen: a tap on one picks the hex it stands on.
    const props: THREE.Object3D[] = [];
    for (const h of this.hexes) {
      if (h.house) props.push(h.house);
      if (h.band) props.push(h.band.obj);
    }
    const prop = this.ray.intersectObjects(props, true)[0];
    if (prop && (!hit || prop.distance < hit.distance)) {
      for (let o: THREE.Object3D | null = prop.object; o; o = o.parent) if (o.userData.hex !== undefined) return o.userData.hex as number;
    }
    if (!hit) return -1;
    return hit.object === this.columns ? (hit.instanceId ?? -1) : this.land.hexOf(hit.faceIndex ?? -1);
  }

  private fit(): void {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.labels.setSize(w, h);
    // Bars and panels cover the edges: centre the map in the free space by
    // rendering part of a larger frame.
    const { left, right, top, bottom } = this.insets;
    const sx = (left - right) / 2;
    const sy = (top - bottom) / 2;
    const fullW = w + 2 * Math.abs(sx);
    const fullH = h + 2 * Math.abs(sy);
    this.camera.aspect = fullW / fullH;
    this.camera.setViewOffset(fullW, fullH, sx < 0 ? -2 * sx : 0, sy < 0 ? -2 * sy : 0, w, h);
    this.camera.updateProjectionMatrix();
    this.frameCamera();
  }

  setInsets(insets: Insets): void {
    const o = this.insets;
    if (insets.left === o.left && insets.right === o.right && insets.top === o.top && insets.bottom === o.bottom) return;
    this.insets = { ...insets };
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
    if (this.keepsDirty) {
      this.keepsDirty = false;
      this.life.setKeeps(
        this.hexes.flatMap((h) => (h.building === Building.Keep && h.house ? [{ at: h.house.position, color: playerColor(h.house.userData.owner) }] : [])),
      );
    }
    this.life.update(time);
    this.island.traverse((o) => {
      if (o.userData.wave) o.rotation.y = Math.sin(time * 3 + o.id) * 0.35;
      if (o.userData.spin) o.rotation.y = time * 0.6;
    });
    const pulse = 0.55 + 0.35 * Math.sin(time * 5);
    (this.selection.material as THREE.MeshBasicMaterial).opacity = pulse + 0.1;
    goldRing.opacity = redRing.opacity = 0.75 + 0.25 * Math.sin(time * 3.2);
    (this.homeRing.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.35 * Math.sin(time * 2.4);
    // On a big map, bands of one or two show only when zoomed in or hovered;
    // gold-mine icons, on any map, only when zoomed in close or hovered.
    const zoom = this.camera.position.distanceTo(this.controls.target) / this.home.distance;
    this.labels.domElement.classList.toggle("quiet", !!this.board && this.board.radius >= 6 && zoom > 0.72);
    this.labels.domElement.classList.toggle("near", zoom < 0.6);
    this.updateHover();
    if (this.territoryDirty && this.g) this.buildTerritory();
    this.camera.position.add(this.jolt);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.camera.position.sub(this.jolt);
  };

  private updateHover(): void {
    const tile = this.pointer.inside ? this.pick(this.pointer.x, this.pointer.y) : -1;
    if (tile >= 0) {
      this.hover.visible = true;
      this.hover.position.copy(this.pos(tile)).setY(this.ringY(tile));
    } else {
      this.hover.visible = false;
    }
    if (tile !== this.hovered) {
      const was = this.hexes[this.hovered];
      const now = this.hexes[tile];
      was?.band?.label.element.classList.remove("show");
      was?.mine?.classList.remove("show");
      now?.band?.label.element.classList.add("show");
      now?.mine?.classList.add("show");
    }
    if (tile !== this.hovered || tile >= 0) {
      this.hovered = tile;
      this.onHover(tile, this.pointer.x, this.pointer.y);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.anim.instant = true; // a turn still playing on this view runs to its end
    this.controls.dispose();
    this.clearIsland();
    this.life.dispose();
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

// arrowMesh is a march order: an arc from one hex to the next, high enough
// to clear the troops, with a head where it lands and a dark rim so it reads
// on land of any colour.
function arrowMesh(a: THREE.Vector3, b: THREE.Vector3, color: THREE.Color): THREE.Group {
  const from = a.clone().lerp(b, 0.22).setY(a.y + 0.35);
  const to = b.clone().lerp(a, 0.18).setY(b.y + 0.12);
  const peak = from.clone().lerp(to, 0.5).setY(Math.max(a.y, b.y) + 0.7);
  const curve = new THREE.QuadraticBezierCurve3(from, peak, to);
  const bright = color.clone().lerp(new THREE.Color(0xffffff), 0.08);
  const material = mat(bright, { emissive: bright.getHex() });
  material.emissiveIntensity = 0.5;
  const g = new THREE.Group();
  const tip = curve.getTangent(1).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  for (const [r, m] of [
    [0.1, material],
    [0.135, arrowRim],
  ] as const) {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, r, 8), m);
    const head = new THREE.Mesh(new THREE.ConeGeometry(r * 2.6, r * 4.2, 10).translate(0, r * 2.1, 0), m);
    head.position.copy(to);
    head.quaternion.setFromUnitVectors(up, tip);
    tube.castShadow = head.castShadow = m === material;
    g.add(tube, head);
  }
  return g;
}

const arrowRim = new THREE.MeshBasicMaterial({ color: 0x1c130a, side: THREE.BackSide });

function skyTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, "#7f98aa");
  grad.addColorStop(0.55, "#b4c1c4");
  grad.addColorStop(1, "#d6d1c1");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

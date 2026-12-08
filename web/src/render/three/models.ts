// Low-poly models built from primitives: no asset files to load, and every
// piece can take a player's colour.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Building, Terrain, type Units } from "../../game/rules.ts";

export const palette = {
  top: [0x9cc463, 0x6d9c48, 0xb9ad62, 0x9b958c, 0xe6c24f, 0xc9b3e8], // by terrain
  side: [0x7b5b3c, 0x6c5235, 0x8a6d43, 0x6f6a64, 0x8b6a35, 0x77698c],
  stone: 0xd9d2c3,
  darkStone: 0xa79f90,
  wood: 0x7a5130,
  roofRed: 0xc2553d,
  straw: 0xe2c76d,
  leaf: [0x4f8a3a, 0x5f9b41, 0x467d35],
  rock: 0x8c867e,
  snow: 0xf4f6f8,
  gold: 0xffc93c,
  skin: 0xf0c9a0,
  neutral: 0x8c8378,
};

// Heights of a hex's top, by terrain.
export const heights = [0.12, 0.16, 0.36, 0.3, 0.14, 0.26];

export function playerColor(p: number): THREE.Color {
  if (p === 0) return new THREE.Color(palette.neutral);
  return new THREE.Color().setHSL(((p * 137 + 83) % 360) / 360, 0.68, 0.5, THREE.SRGBColorSpace);
}

const mats = new Map<string, THREE.MeshStandardMaterial>();

// mat returns a shared flat-shaded material for a colour.
export function mat(
  color: number | THREE.Color,
  opts: { emissive?: number; metal?: boolean; double?: boolean } = {},
): THREE.MeshStandardMaterial {
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const key = `${c.getHexString()}|${opts.emissive ?? ""}|${opts.metal ?? ""}|${opts.double ?? ""}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: c,
      flatShading: true,
      roughness: opts.metal ? 0.35 : 0.85,
      metalness: opts.metal ? 0.6 : 0,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissive ? 0.35 : 0,
      side: opts.double ? THREE.DoubleSide : THREE.FrontSide,
    });
    mats.set(key, m);
  }
  return m;
}

const geo = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
  cyl8: new THREE.CylinderGeometry(1, 1, 1, 8),
  cone4: new THREE.ConeGeometry(1, 1, 4),
  cone6: new THREE.ConeGeometry(1, 1, 6),
  cone8: new THREE.ConeGeometry(1, 1, 8),
  ball: new THREE.IcosahedronGeometry(1, 0),
  flag: new THREE.PlaneGeometry(1, 1, 3, 1),
  bow: new THREE.TorusGeometry(0.08, 0.008, 4, 10, Math.PI),
  // A swallow-tailed banner, hanging from its top left corner.
  banner: new THREE.ShapeGeometry(
    new THREE.Shape([
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.24, 0),
      new THREE.Vector2(0.24, -0.4),
      new THREE.Vector2(0.12, -0.3),
      new THREE.Vector2(0, -0.4),
    ]),
  ),
  roof: (() => {
    // A gable roof: a triangular prism one unit long.
    const shape = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 0.5)]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
    g.translate(0, 0, -0.5);
    return g;
  })(),
};

function part(
  g: THREE.BufferGeometry,
  material: THREE.Material,
  scale: [number, number, number],
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const m = new THREE.Mesh(g, material);
  m.scale.set(...scale);
  m.position.set(...pos);
  m.rotation.set(...rot);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// The pieces of a model that show the owner's colour are named "paint".
function paint(m: THREE.Mesh): THREE.Mesh {
  m.name = "paint";
  return m;
}

function flag(color: THREE.Color, height: number): THREE.Group {
  const g = new THREE.Group();
  g.add(part(geo.cyl6, mat(palette.wood), [0.015, height, 0.015], [0, height / 2, 0]));
  const cloth = paint(part(geo.flag, mat(color, { double: true }), [0.22, 0.13, 1], [0.11, height - 0.08, 0]));
  cloth.userData.wave = true;
  g.add(cloth);
  return g;
}

// banner is a keep's standard: tall enough to find a player's home from
// across the map.
function banner(color: THREE.Color, height: number): THREE.Group {
  const g = new THREE.Group();
  const gold = mat(palette.gold, { emissive: 0x7a5200, metal: true });
  g.add(part(geo.cyl6, mat(palette.wood), [0.02, height, 0.02], [0, height / 2, 0]));
  g.add(part(geo.ball, gold, [0.04, 0.04, 0.04], [0, height + 0.03, 0]));
  g.add(part(geo.box, mat(palette.wood), [0.28, 0.018, 0.018], [0.12, height - 0.05, 0]));
  const cloth = paint(part(geo.banner, mat(color, { double: true }), [1, 1, 1], [0, height - 0.05, 0]));
  cloth.userData.wave = true;
  g.add(cloth);
  return g;
}

// standard is the flag planted on a hex when it changes hands.
export function standard(color: THREE.Color): THREE.Group {
  return banner(color, 0.55);
}

export function building(kind: number, color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const stone = mat(palette.stone);
  const roof = mat(color);
  switch (kind) {
    case Building.Keep: {
      g.add(part(geo.box, stone, [0.5, 0.32, 0.5], [0, 0.16, 0]));
      g.add(part(geo.box, mat(palette.darkStone), [0.3, 0.5, 0.3], [0, 0.25, 0]));
      g.add(paint(part(geo.cone4, roof, [0.24, 0.24, 0.24], [0, 0.62, 0], [0, Math.PI / 4, 0])));
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        g.add(part(geo.cyl8, stone, [0.08, 0.44, 0.08], [x * 0.25, 0.22, z * 0.25]));
        g.add(paint(part(geo.cone8, roof, [0.1, 0.16, 0.1], [x * 0.25, 0.52, z * 0.25])));
      }
      const b = banner(color, 0.95);
      b.position.set(0, 0.5, 0);
      g.add(b);
      break;
    }
    case Building.Farm: {
      g.add(part(geo.box, mat(palette.straw), [0.5, 0.03, 0.3], [0, 0.015, 0.12]));
      for (let k = -2; k <= 2; k++) g.add(part(geo.box, mat(0xc9a94a), [0.06, 0.05, 0.28], [k * 0.09, 0.03, 0.12]));
      g.add(part(geo.box, mat(0xb4794a), [0.26, 0.18, 0.2], [0, 0.09, -0.14]));
      g.add(paint(part(geo.roof, roof, [0.32, 0.3, 0.22], [0, 0.18, -0.14])));
      break;
    }
    case Building.Tower: {
      g.add(part(geo.cyl8, stone, [0.13, 0.7, 0.13], [0, 0.35, 0]));
      g.add(part(geo.cyl8, mat(palette.darkStone), [0.16, 0.06, 0.16], [0, 0.7, 0]));
      g.add(paint(part(geo.cone8, roof, [0.18, 0.28, 0.18], [0, 0.87, 0])));
      break;
    }
    case Building.Barracks: {
      g.add(part(geo.box, mat(0xc09a6a), [0.5, 0.2, 0.26], [0, 0.1, 0]));
      g.add(paint(part(geo.roof, roof, [0.56, 0.26, 0.5], [0, 0.2, 0], [0, Math.PI / 2, 0])));
      const f = flag(color, 0.32);
      f.position.set(0.22, 0.2, 0.1);
      g.add(f);
      break;
    }
    default:
      g.add(part(geo.box, stone, [0.3, 0.3, 0.3], [0, 0.15, 0]));
  }
  return g;
}

// troops is a band standing on a disc in the owner's colour: a few figures
// of each class present, more for a bigger army, so its size reads at a
// glance. The band is baked into one mesh, so a full map costs a few dozen
// draw calls, not thousands.
export function troops(units: Units, color: THREE.Color): THREE.Group {
  const counts = figures(units);
  const key = `${counts.join(",")}|${color.getHexString()}`;
  let geometry = bands.get(key);
  if (!geometry) {
    geometry = bake(formation(counts, color));
    bands.set(key, geometry);
  }
  const mesh = new THREE.Mesh(geometry, bandMaterial);
  mesh.scale.setScalar(1.25);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}

const bands = new Map<string, THREE.BufferGeometry>();
const bandMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.8 });

// figures says how many figures stand for each class: about one per two
// soldiers for a small band, growing slower after that, at most 12 in all,
// and at least one for every class present.
export function figures(units: Units): [number, number, number] {
  const n = units[0] + units[1] + units[2];
  if (n === 0) return [0, 0, 0];
  const shown = Math.min(12, n <= 4 ? n : Math.round(2 + Math.sqrt(n) * 1.6));
  const out = units.map((u) => (u > 0 ? Math.max(1, Math.round((u / n) * shown)) : 0)) as [number, number, number];
  while (out[0] + out[1] + out[2] > 12) out[out.indexOf(Math.max(...out))]--;
  return out;
}

// formation lines the figures up in rows: spearmen in front, riders, then
// archers at the back.
function formation(counts: [number, number, number], color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const all = counts.flatMap((n, c) => Array<number>(n).fill(c));
  const perRow = all.length <= 4 ? Math.max(1, all.length) : all.length <= 9 ? 3 : 4;
  const rows = Math.max(1, Math.ceil(all.length / perRow));
  const dx = 0.13;
  const dz = 0.13;
  all.forEach((c, k) => {
    const row = Math.floor(k / perRow);
    const inRow = Math.min(perRow, all.length - row * perRow);
    const col = k - row * perRow;
    const f = figure(c, color);
    f.position.set((col - (inRow - 1) / 2) * dx + (row % 2) * 0.03, 0.05, (row - (rows - 1) / 2) * dz * -1);
    g.add(f);
  });
  const radius = Math.max(0.2, Math.hypot((perRow - 1) * dx, (rows - 1) * dz) / 2 + 0.11);
  g.add(part(geo.cyl8, mat(color), [radius, 0.05, radius], [0, 0.025, 0]));
  return g;
}

function figure(cls: number, color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const body = mat(color);
  const skin = mat(palette.skin);
  if (cls === 1) {
    // A rider: horse, then person.
    g.add(part(geo.box, mat(0x7b5236), [0.2, 0.09, 0.08], [0, 0.1, 0]));
    g.add(part(geo.box, mat(0x7b5236), [0.06, 0.1, 0.06], [0.1, 0.17, 0]));
    for (const x of [-0.07, 0.07]) for (const z of [-0.025, 0.025]) g.add(part(geo.box, mat(0x5d3d27), [0.025, 0.07, 0.025], [x, 0.035, z]));
    g.add(part(geo.cone6, body, [0.05, 0.12, 0.05], [-0.01, 0.2, 0]));
    g.add(part(geo.ball, skin, [0.035, 0.035, 0.035], [-0.01, 0.28, 0]));
    return g;
  }
  g.add(part(geo.cone6, body, [0.06, 0.18, 0.06], [0, 0.09, 0]));
  g.add(part(geo.ball, skin, [0.04, 0.04, 0.04], [0, 0.21, 0]));
  if (cls === 0) {
    g.add(part(geo.cyl6, mat(palette.wood), [0.008, 0.34, 0.008], [0.06, 0.17, 0]));
    g.add(part(geo.cone4, mat(0xcfd6dc, { metal: true }), [0.02, 0.05, 0.02], [0.06, 0.36, 0]));
  } else {
    const bow = new THREE.Mesh(geo.bow, mat(palette.wood));
    bow.position.set(0.06, 0.14, 0);
    bow.rotation.set(0, Math.PI / 2, Math.PI / 2);
    g.add(bow);
  }
  return g;
}

// bake merges a group of meshes into one geometry, with each part's colour
// in its vertices.
function bake(group: THREE.Group): THREE.BufferGeometry {
  group.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const source = o.geometry as THREE.BufferGeometry;
    const g = source.index ? source.toNonIndexed() : source.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position") g.deleteAttribute(name);
    g.applyMatrix4(o.matrixWorld);
    const c = (o.material as THREE.MeshStandardMaterial).color;
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let k = 0; k < colors.length; k += 3) c.toArray(colors, k);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  });
  const merged = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  return merged;
}

// Terrain props, placed with a little deterministic jitter.

function jitter(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function scenery(terrain: number, i: number): THREE.Group {
  const g = new THREE.Group();
  const ring = (k: number, r: number) => {
    const a = (k / 3) * Math.PI * 2 + jitter(i, k) * 0.9;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  };
  switch (terrain) {
    case Terrain.Forest:
      for (let k = 0; k < 4; k++) {
        const [x, z] = k === 3 ? [-0.45, 0.4] : ring(k, 0.55);
        const s = 0.8 + jitter(i, k + 7) * 0.5;
        g.add(part(geo.cyl6, mat(palette.wood), [0.03, 0.12 * s, 0.03], [x, 0.06 * s, z]));
        g.add(part(geo.cone6, mat(palette.leaf[k % 3]), [0.15 * s, 0.38 * s, 0.15 * s], [x, 0.3 * s, z]));
      }
      break;
    case Terrain.Hill:
      for (let k = 0; k < 2; k++) {
        const [x, z] = ring(k * 1.5, 0.5);
        g.add(part(geo.ball, mat(0xa49a55), [0.3, 0.16, 0.26], [x, 0, z]));
      }
      break;
    case Terrain.Mountain:
      for (let k = 0; k < 3; k++) {
        const [x, z] = k === 0 ? [0, -0.05] : ring(k * 1.4, 0.42);
        const h = k === 0 ? 1 : 0.6 + jitter(i, k) * 0.2;
        g.add(part(geo.cone6, mat(palette.rock), [0.42 * h, 0.95 * h, 0.42 * h], [x, 0.47 * h, z], [0, jitter(i, k) * 3, 0]));
        g.add(part(geo.cone6, mat(palette.snow), [0.16 * h, 0.3 * h, 0.16 * h], [x, 0.82 * h, z], [0, jitter(i, k) * 3, 0]));
      }
      break;
    case Terrain.Gold:
      for (let k = 0; k < 4; k++) {
        const [x, z] = ring(k, 0.52);
        const s = 0.7 + jitter(i, k) * 0.6;
        g.add(part(geo.ball, mat(palette.gold, { emissive: 0x7a5200, metal: true }), [0.08 * s, 0.13 * s, 0.08 * s], [x, 0.06, z], [jitter(i, k), 0, jitter(i, k + 3)]));
      }
      break;
    case Terrain.Crown: {
      const crown = new THREE.Group();
      crown.add(part(geo.cyl8, mat(palette.stone), [0.22, 0.14, 0.22], [0, 0.07, 0]));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 5, 10), mat(palette.gold, { emissive: 0x8a5a00, metal: true }));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.26;
      crown.add(band);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        crown.add(part(geo.cone4, mat(palette.gold, { emissive: 0x8a5a00, metal: true }), [0.04, 0.12, 0.04], [Math.cos(a) * 0.14, 0.34, Math.sin(a) * 0.14]));
      }
      crown.userData.spin = true;
      crown.position.set(0.45, 0, -0.35);
      g.add(crown);
      break;
    }
  }
  return g;
}

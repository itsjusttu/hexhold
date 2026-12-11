// The land of the island: natural ground colours with a little noise in
// them, rocky cliffs on the coast, and the small things that make a tile look
// lived in. Everything static is merged into one mesh, so a full map is a
// handful of draw calls.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Terrain } from "../../game/rules.ts";
import { seasonDecl, seasonUniforms, snowColor, snowy } from "./season.ts";

// Ground colours by terrain: grass, forest floor, dry upland, bare rock,
// gravel around a gold seam, and the paved crown hill.
export const ground = {
  top: [0x8a9f55, 0x5e7a3c, 0x9f9566, 0x878279, 0xa48f68, 0xb1a794],
  side: 0x6a5039,
  cliff: 0x77716a,
};

// Heights by terrain: kept close, so the land reads as one rolling surface.
const baseHeight = [0.12, 0.13, 0.2, 0.22, 0.12, 0.16];

// jitter is a fixed pseudo-random number in [0, 1) for hex i and salt k.
export function jitter(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// tileHeight is the height of a hex's top: its terrain's, give or take a
// little, so the land does not look machined.
export function tileHeight(terrain: number, i: number): number {
  return (baseHeight[terrain] ?? 0.12) + (jitter(i, 31) - 0.5) * 0.03;
}

// Shared noise for the ground shaders: value noise and a few octaves of it.
const noise = /* glsl */ `
float hhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hhash(i), hhash(i + vec2(1, 0)), u.x), mix(hhash(i + vec2(0, 1)), hhash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int k = 0; k < 4; k++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}
`;

// worldVarying adds the world position of each vertex of an instanced mesh.
function worldVarying(shader: THREE.WebGLProgramParametersWithUniforms, extra = ""): void {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\n${extra}`)
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>\nvWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
    );
}

// groundMaterial paints the land: patches of lighter and drier grass,
// darker moss, bare earth, lichen and snow on rock, gravel by the gold seams,
// paving on the crown hill. Each vertex carries how much of each ground it
// is (aGround: grass, earth, rock; aGround2: gravel, paving), so neighbouring
// hexes blend into each other.
export function groundMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aGround;\nattribute vec2 aGround2;\nvarying vec3 vWorld;\nvarying vec3 vGround;\nvarying vec2 vGround2;",
      )
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGround = aGround;\nvGround2 = aGround2;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\nvarying vec3 vGround;\nvarying vec2 vGround2;\n${seasonDecl}\n${noise}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 p = vWorld.xz;
        float broad = fbm(p * 0.9);
        float mid = fbm(p * 3.1 + 7.0);
        float fine = vnoise(p * 18.0);
        float speck = vnoise(p * 46.0);
        vec3 c = diffuseColor.rgb * (0.78 + 0.38 * broad + 0.12 * (fine - 0.5) + 0.12 * (speck - 0.5));
        // grass: dry sunlit patches, darker hollows, worn earth
        vec3 g = mix(c, c * vec3(1.2, 1.13, 0.76), smoothstep(0.5, 0.72, mid));
        g = mix(g, g * vec3(0.74, 0.87, 0.74), smoothstep(0.55, 0.78, 1.0 - mid) * 0.7);
        g = mix(g, vec3(0.43, 0.36, 0.26), smoothstep(0.74, 0.86, fbm(p * 5.3 + 3.0)) * 0.5);
        g *= uGrass;
        // the grass turns with the leaves: gold in autumn, dun in winter
        g = mix(g, uLeaf * dot(g, vec3(0.3, 0.59, 0.11)) * 2.2, uLeafAmt * 0.4);
        // upland: bare earth through thin grass
        vec3 e = mix(c, vec3(0.42, 0.34, 0.24), smoothstep(0.58, 0.78, mid) * 0.7);
        // rock: lichen and lying snow
        vec3 r = mix(c, c * vec3(0.9, 1.05, 0.85), smoothstep(0.5, 0.7, mid) * 0.5);
        r = mix(r, vec3(0.93, 0.95, 0.97), smoothstep(0.62, 0.7, broad * 0.6 + mid * 0.5));
        // gravel and ochre spoil
        vec3 v = mix(c, vec3(0.6, 0.5, 0.32), smoothstep(0.55, 0.75, mid) * 0.5) * (0.92 + 0.16 * step(0.82, fine));
        // worn paving
        vec2 q = fract(p * 3.0);
        vec3 w = c * (0.86 + 0.14 * smoothstep(0.0, 0.06, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y))));
        float sum = max(1e-3, vGround.x + vGround.y + vGround.z + vGround2.x + vGround2.y);
        diffuseColor.rgb = (g * vGround.x + e * vGround.y + r * vGround.z + v * vGround2.x + w * vGround2.y) / sum;
        // winter: a dusting of snow in drifts and a frost of specks, more on
        // high ground; the ground shows through everywhere
        float drift = broad * 0.55 + mid * 0.45 + (vWorld.y - 0.12) * 2.5 + vGround.z * 0.2;
        float lying = uSnow * (smoothstep(0.48, 0.62, drift) * 0.9 + step(0.72, fine) * 0.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, ${snowColor} * (0.94 + 0.08 * speck), lying);`,
      );
  };
  return m;
}

// Which ground each terrain is: grass, earth, rock, gravel, paving.
const groundOf: Record<number, [number, number, number, number, number]> = {
  [Terrain.Plain]: [1, 0, 0, 0, 0],
  [Terrain.Forest]: [1, 0, 0, 0, 0],
  [Terrain.Hill]: [0.3, 0.7, 0, 0, 0],
  [Terrain.Mountain]: [0, 0.2, 0.8, 0, 0],
  [Terrain.Gold]: [0.2, 0.2, 0, 0.6, 0],
  [Terrain.Crown]: [0, 0, 0, 0, 1],
};

// Land is the ground of the whole island as one surface. Each hex has a flat
// middle at its own height and colour (a plateau of radius plateau) and
// slopes out to its six corners, which take the average of the hexes that
// meet there: no gaps, no steps, and the colours run into each other.
export class Land {
  readonly mesh: THREE.Mesh;
  readonly grid: THREE.LineSegments;
  // corners[i][k] is the height of corner k of hex i.
  readonly corners: number[][] = [];
  private readonly base: THREE.Color[] = [];
  private readonly colors: THREE.BufferAttribute;

  static readonly plateau = 0.55;
  static readonly perHex = 13; // vertices: middle, inner ring, corners
  static readonly trianglesPerHex = 18;

  constructor(tiles: { terrain: number }[], position: (i: number) => [number, number], tops: number[]) {
    const n = tiles.length;
    const at = position;
    // across[i][e] is the hex across edge e of hex i, or -1 for the sea.
    // Edge e runs from corner e to corner e + 1; corner k points at angle k*60
    // degrees from +z, as on a three.js six-sided cylinder.
    const byPlace = new Map<string, number>();
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i);
      byPlace.set(`${Math.round(x * 100)},${Math.round(z * 100)}`, i);
    }
    const across = (i: number, e: number): number => {
      const a = ((e + 0.5) * Math.PI) / 3;
      const [x, z] = at(i);
      const key = `${Math.round((x + Math.sin(a) * Math.sqrt(3)) * 100)},${Math.round((z + Math.cos(a) * Math.sqrt(3)) * 100)}`;
      return byPlace.get(key) ?? -1;
    };
    const color = (i: number) => new THREE.Color(ground.top[tiles[i].terrain] ?? ground.top[0]);
    for (let i = 0; i < n; i++) this.base.push(color(i));

    const positions = new Float32Array(n * Land.perHex * 3);
    const colors = new Float32Array(n * Land.perHex * 3);
    const g1 = new Float32Array(n * Land.perHex * 3);
    const g2 = new Float32Array(n * Land.perHex * 2);
    const index: number[] = [];
    const lines: number[] = [];
    const put = (v: number, x: number, y: number, z: number, c: THREE.Color, w: number[]) => {
      positions.set([x, y, z], v * 3);
      colors.set([c.r, c.g, c.b], v * 3);
      g1.set([w[0], w[1], w[2]], v * 3);
      g2.set([w[3], w[4]], v * 2);
    };
    for (let i = 0; i < n; i++) {
      const [x, z] = at(i);
      const top = tops[i];
      const own = groundOf[tiles[i].terrain] ?? groundOf[0];
      const v0 = i * Land.perHex;
      put(v0, x, top, z, this.base[i], own);
      const heights: number[] = [];
      for (let k = 0; k < 6; k++) {
        const sx = Math.sin((k * Math.PI) / 3);
        const sz = Math.cos((k * Math.PI) / 3);
        put(v0 + 1 + k, x + sx * Land.plateau, top, z + sz * Land.plateau, this.base[i], own);
        // the hexes that meet at corner k: this one and those across edges k-1 and k
        const meet = [i, across(i, (k + 5) % 6), across(i, k)].filter((j) => j >= 0);
        const h = meet.reduce((s, j) => s + tops[j], 0) / meet.length;
        const c = new THREE.Color(0, 0, 0);
        const w = [0, 0, 0, 0, 0];
        for (const j of meet) {
          c.add(this.base[j]);
          (groundOf[tiles[j].terrain] ?? groundOf[0]).forEach((x, q) => (w[q] += x / meet.length));
        }
        c.multiplyScalar(1 / meet.length);
        put(v0 + 7 + k, x + sx, h, z + sz, c, w);
        heights.push(h);
      }
      this.corners.push(heights);
      for (let k = 0; k < 6; k++) {
        const k1 = (k + 1) % 6;
        // wound counter-clockwise seen from above, so the faces look up
        index.push(v0, v0 + 1 + k, v0 + 1 + k1);
        index.push(v0 + 1 + k, v0 + 7 + k, v0 + 7 + k1);
        index.push(v0 + 1 + k, v0 + 7 + k1, v0 + 1 + k1);
        // the faint grid: each shared edge once, and every coast edge
        const other = across(i, k);
        if (other < 0 || other > i) {
          const sx0 = Math.sin((k * Math.PI) / 3), sz0 = Math.cos((k * Math.PI) / 3);
          const sx1 = Math.sin((k1 * Math.PI) / 3), sz1 = Math.cos((k1 * Math.PI) / 3);
          lines.push(x + sx0, heights[k] + 0.006, z + sz0, x + sx1, heights[k1] + 0.006, z + sz1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.colors = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute("color", this.colors);
    geo.setAttribute("aGround", new THREE.BufferAttribute(g1, 3));
    geo.setAttribute("aGround2", new THREE.BufferAttribute(g2, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    this.mesh = new THREE.Mesh(geo, groundMaterial());
    this.mesh.receiveShadow = true;

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
    this.grid = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x1d160e, transparent: true, opacity: 0.09, depthWrite: false }));
  }

  // hexOf is the hex a triangle of the land mesh belongs to.
  hexOf(face: number): number {
    return Math.floor(face / Land.trianglesPerHex);
  }

  // heightAt is the height of the land at a fraction f (0 middle, 1 edge) of
  // the way from the middle of hex i towards its corner k.
  heightAt(i: number, k: number, f: number, top: number): number {
    if (f <= Land.plateau) return top;
    const corner = this.corners[i][((k % 6) + 6) % 6];
    return top + (corner - top) * ((f - Land.plateau) / (1 - Land.plateau));
  }

  // lowest is the lowest point of hex i's top.
  lowest(i: number, top: number): number {
    return Math.min(top, ...this.corners[i]);
  }

  // highest is the highest point of hex i's top.
  highest(i: number, top: number): number {
    return Math.max(top, ...this.corners[i]);
  }

  // flash washes the middle of hex i towards a colour, by k (0 to 1).
  flash(i: number, color: THREE.Color | null, k: number): void {
    const c = this.base[i].clone();
    if (color && k > 0) c.lerp(color, k * 0.55);
    for (let v = 0; v < 7; v++) c.toArray(this.colors.array as Float32Array, (i * Land.perHex + v) * 3);
    this.colors.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.grid.geometry.dispose();
    (this.grid.material as THREE.Material).dispose();
  }
}

// sideMaterial gives the hex columns layered rock: earth inland, grey cliffs
// on the coast (the colour comes per instance), banded by strata.
export function sideMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 1 });
  m.onBeforeCompile = (shader) => {
    worldVarying(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\n${noise}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float strata = vnoise(vec2((vWorld.x + vWorld.z) * 1.3, vWorld.y * 9.0));
        float grain = vnoise(vWorld.xz * 11.0 + vWorld.y * 5.0);
        diffuseColor.rgb *= 0.72 + 0.32 * strata + 0.1 * grain;
        // darker towards the water line
        diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-1.2, 0.0, vWorld.y));`,
      );
  };
  return m;
}

// ---- static scenery ----

const shapes = {
  cone: new THREE.ConeGeometry(1, 1, 7),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 6),
  rock: new THREE.DodecahedronGeometry(1, 0),
  bush: new THREE.IcosahedronGeometry(1, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
};

// A piece of scenery: a shape, where it stands, and its colour.
type Piece = { geo: THREE.BufferGeometry; matrix: THREE.Matrix4; color: THREE.Color | null };

function piece(
  geo: THREE.BufferGeometry,
  color: number | null,
  pos: [number, number, number],
  scale: [number, number, number],
  rotY = 0,
): Piece {
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(...pos),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0)),
    new THREE.Vector3(...scale),
  );
  return { geo, matrix, color: color === null ? null : new THREE.Color(color) };
}

// massif is a rock peak with volume: a lumpy, faceted dome, darker at its
// foot and white where the snow lies. Three shapes, reused.
const massifs: THREE.BufferGeometry[] = [];
function massif(variant: number): THREE.BufferGeometry {
  if (massifs[variant]) return massifs[variant];
  const g = new THREE.IcosahedronGeometry(1, 2).toNonIndexed();
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let k = 0; k < pos.count; k++) {
    v.fromBufferAttribute(pos, k);
    const bump = 0.78 + 0.32 * jitter(Math.round(v.x * 7) * 31 + Math.round(v.y * 7) * 17 + Math.round(v.z * 7) + variant * 101, 3);
    v.multiplyScalar(bump);
    // a peak: narrow towards the top, flat underneath
    const up = Math.max(0, v.y);
    v.x *= 1 - up * 0.55;
    v.z *= 1 - up * 0.55;
    v.y = Math.max(v.y, -0.15) * 1.25 + 0.18;
    pos.setXYZ(k, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const colors = new Float32Array(pos.count * 3);
  const rock = new THREE.Color(0x857f75);
  const dark = new THREE.Color(0x5f5a52);
  const snow = new THREE.Color(0xf1f3f5);
  const c = new THREE.Color();
  for (let k = 0; k < pos.count; k += 3) {
    // colour by face, so the facets read
    const y = (pos.getY(k) + pos.getY(k + 1) + pos.getY(k + 2)) / 3;
    const n = jitter(k, variant);
    if (y > 0.95 - n * 0.25) c.copy(snow);
    else c.copy(dark).lerp(rock, Math.min(1, Math.max(0, y * 0.9 + 0.3)) * (0.75 + n * 0.25));
    for (let j = 0; j < 3; j++) c.toArray(colors, (k + j) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  massifs[variant] = g;
  return g;
}

// pine is a tree of three tiers, as tall and dark as a northern forest.
function pine(out: Piece[], x: number, y: number, z: number, s: number, shade: number): void {
  const leaf = [0x2f4f2a, 0x37572d, 0x2a4626][shade % 3];
  out.push(piece(shapes.cyl, 0x4a3523, [x, y + 0.06 * s, z], [0.025 * s, 0.12 * s, 0.025 * s]));
  for (let t = 0; t < 3; t++) {
    const w = (0.17 - t * 0.04) * s;
    out.push(piece(shapes.cone, leaf, [x, y + (0.2 + t * 0.13) * s, z], [w, 0.24 * s, w], t + x));
  }
}

function stones(out: Piece[], i: number, y: number, count: number, radius: number, size: number): void {
  for (let k = 0; k < count; k++) {
    const a = jitter(i, 40 + k) * Math.PI * 2;
    const r = radius * (0.6 + jitter(i, 50 + k) * 0.4);
    const s = size * (0.6 + jitter(i, 60 + k) * 0.8);
    const grey = [0x8d877d, 0x9b958a, 0x767068][k % 3];
    out.push(piece(shapes.rock, grey, [Math.sin(a) * r, y + s * 0.3, Math.cos(a) * r], [s, s * 0.65, s * 0.9], a));
  }
}

// tufts are blades of grass in small clumps, light and dark.
function tufts(out: Piece[], i: number, y: number, count: number, radius: number, dry: boolean): void {
  for (let k = 0; k < count; k++) {
    const a = jitter(i, 100 + k) * Math.PI * 2;
    const r = radius * (0.35 + jitter(i, 110 + k) * 0.65);
    const s = 0.035 + jitter(i, 120 + k) * 0.03;
    const green = dry ? [0xa39a5c, 0x8e8a4f][k % 2] : [0x6f8f3e, 0x86a24a, 0x5b7b34][k % 3];
    out.push(piece(shapes.cone, green, [Math.sin(a) * r, y + s, Math.cos(a) * r], [s * 0.55, s * 2.2, s * 0.55], a));
  }
}

function bushes(out: Piece[], i: number, y: number, count: number, radius: number): void {
  for (let k = 0; k < count; k++) {
    const a = jitter(i, 70 + k) * Math.PI * 2;
    const r = radius * (0.65 + jitter(i, 80 + k) * 0.35);
    const s = 0.06 + jitter(i, 90 + k) * 0.05;
    const green = [0x4d6b32, 0x5b7a38, 0x435f2c][k % 3];
    out.push(piece(shapes.bush, green, [Math.sin(a) * r, y + s * 0.6, Math.cos(a) * r], [s, s * 0.8, s]));
  }
}

// tilePieces lists the scenery of hex i, relative to its centre. The middle
// of a plain stays clear: buildings and troops stand there.
function tilePieces(terrain: number, i: number, top: number): Piece[] {
  const out: Piece[] = [];
  switch (terrain) {
    case Terrain.Plain:
      tufts(out, i, top, 5 + Math.floor(jitter(i, 7) * 4), 0.8, false);
      if (jitter(i, 1) < 0.55) bushes(out, i, top, 2 + Math.floor(jitter(i, 2) * 2), 0.72);
      if (jitter(i, 3) < 0.6) stones(out, i, top, 1 + Math.floor(jitter(i, 4) * 2), 0.7, 0.05);
      if (jitter(i, 5) < 0.25) pine(out, Math.sin(jitter(i, 6) * 6.3) * 0.72, top, Math.cos(jitter(i, 6) * 6.3) * 0.72, 0.8, i);
      break;
    case Terrain.Forest: {
      const n = 7 + Math.floor(jitter(i, 1) * 3);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + jitter(i, k) * 0.7;
        const r = k === 0 ? 0.15 : 0.42 + jitter(i, k + 20) * 0.32;
        pine(out, Math.sin(a) * r, top, Math.cos(a) * r, 0.85 + jitter(i, k + 9) * 0.55, k + i);
      }
      bushes(out, i, top, 2, 0.6);
      break;
    }
    case Terrain.Hill:
      tufts(out, i, top, 6, 0.8, true);
      stones(out, i, top, 4, 0.62, 0.1);
      bushes(out, i, top, 2, 0.7);
      break;
    case Terrain.Mountain: {
      const v = i % 3;
      out.push({ geo: massif(v), matrix: new THREE.Matrix4().compose(new THREE.Vector3(0, top - 0.05, -0.02), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, jitter(i, 1) * 6.3, 0)), new THREE.Vector3(0.62, 0.95, 0.62)), color: null });
      for (let k = 0; k < 2; k++) {
        const a = jitter(i, 10 + k) * Math.PI * 2;
        out.push({ geo: massif((v + k + 1) % 3), matrix: new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(a) * 0.5, top - 0.05, Math.cos(a) * 0.5), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)), new THREE.Vector3(0.36, 0.55, 0.36)), color: null });
      }
      stones(out, i, top, 3, 0.78, 0.07);
      break;
    }
    case Terrain.Gold:
      stones(out, i, top, 5, 0.6, 0.09);
      break;
    case Terrain.Crown:
      stones(out, i, top, 6, 0.82, 0.05);
      break;
  }
  return out;
}

// scenery bakes the static scenery of every hex into one mesh with its
// colours in the vertices.
export function scenery(tiles: { terrain: number }[], position: (i: number) => [number, number], tops: number[], land: Land): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const at = new THREE.Matrix4();
  const local = new THREE.Vector3();
  tiles.forEach((t, i) => {
    const [x, z] = position(i);
    for (const p of tilePieces(t.terrain, i, tops[i])) {
      // a piece out on the slope sits as high as the land there
      local.setFromMatrixPosition(p.matrix);
      const f = Math.hypot(local.x, local.z);
      const k = Math.round(Math.atan2(local.x, local.z) / (Math.PI / 3));
      at.makeTranslation(x, land.heightAt(i, k, f, tops[i]) - tops[i], z);
      const src = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", src.attributes.position.clone());
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(at, p.matrix));
      if (p.color) {
        const colors = new Float32Array(g.attributes.position.count * 3);
        for (let k = 0; k < colors.length; k += 3) p.color.toArray(colors, k);
        g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      } else {
        g.setAttribute("color", src.attributes.color.clone());
      }
      g.computeVertexNormals();
      parts.push(g);
      src.dispose();
    }
  });
  const merged = parts.length ? mergeGeometries(parts)! : new THREE.BufferGeometry();
  for (const g of parts) g.dispose();
  const mesh = new THREE.Mesh(merged, snowy(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }), true));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

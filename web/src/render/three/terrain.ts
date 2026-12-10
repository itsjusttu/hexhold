// The land of the island: natural ground colours with a little noise in
// them, rocky cliffs on the coast, and the small things that make a tile look
// lived in. Everything static is merged into one mesh, so a full map is a
// handful of draw calls.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Terrain } from "../../game/rules.ts";

// Ground colours by terrain: grass, forest floor, dry upland, bare rock,
// gravel around a gold seam, and the paved crown hill.
export const ground = {
  top: [0x8a9f55, 0x5e7a3c, 0x9f9566, 0x878279, 0xa48f68, 0xb1a794],
  side: 0x6a5039,
  cliff: 0x77716a,
};

const baseHeight = [0.12, 0.16, 0.36, 0.3, 0.14, 0.26];

// jitter is a fixed pseudo-random number in [0, 1) for hex i and salt k.
export function jitter(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// tileHeight is the height of a hex's top: its terrain's, give or take a
// little, so the land does not look machined.
export function tileHeight(terrain: number, i: number): number {
  return (baseHeight[terrain] ?? 0.12) + (jitter(i, 31) - 0.5) * 0.06;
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

// capMaterial paints hex tops: patches of lighter and drier grass, darker
// moss in the forest, lichen and snow on rock, gravel by the gold seams.
// Each instance carries its terrain in the attribute aKind.
export function capMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ flatShading: false, roughness: 0.95 });
  m.onBeforeCompile = (shader) => {
    worldVarying(shader, "attribute float aKind;\nvarying float vKind;");
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind = aKind;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld;\nvarying float vKind;\n${noise}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 p = vWorld.xz;
        float broad = fbm(p * 0.9);
        float mid = fbm(p * 3.1 + 7.0);
        float fine = vnoise(p * 18.0);
        float speck = vnoise(p * 46.0);
        vec3 c = diffuseColor.rgb * (0.76 + 0.42 * broad + 0.12 * (fine - 0.5) + 0.12 * (speck - 0.5));
        int kind = int(vKind + 0.5);
        if (kind == 0 || kind == 1) {
          // dry, sunlit grass in patches; darker clover in the hollows
          c = mix(c, c * vec3(1.22, 1.14, 0.74), smoothstep(0.5, 0.72, mid));
          c = mix(c, c * vec3(0.72, 0.86, 0.72), smoothstep(0.55, 0.78, 1.0 - mid) * 0.7);
          // worn earth where the grass is thin
          c = mix(c, vec3(0.45, 0.37, 0.26), smoothstep(0.74, 0.86, fbm(p * 5.3 + 3.0)) * 0.55);
        } else if (kind == 2) {
          // upland: bare earth showing through
          c = mix(c, vec3(0.42, 0.34, 0.24), smoothstep(0.58, 0.78, mid) * 0.7);
        } else if (kind == 3) {
          // rock: lichen and lying snow
          c = mix(c, c * vec3(0.9, 1.05, 0.85), smoothstep(0.5, 0.7, mid) * 0.5);
          c = mix(c, vec3(0.93, 0.95, 0.97), smoothstep(0.62, 0.7, broad * 0.6 + mid * 0.5));
        } else if (kind == 4) {
          // gravel and ochre spoil around the seam
          c = mix(c, vec3(0.62, 0.48, 0.25), smoothstep(0.55, 0.75, mid) * 0.6);
          c *= 0.92 + 0.16 * step(0.82, fine);
        } else {
          // worn paving: a faint grid of joints
          vec2 q = fract(p * 3.0);
          float joint = smoothstep(0.0, 0.06, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)));
          c *= 0.86 + 0.14 * joint;
        }
        diffuseColor.rgb = c;`,
      );
  };
  return m;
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
export function scenery(tiles: { terrain: number }[], position: (i: number) => [number, number], tops: number[]): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const at = new THREE.Matrix4();
  tiles.forEach((t, i) => {
    const [x, z] = position(i);
    at.makeTranslation(x, 0, z);
    for (const p of tilePieces(t.terrain, i, tops[i])) {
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
  const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

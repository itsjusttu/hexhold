// Small signs of life on the map: smoke from every keep's chimney, a guard
// pacing behind each keep, a few flocks of birds circling high above, and
// snow falling in winter. Each kind is one mesh moved in the render loop, so
// a full map costs four draw calls.

import * as THREE from "three";

export interface Keep {
  at: THREE.Vector3; // the keep's base
  color: THREE.Color;
}

const maxKeeps = 64;
const puffs = 6; // per chimney
const chimney = new THREE.Vector3(0.2, 0.47, 0); // on the keep model
const flocks = 3;
const perFlock = 5;
const flakes = 1200;

export class Life {
  readonly group = new THREE.Group();
  private keeps: Keep[] = [];
  private readonly smoke: THREE.InstancedMesh;
  private readonly guards: THREE.InstancedMesh;
  private readonly birds: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private span = 10; // the radius the birds fly, set to the map
  private readonly snow: THREE.Points;
  private readonly flakeSeed = new Float32Array(flakes * 3);

  constructor() {
    this.smoke = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.09, 0),
      new THREE.MeshLambertMaterial({ color: 0xe2ded6, transparent: true, opacity: 0.6, depthWrite: false }),
      maxKeeps * puffs,
    );
    this.smoke.renderOrder = 3;

    this.guards = new THREE.InstancedMesh(guardGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.8 }), maxKeeps);
    this.guards.castShadow = true;

    this.birds = new THREE.InstancedMesh(birdGeometry(), new THREE.MeshBasicMaterial({ color: 0x3d3832, side: THREE.DoubleSide }), flocks * perFlock);

    for (const mesh of [this.smoke, this.guards, this.birds]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.birds.count = flocks * perFlock;

    for (let k = 0; k < this.flakeSeed.length; k++) this.flakeSeed[k] = Math.random();
    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(flakes * 3), 3));
    this.snow = new THREE.Points(
      flakeGeo,
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, map: flakeTexture(), transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.snow.frustumCulled = false;
    this.snow.visible = false;
    this.group.add(this.snow);
  }

  // setSnow lets snow fall or stops it.
  setSnow(on: boolean): void {
    this.snow.visible = on;
  }

  // setKeeps says where the keeps stand and whose they are.
  setKeeps(keeps: Keep[]): void {
    this.keeps = keeps.slice(0, maxKeeps);
    this.smoke.count = this.keeps.length * puffs;
    this.guards.count = this.keeps.length;
    this.keeps.forEach((k, j) => this.guards.setColorAt(j, k.color));
    if (this.guards.instanceColor) this.guards.instanceColor.needsUpdate = true;
  }

  // setSpan sizes the birds' circle to the map.
  setSpan(radius: number): void {
    this.span = radius;
  }

  update(time: number): void {
    const { m, q, v, s } = this;
    this.keeps.forEach((k, j) => {
      // Smoke: puffs rise, drift with the wind, swell and thin out.
      for (let p = 0; p < puffs; p++) {
        const t = (time * 0.16 + p / puffs + j * 0.37) % 1;
        v.copy(k.at).add(chimney);
        v.x += t * 0.45 + Math.sin(time * 0.8 + p + j) * 0.04;
        v.y += t * 1.1;
        v.z -= t * 0.15;
        const size = (0.5 + t * 1.6) * Math.sqrt(1 - t);
        m.compose(v, q.identity(), s.setScalar(size));
        this.smoke.setMatrixAt(j * puffs + p, m);
      }
      // Guard: paces to and fro on an arc behind the keep.
      const swing = Math.sin(time * 0.35 + j * 1.3);
      const a = Math.PI + swing * 1.1;
      v.set(Math.sin(a) * 0.45, 0, Math.cos(a) * 0.45).add(k.at);
      const heading = a + (Math.cos(time * 0.35 + j * 1.3) >= 0 ? Math.PI / 2 : -Math.PI / 2);
      v.y += Math.abs(Math.sin(time * 4 + j)) * 0.012; // a small step
      m.compose(v, q.setFromAxisAngle(this.up, heading), s.setScalar(1));
      this.guards.setMatrixAt(j, m);
    });
    this.smoke.instanceMatrix.needsUpdate = true;
    this.guards.instanceMatrix.needsUpdate = true;

    // Birds: each flock flies a wide circle in a loose V and flaps.
    for (let f = 0; f < flocks; f++) {
      const r = this.span * (0.45 + f * 0.22);
      const a = time * (0.05 + f * 0.012) * (f % 2 ? -1 : 1) + f * 2.1;
      const dir = f % 2 ? -1 : 1;
      for (let b = 0; b < perFlock; b++) {
        const back = Math.ceil(b / 2) * 0.35;
        const side = (b % 2 ? 1 : -1) * Math.ceil(b / 2) * 0.3;
        const ab = a - (back / r) * dir;
        const rr = r + side;
        v.set(Math.cos(ab) * rr, 4.2 + f * 0.6 + Math.sin(time * 0.7 + b) * 0.08, Math.sin(ab) * rr);
        const flap = 0.35 + 0.65 * Math.abs(Math.sin(time * 7 + b * 1.7 + f));
        m.compose(v, q.setFromAxisAngle(this.up, -ab + (dir > 0 ? Math.PI : 0)), s.set(1, flap, 1));
        this.birds.setMatrixAt(f * perFlock + b, m);
      }
    }
    this.birds.instanceMatrix.needsUpdate = true;

    if (this.snow.visible) {
      // Flakes fall through a column over the island, swaying, and start
      // again at the top.
      const pos = this.snow.geometry.attributes.position as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      const r = this.span * 1.1;
      const top = 5;
      for (let k = 0; k < flakes; k++) {
        const sx = this.flakeSeed[k * 3], sy = this.flakeSeed[k * 3 + 1], sz = this.flakeSeed[k * 3 + 2];
        const y = top - ((time * (0.25 + sz * 0.2) + sy * top) % top);
        a[k * 3] = (sx * 2 - 1) * r + Math.sin(time * 0.9 + k) * 0.12;
        a[k * 3 + 1] = y;
        a[k * 3 + 2] = (sz * 2 - 1) * r + Math.cos(time * 0.7 + k * 1.3) * 0.12;
      }
      pos.needsUpdate = true;
    }
  }

  dispose(): void {
    (this.snow.material as THREE.PointsMaterial).map?.dispose();
    for (const mesh of [this.smoke, this.guards, this.birds, this.snow]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  }
}

// guardGeometry is a small soldier with a spear, the size of a troop figure.
function guardGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.045, 0.06, 0.2, 6).translate(0, 0.1, 0);
  const head = new THREE.SphereGeometry(0.045, 6, 4).translate(0, 0.25, 0);
  const spear = new THREE.CylinderGeometry(0.008, 0.008, 0.42, 4).translate(0.07, 0.2, 0);
  const parts = [body, head, spear].map((g) => g.toNonIndexed());
  const geo = new THREE.BufferGeometry();
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3);
  let at = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array as Float32Array, at);
    at += g.attributes.position.array.length;
    g.dispose();
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

// birdGeometry is two thin wings in a V; scaling it on y flaps them.
function birdGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  // wing tips at x = ±0.11, raised; the body runs along z
  const pos = [0, 0, 0.035, -0.11, 0.045, -0.015, 0, 0, -0.035, 0, 0, 0.035, 0, 0, -0.035, 0.11, 0.045, -0.015];
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

// flakeTexture is a soft white dot.
function flakeTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.5, "rgba(255,255,255,0.6)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

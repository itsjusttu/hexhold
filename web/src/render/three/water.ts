// The sea around the island: low-poly waves moved on the GPU, clear shallows
// over a sandy seabed near the coast, deep blue further out, and foam that
// laps at the shore.

import * as THREE from "three";

const seaLevel = -0.2;
const bedLevel = -0.85;

const shallow = new THREE.Color(0x26b3bf);
const deep = new THREE.Color(0x1f6f9e);

export class Sea {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // coast is the distance from the centre to the island's edge; shore holds
  // the centres of the hexes on the edge.
  constructor(coast: number, shore: [number, number][]) {
    const size = coast * 9;
    this.group.add(this.water(size, coast), this.bed(size, coast), this.foam(shore));
  }

  update(seconds: number): void {
    this.time.value = seconds;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }

  private water(size: number, coast: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(size, size, 90, 90).rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.42, metalness: 0.05, transparent: true });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.time;
      shader.uniforms.uCoast = { value: coast };
      shader.uniforms.uShallow = { value: shallow };
      shader.uniforms.uDeep = { value: deep };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vSea;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vSea = position.xz;
          transformed.y += sin(position.x * 0.7 + uTime * 1.1) * 0.045 + cos(position.z * 0.6 + uTime * 0.8) * 0.045
            + sin((position.x + position.z) * 1.7 + uTime * 2.1) * 0.015;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uCoast;\nuniform vec3 uShallow;\nuniform vec3 uDeep;\nvarying vec2 vSea;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float off = length(vSea) - uCoast;
          float depth = smoothstep(-0.5, 5.0, off);
          diffuseColor.rgb = mix(uShallow, uDeep, depth);
          diffuseColor.a = mix(0.7, 0.95, depth);`,
        );
    };
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = seaLevel;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    this.track(geo, material);
    return mesh;
  }

  // bed is the sea floor: sand under the shallows, darkening with depth.
  private bed(size: number, coast: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(size, size, 48, 48).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const sand = new THREE.Color(0xcdb57c);
    const dark = new THREE.Color(0x1a4f6e);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const off = Math.hypot(pos.getX(k), pos.getZ(k)) - coast;
      c.copy(sand).lerp(dark, THREE.MathUtils.smoothstep(off, 0, 4));
      c.toArray(colors, k * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = bedLevel;
    this.track(geo, material);
    return mesh;
  }

  // foam is a hex ring around every coastal hex at the waterline. Where it
  // overlaps a neighbour, the neighbour's column hides it.
  private foam(shore: [number, number][]): THREE.Mesh {
    const inner = 0.97;
    const outer = 1.42;
    const ring = new THREE.RingGeometry(inner, outer, 6, 1, Math.PI / 2).rotateX(-Math.PI / 2);
    const ringPos = ring.attributes.position;
    const per = ringPos.count;
    const position = new Float32Array(per * shore.length * 3);
    const edge = new Float32Array(per * shore.length);
    const phase = new Float32Array(per * shore.length);
    shore.forEach(([x, z], s) => {
      for (let k = 0; k < per; k++) {
        const v = s * per + k;
        const rx = ringPos.getX(k);
        const rz = ringPos.getZ(k);
        position.set([x + rx, 0, z + rz], v * 3);
        edge[v] = (Math.hypot(rx, rz) - inner) / (outer - inner) > 0.5 ? 1 : 0;
        phase[v] = s * 1.7;
      }
    });
    const index: number[] = [];
    const ringIndex = ring.index!;
    for (let s = 0; s < shore.length; s++) {
      for (let k = 0; k < ringIndex.count; k++) index.push(ringIndex.getX(k) + s * per);
    }
    ring.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geo.setAttribute("edge", new THREE.BufferAttribute(edge, 1));
    geo.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
    geo.setIndex(index);

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute float edge;
        attribute float phase;
        varying float vEdge;
        varying float vPhase;
        void main() {
          vEdge = edge;
          vPhase = phase;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float uTime;
        varying float vEdge;
        varying float vPhase;
        void main() {
          float lap = fract(uTime * 0.22 + vPhase * 0.13);
          float band = 1.0 - smoothstep(0.0, 0.16, abs(vEdge - lap));
          float alpha = (1.0 - vEdge) * 0.55 + band * (1.0 - lap) * 0.6;
          gl_FragColor = vec4(vec3(1.0), alpha);
          #include <fog_fragment>
        }`,
    });
    material.uniforms.uTime = this.time;
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.y = seaLevel + 0.03;
    mesh.renderOrder = 2;
    this.track(geo, material);
    return mesh;
  }

  private track(geo: THREE.BufferGeometry, material: THREE.Material): void {
    this.geometries.push(geo);
    this.materials.push(material);
  }
}

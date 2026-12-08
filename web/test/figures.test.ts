import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { figures, troops } from "../src/render/three/models.ts";

describe("unit stacks", () => {
  const sum = (f: number[]) => f.reduce((a, b) => a + b, 0);

  it("shows small bands one figure per soldier", () => {
    expect(figures([2, 1, 0])).toEqual([2, 1, 0]);
  });

  it("grows with the band, up to 12 figures", () => {
    let last = 0;
    for (const n of [5, 10, 20, 40, 80, 500]) {
      const shown = sum(figures([n, 0, 0]));
      expect(shown).toBeGreaterThanOrEqual(last);
      expect(shown).toBeLessThanOrEqual(12);
      last = shown;
    }
    expect(last).toBe(12);
  });

  it("keeps a figure for every class present", () => {
    const f = figures([200, 1, 1]);
    expect(f[1]).toBe(1);
    expect(f[2]).toBe(1);
    expect(sum(f)).toBeLessThanOrEqual(12);
  });

  it("draws an empty band as a plain disc", () => {
    const mesh = troops([0, 0, 0], new THREE.Color(0xff0000)).children[0] as THREE.Mesh;
    const pos = mesh.geometry.attributes.position.array as Float32Array;
    expect(pos.length).toBeGreaterThan(0);
    expect(pos.every((v) => Number.isFinite(v))).toBe(true);
  });
});

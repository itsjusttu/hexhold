// The time of year on the 3D map. The ground, the scenery and the buildings
// read these shared uniforms, so a change of season is a few numbers, not a
// rebuild: leaves turn, grass dries, snow settles on everything that faces up.

import * as THREE from "three";
import type { Season } from "../../game/seasons.ts";

export const seasonUniforms = {
  // uSnow: how much snow lies, 0 to 1.
  uSnow: { value: 0 },
  // uGrass multiplies the grass; uLeaf is the colour leaves turn towards,
  // by uLeafAmt.
  uGrass: { value: new THREE.Color(1, 1, 1) },
  uLeaf: { value: new THREE.Color(1, 1, 1) },
  uLeafAmt: { value: 0 },
};

// Light for each season: sun colour and strength, sky and ground fill, haze.
export interface SeasonLight {
  sun: number;
  sunPower: number;
  sky: number;
  floor: number;
  fill: number;
  fog: number;
}

const looks: Record<Season, { snow: number; grass: [number, number, number]; leaf: [number, number, number]; leafAmt: number; light: SeasonLight }> = {
  spring: {
    snow: 0,
    grass: [0.94, 1.08, 0.86],
    leaf: [0.55, 0.85, 0.35],
    leafAmt: 0.25,
    light: { sun: 0xffe0b8, sunPower: 3.2, sky: 0xbcd0dc, floor: 0x4f5038, fill: 1.05, fog: 0xb8c6cc },
  },
  summer: {
    snow: 0,
    grass: [1, 1, 1],
    leaf: [1, 1, 1],
    leafAmt: 0,
    light: { sun: 0xffc690, sunPower: 3.4, sky: 0xb3c4d0, floor: 0x544a3c, fill: 1.0, fog: 0xb0bcc6 },
  },
  autumn: {
    snow: 0,
    grass: [1.03, 1.0, 0.9],
    leaf: [1.0, 0.55, 0.16],
    leafAmt: 0.7,
    light: { sun: 0xffbf86, sunPower: 3.2, sky: 0xb3c2cc, floor: 0x54483a, fill: 1.0, fog: 0xb2bcc2 },
  },
  winter: {
    // a dusting, not a blanket: terrain and borders must still read
    snow: 0.5,
    grass: [0.95, 0.92, 0.85],
    leaf: [0.7, 0.62, 0.5],
    leafAmt: 0.4,
    light: { sun: 0xf0f2fa, sunPower: 2.6, sky: 0xc6d4e2, floor: 0x5a6470, fill: 1.0, fog: 0xc8d2dc },
  },
};

// applySeason sets the uniforms and returns the light for the season.
export function applySeason(s: Season): SeasonLight {
  const l = looks[s];
  seasonUniforms.uSnow.value = l.snow;
  seasonUniforms.uGrass.value.setRGB(...l.grass);
  seasonUniforms.uLeaf.value.setRGB(...l.leaf);
  seasonUniforms.uLeafAmt.value = l.leafAmt;
  return l.light;
}

export const snowColor = "vec3(0.84, 0.87, 0.91)";

// GLSL that turns green leaves towards uLeaf. Only the lighter greens of
// bushes and grass turn: the dark pines stay green all year.
export const leafTint = /* glsl */ `
{
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
  float leaf = smoothstep(0.01, 0.05, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * smoothstep(0.075, 0.1, lum);
  diffuseColor.rgb = mix(diffuseColor.rgb, uLeaf * lum * 2.6, leaf * uLeafAmt);
}`;

// GLSL that lays snow on faces looking up; runs after the normal is known.
export const snowOnTop = /* glsl */ `
{
  float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  diffuseColor.rgb = mix(diffuseColor.rgb, ${snowColor}, uSnow * smoothstep(0.45, 0.75, up));
}`;

export const seasonDecl = "uniform float uSnow;\nuniform vec3 uGrass;\nuniform vec3 uLeaf;\nuniform float uLeafAmt;";

// snowy makes a material take the season: leaves change colour if leaves is
// set, and snow lies on its tops.
export function snowy<M extends THREE.Material>(m: M, leaves = false): M {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    Object.assign(shader.uniforms, seasonUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${seasonDecl}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${leaves ? leafTint : ""}\n${snowOnTop}`);
  };
  m.customProgramCacheKey = () => `season-${leaves}`;
  return m;
}

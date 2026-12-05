import * as THREE from 'three';
import { patchFog } from './atmosphere.ts';
import { quality } from './quality.ts';

/** Fewer octaves sum to less, so scale them to the four-octave range the colours were tuned on. */
const AMPLITUDE = ((1 - 0.5 ** 4) / (1 - 0.5 ** quality.octaves)).toFixed(4);

/**
 * Procedural ground detail, drawn in the fragment shader from world position so it never tiles or stretches:
 * mottled grass with fine blades, pebbly dirt, banded rock (projected from three sides). Each fragment
 * blends them by the `splat` weights (grass, dirt, rock) baked per vertex, tints the vertex colour, and
 * bumps the normal. Fine octaves fade with distance, so the hill stays calm from the overview.
 */
const NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5; float s = 0.0; for (int i = 0; i < ${quality.octaves}; i++) { s += a * vn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s * ${AMPLITUDE}; }
  float cells(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); float d = 1.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      d = min(d, length(g + vec2(h21(i + g), h21(i + g + 7.7)) - f));
    }
    return d;
  }
  float strata(vec2 uv) { return fbm(uv * vec2(0.9, 3.2)) * 0.75 + vn(uv * vec2(6.0, 17.0)) * 0.25; }

  // tint.rgb multiplies the vertex colour; tint.a is a height in [0, 1] for the bump.
  vec4 groundDetail(vec3 p, vec3 splat, vec3 n, float dist) {
    float near = 1.0 - smoothstep(35.0, 150.0, dist);
    float mid = 1.0 - smoothstep(120.0, 380.0, dist);

    float g1 = fbm(p.xz * 0.55);
    float g2 = vn(p.xz * 6.5);
    float g3 = vn(vec2(p.x * 38.0, p.z * 13.0));
    float grassH = g2 * 0.5 + g3 * 0.5;
    vec3 grass = vec3(0.72 + 0.6 * g1) * mix(vec3(1.06, 1.03, 0.84), vec3(0.88, 1.0, 0.96), g2);
    grass *= 1.0 + (g3 - 0.5) * 0.35 * near;

    float c = cells(p.xz * 4.6);
    float pebble = smoothstep(0.12, 0.5, c);
    float grain = vn(p.xz * 27.0);
    vec3 dirt = vec3((0.7 + 0.26 * (1.0 - pebble) * near + 0.5 * g1 * 0.5) * (0.9 + 0.2 * grain * near));
    dirt *= vec3(1.04, 1.0, 0.94);
    // Wet and dry patches, metres across: damp dirt is darker and cooler.
    dirt *= mix(vec3(0.74, 0.76, 0.8), vec3(1.1, 1.06, 1.0), smoothstep(0.3, 0.7, vn(p.xz * 0.07 + 5.0)));
    float dirtH = (1.0 - pebble) * 0.8 + grain * 0.2;

    vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
    float rs = strata(p.zy) * w.x + strata(p.xy) * w.z + strata(p.xz * 1.4 + p.y) * w.y;
    float crack = smoothstep(0.34, 0.5, rs);
    vec3 rock = vec3(0.55 + 0.7 * rs) * mix(vec3(1.0, 0.97, 0.92), vec3(0.93, 0.97, 1.04), crack);
    float rockH = rs;

    float s = max(splat.x + splat.y + splat.z, 1e-3);
    vec3 tint = (grass * splat.x + dirt * splat.y + rock * splat.z) / s;
    float height = (grassH * splat.x + dirtH * splat.y + rockH * splat.z) / s;
    // Past the near range only the coarse mottling is left.
    tint = mix(vec3(0.72 + 0.6 * g1), tint, mid);
    // Far past the hill, patches of drier and lusher grass, so the ground never tiles.
    float macro = fbm(p.xz * 0.006 + 3.0);
    tint *= mix(vec3(1.1, 1.04, 0.84), vec3(0.86, 0.98, 0.98), smoothstep(0.3, 0.7, macro));
    return vec4(tint, height * near);
  }
`;

const BUMP = /* glsl */ `
  vec3 bumpNormal(vec3 pos, vec3 normal, vec2 dHdxy, float faceDirection) {
    vec3 sx = normalize(dFdx(pos)); vec3 sy = normalize(dFdy(pos));
    vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
    float det = dot(sx, r1) * faceDirection;
    return normalize(abs(det) * normal - sign(det) * (dHdxy.x * r1 + dHdxy.y * r2));
  }
`;

/**
 * Give a standard material the ground detail. The weights (grass, dirt, rock) come from a per-vertex `splat`
 * attribute, or are the same everywhere when `fixed` is given (the dirt of the jumps and berms).
 */
export function withGroundDetail<T extends THREE.MeshStandardMaterial>(material: T, fixed?: readonly [number, number, number]): T {
  const splat = fixed ? `vec3(${fixed.map((v) => v.toFixed(3)).join(', ')})` : 'splat';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${fixed ? '' : 'attribute vec3 splat;\n'}varying vec3 vSplat;\nvarying vec3 vWorld;\nvarying vec3 vWorldN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSplat = ${splat};\nvWorld = transformed;\nvWorldN = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSplat;\nvarying vec3 vWorld;\nvarying vec3 vWorldN;\n${NOISE}\n${BUMP}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec4 detail = groundDetail(vWorld, vSplat, normalize(vWorldN), length(vViewPosition));
        diffuseColor.rgb *= detail.rgb;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = bumpNormal(-vViewPosition, normal, vec2(dFdx(detail.a), dFdy(detail.a)) * 1.6, faceDirection);`);
    patchFog(shader);
  };
  material.customProgramCacheKey = () => `ground-detail-${splat}`;
  return material;
}

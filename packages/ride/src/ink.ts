import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Course } from './course.ts';

/**
 * The ink look for the 2.5D view (`?look=ink`, or K in the game): everything is drawn as if by hand, and redrawn a few times a
 * second, so lines and fills "boil" the way a hand-animated cartoon does. Presentation only, like the rest of the 3D view: it reads
 * nothing from the sim but the rider's speed and position, and all its randomness is hashed from positions and the drawing number,
 * never `Math.random`, so it cannot touch a run or a replay.
 *
 * Three parts, each drawn its own way rather than one filter over the frame:
 * - fills: three-tone shading, halftone shadows, rim light on the player and a wobble that changes every drawing;
 * - outlines: an inverted hull per solid (bike, rider, trees, rocks, logs, posts, ridges, dust), with pen pressure that varies along
 *   the line and between drawings, and its own wobble, so a line and its fill do not quite register;
 * - strokes on the ground: trail edges, crests and landings, ruts and grass ticks, deck edges and sign frames, as tapered pen strokes
 *   that start and stop a little differently on every drawing.
 */
export const INK = {
  /** Drawings per second at rest, plus this many per m/s of rider speed, up to the cap: the faster you ride, the faster it redraws. */
  fps: 6,
  fpsPerSpeed: 0.3,
  fpsMax: 12,
  /** How far a redraw moves things (CSS px): the world, and the rider (scaled up with speed). */
  wobble: 0.85,
  riderWobble: 0.5,
  riderWobblePerSpeed: 0.018,
  /** Outline width (CSS px). Ground strokes are this times their own weight. */
  line: 2.3,
  /** Print pitch (CSS px) and light levels for dots and hatch strokes. */
  hatch: 4.5,
  hatchFrom: 0.88,
  crossFrom: 0.54,
  ink: '#151c30',
  paper: '#efe7d2',
  sky: 'linear-gradient(#cfdde0 0%, #e8e6d6 42%, #f1e9d5 70%)',
};

type U<T> = { value: T };

/** Uniforms every ink material shares by reference: one write a frame moves them all. */
interface Shared {
  uInkStep: U<number>;
  uInkRes: U<THREE.Vector2>;
  uInkDpr: U<number>;
  uInkColor: U<THREE.Color>;
  uInkLine: U<number>;
  uInkHatch: U<THREE.Vector3>;
}

/**
 * One thing that moves as a whole (the world, a bike). Its wobble is taken relative to `anchor`, so a bike's lines boil in place
 * instead of swimming through a noise field as it rides along.
 */
export interface InkGroup {
  u: { uInkAnchor: U<THREE.Vector3>; uInkFreq: U<number>; uInkWobble: U<number> };
  alpha: number;
  fog: boolean;
  hero: boolean;
}

/** Noise, jitter and the pixel nudge, shared by every ink shader. Names are prefixed so they never meet three's own. */
export const INK_COMMON = /* glsl */ `
uniform float uInkStep;
uniform vec2 uInkRes;
uniform float uInkDpr;
uniform vec3 uInkColor;
uniform float uInkLine;
uniform vec3 uInkHatch;
uniform vec3 uInkAnchor;
uniform float uInkFreq;
uniform float uInkWobble;
float inkHash( vec3 p ) {
  p = fract( p * 0.3183099 + 0.1 );
  p *= 17.0;
  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float inkNoise( vec3 x ) {
  vec3 i = floor( x );
  vec3 f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( inkHash( i ), inkHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ), mix( inkHash( i + vec3( 0.0, 1.0, 0.0 ) ), inkHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
    mix( mix( inkHash( i + vec3( 0.0, 0.0, 1.0 ) ), inkHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ), mix( inkHash( i + vec3( 0.0, 1.0, 1.0 ) ), inkHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),
    f.z ) * 2.0 - 1.0;
}
// A 2D offset in [-1, 1] for a world point: smooth in space, so a shape bends rather than shatters, and a fresh sample every drawing.
vec2 inkJitter( vec3 p, float seed ) {
  vec3 o = vec3( uInkStep * 12.9898 + seed * 7.31, uInkStep * 4.1414 - seed * 3.17, uInkStep * 7.233 + seed );
  vec3 q = ( p - uInkAnchor ) * uInkFreq + o;
  return vec2( inkNoise( q ), inkNoise( q + vec3( 31.4, 17.2, 5.9 ) ) ) * 0.75
    + vec2( inkNoise( q * 3.1 + 2.3 ), inkNoise( q * 3.1 + 9.7 ) ) * 0.25;
}
// Move a clip-space position by a screen offset in CSS pixels.
vec4 inkNudge( vec4 clip, vec2 px ) {
  clip.xy += px * uInkDpr * 2.0 / uInkRes * clip.w;
  return clip;
}
`;

/** Patched in after three's `project_vertex`: the fill's wobble. */
export const INK_FILL_VERTEX = /* glsl */ `
#include <project_vertex>
{
  vec4 inkW = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
  inkW = instanceMatrix * inkW;
  #endif
  inkW = modelMatrix * inkW;
  float inkNear = 1.0 - smoothstep( 12.0, 56.0, -mvPosition.z );
  gl_Position = inkNudge( gl_Position, inkJitter( inkW.xyz, 0.0 ) * uInkWobble * inkNear );
}
`;

/** The screen stays registered to the paper. Only the short hatch marks redraw. */
export const INK_FILL_FRAGMENT = /* glsl */ `
{
  vec2 inkPx = gl_FragCoord.xy / uInkDpr;
  #ifdef INK_HATCH
  float inkLum = dot( outgoingLight, vec3( 0.299, 0.587, 0.114 ) );
  float inkBase = max( 1e-3, dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) );
  float inkLit = inkLum / inkBase;
  float inkShade = 1.0 - smoothstep( 0.16, uInkHatch.y, inkLit );
  float inkDeep = 1.0 - smoothstep( 0.12, uInkHatch.z, inkLit );
  vec2 plate = mat2( .8, .6, -.6, .8 ) * inkPx / uInkHatch.x;
  float dotSize = .08 + .27 * inkShade;
  float dots = 1.0 - smoothstep( dotSize - .09, dotSize + .09, length( fract( plate ) - .5 ) );
  float slash = 1.0 - smoothstep( .02, .16, abs( fract( plate.x * .73 ) - .5 ) );
  slash *= step( .4, inkHash( vec3( floor( plate * vec2( .73, .25 ) ), uInkStep ) ) );
  float detail = 1.0 - smoothstep( 8.0, 36.0, vViewPosition.z );
  outgoingLight *= mix( vec3( 1.06, 1.02, .96 ), vec3( .78, .94, 1.14 ), inkShade );
  outgoingLight = mix( outgoingLight, uInkColor, detail * ( .34 * dots * inkShade + .19 * slash * inkDeep ) );
  #ifdef INK_HERO
    // A hard sliver on the sky-facing edge, not a halo around every part.
    float rim = 1.0 - smoothstep( .18, .34, abs( dot( normal, normalize( vViewPosition ) ) ) );
    outgoingLight += rim * smoothstep( .12, .45, normal.y + normal.x * .42 ) *
      ( .12 + .28 * min( 1.0, inkLit ) ) * vec3( 1., .81, .48 );
  #endif
  #endif
  outgoingLight *= 0.93 + 0.07 * inkHash( vec3( floor( inkPx * 0.5 ), 7.0 ) );
}
`;

/** Outline: the solid drawn again from its back faces, pushed out along its screen-space normal by a pen width that varies. */
export const INK_HULL_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${INK_COMMON}
void main() {
  vec4 inkP = vec4( position, 1.0 );
  vec3 inkN = normal;
  #ifdef USE_INSTANCING
  inkP = instanceMatrix * inkP;
  inkN = mat3( instanceMatrix ) * inkN;
  #endif
  vec4 mvPosition = modelViewMatrix * inkP;
  vec3 inkVn = normalize( normalMatrix * inkN );
  vec4 inkW = modelMatrix * inkP;
  vec4 inkC0 = projectionMatrix * mvPosition;
  vec4 inkC1 = projectionMatrix * ( mvPosition + vec4( inkVn * 0.05, 0.0 ) );
  vec2 inkD = ( inkC1.xy / inkC1.w - inkC0.xy / inkC0.w ) * uInkRes;
  vec2 inkDir = length( inkD ) > 1e-5 ? normalize( inkD ) : vec2( 0.0 );
  float inkPress = 0.55 + 0.9 * ( 0.5 + 0.5 * inkNoise( ( inkW.xyz - uInkAnchor ) * uInkFreq * 1.7 + vec3( uInkStep * 3.3, 0.0, 1.0 ) ) );
  float inkNear = 1.0 - smoothstep( 12.0, 56.0, -mvPosition.z );
  float weight = mix( .12, 1., 1. - smoothstep( 4., 32., -mvPosition.z ) );
  gl_Position = inkNudge( inkC0, inkDir * uInkLine * inkPress * weight + inkJitter( inkW.xyz, 1.0 ) * uInkWobble * inkNear );
  #include <fog_vertex>
}
`;

export const INK_LINE_FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uInkColor;
uniform float uInkAlpha;
void main() {
  gl_FragColor = vec4( uInkColor, uInkAlpha );
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** Pen strokes: a ribbon about a polyline, a constant width in pixels, tapered at the ends, which move each drawing. */
export const INK_STROKE_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
${INK_COMMON}
attribute vec3 aDir;
attribute float aSide;
attribute float aT;
attribute float aSeed;
attribute float aWidth;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  vec4 inkW = modelMatrix * vec4( position, 1.0 );
  vec4 inkC0 = projectionMatrix * mvPosition;
  vec4 inkC1 = projectionMatrix * ( modelViewMatrix * vec4( position + aDir, 1.0 ) );
  vec2 inkD = ( inkC1.xy / inkC1.w - inkC0.xy / inkC0.w ) * uInkRes;
  vec2 inkT = length( inkD ) > 1e-5 ? normalize( inkD ) : vec2( 1.0, 0.0 );
  vec2 inkNrm = vec2( -inkT.y, inkT.x );
  float inkR0 = inkHash( vec3( aSeed, uInkStep, 3.0 ) );
  float inkR1 = inkHash( vec3( uInkStep, aSeed, 5.0 ) );
  float inkBody = smoothstep( 0.1 * inkR0, 0.1 * inkR0 + 0.12, aT ) * ( 1.0 - smoothstep( 0.88 - 0.1 * inkR1, 1.0 - 0.1 * inkR1, aT ) );
  float inkPress = 0.6 + 0.8 * inkHash( vec3( aSeed * 1.3, uInkStep * 0.7, 9.0 ) );
  float inkNear = 1.0 - smoothstep( 10.0, 48.0, -mvPosition.z );
  float inkWidth = uInkLine * aWidth * inkPress * mix( 0.2, 1.0, inkBody ) * mix( 0.12, 1.0, inkNear );
  gl_Position = inkNudge( inkC0, inkNrm * aSide * 0.5 * inkWidth + inkJitter( inkW.xyz, aSeed ) * uInkWobble * inkNear );
  #include <fog_vertex>
}
`;

/** A pen stroke: points in order (flat x, y, z), a weight (1 = an outline's width) and a seed for how it is redrawn. */
export interface Stroke {
  pts: number[];
  width: number;
  seed: number;
  kind: 'edge' | 'crest' | 'sag' | 'lip' | 'rut' | 'tick' | 'deck' | 'frame';
}

/** Deterministic value in [0, 1) from a number. */
export function hash01(n: number): number {
  let h = Math.imul(Math.round(n * 1000) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

/** World point on the terrain at profile distance x and lateral offset d (right of travel is +). */
export type Surface = (x: number, d: number) => [number, number, number];

/** Weights by stroke kind. */
export const STROKE = {
  edge: 1,
  crest: 1.15,
  sag: 0.75,
  rut: 0.55,
  tick: 0.6,
  deck: 0.9,
  /** Grade change (rise over run, across 2 m) that counts as a crest or a landing worth a line. */
  kink: 0.1,
  /** Lift off the ground (m) so a stroke sits on top of it. */
  lift: 0.04,
};

/**
 * The strokes drawn on the ground of a course: trail edges, a line across every crest and landing, ruts in the trail, grass ticks on
 * the banks, and deck edges. Pure and deterministic: the same course and surface give the same strokes.
 */
export function groundStrokes(course: Course, surf: Surface, trailHalf: number): Stroke[] {
  const g = course.ground;
  const out: Stroke[] = [];
  const x0 = g.xs[0]!;
  const x1 = g.length;
  const on = (x: number, d: number): number[] => {
    const p = surf(x, d);
    return [p[0], p[1] + STROKE.lift, p[2]];
  };
  /** A stroke along the trail from a to b at offset d (which may drift), sampled every `step` metres. */
  const along = (kind: Stroke['kind'], a: number, b: number, d: (x: number) => number, width: number, seed: number, step = 0.75): void => {
    const pts: number[] = [];
    const n = Math.max(1, Math.ceil((b - a) / step));
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n;
      pts.push(...on(x, d(x)));
    }
    out.push({ pts, width, seed, kind });
  };

  // Trail edges, as overlapping strokes of 4 to 12 m, each a little off the last.
  for (const side of [-1, 1]) {
    let a = x0;
    let k = 0;
    while (a < x1) {
      const r = hash01(a * 1.37 + side * 91.1);
      const b = Math.min(x1, a + 4 + 8 * r);
      const off = (hash01(a * 0.71 + side * 13.3) - 0.5) * 0.25;
      // On the trail's own lip (its outer column), so it follows the trail into a gap's slot and never sinks into a bank.
      along('edge', a, b, () => side * (trailHalf - 0.04 - Math.abs(off) * 0.4), STROKE.edge, side * (1000 + k++));
      if (b >= x1) break;
      a = b - 0.5 + 1.3 * hash01(b * 2.11 + side);
    }
  }

  // A line across the trail wherever the profile breaks: lips and crests over, landings and compressions under.
  const grade = (x: number): number => (g.height(x + 1) - g.height(x - 1)) / 2;
  let lastCrest = -Infinity;
  const across = (kind: Stroke['kind'], x: number, width: number, seed: number): void => {
    const pts: number[] = [];
    const w = trailHalf + 0.15;
    for (let i = 0; i <= 6; i++) pts.push(...on(x, -w + (2 * w * i) / 6));
    out.push({ pts, width, seed, kind });
  };
  for (let x = x0 + 1; x < x1 - 1; x += 0.5) {
    const k = grade(x + 1) - grade(x - 1);
    if (Math.abs(k) < STROKE.kink) continue;
    // Keep only the sharpest point of each break.
    if (Math.abs(grade(x + 1.5) - grade(x - 0.5)) > Math.abs(k) || Math.abs(grade(x + 0.5) - grade(x - 1.5)) > Math.abs(k)) continue;
    if (x - lastCrest < 2) continue;
    lastCrest = x;
    if (k < 0) across('crest', x, STROKE.crest, 5000 + x);
    else across('sag', x, STROKE.sag, 5000 + x);
  }
  for (const f of course.features) {
    if (f.lip === undefined) continue;
    across('lip', f.lip, STROKE.crest, 7000 + f.lip);
  }

  // Ruts in the trail and grass ticks on the banks.
  for (let x = x0; x < x1 - 4; x += 3) {
    for (const side of [-1, 1]) {
      const r = hash01(x * 0.37 + side * 11.1);
      if (r > 0.45) {
        const d = side * (3.5 + Math.pow(hash01(x * 1.9 + side), 1.5) * 40);
        const len = 0.8 + 1.6 * hash01(x * 3.3 - side);
        const drift = (hash01(x * 5.1 + side) - 0.5) * 0.8;
        along('tick', x, x + len, (xx) => d + (drift * (xx - x)) / len, STROKE.tick, 9000 + x * side, 0.5);
      }
      if (r < 0.2 && x % 6 < 3) {
        const d = side * trailHalf * (0.2 + 0.47 * hash01(x * 2.7 + side));
        along('rut', x, x + 1.5 + 2 * hash01(x * 4.4 + side), () => d, STROKE.rut, 11000 + x * side, 0.5);
      }
    }
  }

  // Deck edges, top and bottom on both sides (decks sit on the route without the bank's bunching, as `render3d` builds them).
  course.ground.decks.forEach((deck, di) => {
    const w = deck.wall ? 1.4 : 1;
    for (const side of [-1, 1]) {
      for (const dy of [0, -0.35]) {
        const pts: number[] = [];
        deck.xs.forEach((x, i) => {
          const pose = course.plan.at(x);
          pts.push(pose.x - Math.sin(pose.h) * side * w, deck.ys[i]! + dy, pose.z + Math.cos(pose.h) * side * w);
        });
        if (pts.length >= 6) out.push({ pts, width: STROKE.deck, seed: 13000 + di * 4 + side + dy, kind: 'deck' });
      }
    }
  });
  return out;
}

/** Ribbon geometry for strokes: two vertices per point, which the stroke shader pushes apart in screen space. */
export function strokeGeometry(strokes: Stroke[]): THREE.BufferGeometry {
  let verts = 0;
  let tris = 0;
  for (const s of strokes) {
    const n = s.pts.length / 3;
    if (n < 2) continue;
    verts += 2 * n;
    tris += 2 * (n - 1);
  }
  const pos = new Float32Array(verts * 3);
  const dir = new Float32Array(verts * 3);
  const side = new Float32Array(verts);
  const t = new Float32Array(verts);
  const seed = new Float32Array(verts);
  const width = new Float32Array(verts);
  const index = new Uint32Array(tris * 3);
  let v = 0;
  let ii = 0;
  for (const s of strokes) {
    const n = s.pts.length / 3;
    if (n < 2) continue;
    const P = (i: number, c: number): number => s.pts[i * 3 + c]!;
    let total = 0;
    const len = [0];
    for (let i = 1; i < n; i++) {
      total += Math.hypot(P(i, 0) - P(i - 1, 0), P(i, 1) - P(i - 1, 1), P(i, 2) - P(i - 1, 2));
      len.push(total);
    }
    const sd = hash01(s.seed) * 97;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      let dx = P(b, 0) - P(a, 0);
      let dy = P(b, 1) - P(a, 1);
      let dz = P(b, 2) - P(a, 2);
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
      for (const sgn of [-1, 1]) {
        pos.set([P(i, 0), P(i, 1), P(i, 2)], v * 3);
        dir.set([dx, dy, dz], v * 3);
        side[v] = sgn;
        t[v] = total > 0 ? len[i]! / total : 0;
        seed[v] = sd;
        width[v] = s.width;
        v++;
      }
    }
    const base = v - 2 * n;
    for (let i = 0; i < n - 1; i++) {
      const p = base + 2 * i;
      index.set([p, p + 1, p + 2, p + 1, p + 3, p + 2], ii);
      ii += 6;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('aT', new THREE.BufferAttribute(t, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aWidth', new THREE.BufferAttribute(width, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  return geo;
}

/** The stroke around a plane (a sign or a flag), in its own space, slightly overshooting at the corners as a pen would. */
export function frameStroke(w: number, h: number, seed: number): Stroke {
  const x = w / 2;
  const y = h / 2;
  const o = 0.04 * Math.min(w, h);
  return { pts: [-x - o, y, 0.01, x, y, 0.01, x, -y, 0.01, -x, -y, 0.01, -x, y + o, 0.01], width: 0.8, seed, kind: 'frame' };
}

/** Number of the drawing on screen: advances faster with speed. */
export function nextPhase(phase: number, dt: number, speed: number): number {
  return phase + dt * Math.min(INK.fpsMax, INK.fps + Math.max(0, speed) * INK.fpsPerSpeed);
}

const RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([105, 175, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
})();

/** Restyles parts of a scene in ink and switches between that and their plain look. */
export class Ink {
  readonly shared: Shared = {
    uInkStep: { value: 0 },
    uInkRes: { value: new THREE.Vector2(1, 1) },
    uInkDpr: { value: 1 },
    uInkColor: { value: new THREE.Color(INK.ink) },
    uInkLine: { value: INK.line },
    uInkHatch: { value: new THREE.Vector3(INK.hatch, INK.hatchFrom, INK.crossFrom) },
  };
  readonly #scene: THREE.Scene;
  #on = false;
  #phase = 0;
  /** Meshes with a plain and an inked material, and the ink-only objects (outlines, strokes). Pruned when they leave the scene. */
  #dressed: THREE.Mesh[] = [];
  #extras: THREE.Object3D[] = [];
  #pairs: { src: THREE.InstancedMesh; hull: THREE.InstancedMesh }[] = [];
  readonly #fills = new WeakMap<THREE.Material, Map<InkGroup, THREE.Material>>();
  readonly #hullMats = new Map<InkGroup, THREE.ShaderMaterial>();
  readonly #strokeMats = new Map<InkGroup, THREE.ShaderMaterial>();
  readonly #hullGeos = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

  constructor(scene: THREE.Scene) {
    this.#scene = scene;
  }

  get on(): boolean {
    return this.#on;
  }

  group(freq: number, wobble: number, opts: { alpha?: number; fog?: boolean; hero?: boolean } = {}): InkGroup {
    return { u: { uInkAnchor: { value: new THREE.Vector3() }, uInkFreq: { value: freq }, uInkWobble: { value: wobble } },
      alpha: opts.alpha ?? 1, fog: opts.fog ?? true, hero: opts.hero ?? false };
  }

  /** Free the line materials made for a group that is gone (a retired rival's). */
  release(g: InkGroup): void {
    this.#hullMats.get(g)?.dispose();
    this.#hullMats.delete(g);
    this.#strokeMats.get(g)?.dispose();
    this.#strokeMats.delete(g);
  }

  /** Give every mesh under `root` an inked material and (unless `userData.inkNoHull`) an outline. Once per root. */
  dress(root: THREE.Object3D, g: InkGroup): void {
    if (root.userData.inkDressed) return;
    root.userData.inkDressed = true;
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.userData.ink) meshes.push(o as THREE.Mesh);
    });
    for (const m of meshes) {
      const plain = m.material as THREE.Material;
      m.userData.plain = plain;
      m.userData.inked = this.#fill(plain, g);
      this.#dressed.push(m);
      if (m.geometry.type === 'PlaneGeometry') {
        const p = (m.geometry as THREE.PlaneGeometry).parameters;
        this.strokes(m, [frameStroke(p.width, p.height, m.id)], g);
      } else if (!m.userData.inkNoHull) this.#hull(m, g);
    }
    this.#show();
  }

  /** Strokes as a child of `parent`, in its space. */
  strokes(parent: THREE.Object3D, strokes: Stroke[], g: InkGroup): THREE.Mesh {
    const mesh = new THREE.Mesh(strokeGeometry(strokes), this.#strokeMat(g));
    mesh.userData.ink = true;
    parent.add(mesh);
    this.#extras.push(mesh);
    mesh.visible = this.#on;
    return mesh;
  }

  set(on: boolean): void {
    this.#on = on;
    this.#show();
  }

  /** Advance the drawing clock and keep instanced outlines in step with their solids. Call before rendering. */
  update(dt: number, speed: number, res: THREE.Vector2, dpr: number): void {
    this.#phase = nextPhase(this.#phase, dt, speed);
    this.shared.uInkStep.value = Math.floor(this.#phase) % 997;
    this.shared.uInkRes.value.copy(res);
    this.shared.uInkDpr.value = dpr;
    for (const p of this.#pairs) p.hull.count = p.src.count;
  }

  #show(): void {
    const live = (o: THREE.Object3D): boolean => {
      let r: THREE.Object3D = o;
      while (r.parent) r = r.parent;
      return r === this.#scene;
    };
    this.#dressed = this.#dressed.filter(live);
    this.#extras = this.#extras.filter(live);
    this.#pairs = this.#pairs.filter((p) => live(p.src));
    for (const m of this.#dressed) m.material = (this.#on ? m.userData.inked : m.userData.plain) as THREE.Material;
    for (const e of this.#extras) e.visible = this.#on;
  }

  #uniforms(g: InkGroup, extra: Record<string, U<unknown>> = {}): Record<string, U<unknown>> {
    return { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.shared, ...g.u, uInkAlpha: { value: g.alpha }, ...extra };
  }

  #fill(plain: THREE.Material, g: InkGroup): THREE.Material {
    let byGroup = this.#fills.get(plain);
    if (!byGroup) this.#fills.set(plain, (byGroup = new Map()));
    const have = byGroup.get(g);
    if (have) return have;
    let m: THREE.Material;
    let hatch = false;
    if (plain instanceof THREE.MeshStandardMaterial) {
      const toon = new THREE.MeshToonMaterial({
        map: plain.map, vertexColors: plain.vertexColors, transparent: plain.transparent, opacity: plain.opacity, side: plain.side, fog: plain.fog, gradientMap: RAMP,
      });
      // The same Color object, so a crash tint on the plain frame shows in ink too.
      toon.color = plain.color;
      m = toon;
      hatch = true;
    } else {
      m = plain.clone();
      if (m instanceof THREE.MeshBasicMaterial && plain instanceof THREE.MeshBasicMaterial && m.transparent) m.opacity = Math.max(m.opacity, 0.85);
    }
    // Built-in materials honour `defines` too (three passes them to every program); the type only declares it on ShaderMaterial.
    const withDefines = m as THREE.Material & { defines?: Record<string, string> };
    withDefines.defines = { ...withDefines.defines, INK: '', ...(hatch ? { INK_HATCH: '' } : {}), ...(g.hero ? { INK_HERO: '' } : {}) };
    const shared = this.shared;
    m.onBeforeCompile = (s, renderer) => {
      // Ink is layered over the world. Keep wind in the vertex pass and
      // wet-surface shading in the fill, including on the toon conversion.
      plain.onBeforeCompile(s, renderer);
      Object.assign(s.uniforms, shared, g.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${INK_COMMON}`).replace('#include <project_vertex>', INK_FILL_VERTEX);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${INK_COMMON}`).replace('#include <opaque_fragment>', `${INK_FILL_FRAGMENT}\n#include <opaque_fragment>`);
    };
    const key = `ink-fill:${plain.customProgramCacheKey()}`;
    m.customProgramCacheKey = () => key;
    byGroup.set(g, m);
    return m;
  }

  #hullMat(g: InkGroup): THREE.ShaderMaterial {
    let m = this.#hullMats.get(g);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: this.#uniforms(g),
        vertexShader: INK_HULL_VERTEX,
        fragmentShader: INK_LINE_FRAGMENT,
        side: THREE.BackSide,
        fog: g.fog,
        transparent: g.alpha < 1,
        depthWrite: g.alpha >= 1,
      });
      this.#hullMats.set(g, m);
    }
    return m;
  }

  #strokeMat(g: InkGroup): THREE.ShaderMaterial {
    let m = this.#strokeMats.get(g);
    if (!m) {
      m = new THREE.ShaderMaterial({
        uniforms: this.#uniforms(g),
        vertexShader: INK_STROKE_VERTEX,
        fragmentShader: INK_LINE_FRAGMENT,
        side: THREE.DoubleSide,
        fog: g.fog,
        transparent: g.alpha < 1,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      });
      this.#strokeMats.set(g, m);
    }
    return m;
  }

  /** The source geometry with its seams welded and smooth normals, so the pushed-out hull has no cracks at hard edges. */
  #hullGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.#hullGeos.get(src);
    if (!g) {
      const c = new THREE.BufferGeometry();
      c.setAttribute('position', src.getAttribute('position'));
      if (src.index) c.setIndex(src.index);
      g = mergeVertices(c, 1e-3);
      g.computeVertexNormals();
      this.#hullGeos.set(src, g);
    }
    return g;
  }

  #hull(m: THREE.Mesh, g: InkGroup): void {
    const geo = this.#hullGeo(m.geometry);
    const mat = this.#hullMat(g);
    let hull: THREE.Mesh;
    if (m instanceof THREE.InstancedMesh) {
      // Share the source matrices without first filling a throwaway identity buffer.
      const ih = new THREE.InstancedMesh(geo, mat, 0);
      ih.instanceMatrix = m.instanceMatrix;
      ih.count = m.count;
      this.#pairs.push({ src: m, hull: ih });
      hull = ih;
    } else hull = new THREE.Mesh(geo, mat);
    hull.userData.ink = true;
    hull.frustumCulled = m.frustumCulled;
    hull.castShadow = hull.receiveShadow = false;
    m.add(hull);
    this.#extras.push(hull);
  }
}

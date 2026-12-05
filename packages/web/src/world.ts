import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { instance, prepareFoliage, type Spot } from './scenery.ts';

type Prop = (name: string) => THREE.Object3D;

/** How much bigger the course is than the first layout: terrain, trail, rider speeds and camera views all scale with it. */
export const COURSE = 1.8;
/** World extent: x in [-HALF_X, HALF_X], z in [-HALF_Z, HALF_Z]. Far beyond the trails, fog and distance hide the edge. */
const HALF_X = 60 * COURSE;
const HALF_Z = 40 * COURSE;
const GROUND = 0.3;
/** Summit height above the valley floor: a big face, steeper than it is wide. */
const PEAK = 10.5 * 1.45;

const v3 = (x: number, z: number) => new THREE.Vector3(x * COURSE, 0, z * COURSE);
/** The pub door and the end of the descent, where riders gather; the yard, the inn and its props are placed relative to it. */
const DESCENT_END = v3(24.5, 9);
const YARD = { x: DESCENT_END.x - 2, z: DESCENT_END.z };
const TRAILHEAD = { x: -29 * COURSE, z: 11.5 * COURSE };

/** Slot in the pub yard where a rider parks to rest: a 5x8 grid beside the end of the descent. */
export function yardSlot(i: number): THREE.Vector3 {
  const col = i % 5;
  const row = Math.floor(i / 5) % 8;
  return new THREE.Vector3(DESCENT_END.x + 2.5 - col * 2.4, 0, DESCENT_END.z - 7 + row * 2.2);
}

/** A point in the pub's own layout (the original coordinates, with the descent's end at 24.5, 9) moved to where the pub now stands. */
const atPub = (x: number, z: number) => ({ x: DESCENT_END.x + x - 24.5, z: DESCENT_END.z + z - 9 });

const cellNoise = (ix: number, iz: number): number => {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Smooth value noise in [0, 1]. */
function vnoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = cellNoise(xi, zi);
  const b = cellNoise(xi + 1, zi);
  const c = cellNoise(xi, zi + 1);
  const d = cellNoise(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Mulberry32, so scenery lands in the same places every load. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth terrain height at world (x, z): a plateaued mountain with rolling ground, flattened at the trailhead and the pub yard. */
export function groundTop(x: number, z: number): number {
  // The hill's shape is the original one, stretched.
  const u = x / COURSE;
  const w = z / COURSE;
  const body = Math.exp(-((u / 15) ** 2)) * Math.exp(-(((w + 1) / 13) ** 2));
  const shape = Math.tanh(1.7 * body);
  const rough = vnoise(u * 0.18, w * 0.18) * 0.6 + vnoise(u * 0.4, w * 0.4) * 0.3 + vnoise(u * 0.9, w * 0.9) * 0.1 - 0.5;
  const amp = 0.35 + 2.2 * smooth(0.05, 0.35, body) * (1 - smooth(0.75, 1, body));
  let h = GROUND + PEAK * shape + rough * amp * 1.4;
  h = Math.max(GROUND * 0.5, h);
  const yard = 1 - smooth(5, 9.5, Math.hypot(x - YARD.x, z - YARD.z));
  const head = 1 - smooth(2.5, 6, Math.hypot(x - TRAILHEAD.x, z - TRAILHEAD.z));
  return h + (GROUND - h) * Math.max(yard, head);
}

const CLIMB = [v3(-29, 11.5), v3(-22, 10.8), v3(-16, 6.5), v3(-22, 3.6), v3(-16, -0.7), v3(-9.4, 2.2), v3(-6.5, -2.2), v3(-4.3, 0)];
const SUMMIT = [v3(-4.3, 0), v3(-0.7, -2.9), v3(3.6, -0.7), v3(5, 1.4)];
const DESCENT = [v3(5, 1.4), v3(8.6, 5.8), v3(12.2, 1.4), v3(15.8, -2.9), v3(18.7, 2.2), v3(21.6, 5.8), v3(24.5, 9)];

// Back to the trailhead along the valley floor, so the trail is a closed loop.
const RETURN = [v3(24.5, 9), v3(26, 14), v3(19, 18.5), v3(5, 20), v3(-11, 19), v3(-23, 16.5), v3(-29, 11.5)];

/** A dirt kicker on the descent, in world units. */
export const RAMP = { len: 6, height: 1.2, width: 3.4 } as const;
/** How sharply the ramp kicks up towards the lip: 1 is a straight wedge. */
const RAMP_CURVE = 1.8;

export interface TrailPoint {
  pos: THREE.Vector3;
  /** Unit tangent in the direction of travel. */
  dir: THREE.Vector3;
}

export type Leg = 'climb' | 'summit' | 'descent' | 'return';

/**
 * The whole loop as one path measured in world units: fire road up, the viewpoint,
 * the singletrack down, then the valley road back. `s` is distance along it and wraps.
 */
export class Circuit {
  readonly length: number;
  readonly marks: {
    /** Where riders stop to look at the view. */
    summitMid: number;
    descentStart: number;
    /** The pub door: the end of the descent and the start of the road back. */
    descentEnd: number;
    /** Lip of each kicker, in order of travel. */
    kickers: number[];
  };
  readonly #pts: THREE.Vector3[] = [];
  readonly #cum: number[] = [];
  readonly #legs: Leg[] = [];

  constructor(legs: { kind: Leg; pts: THREE.Vector3[] }[]) {
    let total = 0;
    const boundary: Partial<Record<Leg, number>> = {};
    for (const [i, leg] of legs.entries()) {
      // The first point of each leg repeats the last of the previous one.
      for (const p of i === 0 ? leg.pts : leg.pts.slice(1)) {
        const prev = this.#pts[this.#pts.length - 1];
        if (prev) total += Math.hypot(p.x - prev.x, p.z - prev.z);
        this.#pts.push(p);
        this.#cum.push(total);
        this.#legs.push(leg.kind);
      }
      boundary[leg.kind] = total;
    }
    this.length = total;
    const climbEnd = boundary.climb!;
    const summitEnd = boundary.summit!;
    const descentEnd = boundary.descent!;
    const descentLen = descentEnd - summitEnd;
    this.marks = {
      summitMid: (climbEnd + summitEnd) / 2,
      descentStart: summitEnd,
      descentEnd,
      kickers: [0.3, 0.55, 0.8].map((f) => summitEnd + descentLen * f),
    };
  }

  points(): readonly THREE.Vector3[] {
    return this.#pts;
  }

  /** Data progress (0 climbing at the trailhead .. 1 at the pub) to a distance on the loop. */
  fromProgress(p: number): number {
    return Math.min(1, Math.max(0, p)) * this.marks.descentEnd;
  }

  #index(s: number): number {
    let lo = 0;
    let hi = this.#cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.#cum[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    return Math.min(lo, this.#cum.length - 2);
  }

  /** Position and heading at distance `s`; wraps around the loop. Allocates. */
  at(s: number): TrailPoint {
    const t = ((s % this.length) + this.length) % this.length;
    const i = this.#index(t);
    const a = this.#pts[i]!;
    const b = this.#pts[i + 1]!;
    const f = (t - this.#cum[i]!) / Math.max(1e-6, this.#cum[i + 1]! - this.#cum[i]!);
    return { pos: a.clone().lerp(b, f), dir: b.clone().sub(a).setY(0).normalize() };
  }

  legAt(s: number): Leg {
    const t = ((s % this.length) + this.length) % this.length;
    return this.#legs[this.#index(t) + 1]!;
  }

  /** Height a rider is lifted by the kickers at `s`: climbing the ramp up to the lip. */
  rampLift(s: number): number {
    for (const lip of this.marks.kickers) {
      if (s <= lip && s >= lip - RAMP.len) return RAMP.height * ((s - (lip - RAMP.len)) / RAMP.len) ** RAMP_CURVE;
    }
    return 0;
  }
}

function sampleCurve(ctrl: THREE.Vector3[], n: number): THREE.Vector3[] {
  return new THREE.CatmullRomCurve3(ctrl, false, 'centripetal')
    .getSpacedPoints(n)
    .map((p) => new THREE.Vector3(p.x, groundTop(p.x, p.z), p.z));
}

const PALETTE = {
  grassLow: new THREE.Color(0x86c25f),
  grassMid: new THREE.Color(0x5b9b49),
  grassDark: new THREE.Color(0x3f7a3d),
  rock: new THREE.Color(0x8f8c86),
  rockLight: new THREE.Color(0xc4b89d),
  dirt: new THREE.Color(0xa87649),
  dirtDark: new THREE.Color(0x86593a),
};

export class World {
  readonly scene = new THREE.Scene();
  /** Colour of the horizon; the renderer matches fog to it. */
  readonly horizon = new THREE.Color();
  /** Normalised direction towards the sun. */
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  /** 0 at night, 1 in full daylight. */
  day = 1;
  readonly circuit: Circuit;
  readonly #hemi = new THREE.HemisphereLight(0xcfe6ff, 0x4d6b3a, 1);
  readonly #sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  readonly #moon = new THREE.DirectionalLight(0x8aa6ff, 0);
  /** Gradient dome: zenith blue to the fog-coloured horizon, with a warm glow around the sun. */
  readonly #sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        zenith: { value: new THREE.Color(0x3d7fd0) },
        horizon: { value: new THREE.Color(0xb7d6f0) },
        sun: { value: new THREE.Vector3(0, 1, 0) },
        glow: { value: new THREE.Color(0xffd9a0) },
        glowAmount: { value: 0.5 },
      },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sun; uniform vec3 glow; uniform float glowAmount;
        varying vec3 vDir;
        void main() {
          float up = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(horizon, zenith, pow(up, 0.55));
          float s = max(dot(normalize(vDir), normalize(sun)), 0.0);
          col += glow * (pow(s, 24.0) * 0.45 + pow(s, 400.0) * 1.6) * glowAmount;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  readonly #windows = new THREE.MeshStandardMaterial({ color: 0x3a3022, emissive: 0xffb347, emissiveIntensity: 0.1, roughness: 0.4 });
  readonly #lantern = new THREE.PointLight(0xffb86b, 0, 22, 1.6);
  readonly #clouds: THREE.Group[] = [];
  readonly #focus = new THREE.Vector3();
  /** Where the summit flag and cairn stand: beside the trail at the viewpoint, on the ground. */
  readonly #summitMark = new THREE.Vector3();

  constructor() {
    this.circuit = new Circuit([
      { kind: 'climb', pts: sampleCurve(CLIMB, Math.round(140 * COURSE)) },
      { kind: 'summit', pts: sampleCurve(SUMMIT, Math.round(50 * COURSE)) },
      { kind: 'descent', pts: sampleCurve(DESCENT, Math.round(180 * COURSE)) },
      { kind: 'return', pts: sampleCurve(RETURN, Math.round(200 * COURSE)) },
    ]);
    const { pos: mid, dir: midDir } = this.circuit.at(this.circuit.marks.summitMid);
    this.#summitMark.copy(mid).addScaledVector(new THREE.Vector3(-midDir.z, 0, midDir.x), 4.5);
    this.#summitMark.y = groundTop(this.#summitMark.x, this.#summitMark.z);

    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    const cam = this.#sun.shadow.camera;
    cam.left = -48;
    cam.right = 48;
    cam.top = 34;
    cam.bottom = -34;
    cam.near = 1;
    cam.far = 400;
    this.#sun.shadow.bias = -0.0006;
    this.#sun.shadow.normalBias = 0.04;
    this.#moon.position.set(-30, 50, 30);
    this.scene.add(this.#hemi, this.#sun, this.#sun.target, this.#moon);

    this.#sky.renderOrder = -1;
    this.scene.add(this.#sky);

    const trail = this.circuit.points();
    this.#addTerrain(trail);
    this.#addFarGround();
    this.#addLandmarks();
    this.#addKickers();
    this.#addClouds();
  }

  /** Sun, sky, fog colour and the pub's lights for a local hour in [0, 24). */
  setHour(hour: number): void {
    const angle = ((hour - 6) / 12) * Math.PI;
    this.sunDir.set(-Math.cos(angle), Math.sin(angle), 0.45).normalize();
    const elevation = this.sunDir.y;
    this.day = smooth(-0.08, 0.3, elevation);

    this.#sun.position.copy(this.#focus).addScaledVector(this.sunDir, 90);
    this.#sun.intensity = 3.2 * this.day;
    // Warm and low near the horizon, white at noon.
    this.#sun.color.set(0xff9b5e).lerp(new THREE.Color(0xfff4e0), smooth(0.05, 0.5, elevation));
    this.#moon.intensity = 0.8 * (1 - this.day);
    this.#hemi.intensity = 0.35 + 1.05 * this.day;

    const dusk = 1 - smooth(0, 0.35, Math.abs(elevation));
    this.horizon.set(0x0a1022).lerp(new THREE.Color(0xb7d6f0), this.day).lerp(new THREE.Color(0xf0a070), dusk * 0.55 * smooth(-0.15, 0.1, elevation));

    const u = (this.#sky.material as THREE.ShaderMaterial).uniforms;
    u.horizon!.value.copy(this.horizon);
    u.zenith!.value.set(0x03060f).lerp(new THREE.Color(0x3f84d8), this.day);
    u.sun!.value.copy(this.sunDir);
    u.glowAmount!.value = smooth(-0.12, 0.05, elevation) * (1 - smooth(0.3, 0.7, elevation) * 0.8);

    const night = 1 - this.day;
    this.#windows.emissiveIntensity = 0.1 + 2.4 * night;
    this.#lantern.intensity = 14 * night;
  }

  /** Aim the sun's shadow box at what the camera looks at; `span` is how much ground matters (the camera's distance from it). */
  focus(p: THREE.Vector3, span: number): void {
    const half = Math.min(100, Math.max(32, span * 0.55));
    const cam = this.#sun.shadow.camera;
    if (Math.abs(cam.top - half) > 2) {
      cam.left = -half * 1.4;
      cam.right = half * 1.4;
      cam.top = half;
      cam.bottom = -half;
      cam.updateProjectionMatrix();
    }
    this.#focus.copy(p);
    this.#sun.target.position.copy(p);
    this.#sun.position.copy(p).addScaledVector(this.sunDir, 90);
  }

  update(dt: number): void {
    for (const c of this.#clouds) {
      c.position.x += dt * 0.9;
      if (c.position.x > HALF_X + 25) c.position.x = -HALF_X - 25;
    }
  }

  #distToTrail(x: number, z: number, pts: readonly THREE.Vector3[]): number {
    let best = Infinity;
    for (const p of pts) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  #addTerrain(trail: readonly THREE.Vector3[]): void {
    const sx = Math.round(200 * COURSE);
    const sz = Math.round(134 * COURSE);
    const geo = new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2, sx, sz);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const tmp = new THREE.Color();
    const e = 0.4;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = groundTop(x, z);
      pos.setY(i, h);

      const gx = (groundTop(x + e, z) - groundTop(x - e, z)) / (2 * e);
      const gz = (groundTop(x, z + e) - groundTop(x, z - e)) / (2 * e);
      const slope = Math.hypot(gx, gz);
      const n = vnoise(x * 0.7, z * 0.7);

      // The slopes are gentler per unit than before the course grew, so the thresholds are too.
      c.copy(PALETTE.grassLow).lerp(PALETTE.grassMid, smooth(0.8, 5, h)).lerp(PALETTE.grassDark, smooth(0.35, 0.8, n) * 0.55);
      c.lerp(PALETTE.rock, Math.max(smooth(0.42, 0.8, slope), smooth(PEAK * 0.71, PEAK * 0.88, h) * 0.8));
      c.lerp(tmp.copy(PALETTE.rockLight), smooth(PEAK * 0.89, PEAK * 0.97, h) * (1 - smooth(0.4, 0.72, slope)));
      const d = this.#distToTrail(x, z, trail);
      const dirt = smooth(2.9, 1.3, d);
      c.lerp(tmp.copy(PALETTE.dirt).lerp(PALETTE.dirtDark, smooth(0.4, 0.9, vnoise(x * 2.2, z * 2.2)) * 0.6), dirt);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  /** Flat grass out to the horizon, under the terrain, so the edge of the hill never shows; fog does the rest. */
  #addFarGround(): void {
    const geo = new THREE.CircleGeometry(1400, 48).rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: PALETTE.grassLow, roughness: 0.95, metalness: 0 }));
    ground.position.y = GROUND * 0.5 - 0.02;
    this.scene.add(ground);
  }

  #clear(x: number, z: number, trail: readonly THREE.Vector3[], margin: number): boolean {
    if (Math.hypot(x - YARD.x, z - YARD.z) < 11 || Math.hypot(x - TRAILHEAD.x, z - TRAILHEAD.z) < 6) return false;
    const pub = atPub(0, 0);
    if (x > pub.x + 2.5 && x < pub.x + 16.5 && z > pub.z - 6 && z < pub.z + 6) return false; // the pub itself
    return this.#distToTrail(x, z, trail) > margin;
  }

  /** Trees, ground cover, rocks and the pub, from the CC0 Quaternius scenery bundle. Call once after the assets load. */
  dress(scenery: ReadonlyMap<string, THREE.Object3D>): void {
    const prop: Prop = (name) => {
      const found = scenery.get(name);
      if (!found) throw new Error(`scenery.glb has no "${name}"`);
      return found;
    };
    for (const root of scenery.values()) prepareFoliage(root);
    const trail = this.circuit.points();
    this.#addForest(prop, trail);
    this.#addGroundCover(prop, trail);
    this.#addRocks(prop, trail);
    this.#addPub(prop);
  }

  #addForest(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(7);
    const pines: Spot[][] = [[], [], []];
    const broadleaf: Spot[][] = [[], []];
    let n = 0;
    for (let attempt = 0; attempt < 16000 && n < 620; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 6);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 4);
      const h = groundTop(x, z);
      if (h > PEAK * 0.69 || !this.#clear(x, z, trail, 3)) continue;
      // The forest crowds the course; far from it the slopes are thin.
      if (this.#distToTrail(x, z, trail) > 34 && rand() < 0.8) continue;
      // Thicker forest on the slopes than on the valley floor.
      if (h < 1.2 && rand() < 0.5) continue;
      if (z > 17 * COURSE && rand() < 0.75) continue; // keep the foreground open so the trail reads
      const spot: Spot = { p: new THREE.Vector3(x, h, z), yaw: rand() * Math.PI * 2, scale: 0.8 + rand() * 0.7, tint: rand() };
      n++;
      if (rand() < (h < 3 ? 0.55 : 0.2)) broadleaf[n % 2]!.push(spot);
      else pines[n % 3]!.push(spot);
    }
    const add = (name: string, height: number, spots: Spot[]) => this.scene.add(instance(prop(name), height, spots, { brightness: 1.45 }));
    ['Pine_4', 'Pine_1', 'Pine_5'].forEach((name, i) => add(name, 4.6, pines[i]!));
    ['CommonTree_1', 'CommonTree_3'].forEach((name, i) => add(name, 3.8, broadleaf[i]!));
  }

  /** Grass, flowers, bushes and ferns scattered on the open ground, and pebbles strewn along the trail edge. */
  #addGroundCover(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(31);
    const kinds = {
      grassShort: { name: 'Grass_Common_Short', height: 0.5, spots: [] as Spot[], shadow: false },
      grassTall: { name: 'Grass_Common_Tall', height: 0.8, spots: [] as Spot[], shadow: false },
      flowers: { name: 'Flower_4_Group', height: 0.55, spots: [] as Spot[], shadow: false },
      bushFlowers: { name: 'Bush_Common_Flowers', height: 0.9, spots: [] as Spot[], shadow: true },
      fern: { name: 'Fern_1', height: 0.45, spots: [] as Spot[], shadow: false },
    };
    let n = 0;
    for (let attempt = 0; attempt < 22000 && n < 2600; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 4);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 3);
      const h = groundTop(x, z);
      if (h > PEAK * 0.72 || !this.#clear(x, z, trail, 1.5)) continue;
      if (this.#distToTrail(x, z, trail) > 30 && rand() < 0.75) continue;
      const r = rand();
      const kind =
        r < 0.42 ? kinds.grassShort
        : r < 0.64 ? kinds.grassTall
        : r < 0.72 ? (h < 4 ? kinds.flowers : kinds.grassShort)
        : r < 0.8 ? kinds.bushFlowers
        : h > 1.2 ? kinds.fern
        : kinds.grassTall;
      kind.spots.push({ p: new THREE.Vector3(x, h, z), yaw: rand() * Math.PI * 2, scale: 0.7 + rand() * 0.7, tint: rand() });
      n++;
    }
    for (const k of Object.values(kinds)) this.scene.add(instance(prop(k.name), k.height, k.spots, { castShadow: k.shadow, brightness: 1.2 }));

    const pebbles = { round: [] as Spot[], square: [] as Spot[] };
    for (let attempt = 0; attempt < 14000 && pebbles.round.length + pebbles.square.length < 260; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 4);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 3);
      if (!this.#clear(x, z, trail, 1) || this.#distToTrail(x, z, trail) > 2.6) continue;
      const spot: Spot = { p: new THREE.Vector3(x, groundTop(x, z), z), yaw: rand() * Math.PI * 2, scale: 0.5 + rand() * 0.9, tint: rand() };
      (rand() < 0.5 ? pebbles.round : pebbles.square).push(spot);
    }
    this.scene.add(instance(prop('Pebble_Round_1'), 0.1, pebbles.round, { castShadow: false }));
    this.scene.add(instance(prop('Pebble_Square_1'), 0.1, pebbles.square, { castShadow: false }));
  }

  #addRocks(prop: Prop, trail: readonly THREE.Vector3[]): void {
    const rand = rng(23);
    const variants: Spot[][] = [[], [], []];
    for (let attempt = 0, n = 0; attempt < 4000 && n < 110; attempt++) {
      const x = (rand() - 0.5) * 80 * COURSE;
      const z = (rand() - 0.5) * 50 * COURSE;
      const h = groundTop(x, z);
      if (h < 1.5 || !this.#clear(x, z, trail, 1.9)) continue;
      const scale = 0.6 + rand() * 1;
      variants[n++ % 3]!.push({ p: new THREE.Vector3(x, h - 0.06 * scale, z), yaw: rand() * Math.PI * 2, scale, tint: rand() });
    }
    ['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3'].forEach((name, i) => this.scene.add(instance(prop(name), 1, variants[i]!, { brightness: 1.7 })));
    // The summit cairn: three stacked rocks under the flag.
    const mark = this.#summitMark;
    for (const [name, height, y, yaw] of [['Rock_Medium_1', 1.1, -0.1, 0.4], ['Rock_Medium_2', 0.8, 0.8, 2], ['Rock_Medium_3', 0.55, 1.4, 4]] as const) {
      this.scene.add(instance(prop(name), height, [{ p: new THREE.Vector3(mark.x, mark.y + y, mark.z), yaw, scale: 1, tint: 0.6 }], { brightness: 1.7 }));
    }
  }

  #label(text: string, at: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'place';
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.copy(at);
    this.scene.add(obj);
  }

  #solid<T extends THREE.BufferGeometry>(geo: T, color: number | THREE.Material, at: [number, number, number], parent: THREE.Object3D = this.scene): THREE.Mesh {
    const material = typeof color === 'number' ? new THREE.MeshStandardMaterial({ color, roughness: 0.8 }) : color;
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(...at);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  /** The Quaternius Fantasy Inn with its yard props. The door faces the trail (-x), where riders park. */
  #addPub(prop: Prop): void {
    const at = (x: number, z: number, yaw = 0, scale = 1, tint = 0.5): Spot => {
      const p = atPub(x, z);
      return { p: new THREE.Vector3(p.x, groundTop(p.x, p.z), p.z), yaw, scale, tint };
    };
    // The windows share one material so they can glow at night.
    this.scene.add(instance(prop('Inn'), 5.4, [at(34, 9, -Math.PI / 2)], { material: (m) => (m.name === 'Windows' ? this.#windows : m), tint: false }));
    this.scene.add(instance(prop('Barrel'), 0.95, [at(31.6, 5.2), at(32.5, 4.8, 1), at(31.3, 4.3, 2)]));
    this.scene.add(instance(prop('Bench_1'), 0.55, [at(29.8, 6.4, Math.PI / 2), at(29.8, 11.8, Math.PI / 2)], { tint: false }));
    this.scene.add(instance(prop('Crate'), 0.7, [at(31.8, 13.6, 0.3), at(32.8, 13.2, 1.2)]));
    this.scene.add(instance(prop('Hay'), 0.8, [at(33.6, 14.6, 0.5)]));
    this.scene.add(instance(prop('Bonfire'), 0.8, [at(26, 15.4)], { tint: false }));
    const lantern = atPub(30.2, 10.6);
    this.#lantern.position.set(lantern.x, 3.2, lantern.z);
    this.scene.add(this.#lantern);
    const sign = atPub(34, 9);
    this.#label('PUB', new THREE.Vector3(sign.x, 7.8, sign.z));
  }

  /** Dirt wedges on the descent: everyone rolls over them, the newest repos send them. */
  #addKickers(): void {
    const dirt = new THREE.MeshStandardMaterial({ color: 0xa06a3e, roughness: 1 });
    // A kicker's face is flat at the bottom and kicks up at the lip.
    const profile = [new THREE.Vector2(-RAMP.len / 2, 0)];
    for (let i = 1; i <= 12; i++) profile.push(new THREE.Vector2(-RAMP.len / 2 + (RAMP.len * i) / 12, RAMP.height * (i / 12) ** RAMP_CURVE));
    profile.push(new THREE.Vector2(RAMP.len / 2, 0));
    const shape = new THREE.Shape(profile);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: RAMP.width, bevelEnabled: false }).translate(0, 0, -RAMP.width / 2);
    for (const lip of this.circuit.marks.kickers) {
      const { pos, dir } = this.circuit.at(lip - RAMP.len / 2);
      const ramp = new THREE.Mesh(geo, dirt);
      ramp.position.set(pos.x, groundTop(pos.x, pos.z) - 0.02, pos.z);
      ramp.rotation.y = -Math.atan2(dir.z, dir.x);
      ramp.castShadow = true;
      ramp.receiveShadow = true;
      this.scene.add(ramp);
    }
  }

  #addLandmarks(): void {
    const mark = this.#summitMark;
    // Summit flag (the cairn is in #addRocks).
    this.#solid(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 6), 0xdddddd, [mark.x, mark.y + 2.2, mark.z]);
    this.#solid(new THREE.BoxGeometry(1.1, 0.7, 0.04), 0xd23b3b, [mark.x + 0.55, mark.y + 3.4, mark.z]);
    this.#label('SUMMIT', new THREE.Vector3(mark.x, mark.y + 5.4, mark.z));
    // Trailhead post with a board.
    const th = groundTop(TRAILHEAD.x - 3, TRAILHEAD.z + 2);
    this.#solid(new THREE.CylinderGeometry(0.1, 0.12, 2.2, 6), 0x5a3d22, [TRAILHEAD.x - 3, th + 1.1, TRAILHEAD.z + 2]);
    this.#solid(new RoundedBoxGeometry(1.8, 0.8, 0.14, 2, 0.03), 0x8b5a2b, [TRAILHEAD.x - 3, th + 2.1, TRAILHEAD.z + 2]);
    this.#label('TRAILHEAD', new THREE.Vector3(TRAILHEAD.x - 3, th + 3.6, TRAILHEAD.z + 2));
  }

  #addClouds(): void {
    const rand = rng(11);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, emissive: 0x9aa8bc, emissiveIntensity: 0.25 });
    for (let i = 0; i < 6; i++) {
      const cloud = new THREE.Group();
      for (let j = 0; j < 5; j++) {
        const blob = this.#solid(new THREE.IcosahedronGeometry(1.1 + rand() * 1.4, 1), material, [j * 2.2 - 4, rand() * 0.8, rand() * 2], cloud);
        blob.castShadow = false;
        blob.receiveShadow = false;
        blob.scale.y = 0.55;
      }
      cloud.position.set((rand() - 0.5) * 2 * HALF_X, 30 + rand() * 8, (-30 - rand() * 30) * COURSE);
      cloud.scale.setScalar(COURSE);
      this.#clouds.push(cloud);
      this.scene.add(cloud);
    }
  }
}

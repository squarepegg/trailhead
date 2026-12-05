import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SEGMENTS } from '@viz/core';

/** World extent: x in [-HALF_X, HALF_X], z in [-HALF_Z, HALF_Z]. Far beyond the trails, fog and distance hide the edge. */
const HALF_X = 60;
const HALF_Z = 40;
const GROUND = 0.3;

/** Where pub riders gather, and the door they ride up to. */
export const PUB_DOOR = new THREE.Vector3(28, 0, 9);
const YARD = { x: 22.5, z: 9 };
const TRAILHEAD = { x: -29, z: 11.5 };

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
  const body = Math.exp(-((x / 15) ** 2)) * Math.exp(-(((z + 1) / 13) ** 2));
  const shape = Math.tanh(1.7 * body);
  const rough = vnoise(x * 0.18, z * 0.18) * 0.6 + vnoise(x * 0.4, z * 0.4) * 0.3 + vnoise(x * 0.9, z * 0.9) * 0.1 - 0.5;
  const amp = 0.35 + 2.2 * smooth(0.05, 0.35, body) * (1 - smooth(0.75, 1, body));
  let h = GROUND + 10.5 * shape + rough * amp;
  h = Math.max(GROUND * 0.5, h);
  const yard = 1 - smooth(5, 9.5, Math.hypot(x - YARD.x, z - YARD.z));
  const head = 1 - smooth(2.5, 6, Math.hypot(x - TRAILHEAD.x, z - TRAILHEAD.z));
  return h + (GROUND - h) * Math.max(yard, head);
}

const v3 = (x: number, z: number) => new THREE.Vector3(x, 0, z);
const CLIMB = [v3(-29, 11.5), v3(-22, 10.8), v3(-16, 6.5), v3(-22, 3.6), v3(-16, -0.7), v3(-9.4, 2.2), v3(-6.5, -2.2), v3(-4.3, 0)];
const SUMMIT = [v3(-4.3, 0), v3(-0.7, -2.9), v3(3.6, -0.7), v3(5, 1.4)];
const DESCENT = [v3(5, 1.4), v3(8.6, 5.8), v3(12.2, 1.4), v3(15.8, -2.9), v3(18.7, 2.2), v3(21.6, 5.8), v3(24.5, 9)];

export interface TrailPoint {
  pos: THREE.Vector3;
  /** Unit tangent in the direction of travel. */
  dir: THREE.Vector3;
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
  readonly #segments: { from: number; to: number; pts: THREE.Vector3[] }[];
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

  constructor() {
    const { climbEnd, summitEnd } = SEGMENTS;
    this.#segments = [
      { from: 0, to: climbEnd, pts: sampleCurve(CLIMB, 140) },
      { from: climbEnd, to: summitEnd, pts: sampleCurve(SUMMIT, 50) },
      { from: summitEnd, to: 1, pts: sampleCurve(DESCENT, 180) },
    ];

    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    const cam = this.#sun.shadow.camera;
    cam.left = -48;
    cam.right = 48;
    cam.top = 34;
    cam.bottom = -34;
    cam.near = 1;
    cam.far = 220;
    this.#sun.shadow.bias = -0.0006;
    this.#sun.shadow.normalBias = 0.04;
    this.#moon.position.set(-30, 50, 30);
    this.scene.add(this.#hemi, this.#sun, this.#sun.target, this.#moon);

    this.#sky.renderOrder = -1;
    this.scene.add(this.#sky);

    const trail = this.#trailPoints();
    this.#addTerrain(trail);
    this.#addTrees(trail);
    this.#addRocks(trail);
    this.#addPub();
    this.#addLandmarks();
    this.#addClouds();
  }

  /** Position and heading at trail progress `p` in [0, 1]. Allocates; callers copy what they keep. */
  trailAt(p: number): TrailPoint {
    const t = Math.min(1, Math.max(0, p));
    const seg = this.#segments.find((s) => t <= s.to) ?? this.#segments[this.#segments.length - 1]!;
    const f = (t - seg.from) / (seg.to - seg.from);
    const x = f * (seg.pts.length - 1);
    const i = Math.min(seg.pts.length - 2, Math.floor(x));
    const a = seg.pts[i]!;
    const b = seg.pts[i + 1]!;
    return {
      pos: a.clone().lerp(b, x - i),
      dir: b.clone().sub(a).setY(0).normalize(),
    };
  }

  /** Sun, sky, fog colour and the pub's lights for a local hour in [0, 24). */
  setHour(hour: number): void {
    const angle = ((hour - 6) / 12) * Math.PI;
    this.sunDir.set(-Math.cos(angle), Math.sin(angle), 0.45).normalize();
    const elevation = this.sunDir.y;
    this.day = smooth(-0.08, 0.3, elevation);

    this.#sun.position.copy(this.sunDir).multiplyScalar(90);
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

  update(dt: number): void {
    for (const c of this.#clouds) {
      c.position.x += dt * 0.9;
      if (c.position.x > HALF_X + 25) c.position.x = -HALF_X - 25;
    }
  }

  #trailPoints(): THREE.Vector3[] {
    return this.#segments.flatMap((s) => s.pts);
  }

  #distToTrail(x: number, z: number, pts: THREE.Vector3[]): number {
    let best = Infinity;
    for (const p of pts) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  #addTerrain(trail: THREE.Vector3[]): void {
    const sx = 200;
    const sz = 134;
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

      c.copy(PALETTE.grassLow).lerp(PALETTE.grassMid, smooth(0.8, 5, h)).lerp(PALETTE.grassDark, smooth(0.35, 0.8, n) * 0.55);
      c.lerp(PALETTE.rock, Math.max(smooth(0.55, 1.0, slope), smooth(7.5, 9.2, h) * 0.8));
      c.lerp(tmp.copy(PALETTE.rockLight), smooth(9.3, 10.2, h) * (1 - smooth(0.5, 0.9, slope)));
      const d = this.#distToTrail(x, z, trail);
      const dirt = smooth(2.1, 0.95, d);
      c.lerp(tmp.copy(PALETTE.dirt).lerp(PALETTE.dirtDark, smooth(0.4, 0.9, vnoise(x * 2.2, z * 2.2)) * 0.6), dirt);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  #clear(x: number, z: number, trail: THREE.Vector3[], margin: number): boolean {
    if (Math.hypot(x - YARD.x, z - YARD.z) < 11 || Math.hypot(x - TRAILHEAD.x, z - TRAILHEAD.z) < 6) return false;
    if (x > 27 && x < 41 && z > 3 && z < 15) return false; // the pub itself
    return this.#distToTrail(x, z, trail) > margin;
  }

  #addTrees(trail: THREE.Vector3[]): void {
    const rand = rng(7);
    const spots: { p: THREE.Vector3; s: number; tint: number }[] = [];
    for (let attempt = 0; attempt < 4000 && spots.length < 280; attempt++) {
      const x = (rand() - 0.5) * 2 * (HALF_X - 6);
      const z = (rand() - 0.5) * 2 * (HALF_Z - 4);
      const h = groundTop(x, z);
      if (h > 7.2 || !this.#clear(x, z, trail, 3)) continue;
      // Thicker forest on the slopes than on the valley floor.
      if (h < 1.2 && rand() < 0.5) continue;
      if (z > 17 && rand() < 0.75) continue; // keep the foreground open so the trail reads
      spots.push({ p: new THREE.Vector3(x, h, z), s: 0.8 + rand() * 0.9, tint: rand() });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.1, 0.16, 1.1, 6);
    const cones = [
      new THREE.ConeGeometry(1.1, 1.7, 7).translate(0, 1.5, 0),
      new THREE.ConeGeometry(0.85, 1.5, 7).translate(0, 2.4, 0),
      new THREE.ConeGeometry(0.6, 1.3, 7).translate(0, 3.2, 0),
    ];
    const trunks = new THREE.InstancedMesh(trunkGeo.translate(0, 0.55, 0), new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 1 }), spots.length);
    const crowns = cones.map((g) => new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), spots.length));
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    spots.forEach((t, i) => {
      q.setFromEuler(new THREE.Euler(0, t.tint * 6.28, 0));
      m.compose(t.p, q, new THREE.Vector3(t.s, t.s * (0.9 + t.tint * 0.3), t.s));
      trunks.setMatrixAt(i, m);
      col.setHSL(0.33 + t.tint * 0.07, 0.55, 0.15 + t.tint * 0.09);
      for (const crown of crowns) {
        crown.setMatrixAt(i, m);
        crown.setColorAt(i, col);
      }
    });
    for (const mesh of [trunks, ...crowns]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  #addRocks(trail: THREE.Vector3[]): void {
    const rand = rng(23);
    const spots: THREE.Vector3[] = [];
    for (let attempt = 0; attempt < 1500 && spots.length < 60; attempt++) {
      const x = (rand() - 0.5) * 80;
      const z = (rand() - 0.5) * 50;
      const h = groundTop(x, z);
      if (h < 1.5 || !this.#clear(x, z, trail, 1.9)) continue;
      spots.push(new THREE.Vector3(x, h, z));
    }
    const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.6, 0), new THREE.MeshStandardMaterial({ color: 0x8a8782, roughness: 0.95, flatShading: true }), spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    spots.forEach((p, i) => {
      q.setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
      const s = 0.5 + rand() * 1.1;
      m.compose(p.clone().setY(p.y + 0.1), q, new THREE.Vector3(s * 1.2, s * 0.8, s));
      rocks.setMatrixAt(i, m);
    });
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    this.scene.add(rocks);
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

  #addPub(): void {
    const base = GROUND;
    const pub = new THREE.Group();
    pub.position.set(33.5, base, 9);
    this.scene.add(pub);
    const wood = 0x8b5a2b;
    this.#solid(new RoundedBoxGeometry(6.2, 3.2, 7.6, 3, 0.1), wood, [0, 1.6, 0], pub);
    this.#solid(new RoundedBoxGeometry(6.6, 0.25, 8, 2, 0.05), 0x5a3a1c, [0, 0.12, 0], pub); // plinth
    // Pitched roof: two slabs meeting at the ridge, which runs along z.
    for (const side of [-1, 1]) {
      const slab = this.#solid(new RoundedBoxGeometry(3.9, 0.22, 8.4, 2, 0.05), 0x9c2f2f, [side * 1.55, 4.1, 0], pub);
      slab.rotation.z = -side * 0.5;
    }
    this.#solid(new THREE.CylinderGeometry(0.18, 0.22, 1.6, 8), 0x666666, [1.6, 4.9, -2.2], pub); // chimney
    this.#solid(new RoundedBoxGeometry(0.2, 2.2, 1.3, 2, 0.04), 0x2b1a0c, [-3.12, 1.2, 0], pub); // door facing the trail
    for (const z of [-2.6, 2.6]) this.#solid(new RoundedBoxGeometry(0.2, 1.1, 1.3, 2, 0.04), this.#windows, [-3.12, 1.9, z], pub);
    for (const x of [-1.5, 1.5]) this.#solid(new RoundedBoxGeometry(1.3, 1.1, 0.2, 2, 0.04), this.#windows, [x, 1.9, 3.85], pub);
    for (const [bx, bz] of [[-4.2, -2.2], [-4.2, -1.2], [-4.6, -1.7]] as const) this.#solid(new THREE.CylinderGeometry(0.4, 0.4, 0.8, 12), 0x6b4423, [bx, 0.4, bz], pub);
    this.#solid(new RoundedBoxGeometry(0.2, 2.4, 0.2, 1, 0.03), 0x4a3320, [-3.5, 1.2, 4.1], pub); // sign post
    this.#lantern.position.set(-4.6, 3.1, 1.2);
    pub.add(this.#lantern);
    this.#label('PUB', new THREE.Vector3(33.5, 7.8, 9));
  }

  #addLandmarks(): void {
    const top = groundTop(0, 0);
    // Summit cairn and flag.
    for (const [r, y, ox] of [[0.7, 0.35, 0], [0.55, 0.95, 0.05], [0.4, 1.4, -0.05]] as const) {
      this.#solid(new THREE.IcosahedronGeometry(r, 0), 0x9a968f, [ox, top + y, 1.4]);
    }
    this.#solid(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 6), 0xdddddd, [0, top + 2.2, 1.4]);
    this.#solid(new THREE.BoxGeometry(1.1, 0.7, 0.04), 0xd23b3b, [0.55, top + 3.4, 1.4]);
    this.#label('SUMMIT', new THREE.Vector3(0, top + 5.4, 1.4));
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
      cloud.position.set((rand() - 0.5) * 2 * HALF_X, 30 + rand() * 8, -30 - rand() * 30);
      this.#clouds.push(cloud);
      this.scene.add(cloud);
    }
  }
}

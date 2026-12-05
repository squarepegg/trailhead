import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { SEGMENTS } from '@viz/core';

/** Columns span x in [-COLS_X/2, COLS_X/2), z in [-COLS_Z/2, COLS_Z/2). */
const COLS_X = 96;
const COLS_Z = 48;
const PLATEAU = 14;

/** Where pub riders gather, and the door they ride up to. */
export const PUB_DOOR = new THREE.Vector3(38.5, 0, 12.5);

const cellNoise = (ix: number, iz: number): number => {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Mulberry32, so trees land in the same places every load. */
function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Voxel column height at integer cell (ix, iz). */
export function columnHeight(ix: number, iz: number): number {
  if (ix >= 27 && iz >= 3) return 1; // pub yard
  if (ix <= -33 && iz >= 9) return 1; // trailhead
  const body = Math.exp(-((ix / 20) ** 2)) * Math.exp(-(((iz + 2) / 20) ** 2));
  const base = Math.min(1 + 15 * body, PLATEAU);
  const bumpy = body < 0.85 ? cellNoise(ix, iz) * 1.3 : 0;
  return Math.max(1, Math.floor(base + bumpy));
}

/** Top surface of the terrain under world (x, z). */
export const groundTop = (x: number, z: number): number => columnHeight(Math.round(x), Math.round(z));

const v = (x: number, z: number) => new THREE.Vector3(x, 0, z);
const CLIMB = [v(-40, 16), v(-30, 15), v(-22, 9), v(-31, 5), v(-22, -1), v(-13, 3), v(-9, -3), v(-6, 0)];
const SUMMIT = [v(-6, 0), v(-1, -4), v(5, -1), v(7, 2)];
const DESCENT = [v(7, 2), v(12, 8), v(17, 2), v(22, -4), v(26, 3), v(30, 8), v(35, 12.5)];

export interface TrailPoint {
  pos: THREE.Vector3;
  /** Unit tangent in the direction of travel. */
  dir: THREE.Vector3;
}

function sampleCurve(ctrl: THREE.Vector3[], n: number): THREE.Vector3[] {
  const pts = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal').getSpacedPoints(n);
  const ys = pts.map((p) => groundTop(p.x, p.z));
  return pts.map((p, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(n, i + 3); j++) {
      sum += ys[j]!;
      count++;
    }
    return new THREE.Vector3(p.x, sum / count, p.z);
  });
}

export class World {
  readonly scene = new THREE.Scene();
  readonly #segments: { from: number; to: number; pts: THREE.Vector3[] }[];
  readonly #hemi = new THREE.HemisphereLight(0xffffff, 0x556b2f, 1);
  readonly #sun = new THREE.DirectionalLight(0xffffff, 1);
  readonly #windows: THREE.MeshBasicMaterial;
  readonly #clouds: THREE.Group[] = [];

  constructor() {
    const { climbEnd, summitEnd } = SEGMENTS;
    this.#segments = [
      { from: 0, to: climbEnd, pts: sampleCurve(CLIMB, 120) },
      { from: climbEnd, to: summitEnd, pts: sampleCurve(SUMMIT, 40) },
      { from: summitEnd, to: 1, pts: sampleCurve(DESCENT, 160) },
    ];

    this.scene.add(this.#hemi, this.#sun, this.#sun.target);
    this.#sun.position.set(-30, 60, 40);
    this.#windows = new THREE.MeshBasicMaterial({ color: 0xffd36b });

    const onTrail = this.#trailColumns();
    this.#addTerrain(onTrail);
    this.#addTrees(onTrail);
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

  /** Dim the world and light the pub windows after dark. `hour` is local 0..24. */
  setHour(hour: number): void {
    const day = Math.min(1, Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI) * 1.6));
    const sky = new THREE.Color(0x0b1026).lerp(new THREE.Color(0x87ceeb), day);
    this.scene.background = sky;
    this.#hemi.intensity = 0.45 + 0.75 * day;
    this.#sun.intensity = 0.15 + 1.0 * day;
    this.#windows.color.set(0x3a3320).lerp(new THREE.Color(0xffd36b), 1 - day);
    document.body.style.background = `#${sky.getHexString()}`;
  }

  update(dt: number): void {
    for (const c of this.#clouds) {
      c.position.x += dt * 0.8;
      if (c.position.x > COLS_X / 2 + 12) c.position.x = -COLS_X / 2 - 12;
    }
  }

  #trailColumns(): Set<number> {
    const key = (ix: number, iz: number) => ix * 1000 + iz;
    const set = new Set<number>();
    for (const seg of this.#segments) {
      for (const p of seg.pts) {
        const cx = Math.round(p.x);
        const cz = Math.round(p.z);
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) set.add(key(cx + dx, cz + dz));
      }
    }
    return set;
  }

  #addTerrain(onTrail: Set<number>): void {
    const count = COLS_X * COLS_Z;
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), count);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    let i = 0;
    for (let ix = -COLS_X / 2; ix < COLS_X / 2; ix++) {
      for (let iz = -COLS_Z / 2; iz < COLS_Z / 2; iz++) {
        const h = columnHeight(ix, iz);
        m.makeScale(1, h, 1).setPosition(ix, h / 2, iz);
        mesh.setMatrixAt(i, m);
        const shade = 0.9 + cellNoise(iz, ix) * 0.2;
        if (onTrail.has(ix * 1000 + iz)) c.set(0xa0703f);
        else if (h >= PLATEAU) c.set(0xb7a98a);
        else if (h >= 10) c.set(0x8a8a8f);
        else if (h >= 5) c.set(0x4a8a3a);
        else c.set(0x6dbf4a);
        mesh.setColorAt(i, c.multiplyScalar(shade));
        i++;
      }
    }
    this.scene.add(mesh);
  }

  #addTrees(onTrail: Set<number>): void {
    const rand = rng(7);
    const spots: THREE.Vector3[] = [];
    for (let attempt = 0; attempt < 900 && spots.length < 170; attempt++) {
      const ix = Math.floor(rand() * COLS_X - COLS_X / 2);
      const iz = Math.floor(rand() * COLS_Z - COLS_Z / 2);
      const h = columnHeight(ix, iz);
      if (h >= 11 || (ix >= 24 && iz >= 2) || (ix <= -33 && iz >= 8)) continue;
      let near = false;
      for (let dx = -2; dx <= 2 && !near; dx++) for (let dz = -2; dz <= 2; dz++) if (onTrail.has((ix + dx) * 1000 + iz + dz)) near = true;
      if (!near) spots.push(new THREE.Vector3(ix, h, iz));
    }
    const trunks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.4, 1.2, 0.4), new THREE.MeshLambertMaterial({ color: 0x5a3d22 }), spots.length);
    const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.3, 3.4, 4), new THREE.MeshLambertMaterial({ color: 0x1f5c33 }), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach((s, i) => {
      m.makeTranslation(s.x, s.y + 0.6, s.z);
      trunks.setMatrixAt(i, m);
      m.makeRotationY(Math.PI / 4).setPosition(s.x, s.y + 2.6, s.z);
      crowns.setMatrixAt(i, m);
    });
    this.scene.add(trunks, crowns);
  }

  #label(text: string, at: THREE.Vector3): void {
    const el = document.createElement('div');
    el.className = 'place';
    el.textContent = text;
    const obj = new CSS2DObject(el);
    obj.position.copy(at);
    this.scene.add(obj);
  }

  #box(w: number, h: number, d: number, color: number | THREE.Material, at: [number, number, number], parent: THREE.Object3D = this.scene): THREE.Mesh {
    const material = typeof color === 'number' ? new THREE.MeshLambertMaterial({ color }) : color;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(...at);
    parent.add(mesh);
    return mesh;
  }

  #addPub(): void {
    const pub = new THREE.Group();
    pub.position.set(43.5, 1, 12.5);
    this.scene.add(pub);
    this.#box(6, 3.2, 8, 0x8b5a2b, [0, 1.6, 0], pub);
    this.#box(6.8, 0.7, 8.8, 0x9c2f2f, [0, 3.55, 0], pub);
    this.#box(1, 2, 1, 0x555555, [1.5, 4.6, -2], pub);
    this.#box(0.2, 2.1, 1.3, 0x2b1a0c, [-3.05, 1.05, 0], pub); // door
    for (const x of [-1.5, 1.5]) this.#box(1.3, 1.1, 0.2, this.#windows, [x, 1.8, 4.05], pub); // face the camera
    this.#label('PUB', new THREE.Vector3(43.5, 7.5, 12.5));
  }

  #addLandmarks(): void {
    const top = PLATEAU;
    this.#box(0.2, 3, 0.2, 0xdddddd, [0, top + 1.5, 1]);
    this.#box(1.4, 0.8, 0.1, 0xd23b3b, [0.7, top + 2.6, 1]);
    this.#label('SUMMIT', new THREE.Vector3(0, top + 4.5, 1));
    this.#box(0.2, 2, 0.2, 0x5a3d22, [-41, 2, 17.5]);
    this.#box(1.6, 0.8, 0.15, 0x8b5a2b, [-41, 2.8, 17.5]);
    this.#label('TRAILHEAD', new THREE.Vector3(-41, 5, 17.5));
  }

  #addClouds(): void {
    const rand = rng(11);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Group();
      for (let j = 0; j < 4; j++) this.#box(3 + rand() * 4, 1.4, 2.5 + rand() * 2, mat, [j * 3 - 4, rand() * 0.8, rand() * 2], c);
      c.position.set(rand() * COLS_X - COLS_X / 2, 30 + rand() * 6, rand() * 40 - 25);
      this.#clouds.push(c);
      this.scene.add(c);
    }
  }
}

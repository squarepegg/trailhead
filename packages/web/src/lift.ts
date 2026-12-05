import * as THREE from 'three';
import { LIFT_HANG, type Route } from './course.ts';
import { groundTop } from './terrain.ts';

/** World units per second a cabin travels along the cable. */
export const CABIN_SPEED = 6;
/** Distance from the centre line to each cable. */
const LINE = 1.6;
const CABIN_GAP = 26;
const CABIN_LENGTH = 2.6;
const CABIN_WIDTH = 2.4;
/** Longest stretch of cable between towers, and how far it sags per unit of span at mid-span (times 4f(1-f)). */
const SPAN = 22;
const SAG = 0.012;
const SHEAVE_R = 0.35;

/**
 * Where a bike hangs on a cabin, in cabin space (see `createCabin`): `side` is the lateral offset (+z, the
 * right-hand side) of the bike's centre plane from the cabin centre, `y` the height of its wheels above the cabin floor.
 */
export const RACK = { side: 1.55, y: 0.25 } as const;

const steel = new THREE.MeshStandardMaterial({ color: 0x59655f, metalness: 0.6, roughness: 0.45 });
const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1f2326, metalness: 0.7, roughness: 0.4 });
const cableMat = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.5, roughness: 0.5 });
const timber = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.85 });
const darkTimber = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 });
const roofMat = new THREE.MeshStandardMaterial({ color: 0x2f4a3b, metalness: 0.4, roughness: 0.55 });
const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9892, roughness: 0.95 });
const deckMat = new THREE.MeshStandardMaterial({ color: 0x6d655c, roughness: 0.9 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x9fd0e0, transparent: true, opacity: 0.32, roughness: 0.08, metalness: 0.1, depthWrite: false });
const seatMat = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.9 });
const panels = new Map<number, THREE.MeshStandardMaterial>();

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const poleGeo = new THREE.CylinderGeometry(0.2, 0.38, 1, 10).translate(0, 0.5, 0);
const wheelGeo = new THREE.CylinderGeometry(SHEAVE_R, SHEAVE_R, 0.14, 14).rotateX(Math.PI / 2);
const roundGeo = new THREE.CylinderGeometry(1, 1, 1, 24).translate(0, 0.5, 0);

function panelMaterial(color: number): THREE.MeshStandardMaterial {
  let m = panels.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.15 });
    panels.set(color, m);
  }
  return m;
}

function box(parent: THREE.Object3D, material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, cast = false): THREE.Mesh {
  const mesh = new THREE.Mesh(unitBox, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function round(parent: THREE.Object3D, material: THREE.Material, r: number, h: number, x: number, y: number, z: number, cast = false): THREE.Mesh {
  const mesh = new THREE.Mesh(roundGeo, material);
  mesh.scale.set(r, h, r);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  parent.add(mesh);
  return mesh;
}

/** Rotation about y that turns local +x onto the horizontal heading (hx, hz). */
const yawOf = (hx: number, hz: number): number => Math.atan2(-hz, hx);

/**
 * One gondola cabin. Axes: +x forward (the direction of travel), +y up, +z the right-hand side. The origin is the
 * centre of the cabin floor; the cable passes through the grip at y = LIFT_HANG straight above the origin.
 * To place it: position (route.at(s).pos.x, cableHeight(s) - LIFT_HANG, ...z) and `rotation.y = Math.atan2(-dir.z, dir.x)`.
 * Bikes hang on the right side at `RACK`.
 */
export function createCabin(color: number): THREE.Group {
  const g = new THREE.Group();
  const L = CABIN_LENGTH;
  const W = CABIN_WIDTH;
  const panel = panelMaterial(color);
  box(g, steel, L, 0.14, W, 0, 0.07, 0);
  box(g, panel, L + 0.04, 0.78, W + 0.04, 0, 0.14 + 0.39, 0, true);
  box(g, glassMat, L - 0.1, 1.15, W - 0.1, 0, 0.92 + 0.575, 0).castShadow = false;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, steel, 0.1, 1.15, 0.1, (sx * L) / 2, 1.5, (sz * W) / 2);
  box(g, steel, L, 0.07, W, 0, 2.08, 0);
  box(g, panel, L + 0.1, 0.16, W + 0.1, 0, 2.2, 0, true);
  for (const sz of [-1, 1]) {
    box(g, darkSteel, 0.03, 0.78, 0.04, 0, 0.53, sz * (W / 2 + 0.03));
    box(g, seatMat, 0.5, 0.3, 0.9, 0, 0.3, sz * 0.7);
  }
  box(g, steel, 0.16, 0.2, 0.7, 0, 2.38, 0);
  round(g, steel, 0.06, LIFT_HANG - 2.3 - 0.1, 0, 2.3, 0);
  box(g, darkSteel, 0.55, 0.3, 0.3, 0, LIFT_HANG - 0.15, 0, true);

  for (const x of [-0.6, 0.6]) {
    const arm = box(g, steel, 0.06, 0.06, RACK.side - W / 2 + 0.04, x, RACK.y + 0.95, (W / 2 + RACK.side) / 2);
    arm.castShadow = false;
    box(g, steel, 0.06, 0.2, 0.06, x, RACK.y + 1.03, RACK.side);
  }
  return g;
}

interface Table {
  x: Float32Array;
  z: Float32Array;
  dx: Float32Array;
  dz: Float32Array;
}

function sample(route: Route): Table {
  const n = Math.ceil(route.length) + 1;
  const t: Table = { x: new Float32Array(n + 1), z: new Float32Array(n + 1), dx: new Float32Array(n + 1), dz: new Float32Array(n + 1) };
  for (let i = 0; i <= n; i++) {
    const { pos, dir } = route.at(Math.min(i, route.length));
    t.x[i] = pos.x;
    t.z[i] = pos.z;
    t.dx[i] = dir.x;
    t.dz[i] = dir.z;
  }
  return t;
}

class Poly extends THREE.Curve<THREE.Vector3> {
  readonly pts: THREE.Vector3[];
  constructor(pts: THREE.Vector3[]) {
    super();
    this.pts = pts;
  }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const f = t * (this.pts.length - 1);
    const i = Math.min(this.pts.length - 2, Math.floor(f));
    return target.copy(this.pts[i]!).lerp(this.pts[i + 1]!, f - i);
  }
}

const supportCache = new WeakMap<Route, number[]>();

/** Distances of every tower along the line: the route's own plus evenly spaced pylons where its towers are far apart. */
export function supports(route: Route): readonly number[] {
  let list = supportCache.get(route);
  if (!list) {
    list = [];
    const own = route.towers;
    for (const [i, t] of own.entries()) {
      list.push(t.s);
      const next = own[i + 1];
      if (next) {
        const spans = Math.ceil((next.s - t.s) / SPAN);
        for (let k = 1; k < spans; k++) list.push(t.s + ((next.s - t.s) * k) / spans);
      }
    }
    supportCache.set(route, list);
  }
  return list;
}

/** Slack in the cable below the straight line between towers at distance `s`. */
export function cableSag(route: Route, s: number): number {
  const list = supports(route);
  for (let i = 0; i + 1 < list.length; i++) {
    const a = list[i]!;
    const b = list[i + 1]!;
    if (s <= b) {
      const f = (s - a) / Math.max(1e-6, b - a);
      return SAG * 4 * f * (1 - f) * (b - a);
    }
  }
  return 0;
}

export class Lift {
  readonly group = new THREE.Group();
  /** The ambient cabins, repositioned each `update`. Children can be added to carry riders. */
  readonly cabins: THREE.Group[] = [];
  readonly #route: Route;
  readonly #table: Table;
  readonly #loop: number;
  readonly #phase: number[] = [];
  #travelled = 0;

  constructor(route: Route, options: { color: number }) {
    this.#route = route;
    this.#table = sample(route);
    this.group.name = `lift-${route.name}`;
    this.#loop = 2 * route.length + 2 * Math.PI * LINE;
    this.#buildTowers();
    this.#buildCables();
    this.#buildStation(false);
    this.#buildStation(true);
    const count = Math.max(2, Math.round(this.#loop / CABIN_GAP));
    for (let i = 0; i < count; i++) {
      const cabin = createCabin(options.color);
      this.#phase.push((i * this.#loop) / count);
      this.cabins.push(cabin);
      this.group.add(cabin);
    }
    this.update(0);
  }

  #buildTowers(): void {
    const route = this.#route;
    const list = supports(route);
    for (const s of list.slice(1, -1)) {
      const { pos: at, dir } = route.at(s);
      const top = new THREE.Vector3(at.x, route.cableHeight(s), at.z);
      const g = new THREE.Group();
      g.position.set(top.x, 0, top.z);
      g.rotation.y = yawOf(dir.x, dir.z);
      let low = Infinity;
      for (const [ox, oz] of [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]] as const) low = Math.min(low, groundTop(top.x + ox * dir.x - oz * dir.z, top.z + ox * dir.z + oz * dir.x));
      const base = low - 0.3;
      const arm = top.y - 0.95;
      const footing = round(g, concrete, 0.75, 0.9, 0, base, 0);
      footing.receiveShadow = true;
      const pole = new THREE.Mesh(poleGeo, steel);
      pole.scale.set(1, arm - base, 1);
      pole.position.set(0, base, 0);
      pole.castShadow = true;
      g.add(pole);
      box(g, steel, 0.7, 0.3, 4.6, 0, arm, 0, true);
      box(g, steel, 0.5, 0.5, 0.5, 0, arm - 0.15, 0);
      for (const side of [-1, 1]) {
        const z = side * LINE;
        box(g, steel, 0.15, 0.5, 0.15, 0, arm + 0.4, z, true);
        box(g, darkSteel, 1.4, 0.1, 0.2, 0, top.y - SHEAVE_R - 0.05, z);
        for (const x of [-0.5, 0.5]) {
          const w = new THREE.Mesh(wheelGeo, darkSteel);
          w.position.set(x, top.y - SHEAVE_R, z);
          w.castShadow = true;
          g.add(w);
        }
        box(g, steel, 0.12, 0.35, 0.12, -0.5, top.y - SHEAVE_R, z + 0.12);
        box(g, steel, 0.12, 0.35, 0.12, 0.5, top.y - SHEAVE_R, z + 0.12);
      }
      this.group.add(g);
    }
  }

  #buildCables(): void {
    const route = this.#route;
    const marks = new Set<number>([...supports(route), route.length]);
    for (let s = 0; s < route.length; s += 2) marks.add(s);
    const ordered = [...marks].sort((a, b) => a - b);
    const t = this.#table;
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (const s of ordered) {
        const i = Math.min(t.x.length - 2, Math.floor(s));
        const f = s - i;
        const x = t.x[i]! + (t.x[i + 1]! - t.x[i]!) * f;
        const z = t.z[i]! + (t.z[i + 1]! - t.z[i]!) * f;
        const dx = t.dx[i]! + (t.dx[i + 1]! - t.dx[i]!) * f;
        const dz = t.dz[i]! + (t.dz[i + 1]! - t.dz[i]!) * f;
        const k = 1 / Math.hypot(dx, dz);
        pts.push(new THREE.Vector3(x + dz * k * LINE * side, route.cableHeight(s) - cableSag(route, s), z - dx * k * LINE * side));
      }
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(new Poly(pts), pts.length - 1, 0.055, 4, false), cableMat);
      mesh.castShadow = true;
      this.group.add(mesh);
    }
  }

  /** Station straddling the line's end; local +x points back along the line, local origin under the bullwheel at floor level. */
  #buildStation(top: boolean): void {
    const route = this.#route;
    const s = top ? route.length : 0;
    const { pos, dir } = route.at(s);
    const fx = top ? -dir.x : dir.x;
    const fz = top ? -dir.z : dir.z;
    const floorY = route.cableHeight(s) - LIFT_HANG - 0.05;
    const g = new THREE.Group();
    g.name = top ? 'top-station' : 'bottom-station';
    g.position.set(pos.x, floorY, pos.z);
    g.rotation.y = yawOf(fx, fz);

    const x0 = -3.3;
    const x1 = 5.7;
    const hw = 3.3;
    const xm = (x0 + x1) / 2;
    const len = x1 - x0;
    const edgeS = Math.min(route.length, Math.max(0, top ? route.length - x1 : x1));
    const H = Math.max(5.2, route.cableHeight(edgeS) - floorY + 1.1);

    let low = Infinity;
    for (const px of [x0 - 0.4, xm, x1 + 0.4]) for (const pz of [-hw - 0.4, 0, hw + 0.4]) {
      low = Math.min(low, groundTop(pos.x + px * fx - pz * fz, pos.z + px * fz + pz * fx));
    }
    const plinth = Math.max(0.3, floorY - low + 0.3);
    box(g, concrete, len + 0.8, plinth, hw * 2 + 0.8, xm, -plinth / 2 - 0.05, 0, true);
    box(g, deckMat, len, 0.1, hw * 2, xm, -0.05, 0);
    box(g, darkTimber, len, 0.1, 1.0, xm, 0.0, 0).receiveShadow = true;

    const posts: number[] = [];
    for (let x = x0; x <= x1 + 0.01; x += len / 3) posts.push(x);
    for (const sz of [-1, 1]) {
      box(g, timber, len, 0.9, 0.25, xm, 0.45, sz * hw, true);
      box(g, glassMat, len, H - 1.4, 0.06, xm, 0.9 + (H - 1.4) / 2, sz * hw).castShadow = false;
      box(g, darkTimber, len + 0.3, 0.5, 0.32, xm, H - 0.25, sz * hw, true);
      for (const x of posts) box(g, timber, 0.3, H, 0.3, x, H / 2, sz * hw, true);
    }
    box(g, timber, 0.25, 0.9, hw * 2, x0, 0.45, 0, true);
    box(g, glassMat, 0.06, H - 1.4, hw * 2, x0, 0.9 + (H - 1.4) / 2, 0).castShadow = false;
    box(g, darkTimber, 0.32, 0.5, hw * 2 + 0.3, x0, H - 0.25, 0, true);
    box(g, darkTimber, 0.32, 0.5, hw * 2 + 0.3, x1, H - 0.25, 0, true);
    for (const z of [-hw, hw]) box(g, timber, 0.3, H, 0.3, x1, H / 2, z, true);

    const shape = new THREE.Shape();
    shape.moveTo(-hw - 0.7, 0);
    shape.lineTo(hw + 0.7, 0);
    shape.lineTo(0, 1.9);
    shape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: len + 1.2, bevelEnabled: false });
    const roof = new THREE.Mesh(roofGeo, [timber, roofMat]);
    roof.rotation.y = -Math.PI / 2;
    roof.position.set(x1 + 0.6, H, 0);
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);

    const wheelY = LIFT_HANG + 0.05 - 0.15;
    round(g, steel, 0.28, wheelY, 0, 0, 0, true);
    const wheel = round(g, steel, LINE - 0.15, 0.22, 0, wheelY, 0, true);
    wheel.name = 'bullwheel';
    box(g, steel, LINE * 2, 0.3, 0.3, 0, wheelY + 0.3, 0);
    box(g, steel, 0.3, 0.3, LINE * 2, 0, wheelY + 0.3, 0);
    box(g, darkSteel, 0.35, H - wheelY - 0.3, 0.35, 0, wheelY + 0.3 + (H - wheelY - 0.3) / 2, 0, true);
    this.group.add(g);
  }

  /** Advance the cabins by `dt` seconds. */
  update(dt: number): void {
    this.#travelled += CABIN_SPEED * dt;
    const route = this.#route;
    const L = route.length;
    const t = this.#table;
    const arc = Math.PI * LINE;
    for (const [i, cabin] of this.cabins.entries()) {
      const u = (this.#phase[i]! + this.#travelled) % this.#loop;
      let along = 0;
      let dir = 1;
      let lateral = -LINE;
      let theta = -1;
      let top = false;
      if (u < L) along = u;
      else if (u < L + arc) {
        top = true;
        theta = (u - L) / LINE;
      } else if (u < 2 * L + arc) {
        along = L - (u - L - arc);
        dir = -1;
        lateral = LINE;
      } else theta = (u - 2 * L - arc) / LINE;
      const s = theta < 0 ? along : top ? L : 0;
      const k = Math.min(t.x.length - 2, Math.floor(s));
      const f = s - k;
      const dx0 = t.dx[k]! + (t.dx[k + 1]! - t.dx[k]!) * f;
      const dz0 = t.dz[k]! + (t.dz[k + 1]! - t.dz[k]!) * f;
      const inv = 1 / Math.hypot(dx0, dz0);
      const dx = dx0 * inv;
      const dz = dz0 * inv;
      const cx = t.x[k]! + (t.x[k + 1]! - t.x[k]!) * f;
      const cz = t.z[k]! + (t.z[k + 1]! - t.z[k]!) * f;
      // Up cabins run on the right of the line, down cabins on the left, so every cabin's bike rack faces outwards; left of the up direction is (dz, -dx).
      let px: number;
      let pz: number;
      let hx: number;
      let hz: number;
      if (theta < 0) {
        px = cx + dz * lateral;
        pz = cz - dx * lateral;
        hx = dx * dir;
        hz = dz * dir;
      } else if (top) {
        const c = Math.cos(theta);
        const sn = Math.sin(theta);
        px = cx - dz * LINE * c + dx * LINE * sn;
        pz = cz + dx * LINE * c + dz * LINE * sn;
        hx = dz * sn + dx * c;
        hz = -dx * sn + dz * c;
      } else {
        const c = Math.cos(theta);
        const sn = Math.sin(theta);
        px = cx + dz * LINE * c - dx * LINE * sn;
        pz = cz - dx * LINE * c - dz * LINE * sn;
        hx = -dz * sn - dx * c;
        hz = dx * sn - dz * c;
      }
      cabin.position.set(px, route.cableHeight(s) - cableSag(route, s) - LIFT_HANG, pz);
      cabin.rotation.y = yawOf(hx, hz);
    }
  }
}

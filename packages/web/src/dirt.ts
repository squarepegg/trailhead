import * as THREE from 'three';
import { JUMP, JUMP_REACH, jumpLift, type Route } from './course.ts';
import { groundTop, smooth, vnoise } from './terrain.ts';
import { withGroundDetail } from './terrain-material.ts';

/** A banked wall on the outside of a tight turn, in distances along the route. `side` is the wall's side of travel: +1 left (normal (-dir.z, dir.x)), -1 right. */
export interface Berm {
  from: number;
  to: number;
  side: 1 | -1;
}

const BERM = { edge: 1.4, crest: 2.4, end: 3.6, height: 1.1, ease: 4 } as const;
const TURN = { angle: (25 * Math.PI) / 180, span: 8, minLength: 4 } as const;

const dirtMaterial = withGroundDetail(
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    roughness: 0.96,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }),
  [0, 1, 0],
);

const BASE = new THREE.Color(0x7c5638);
const WORN = new THREE.Color(0xb9946a);
const FRESH = new THREE.Color(0x5c4029);
const FADE = 0.16;

interface Mesh3 {
  pos: number[];
  col: number[];
  idx: number[];
}

const newMesh = (): Mesh3 => ({ pos: [], col: [], idx: [] });

/** Brightness grain over the dirt, in [0.82, 1.14]. */
const grain = (x: number, z: number): number => 0.82 + 0.32 * (vnoise(x * 2.1, z * 2.1) * 0.6 + vnoise(x * 6.5 + 40, z * 6.5 - 17) * 0.4);

const scratch = new THREE.Color();

function dirtColour(x: number, z: number, wear: number, shade: number): THREE.Color {
  scratch.copy(BASE).lerp(FRESH, shade).lerp(WORN, wear);
  return scratch.multiplyScalar(grain(x, z));
}

/** Join an `nu` x `nv` lattice of vertices into triangles; `flip` reverses the winding when the lattice axes are left-handed. */
function lattice(m: Mesh3, nu: number, nv: number, flip: boolean, vertex: (i: number, j: number) => void): void {
  const base = m.pos.length / 3;
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) vertex(i, j);
  for (let i = 0; i < nu - 1; i++) {
    for (let j = 0; j < nv - 1; j++) {
      const a = base + i * nv + j;
      const b = a + 1;
      const c = a + nv;
      const d = c + 1;
      if (flip) m.idx.push(a, c, b, b, c, d);
      else m.idx.push(a, b, c, b, d, c);
    }
  }
}

/** A vertex `height` above the ground; the dirt fades out as it thins to nothing so its footprint has no hard outline on the terrain. */
function push(m: Mesh3, x: number, y: number, z: number, c: THREE.Color, height: number): void {
  m.pos.push(x, y, z);
  m.col.push(c.r, c.g, c.b, smooth(0, FADE, height));
}

function finish(m: Mesh3): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 4));
  geo.setIndex(m.idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, dirtMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const SHOULDER = 1.1;
const TRIM = 0.15;

/** Full height across the middle of a jump `width` wide, rounded shoulders falling to the ground beyond. */
function crossSection(v: number, width: number): number {
  const flat = width / 2 - TRIM;
  const t = (Math.abs(v) - flat) / SHOULDER;
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return 0.5 + 0.5 * Math.cos(Math.PI * t);
}

const steps = (from: number, to: number, step: number): number[] => {
  const n = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
};

const LIP_FACE = 0.6;
const GRID = 0.25;

interface Frame {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

/** Where the route is at distance `s`, with the unit normal on its left, the tangent smoothed over a few units. */
function frameAt(route: Route, s: number): Frame {
  const { x, z } = route.at(s).pos;
  const a = route.at(s - 0.75).pos;
  const b = route.at(s + 0.75).pos;
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x, z, nx: -(b.z - a.z) / len, nz: (b.x - a.x) / len };
}

function addJump(m: Mesh3, route: Route, lip: number): void {
  const { ramp, gap, land } = JUMP;
  const apex = gap - land.apexBefore;

  // One piece of the jump over a run of distances from the lip, lofted along the route so a rider on it is on the surface.
  const piece = (ells: number[], width: number, lift: (ell: number) => number): void => {
    const frames = ells.map((ell) => frameAt(route, lip + ell));
    const reach = width / 2 - TRIM + SHOULDER;
    const vs = steps(-reach, reach, 0.2);
    lattice(m, ells.length, vs.length, false, (i, j) => {
      const ell = ells[i]!;
      const f = frames[i]!;
      const v = vs[j]!;
      const x = f.x + f.nx * v;
      const z = f.z + f.nz * v;
      const h = lift(ell) * crossSection(v, width);
      const wear = Math.exp(-((v / 0.75) ** 2)) * 0.75;
      const shade = Math.min(1, Math.abs(v) / (width / 2)) * 0.35;
      push(m, x, groundTop(x, z) + h, z, dirtColour(x, z, wear, shade), h);
    });
  };

  piece(steps(-ramp.len, 0, GRID), ramp.width, jumpLift);
  // The lip cuts off square: a short steep face down to the ground.
  piece([0, LIP_FACE / 2, LIP_FACE], ramp.width, (ell) => jumpLift(0) * (1 - ell / LIP_FACE));
  piece(steps(apex - land.rise, apex + land.fall, GRID), land.width, jumpLift);
}

function wrap(a: number): number {
  return a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
}

const bermCache = new WeakMap<Route, Berm[]>();

/** Tight turns of a route (more than 25 degrees over 8 units of path) that deserve a berm, and which side of travel the wall stands. */
export function bermsOf(route: Route): Berm[] {
  const cached = bermCache.get(route);
  if (cached) return cached;
  const n = Math.floor(route.length);
  const heading = Array.from({ length: n + 1 }, (_, s) => {
    const { dir } = route.at(s);
    return Math.atan2(dir.z, dir.x);
  });
  const half = TURN.span / 2;
  const clear = (s: number): boolean => route.jumps.every((lip) => s < lip - JUMP.ramp.len - 1 || s > lip + JUMP_REACH + 1);
  const found: Berm[] = [];
  let open: { from: number; to: number; sign: 1 | -1 } | null = null;
  const close = (): void => {
    if (open) {
      const last = found[found.length - 1];
      const side = (open.sign === 1 ? -1 : 1) as 1 | -1;
      // A gap of a few units between two stretches of the same turn is the same berm.
      if (last && last.side === side && open.from - last.to < 5) last.to = open.to;
      else found.push({ from: open.from, to: open.to, side });
    }
    open = null;
  };
  for (let s = half; s <= n - half; s++) {
    const turn = wrap(heading[s + half]! - heading[s - half]!);
    const sign = turn > 0 ? 1 : -1;
    if (Math.abs(turn) > TURN.angle && clear(s)) {
      if (open && open.sign !== sign) close();
      if (open) open.to = s + 1;
      else open = { from: s - 1, to: s + 1, sign };
    } else close();
  }
  close();
  // Heading increasing (atan2(z, x)) is a turn toward the left normal, so the outside is the right side.
  const berms = found.filter((b) => b.to - b.from >= TURN.minLength);
  bermCache.set(route, berms);
  return berms;
}

/** Height of the wall above the ground `d` units off the path centre, on the outside of the turn. */
export function bermProfile(d: number): number {
  if (d <= BERM.edge || d >= BERM.end) return 0;
  if (d <= BERM.crest) return BERM.height * smooth(BERM.edge, BERM.crest, d);
  return BERM.height * (1 - smooth(BERM.crest, BERM.end, d));
}

/** How much of a berm's wall stands at distance `s` along the route (0 to 1, easing in and out of the turn) and on which side of travel; none (0) outside the berms. */
export function bermAt(route: Route, s: number): { along: number; side: 1 | -1 } {
  for (const b of bermsOf(route)) {
    const along = smooth(b.from - BERM.ease, b.from + 1, s) * (1 - smooth(b.to - 1, b.to + BERM.ease, s));
    if (along > 0) return { along, side: b.side };
  }
  return { along: 0, side: 1 };
}

/** The lateral offset from the trail's centre where a rider rides the wall of a berm: part way up its face. */
export const BERM_RIDE = 1.95;

function addBerm(m: Mesh3, route: Route, berm: Berm): void {
  const { ease } = BERM;
  const from = Math.max(0, berm.from - ease);
  const to = Math.min(route.length, berm.to + ease);
  const ss = steps(from, to, 0.6);
  const ds = [...steps(BERM.edge - 0.2, BERM.edge, 0.1), ...steps(BERM.edge, BERM.end, 0.2).slice(1), BERM.end + 0.1];
  lattice(m, ss.length, ds.length, berm.side === -1, (i, j) => {
    const s = ss[i]!;
    const d = ds[j]!;
    const a = route.at(s - 1.5).pos;
    const b = route.at(s + 1.5).pos;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = (-(b.z - a.z) / len) * berm.side;
    const nz = ((b.x - a.x) / len) * berm.side;
    const c = route.at(s).pos;
    const x = c.x + nx * d;
    const z = c.z + nz * d;
    const along = smooth(berm.from - ease, berm.from + 1, s) * (1 - smooth(berm.to - 1, berm.to + ease, s));
    const h = bermProfile(d) * along;
    const wear = (1 - smooth(BERM.edge, BERM.crest, d)) * 0.7 * along;
    const shade = smooth(BERM.crest, BERM.end, d) * 0.3;
    push(m, x, groundTop(x, z) + h, z, dirtColour(x, z, wear, shade), h);
  });
}

/** Dirt jumps on every route that has them, and berms on the tight turns of the flow and jump trails. */
export function buildDirt(routes: readonly Route[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'dirt';
  const jumps = newMesh();
  const berms = newMesh();
  for (const route of routes) {
    for (const lip of route.jumps) addJump(jumps, route, lip);
    if (route.name === 'flow' || route.name === 'jump') for (const berm of bermsOf(route)) addBerm(berms, route, berm);
  }
  if (jumps.idx.length) {
    const mesh = finish(jumps);
    mesh.name = 'dirt-jumps';
    group.add(mesh);
  }
  if (berms.idx.length) {
    const mesh = finish(berms);
    mesh.name = 'dirt-berms';
    group.add(mesh);
  }
  return group;
}

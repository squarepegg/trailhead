import { LIFT_LANDMARKS, LIFT_ORANGE, LIFT_SUMMIT } from '@viz/core';
import * as THREE from 'three';
import { chairCarrier } from './chair-model.ts';
import { chairSag } from './chair-motion.ts';
import type { Course } from './course.ts';
import { gateSign, summitGateShot } from './gate-sign.ts';
import { bigTable, bigTableAnchor, liftPlaza, mergeFlags, mergeFlagsAnchor, plazaBullwheelX, plazaGrip, summitHut, type LiftAnchor } from './lift-scenery.ts';
import { props, steel, timber, white } from './park-life.ts';
import { rideQuality } from './ride-quality.ts';
import { FORK_BOUNDS, FORK_GATES, FORK_HUT, FORK_START, type ForkPose } from './summit-fork-layout.ts';

export interface ChairVista {
  render(progress: number): void;
  dispose(): void;
}

type SummitViewPose = ForkPose & { gate?: true };

export interface SummitVista {
  render(pose: SummitViewPose): void;
  dispose(): void;
}

type Park = { trailhead: Course; aLine: Course };
export const CHAIR_LOOKOUT = { start: .66, end: .93 } as const;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const RUN = 360, RISE = 103, SPAN = 60, CHAIR_X = -plazaGrip.z;
const LOAD = plazaBullwheelX - plazaGrip.x, UNLOAD = 14;
const PLAZA_TURN = RUN + LOAD, LINE = PLAZA_TURN - UNLOAD;
const TURN = Math.PI * CHAIR_X, LOOP = 2 * (LINE + TURN);
const grade = (z: number) => (1 - clamp(z / RUN, 0, 1)) * RISE;
function cable(z: number) {
  const uphill = z - UNLOAD < RUN - z;
  const end = uphill ? z - UNLOAD : RUN - z;
  const lead = uphill ? SPAN - UNLOAD : SPAN, lift = 6.4;
  // Ease the grade to level deck strands at both terminals.
  const slope = RISE / RUN + (uphill ? -1 : 1) * lift / lead;
  const ease = end * (1 - Math.min(1, end / 12)) ** 2 * slope;
  const sag = z < SPAN ? chairSag(z - UNLOAD, SPAN - UNLOAD) : chairSag(z, SPAN);
  return grade(z) + plazaGrip.y + (uphill ? ease : -ease) + lift * clamp(end / lead, 0, 1) - sag;
}
const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const orange = parseInt(LIFT_ORANGE.slice(1), 16);

/** Spread the two local survey frames from their common endpoints without mirroring either plan. */
function fan(z: number) {
  const u = clamp(Math.min(z, RUN - z) / (RUN * .17), 0, 1);
  return u * (2 - u);
}

type Section = { x: number; y: number };
type PlanPoint = { x: number; z: number };

interface Survey {
  side: -1 | 1;
  width: number;
  inward: number;
  across: number;
  breaks: number[];
  at(z: number): Section;
  project(station: number): PlanPoint;
}

function survey(course: Course, side: -1 | 1): Survey {
  // Register start and finish by the plan's chord, not by straightening the bike's local station axis.
  // Native +right maps to world -X: +Z looks downhill, so the Trailhead shoulder is viewer left.
  const { ground, plan } = course, { length } = ground;
  const start = plan.at(0), end = plan.at(length);
  const dx = end.x - start.x, dz = end.z - start.z, span2 = dx * dx + dz * dz;
  const finishY = ground.height(length), scaleY = RISE / (ground.height(0) - finishY);
  const width = course.trail?.track?.width ?? 1.5;
  function project(station: number) {
    const p = plan.at(station), x = p.x - start.x, z = p.z - start.z;
    return { x: (x * dz - z * dx) * RUN / span2, z: (x * dx + z * dz) * RUN / span2 };
  }
  // The two featured surveys point down their chord throughout; no station search through a switchback.
  // Add surveyed lips, knuckles and pit edges as exact rows so even compact jumps retain their shape.
  const stops = new Set([0, length]);
  for (let x = 2; x < length; x += 2) stops.add(x);
  const breaks = new Set<number>();
  for (const f of course.features) {
    breaks.add(f.x0).add(f.x1);
    if (f.lip !== undefined) breaks.add(f.lip);
  }
  for (const f of [...ground.cases, ...ground.pits]) breaks.add(f.x0).add(f.x1);
  for (const x of breaks) stops.add(x);
  const rows = [...stops].sort((a, b) => a - b).map(x => ({ ...project(x), station: x }));
  rows[0]!.z = 0;
  rows[rows.length - 1]!.z = RUN;
  const height = (station: number) => (ground.height(station) - finishY) * scaleY;
  return {
    side, width, project, breaks: [...breaks].map(x => project(x).z),
    inward: rows.reduce((max, p) => fan(p.z) > 0 ? Math.max(max, -side * p.x / fan(p.z)) : max, 0),
    across: rows.reduce((max, p) => Math.max(max, Math.abs(p.x)), 0),
    at(z: number) {
      let lo = 0, hi = rows.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (rows[mid]!.z <= z) lo = mid;
        else hi = mid;
      }
      const a = rows[lo]!, b = rows[hi]!, t = clamp((z - a.z) / (b.z - a.z), 0, 1);
      return { x: lerp(a.x, b.x, t), y: height(lerp(a.station, b.station, t)) };
    },
  };
}

type Row = { l: Section; r: Section };

interface Hillside {
  left: Survey;
  right: Survey;
  edge: number;
  row(z: number): Row;
  surface(x: number, z: number, row: Row): number;
  landmark(line: Survey, anchor: LiftAnchor): THREE.Group;
}

function hillside(park: Park): Hillside {
  const left = survey(park.trailhead, 1), right = survey(park.aLine, -1);
  const spread = Math.max(36, left.inward + 9, right.inward + 9);
  const edge = spread + Math.max(left.across, right.across) + 29;
  function registered(line: Survey, station: number) {
    const p = line.project(station);
    return { x: p.x + line.side * spread * fan(p.z), z: p.z };
  }
  function row(z: number) {
    const l = left.at(z), r = right.at(z), shift = spread * fan(z);
    l.x += shift; r.x -= shift;
    return { l, r };
  }
  function surface(x: number, z: number, { l, r }: Row) {
    const base = grade(z);
    const dl = Math.abs(l.x - x), dr = Math.abs(r.x - x);
    const side = dl <= dr ? l : r, d = Math.min(dl, dr);
    const shoulder = 1 - smoothstep(d, 6, 26);
    // Keep the cable's cleared fall line near the common grade; retain the exact profile under either ribbon.
    const clearance = Math.max(smoothstep(Math.abs(x), 4, 10), 1 - smoothstep(d, 1.9, 4));
    const outer = smoothstep(d, 6, 34) * smoothstep(Math.abs(x), 9, edge * .63);
    const relief = 2.5 * Math.sin(x * .045 + z * .073) + 1.7 * Math.cos(x * .13 - z * .016);
    const natural = base + (side.y - base) * shoulder * clearance + outer * relief;
    const plaza = (1 - smoothstep(Math.abs(x), 3.3, 9)) * (1 - smoothstep(Math.abs(z - RUN), 5, 16));
    return lerp(natural, -.065, plaza);
  }
  function landmark(line: Survey, { x: station, d, yaw, up = 0 }: LiftAnchor) {
    const p = registered(line, station), before = registered(line, station - 1), after = registered(line, station + 1);
    const heading = Math.atan2(after.z - before.z, after.x - before.x);
    const x = p.x - Math.sin(heading) * d, z = p.z + Math.cos(heading) * d;
    const group = new THREE.Group();
    group.position.set(x, surface(x, z, row(z)) + up, z);
    group.rotation.y = -heading - yaw;
    return group;
  }
  return { left, right, edge, row, surface, landmark };
}

function terrain(hill: Hillside) {
  const positions: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  function slice(z: number) {
    const row = hill.row(z), { l, r } = row, gap = Math.max(0, l.x - r.x);
    const lw = Math.min(hill.left.width, gap * .18), rw = Math.min(hill.right.width, gap * .18);
    const shoulder = Math.min(5.6, gap * .33);
    const columns = [-hill.edge, lerp(-hill.edge, r.x - shoulder, .4), lerp(-hill.edge, r.x - shoulder, .76),
      r.x - shoulder, r.x - rw, r.x, r.x + rw, r.x + shoulder, (r.x + l.x) / 2,
      l.x - shoulder, l.x - lw, l.x, l.x + lw, l.x + shoulder,
      lerp(l.x + shoulder, hill.edge, .24), lerp(l.x + shoulder, hill.edge, .60), hill.edge];
    return columns.map(x => [x, hill.surface(x, z, row), z] as const);
  }
  const rows = new Set([-54, ...hill.left.breaks, ...hill.right.breaks]);
  for (let z = -52; z <= RUN + 54; z += 2) rows.add(z);
  const stations = [...rows].sort((a, b) => a - b), slices = stations.map(slice);
  for (let i = 1; i < slices.length; i++) {
    const z = stations[i]!, upper = slices[i - 1]!, lower = slices[i]!;
    for (let j = 0; j < upper.length - 1; j++) {
      const a = upper[j]!, b = upper[j + 1]!, c = lower[j]!, d = lower[j + 1]!;
      const dirt = z > 0 && z <= RUN;
      const value = Math.sin(z * .12 + j * 2.17) + .35 * Math.cos(z * .27 - j * 4.9);
      const color = dirt && (j === 4 || j === 5) ? 0xd7a771 // A-Line's built dirt
        : dirt && (j === 10 || j === 11) ? 0xdcbc8c // Trailhead's packed tread
        : dirt && (j === 3 || j === 6 || j === 9 || j === 12) ? 0xa4a070
        : z < 9 ? 0x85996c : value > 0 ? 0x789663 : 0x688d61;
      tint.setHex(color).multiplyScalar(.95 + .07 * value);
      positions.push(...a, ...c, ...b, ...b, ...c, ...d);
      for (let i = 0; i < 6; i++) colors.push(tint.r, tint.g, tint.b);
    }
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  ground.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const mesh = new THREE.Mesh(ground, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  // Match the rendered triangles, not the finer mathematical surface between the sample columns.
  function heightAt(x: number, z: number) {
    let lo = 0, hi = stations.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (stations[mid]! <= z) lo = mid;
      else hi = mid;
    }
    const upper = slices[lo]!, lower = slices[hi]!;
    const t = (z - stations[lo]!) / (stations[hi]! - stations[lo]!);
    for (let j = 0; j < upper.length - 1; j++) {
      const a = upper[j]!, b = upper[j + 1]!, c = lower[j]!, d = lower[j + 1]!;
      const right = lerp(b[0], d[0], t);
      if (x >= right) continue;
      const diagonal = lerp(b[0], c[0], t), y = lerp(b[1], c[1], t);
      if (x < diagonal) {
        const left = lerp(a[0], c[0], t);
        return lerp(lerp(a[1], c[1], t), y, (x - left) / (diagonal - left));
      }
      return lerp(y, lerp(b[1], d[1], t), (x - diagonal) / (right - diagonal));
    }
    return lerp(upper.at(-1)![1], lower.at(-1)![1], t);
  }
  return { mesh, heightAt };
}

function skyline(scene: THREE.Scene, hill: Hillside, heightAt: HeightAt) {
  let seed = 1729;
  const random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const pose = new THREE.Object3D(), tint = new THREE.Color();
  const material = new THREE.MeshLambertMaterial({ flatShading: true });
  function batch(geometry: THREE.BufferGeometry, capacity: number) {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    scene.add(mesh);
    return (x: number, y: number, z: number, w: number, h: number, d: number, color: number, yaw: number) => {
      pose.position.set(x, y, z);
      pose.scale.set(w, h, d);
      pose.rotation.y = yaw;
      pose.updateMatrix();
      mesh.setColorAt(mesh.count, tint.setHex(color));
      mesh.setMatrixAt(mesh.count++, pose.matrix);
    };
  }
  const shoulderPines = [[-15.4, 4, 5.4], [-20.5, 5.6, 6.2], [-18.7, -6, 4.1], [18.4, -8.5, 3.5], [23, -9, 5.7]] as const;
  const trees = 260;
  const trunk = batch(new THREE.BoxGeometry(), trees + shoulderPines.length);
  const fir = batch(new THREE.ConeGeometry(1, 1, 6), 2 * (trees + shoulderPines.length));
  function plant(x: number, z: number, h: number, yaw: number, amber: boolean) {
    const y = heightAt(x, z);
    trunk(x, y + h * .2 - .5, z, .36, h * .55, .36, timber, yaw);
    fir(x, y + h * .48, z, h * .22, h * .7, h * .22, amber ? 0xb78642 : 0x2d6555, yaw);
    fir(x, y + h * .72, z, h * .16, h * .67, h * .16, amber ? 0xd2ad59 : 0x498270, yaw + .22);
  }
  for (const [x, z, h] of shoulderPines) plant(x, z, h, z * .21, false);
  for (let i = 0; i < trees; i++) {
    const x = (random() * 2 - 1) * (hill.edge - 6), z = lerp(-17, RUN + 16, random());
    const row = hill.row(z);
    if (Math.abs(x) < (z < 89 ? 18 : 10) || Math.abs(x - row.l.x) < 8 || Math.abs(x - row.r.x) < 8) continue;
    plant(x, z, lerp(3.6, 9.2, random()), random() * Math.PI, random() < .14);
  }
  const peaks = batch(new THREE.ConeGeometry(1, 1, 5), 88);
  for (let i = 0; i < 44; i++) {
    const side = i % 2 ? 1 : -1, backdrop = i >= 34;
    const z = backdrop ? lerp(RUN + 146, RUN + 208, random()) : lerp(-126, RUN + 160, random());
    const x = backdrop ? (i - 38.5) * 56 : side * lerp(hill.edge + 160, hill.edge + 280, random());
    const h = backdrop ? lerp(150, 213, random()) : lerp(80, 137, random());
    const y = backdrop ? -40 : grade(z) - 84, yaw = random() * 2;
    const w = h * lerp(.57, .81, random()), d = h * lerp(.52, .75, random());
    peaks(x, y + h / 2, z, w, h, d, i % 3 ? 0x587982 : 0x749798, yaw);
    const cap = lerp(.20, .34, random());
    peaks(x, y + h * (1 - cap / 2), z, w * cap * 1.02, h * cap * 1.007, d * cap * 1.02, 0xd8e6e2, yaw);
  }
}

function board(w: number, h: number, paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = Math.round(canvas.width * h / w);
  paint(canvas.getContext('2d')!, canvas.width, canvas.height);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map }));
}

/** Both carriers and rope use the same haul loop. The model faces -Z at zero yaw. */
function haulAt(distance: number, out: THREE.Vector3) {
  if (distance < LINE) {
    const z = PLAZA_TURN - distance;
    out.set(CHAIR_X, cable(Math.min(z, RUN)), z);
    return 0;
  }
  if (distance < LINE + TURN) {
    const a = (distance - LINE) / CHAIR_X;
    out.set(CHAIR_X * Math.cos(a), cable(UNLOAD), UNLOAD - CHAIR_X * Math.sin(a));
    return a;
  }
  if (distance < 2 * LINE + TURN) {
    const z = UNLOAD + distance - LINE - TURN;
    out.set(-CHAIR_X, cable(Math.min(z, RUN)), z);
    return Math.PI;
  }
  const a = (distance - 2 * LINE - TURN) / CHAIR_X;
  out.set(-CHAIR_X * Math.cos(a), cable(RUN), PLAZA_TURN + CHAIR_X * Math.sin(a));
  return Math.PI + a;
}

function lift(scene: THREE.Scene, occupied: boolean) {
  const { box, rail, draw } = props();
  const a = point(0, 0, 0), b = a.clone();
  // Segment the spans at pylon spacing and the much tighter terminal turns separately.
  let start = 0;
  for (const length of [LINE, TURN, LINE, TURN]) {
    const steps = length === LINE ? Math.ceil(LINE / 3) : 14;
    haulAt(start, a);
    for (let i = 1; i <= steps; i++) {
      haulAt(start + length * i / steps, b);
      rail(a, b, .068, steel);
      a.copy(b);
    }
    start += length;
  }

  const zinc = 0x718386, rubber = 0x293539, concrete = 0x928d79;
  for (let z = SPAN; z < RUN; z += SPAN) {
    const ground = grade(z), rope = cable(z);
    box(point(0, ground + .07, z), 1.68, .63, 1.6, concrete);
    box(point(0, ground + .44, z), 1.24, .48, 1.17, steel);
    box(point(0, (rope + ground) / 2, z), .37, rope - ground, .55, zinc);
    box(point(0, ground + 1.05, z), .43, .56, .61, orange);
    box(point(0, rope - .36, z), 2 * CHAIR_X + .36, .20, .57, zinc);
    for (const x of [-CHAIR_X, CHAIR_X]) {
      box(point(x, rope - .39, z), .19, .16, 2.47, steel);
      box(point(x, rope - .53, z), .29, .11, .78, orange);
    }
    for (let y = ground + 1.7; y < rope - .7; y += .42) box(point(0, y, z + .34), .33, .045, .12, zinc);
  }
  const support = new THREE.Group();
  draw(support);
  scene.add(support);

  // Tuck the turnaround just below the crest. The trail hut owns the terrace skyline.
  const summitDrive = new THREE.Group(), head = cable(UNLOAD) - grade(UNLOAD);
  summitDrive.position.set(0, grade(UNLOAD), UNLOAD);
  const summitHardware = props();
  for (const x of [-2.8, 2.8]) {
    summitHardware.box(point(x, -.22, -.25), .76, .76, .8, concrete);
    summitHardware.rail(point(x, -.27, -.25), point(x * .86, head + .36, -.55), .32, zinc);
  }
  summitHardware.box(point(0, head + .29, -.17), 5.1, .21, 2.8, steel);
  summitHardware.box(point(0, head + .43, -.35), 4.75, .16, 2.88, 0xc06538);
  summitHardware.box(point(0, head + .54, -.35), 4.35, .10, 2.56, 0x687b7e);
  summitHardware.draw(summitDrive);
  const bullwheel = new THREE.Mesh(new THREE.CylinderGeometry(CHAIR_X - .045, CHAIR_X - .045, .16, 16),
    new THREE.MeshLambertMaterial({ color: rubber }));
  bullwheel.position.y = head;
  summitDrive.add(bullwheel);
  scene.add(summitDrive);

  const wheels = new THREE.InstancedMesh(new THREE.CylinderGeometry(.20, .20, .16, 10).rotateZ(Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: rubber }), (RUN / SPAN - 1) * 8);
  const pose = new THREE.Object3D();
  let i = 0;
  for (let z = SPAN; z < RUN; z += SPAN) for (const x of [-CHAIR_X, CHAIR_X]) {
    for (const offset of [-.88, -.32, .32, .88]) {
      pose.position.set(x, cable(z + offset) - .22, z + offset);
      pose.updateMatrix();
      wheels.setMatrixAt(i++, pose.matrix);
    }
  }
  scene.add(wheels);

  const empty = chairCarrier();
  const chair = occupied ? chairCarrier(true) : empty;
  const passing = new THREE.InstancedMesh(empty.geometry, empty.material, 9);
  // The queue moves the whole length of the cable; its bounds must not be inferred from one frame.
  passing.frustumCulled = false;
  passing.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(chair, passing);
  return (z: number) => {
    const distance = PLAZA_TURN - z;
    haulAt(distance, chair.position);
    const sway = smoothstep(Math.min(z - UNLOAD, RUN - z), 0, 7);
    chair.rotation.set(sway * .047 * Math.sin(distance * .21), 0, sway * .018 * Math.sin(distance * .135), 'YXZ');
    for (let i = 0; i < passing.count; i++) {
      const d = (distance + (i + 1) * LOOP / (passing.count + 1)) % LOOP;
      const yaw = haulAt(d, pose.position);
      const sway = smoothstep(Math.min(pose.position.z - UNLOAD, RUN - pose.position.z), 0, 7);
      pose.rotation.set(sway * .04 * Math.sin(d * .21), yaw, sway * .014 * Math.sin(d * .135), 'YXZ');
      pose.updateMatrix();
      passing.setMatrixAt(i, pose.matrix);
    }
    passing.instanceMatrix.needsUpdate = true;
  };
}

function release(scene: THREE.Scene) {
  const geometry = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  scene.traverse(object => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Mesh) {
      geometry.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(m => materials.add(m));
      else materials.add(object.material);
    }
  });
  for (const g of geometry) g.dispose();
  for (const m of materials) {
    if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose();
    m.dispose();
  }
}

type HeightAt = (x: number, z: number) => number;
type VistaSlope = { summit: THREE.Group; flags: THREE.Group; model: THREE.Group; heightAt: HeightAt; row: Hillside['row'] };

function mountain(scene: THREE.Scene, park: Park): VistaSlope {
  const table = bigTableAnchor(park.aLine);
  if (!table) throw new Error('A-Line survey is missing Big Table.');
  scene.background = new THREE.Color(0xb7e1e8);
  scene.fog = new THREE.Fog(0xb7e1e8, 96, 620);
  const sun = new THREE.DirectionalLight(0xffeed3, 1.9);
  sun.position.set(-42, 67, -14);
  scene.add(new THREE.HemisphereLight(0xfffbee, 0x9dada7, 1.85), sun);
  const hill = hillside(park), { mesh, heightAt } = terrain(hill);
  scene.add(mesh);
  skyline(scene, hill, heightAt);
  const terminal = new THREE.Group();
  terminal.position.set(CHAIR_X + plazaGrip.z, 0, RUN - plazaGrip.x);
  terminal.rotation.y = -Math.PI / 2;
  const summit = new THREE.Group();
  summit.position.set(FORK_HUT.x, heightAt(FORK_HUT.x, FORK_HUT.z), FORK_HUT.z);
  summit.rotation.y = -Math.PI / 2;
  summit.name = LIFT_SUMMIT;
  const flags = hill.landmark(hill.left, mergeFlagsAnchor);
  flags.name = LIFT_LANDMARKS.trailhead.name;
  const model = hill.landmark(hill.right, table);
  model.name = LIFT_LANDMARKS['a-line-rush'].name;
  scene.add(terminal, summit, flags, model);
  liftPlaza(terminal, board, false);
  summitHut(summit, board);
  mergeFlags(flags, board);
  bigTable(model, board);
  return { summit, flags, model, heightAt, row: hill.row };
}

function mountVista<T>(
  host: HTMLElement, park: Park, initial: T, wideFov: number, narrowFov: number,
  build: (scene: THREE.Scene, camera: THREE.PerspectiveCamera, slope: VistaSlope) => (value: T, narrow: number) => void,
) {
  const quality = rideQuality();
  const low = quality === 'low' || (quality === 'auto' && matchMedia('(pointer: coarse)').matches);
  const renderer = new THREE.WebGLRenderer({ antialias: !low, powerPreference: 'low-power' });
  const scene = new THREE.Scene();
  let observer: ResizeObserver | undefined;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    release(scene);
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }
  try {
    const camera = new THREE.PerspectiveCamera(wideFov, 1, .15, 590);
    const frame = build(scene, camera, mountain(scene, park));
    const canvas = renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'display:block;width:100%;height:100%';
    host.append(canvas);
    let current = initial, narrow = 0;
    function render(value: T) {
      if (disposed) return;
      current = value;
      frame(value, narrow);
      renderer.render(scene, camera);
    }
    function resize() {
      if (disposed) return;
      const width = Math.max(1, host.clientWidth), height = Math.max(1, host.clientHeight);
      camera.aspect = width / height;
      narrow = 1 - smoothstep(camera.aspect, .5, 1.25);
      camera.fov = lerp(wideFov, narrowFov, narrow);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 1.5));
      renderer.setSize(width, height, false);
      render(current);
    }
    resize();
    observer = new ResizeObserver(resize);
    observer.observe(host);
    return { render, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function mountChairVista(host: HTMLElement, park: Park): ChairVista {
  return mountVista(host, park, 0, 53, 72, (scene, camera, { summit, flags, model, heightAt, row }) => {
    forkTread(scene, heightAt, row);
    forkSigns(scene, heightAt);
    forkVerge(scene, heightAt);
    const pointers = [flags, model].map((anchor, i) => {
      const color = i === 0 ? LIFT_LANDMARKS.trailhead.color : LIFT_LANDMARKS['a-line-rush'].color;
      const marker = board(5.4, 5.4, (ctx, w, h) => {
        ctx.fillStyle = '#15363b';
        ctx.beginPath();
        ctx.moveTo(.5 * w, h); ctx.lineTo(.08 * w, .58 * h); ctx.lineTo(.08 * w, .08 * h);
        ctx.lineTo(.92 * w, .08 * h); ctx.lineTo(.92 * w, .58 * h); ctx.closePath(); ctx.fill();
        ctx.fillStyle = color;
        if (i === 0) {
          ctx.fillRect(.32 * w, .19 * h, .042 * w, .45 * h);
          ctx.fillRect(.58 * w, .19 * h, .042 * w, .45 * h);
          for (const x of [.36, .62]) {
            ctx.beginPath(); ctx.moveTo(x * w, .19 * h); ctx.lineTo((x + .18) * w, .29 * h);
            ctx.lineTo(x * w, .38 * h); ctx.closePath(); ctx.fill();
          }
        } else {
          ctx.beginPath(); ctx.moveTo(.18 * w, .59 * h); ctx.lineTo(.36 * w, .31 * h);
          ctx.lineTo(.65 * w, .31 * h); ctx.lineTo(.82 * w, .59 * h); ctx.closePath(); ctx.fill();
        }
      });
      marker.material.alphaTest = .5;
      marker.position.copy(anchor.position);
      marker.position.y += 6;
      scene.add(marker);
      return marker;
    });
    const lookoutX = (flags.position.x + model.position.x) / 2;
    const lookoutZ = (flags.position.z + model.position.z) / 2;
    const lookoutTop = Math.max(flags.position.y, model.position.y);
    const lookoutBottom = Math.min(flags.position.y, model.position.y);
    const carry = lift(scene, true), aim = new THREE.Vector3();
    return (p, narrow) => {
      const progress = clamp(p, 0, 1);
      const z = lerp(RUN, UNLOAD, smoothstep(progress, 0, 1)), y = cable(z);
      carry(z);
      // Follow beside the loading bay, then drift out above the summit ridge for a downhill reveal.
      const depart = smoothstep(progress, .10, .31), swing = smoothstep(progress, .16, .52);
      const orbit = lerp(1.96, 2.87, swing), radius = lerp(9.4, 17.8, depart) * (1 + .29 * narrow);
      const loading = Math.min(RUN - z, 8) * lerp(.40, .15, narrow) * (1 - depart);
      const overview = smoothstep(progress, .46, .68), crest = smoothstep(progress, .68, .88);
      const land = smoothstep(progress, .86, 1);
      const summitX = summit.position.x, summitY = summit.position.y, summitZ = summit.position.z;
      // Merge Flags sits closer to the chair than Big Table. Frame the near slope above the phone controls.
      const overlookX = lerp(lookoutX, flags.position.x, .21);
      camera.position.set(
        lerp(lerp(CHAIR_X + Math.sin(orbit) * radius, overlookX, overview), summitX - 6, land),
        lerp(lerp(y + lerp(2.6, 6.3, depart), lookoutTop + 62 - 3 * crest + 15 * narrow, overview), summitY + 8.5, land),
        lerp(lerp(z + Math.cos(orbit) * radius, lookoutZ - 67 + 7 * crest - 42 * narrow, overview), summitZ - 17 - 3 * narrow, land),
      );
      aim.set(
        lerp(lerp(CHAIR_X - .42 * (1 - depart), overlookX, overview), .75 * summitX, land),
        lerp(lerp(y - lerp(1.12, 2.35, depart), (lookoutTop + lookoutBottom) / 2 + 5, overview), summitY + 1.1, land),
        lerp(lerp(z + lerp(.4, 2.7, depart) + loading, lookoutZ - 9, overview), summitZ + 2.3, land),
      );
      camera.lookAt(aim);
      for (const marker of pointers) {
        marker.visible = progress >= CHAIR_LOOKOUT.start && progress < CHAIR_LOOKOUT.end;
        if (marker.visible) marker.quaternion.copy(camera.quaternion);
      }
    };
  });
}

function forkTread(scene: THREE.Scene, heightAt: HeightAt, courseRow: Hillside['row']) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tint = new THREE.Color();
  const split = -17, start = FORK_START.z - 18;
  // Ease the branches apart from one common tread, then square them up to the signposts.
  const center = (x: number, z: number) => x * smoothstep(z, -22, FORK_GATES[0].z);
  const half = center(FORK_GATES[0].x, split);
  const fractions = [0, .14, .5, .86, 1];
  const trunk = new THREE.Color(0xc7ab7d), shoulder = new THREE.Color(0x9e8e66);
  const tread = new THREE.Color();
  function strip(z0: number, z1: number, side: number, edges: (z: number) => [number, number], dirt: THREE.Color) {
    const steps = Math.ceil((z1 - z0) * 2), cols = fractions.length;
    for (let i = 0; i <= steps; i++) {
      const z = lerp(z0, z1, i / steps), [left, right] = edges(z);
      tread.copy(trunk).lerp(dirt, smoothstep(z, split, split + 4));
      const opening = smoothstep(z, split, split + 2.7);
      for (let j = 0; j < cols; j++) {
        const u = fractions[j]!, x = lerp(left, right, u);
        const index = positions.length / 3;
        positions.push(x, heightAt(x, z) + .055, z);
        const lateral = side < 0 ? 1 - u : u;
        const edge = side === 0 ? Math.abs(u - .5) * 2 : Math.max(lateral, (1 - lateral) * opening);
        tint.copy(tread).lerp(shoulder, smoothstep(edge, .70, 1) * .82);
        tint.multiplyScalar(1 + .044 * Math.sin(x * 3.71 + z * 4.51) * Math.cos(z * 1.93 - x * 2.3));
        colors.push(tint.r, tint.g, tint.b);
        if (i && j) indices.push(index - cols - 1, index - 1, index - cols, index - cols, index - 1, index);
      }
    }
  }
  strip(start, split, 0, z => {
    const w = lerp(1.35, half, smoothstep(z, start, FORK_START.z)) + center(FORK_GATES[0].x, z);
    return [-w, w];
  }, trunk);
  for (const gate of FORK_GATES) {
    const join = 39;
    strip(split, join, Math.sign(gate.x), z => {
      let mid = center(gate.x, z), w = half - .5 * smoothstep(z, gate.z, gate.z + 1.25);
      if (z > 7) {
        const row = courseRow(z), blend = smoothstep(z, 7, join);
        mid = lerp(mid, (gate.id === 'trailhead' ? row.l : row.r).x, blend);
        w = lerp(w, .45, blend);
      }
      return [mid - w, mid + w];
    }, new THREE.Color(gate.id === 'trailhead' ? 0xdcbc8c : 0xd7a771));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
}

function forkSigns(scene: THREE.Scene, heightAt: HeightAt) {
  for (const { id, x, z } of FORK_GATES) {
    // Positive x is the rider's left when looking down the fork tread.
    const signX = x + 2.7;
    const gate = gateSign(id);
    gate.position.set(signX, heightAt(signX, z), z);
    gate.rotation.y = Math.PI;
    scene.add(gate);
  }

  const railing = props(), edge = 2;
  // Leave the surveyed downhill exits open instead of railing across the dirt.
  const rails = [[FORK_BOUNDS.xMin - .55, -12.4], [-7.6, 0, 7.6], [12.4, FORK_BOUNDS.xMax + .55]];
  for (const posts of rails) {
    for (let i = 0; i < posts.length; i++) {
      const x = posts[i]!, y = heightAt(x, edge);
      railing.box(point(x, y + .48, edge), .28, 1.21, .30, timber);
      if (i === 0) continue;
      const x0 = posts[i - 1]!, y0 = heightAt(x0, edge);
      for (const h of [.41, .88]) railing.rail(point(x0, y0 + h, edge), point(x, y + h, edge), .17, timber);
    }
  }
  const overlook = new THREE.Group();
  railing.draw(overlook);
  scene.add(overlook);
}

function forkVerge(scene: THREE.Scene, heightAt: HeightAt) {
  // Rocky shoulders outside the marked lanes.
  const anchors = [
    [-19, -23], [-17, -15], [-19, -7], [-20, -3],
    [18, -25], [17, -18], [19, -10], [17, -4],
    [-3.5, -8], [3.7, -8.4], [-3.8, -4], [3.9, -4.6],
  ] as const;
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({ flatShading: true }), anchors.length * 3);
  const pose = new THREE.Object3D(), tint = new THREE.Color();
  for (const [i, [x, z]] of anchors.entries()) {
    const outside = Math.abs(x) > 15;
    for (let j = 0; j < 3; j++) {
      const px = x + Math.sin(i * 3 + j) * j * .68, pz = z + j * .53;
      const size = (outside ? .77 : .38) * (1 - j * .18);
      pose.position.set(px, heightAt(px, pz) + size * .08, pz);
      pose.rotation.set(0, i + j * .92, .23 * Math.sin(i));
      pose.scale.set(size, size * .53, size * .74);
      pose.updateMatrix();
      stones.setMatrixAt(i * 3 + j, pose.matrix);
      stones.setColorAt(i * 3 + j, tint.setHex(j === 0 ? 0x888572 : j === 1 ? 0x656c5b : 0x9f957e));
    }
  }
  scene.add(stones);
}

function forkRider(scene: THREE.Scene) {
  const rider = new THREE.Group(), bike = new THREE.Group(), kit = props();
  bike.rotation.y = -Math.PI / 2;
  kit.bike(point(0, 0, 0), 0, 0x29cfb1);
  kit.rail(point(-.21, 1.02, 0), point(.13, 1.46, 0), .32, 0xc76543);
  kit.box(point(.22, 1.57, 0), .36, .27, .34, 0x28636c);
  kit.box(point(.38, 1.54, 0), .17, .09, .31, white);
  for (const side of [-1, 1]) {
    const foot = point(-.08 + side * .13, .36, side * .13);
    const knee = point(.06, .74 + side * .08, side * .16);
    kit.rail(point(-.21, 1.07, side * .12), knee, .16, 0x263944);
    kit.rail(knee, foot, .13, 0x263944);
    kit.box(foot, .25, .12, .14, steel);
    kit.rail(point(.07, 1.4, side * .14), point(.38, .98, side * .26), .13, 0xc76543);
  }
  kit.draw(bike);
  rider.add(bike);
  scene.add(rider);
  return rider;
}

export function mountSummitVista(host: HTMLElement, park: Park): SummitVista {
  return mountVista<SummitViewPose>(host, park, FORK_START, 55, 82, (scene, camera, { heightAt, row }) => {
    forkTread(scene, heightAt, row);
    forkSigns(scene, heightAt);
    forkVerge(scene, heightAt);
    const rider = forkRider(scene);
    lift(scene, false)(UNLOAD);
    return ({ x, z, yaw, roll, gate }, narrow) => {
      const y = heightAt(x, z), dx = Math.sin(yaw), dz = Math.cos(yaw);
      rider.position.set(x, y, z);
      rider.rotation.set(0, yaw, -roll, 'YXZ');
      const { back, up, ahead, side, aimUp, fov } = summitGateShot;
      const portraitFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(24 * Math.PI / 180) / camera.aspect));
      const lens = gate ? fov(camera.aspect) : Math.max(lerp(55, 82, narrow), portraitFov);
      if (camera.fov !== lens) {
        camera.fov = lens;
        camera.updateProjectionMatrix();
      }
      // Give both markers room in the first portrait shot without changing the gate/drop lens.
      const opening = gate ? 0 : narrow * (1 - smoothstep(z, FORK_START.z, -16)) * Math.max(0, dz) ** 2;
      const follow = back + 3.9 * opening;
      camera.position.set(x - dx * follow, y + (gate ? up : 5.1), z - dz * follow);
      const offset = gate ? side : 2.2 * opening;
      camera.lookAt(x + dx * ahead + dz * offset, y + aimUp, z + dz * ahead - dx * offset);
    };
  });
}

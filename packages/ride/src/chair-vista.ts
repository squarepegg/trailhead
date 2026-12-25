import { LIFT_LANDMARKS, LIFT_ORANGE, LIFT_SUMMIT } from '@viz/core';
import * as THREE from 'three';
import { chairSag } from './chair-motion.ts';
import type { Course } from './course.ts';
import { bigTable, bigTableAnchor, liftPlaza, mergeFlags, mergeFlagsAnchor, plazaGrip, summitHut, type LiftAnchor } from './lift-scenery.ts';
import { props, steel, timber, white } from './park-life.ts';
import { FORK_BOUNDS, FORK_GATES, FORK_HUT, FORK_START, type ForkPose } from './summit-fork-layout.ts';

export interface ChairVista {
  render(progress: number): void;
  dispose(): void;
}

export interface SummitVista {
  render(pose: ForkPose): void;
  dispose(): void;
}

type Park = { trailhead: Course; aLine: Course };
export const CHAIR_LOOKOUT = { start: .66, end: .93 } as const;
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const RUN = 360, RISE = 103, SPAN = 60, CHAIR_X = 1.8;
const grade = (z: number) => (1 - clamp(z / RUN, 0, 1)) * RISE;
const cable = (z: number) => grade(z) + plazaGrip.y + 6.4 * smoothstep(Math.min(z, RUN - z), 0, 46) - chairSag(z, SPAN);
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
    return base + (side.y - base) * shoulder * clearance + outer * relief;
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
        : z < 9 ? 0xa3ad78 : value > 0 ? 0x789663 : 0x688d61;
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

function skyline(scene: THREE.Scene, hill: Hillside) {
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
  const trunk = batch(new THREE.BoxGeometry(), 260), fir = batch(new THREE.ConeGeometry(1, 1, 6), 520);
  for (let i = 0; i < 260; i++) {
    const x = (random() * 2 - 1) * (hill.edge - 6), z = lerp(-17, RUN + 16, random());
    const row = hill.row(z);
    if (Math.abs(x) < (z < 89 ? 18 : 10) || Math.abs(x - row.l.x) < 8 || Math.abs(x - row.r.x) < 8) continue;
    const y = hill.surface(x, z, row), h = lerp(3.6, 9.2, random()), yaw = random() * Math.PI;
    const amber = random() < .14;
    trunk(x, y + h * .2 - .5, z, .36, h * .55, .36, timber, yaw);
    fir(x, y + h * .48, z, h * .22, h * .7, h * .22, amber ? 0xb78642 : 0x2d6555, yaw);
    fir(x, y + h * .72, z, h * .16, h * .67, h * .16, amber ? 0xd2ad59 : 0x498270, yaw + .22);
  }
  const peaks = batch(new THREE.ConeGeometry(1, 1, 5), 88);
  for (let i = 0; i < 44; i++) {
    const side = i % 2 ? 1 : -1, backdrop = i >= 34;
    const z = backdrop ? lerp(RUN + 94, RUN + 144, random()) : lerp(-126, RUN + 160, random());
    const x = backdrop ? (i - 38.5) * 42 : side * lerp(hill.edge + 53, hill.edge + 210, random());
    const h = backdrop ? lerp(105, 175, random()) : lerp(77, 171, random());
    const y = backdrop ? -25 : grade(z) - 62, yaw = random() * 2;
    const w = h * lerp(.64, .95, random()), d = h * lerp(.54, .83, random());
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

function lift(scene: THREE.Scene, occupied: boolean) {
  const { box, rail, draw } = props();
  for (let z = 0; z < RUN; z += 3) for (const x of [-CHAIR_X, CHAIR_X]) {
    rail(point(x, cable(z), z), point(x, cable(z + 3), z + 3), .075, steel);
  }
  for (let z = 0; z < RUN; z += SPAN) {
    const y = grade(z), h = cable(z) - y;
    for (const x of [-3.15, 3.15]) {
      box(point(x, y + h / 2, z), .41, h + .57, .41, steel);
      box(point(x, y + .59, z), .75, 1.18, .78, orange);
    }
    box(point(0, y + h + .31, z), 6.83, .32, .6, steel);
  }
  const support = new THREE.Group();
  draw(support);
  scene.add(support);

  const chair = new THREE.Group();
  const seat = props();
  seat.box(point(0, -2.15, 0), 2.10, .15, .74, orange);
  seat.box(point(0, -1.84, .32), 2.10, .62, .14, orange);
  seat.box(point(0, -1.48, .24), 1.86, .075, .06, white);
  seat.rail(point(0, .02, 0), point(0, -.78, .30), .12, steel);
  seat.rail(point(-.97, -.95, .30), point(.97, -.95, .30), .085, steel);
  for (const x of [-.97, .97]) seat.rail(point(x, -.95, .30), point(x, -2.16, .27), .092, steel);
  seat.rail(point(-1, -1.88, -.43), point(1, -1.88, -.43), .079, steel);
  seat.draw(chair);
  const passing = Array.from({ length: 9 }, () => chair.clone());
  if (occupied) {
    // One occupied chair ties the moving camera to the player; the returning chairs stay empty.
    const rider = props();
    rider.box(point(.16, -1.86, .12), .47, .56, .32, 0xc76543);
    rider.box(point(.16, -1.43, .08), .34, .28, .33, 0x28636c);
    rider.box(point(.16, -1.47, -.10), .31, .09, .05, 0xf0e8d0);
    for (const x of [.02, .30]) {
      rider.box(point(x, -2.13, -.13), .19, .18, .56, 0x192232);
      rider.box(point(x, -2.37, -.36), .16, .42, .14, 0x263944);
      rider.box(point(x, -2.56, -.45), .19, .14, .29, steel);
    }
    rider.draw(chair);
  }
  scene.add(chair, ...passing);
  return (z: number) => {
    chair.position.set(CHAIR_X, cable(z), z);
    for (let i = 0; i < passing.length; i++) {
      const car = passing[i]!;
      const distance = (RUN - z + (i + 1) * 2 * RUN / (passing.length + 1)) % (2 * RUN);
      const uphill = distance < RUN, s = uphill ? RUN - distance : distance - RUN;
      car.position.set(uphill ? CHAIR_X : -CHAIR_X, cable(s), s);
      car.rotation.y = uphill ? 0 : Math.PI;
    }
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
type VistaSlope = { summit: THREE.Group; flags: THREE.Group; model: THREE.Group; heightAt: HeightAt };

function mountain(scene: THREE.Scene, park: Park): VistaSlope {
  const table = bigTableAnchor(park.aLine);
  if (!table) throw new Error('A-Line survey is missing Big Table.');
  scene.background = new THREE.Color(0xb7e1e8);
  scene.fog = new THREE.Fog(0xb7e1e8, 128, 570);
  const sun = new THREE.DirectionalLight(0xffeed3, 1.9);
  sun.position.set(-42, 67, -14);
  scene.add(new THREE.HemisphereLight(0xfffbee, 0x9dada7, 1.85), sun);
  const hill = hillside(park), { mesh, heightAt } = terrain(hill);
  scene.add(mesh);
  skyline(scene, hill);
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
  return { summit, flags, model, heightAt };
}

function mountVista<T>(
  host: HTMLElement, park: Park, initial: T, wideFov: number, narrowFov: number,
  build: (scene: THREE.Scene, camera: THREE.PerspectiveCamera, slope: VistaSlope) => (value: T, narrow: number) => void,
) {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: !coarse, powerPreference: 'low-power' });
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
      renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1 : 1.5));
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
  return mountVista(host, park, 0, 53, 72, (scene, camera, { summit, flags, model }) => {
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
      const z = RUN * (1 - smoothstep(progress, 0, 1)), y = cable(z);
      carry(z);
      // Follow beside the loading bay, then drift out above the summit ridge for a downhill reveal.
      const depart = smoothstep(progress, .10, .31), swing = smoothstep(progress, .16, .52);
      const orbit = lerp(1.86, 3.1, swing), radius = lerp(11, 22, depart) * (1 + (.67 - .45 * depart) * narrow);
      const overview = smoothstep(progress, .46, .68), crest = smoothstep(progress, .68, .88);
      const land = smoothstep(progress, .86, 1);
      const summitX = summit.position.x, summitY = summit.position.y, summitZ = summit.position.z;
      // Merge Flags sits closer to the chair than Big Table. Frame the near slope above the phone controls.
      const overlookX = lerp(lookoutX, flags.position.x, .21);
      camera.position.set(
        lerp(lerp(CHAIR_X + Math.sin(orbit) * radius, overlookX, overview), summitX - 6, land),
        lerp(lerp(y + lerp(4, 9, depart), lookoutTop + 62 - 3 * crest + 15 * narrow, overview), summitY + 8.5, land),
        lerp(lerp(z + Math.cos(orbit) * radius, lookoutZ - 67 + 7 * crest - 42 * narrow, overview), summitZ - 17 - 3 * narrow, land),
      );
      aim.set(
        lerp(lerp(CHAIR_X, overlookX, overview), .75 * summitX, land),
        lerp(lerp(y - lerp(1.35, 3.3, depart), (lookoutTop + lookoutBottom) / 2 + 5, overview), summitY + 1.1, land),
        lerp(lerp(lerp(z + 3, RUN, .42 * (1 - depart)) + 7 * swing, lookoutZ - 9, overview), summitZ + 2.3, land),
      );
      camera.lookAt(aim);
      for (const marker of pointers) {
        marker.visible = progress >= CHAIR_LOOKOUT.start && progress < CHAIR_LOOKOUT.end;
        if (marker.visible) marker.quaternion.copy(camera.quaternion);
      }
    };
  });
}

function forkTread(scene: THREE.Scene, heightAt: HeightAt) {
  const positions: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  const split = -17, start = FORK_START.z - 4;
  // Ease the branches apart from one common tread, then square them up to the signposts.
  const center = (x: number, z: number) => x * smoothstep(z, -22, FORK_GATES[0].z);
  const half = center(FORK_GATES[0].x, split);
  const fractions = [0, .14, .5, .86, 1];
  function strip(z0: number, z1: number, edges: (z: number) => [number, number], dirt: number) {
    function row(z: number) {
      const [a, b] = edges(z);
      return fractions.map(fraction => {
        const x = lerp(a, b, fraction);
        return [x, heightAt(x, z) + .055, z] as const;
      });
    }
    let upper = row(z0);
    const steps = Math.ceil((z1 - z0) * 2);
    for (let i = 1; i <= steps; i++) {
      const z = lerp(z0, z1, i / steps), lower = row(z);
      for (let j = 0; j < fractions.length - 1; j++) {
        const a = upper[j]!, b = upper[j + 1]!, c = lower[j]!, d = lower[j + 1]!;
        positions.push(...a, ...c, ...b, ...b, ...c, ...d);
        tint.setHex(j === 0 || j === 3 ? 0xae956e : dirt).multiplyScalar(1 + .04 * Math.sin(i * .9 + j));
        for (let k = 0; k < 6; k++) colors.push(tint.r, tint.g, tint.b);
      }
      upper = lower;
    }
  }
  strip(start, split, z => {
    const w = lerp(.6, half, smoothstep(z, start, FORK_START.z)) + center(FORK_GATES[0].x, z);
    return [-w, w];
  }, 0xd5b584);
  for (const gate of FORK_GATES) {
    strip(split, gate.z + 1.25, z => {
      const mid = center(gate.x, z), w = half - .5 * smoothstep(z, gate.z, gate.z + 1.25);
      return [mid - w, mid + w];
    }, gate.id === 'trailhead' ? 0xdcbc8c : 0xd7a771);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  scene.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
}

function forkSigns(scene: THREE.Scene, heightAt: HeightAt) {
  for (const { id, x, z, name, landmark, color } of FORK_GATES) {
    const gate = new THREE.Group();
    gate.name = `${name} · ${landmark}`;
    gate.position.set(x, heightAt(x, z), z);
    gate.rotation.y = Math.atan2(FORK_START.x - x, FORK_START.z - z);
    scene.add(gate);
    const frame = props();
    for (const side of [-1, 1]) {
      frame.box(point(side * 2.13, 1.86, -.15), .24, 3.82, .29, timber);
      frame.box(point(side * 2.13, .42, -.15), .29, .22, .33, orange);
    }
    frame.box(point(0, 3.53, -.15), 4.96, 2.92, .24, timber);
    frame.draw(gate);

    const panel = board(4.85, 2.78, (ctx, w, h) => {
      ctx.fillStyle = '#15363b';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, w, h * .045);
      if (id === 'trailhead') {
        for (const f of [.36, .54]) {
          ctx.fillRect(f * w, .14 * h, .028 * w, .40 * h);
          ctx.beginPath();
          ctx.moveTo((f + .028) * w, .14 * h);
          ctx.lineTo((f + .15) * w, .22 * h);
          ctx.lineTo((f + .118) * w, .25 * h);
          ctx.lineTo((f + .15) * w, .31 * h);
          ctx.lineTo((f + .028) * w, .28 * h);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(.24 * w, .51 * h);
        ctx.lineTo(.40 * w, .20 * h);
        ctx.lineTo(.60 * w, .20 * h);
        ctx.lineTo(.76 * w, .51 * h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#91aabd';
        ctx.fillRect(.40 * w, .37 * h, .20 * w, .14 * h);
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.font = `900 ${h * .25}px system-ui`;
      ctx.fillText(name.toUpperCase(), w / 2, h * .66, w * .94);
      ctx.fillStyle = '#fff3d2';
      ctx.font = `750 ${h * .18}px system-ui`;
      ctx.fillText(landmark, w / 2, h * .87, w * .94);
    });
    panel.position.set(0, 3.53, -.02);
    gate.add(panel);
  }

  const railing = props(), edge = FORK_BOUNDS.zMax + 1.2;
  const posts = [FORK_BOUNDS.xMin - .55, -9, -3, 3, 9, FORK_BOUNDS.xMax + .55];
  for (let i = 0; i < posts.length; i++) {
    const x = posts[i]!, y = heightAt(x, edge);
    railing.box(point(x, y + .48, edge), .28, 1.21, .30, timber);
    if (i === 0) continue;
    const x0 = posts[i - 1]!, y0 = heightAt(x0, edge);
    for (const h of [.41, .88]) railing.rail(point(x0, y0 + h, edge), point(x, y + h, edge), .17, timber);
  }
  const overlook = new THREE.Group();
  railing.draw(overlook);
  scene.add(overlook);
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
  return mountVista<ForkPose>(host, park, FORK_START, 55, 82, (scene, camera, { heightAt }) => {
    forkTread(scene, heightAt);
    forkSigns(scene, heightAt);
    const rider = forkRider(scene);
    lift(scene, false)(0);
    return ({ x, z, yaw, roll }) => {
      const y = heightAt(x, z), dx = Math.sin(yaw), dz = Math.cos(yaw);
      rider.position.set(x, y, z);
      rider.rotation.set(0, yaw, -roll, 'YXZ');
      camera.position.set(x - dx * 7.6, y + 5.1, z - dz * 7.6);
      camera.lookAt(x + dx * 14, y - .6, z + dz * 14);
    };
  });
}

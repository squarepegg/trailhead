/** Chase view of the steering prototype. Everything on the ground is built from world.ts, so what you see is what you hit. */
import * as THREE from 'three';
import { reducedMotion } from '../effects.ts';
import { Ink, INK, type InkGroup, type Stroke } from '../ink.ts';
import { coastRange } from '../landscape.ts';
import { KITS, RiderKit } from '../rider-kit.ts';
import { PUMP, type PathPoint, type Sim } from './sim.ts';
import {
  BERM, BOULDERS, CHECKPOINTS, GAP, GRADE, HALF, JUMP, LAST_BANK, LENGTH, LINES, ROCKS, STEP_UP,
  bankSlope, centre, curvature, height, rightEdge, stakesHeight, type Pose,
} from './world.ts';

/** Course range that gets drawn, and the spacing world.ts samples its spine at. */
const FIRST = -20, LAST = LENGTH + 40, SPINE = .5;
/** Quads across the dirt, and cross-section points including three verge points a side. */
const ACROSS = 14, COLUMNS = ACROSS + 7;
const PITCH = -Math.atan(GRADE);
const PATH_SAMPLES = 1024;
/** Planned pops are always more than 3 m apart, which bounds how many fit on the course. */
const POP_LIMIT = Math.ceil(LAST / 3) + 1;
/** Segments in a pop marker's bar and ring, and the vertex pairs they take together. */
const POP_BAR = 4, POP_RING = 16, POP_PAIRS = POP_BAR + POP_RING + 2;

const SKY = '#f3d9ae';
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (v: number) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
const noise = (x: number, y: number, z = 0) => {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return v - Math.floor(v);
};

/** Fill the cross-section at `s`: offsets right of centre and heights above the graded centreline, left to right. */
function section(s: number, ds: Float64Array, ys: Float64Array, surface: typeof height): void {
  const edge = rightEdge(s), k = curvature(s);
  // The inside verge must not reach past the bend's centre or it folds over itself.
  const far = k > 0 ? Math.min(16, .85 / k) : 16;
  const lip = surface(s, edge);
  ds[0] = -far; ys[0] = -7;
  ds[1] = -HALF - 3; ys[1] = -1.2;
  ds[2] = -HALF - .6; ys[2] = -.08;
  for (let j = 0; j <= ACROSS; j++) {
    const d = -HALF + (edge + HALF) * j / ACROSS;
    ds[3 + j] = d; ys[3 + j] = surface(s, d);
  }
  const r = ACROSS + 4;
  ds[r] = edge + .6; ys[r] = lip - .06;
  ds[r + 1] = edge + 3; ys[r + 1] = lip * .3 - 1.2;
  ds[r + 2] = edge + 14; ys[r + 2] = -7;
}

/** Height above the graded centreline anywhere across the section, verge included. */
function sectionHeight(s: number, d: number): number {
  const ds = new Float64Array(COLUMNS), ys = new Float64Array(COLUMNS);
  section(s, ds, ys, height);
  let j = 1;
  while (j < COLUMNS - 1 && ds[j]! < d) j++;
  const a = ds[j - 1]!, b = ds[j]!, t = clamp((d - a) / (b - a), 0, 1);
  return ys[j - 1]! + (ys[j]! - ys[j - 1]!) * t;
}

/** World position of a point `lift` above the graded centreline. */
function at(s: number, d: number, lift: number): THREE.Vector3 {
  const c = centre(s);
  return new THREE.Vector3(c.x + Math.cos(c.heading) * d, c.y + lift, c.z + Math.sin(c.heading) * d);
}

function groundColour(out: THREE.Color, s: number, column: number, d: number, stakes: boolean): void {
  const rock = smooth((s - ROCKS.s0 + 3) / 6) * smooth((ROCKS.s1 + 3 - s) / 6);
  const trail = column >= 3 && column < 3 + ACROSS;
  if (trail) {
    out.set(stakes ? '#d68b4e' : '#bd7f4e');
    const wall = curvature(s) * BERM.radius * clamp(d / BERM.top, 0, 1);
    out.lerp(TONE.wall, wall);
    out.lerp(TONE.rock, rock);
  } else if (column === 2 || column === 3 + ACROSS) {
    out.set('#8d6238').lerp(TONE.rockEdge, rock);
  } else {
    const near = column === 1 || column === 4 + ACROSS;
    out.set(stakes ? (near ? '#788e54' : '#315750') : (near ? '#97903f' : '#6f7236')).lerp(TONE.rockVerge, rock * .7);
  }
  out.multiplyScalar(.92 + .16 * noise(Math.floor(s), column));
}
const TONE = {
  wall: new THREE.Color('#8a4a2e'), rock: new THREE.Color('#8f8880'),
  rockEdge: new THREE.Color('#6c655f'), rockVerge: new THREE.Color('#7b755f'),
};

/** The terrain, in chunks so that off-screen and off-ray parts are skipped. UVs hold (s, d) for picking. */
function terrain(material: THREE.Material, stakes: boolean): THREE.Mesh[] {
  const surface = stakes ? stakesHeight : height;
  const chunks: THREE.Mesh[] = [], colour = new THREE.Color();
  let ds0 = new Float64Array(COLUMNS), ys0 = new Float64Array(COLUMNS);
  let ds1 = new Float64Array(COLUMNS), ys1 = new Float64Array(COLUMNS);
  const rows = 20;
  for (let from = FIRST; from < LAST; from += rows) {
    const to = Math.min(LAST, from + rows), count = (to - from) * (COLUMNS - 1) * 6;
    const position = new Float32Array(count * 3), colours = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    let n = 0;
    const vertex = (c: Pose, s: number, d: number, y: number) => {
      position[n * 3] = c.x + Math.cos(c.heading) * d;
      position[n * 3 + 1] = c.y + y;
      position[n * 3 + 2] = c.z + Math.sin(c.heading) * d;
      colour.toArray(colours, n * 3);
      uv[n * 2] = s;
      uv[n * 2 + 1] = d;
      n++;
    };
    section(from, ds0, ys0, surface);
    for (let s = from; s < to; s++) {
      section(s + 1, ds1, ys1, surface);
      const a = centre(s), b = centre(s + 1);
      for (let j = 0; j < COLUMNS - 1; j++) {
        const d = (ds0[j]! + ds0[j + 1]!) / 2;
        if (stakes && s >= GAP.from && s < GAP.to && d >= GAP.edge && j < 3 + ACROSS) colour.set('#453a39');
        else groundColour(colour, s + .5, j, d, stakes);
        vertex(a, s, ds0[j]!, ys0[j]!);
        vertex(a, s, ds0[j + 1]!, ys0[j + 1]!);
        vertex(b, s + 1, ds1[j]!, ys1[j]!);
        vertex(a, s, ds0[j + 1]!, ys0[j + 1]!);
        vertex(b, s + 1, ds1[j + 1]!, ys1[j + 1]!);
        vertex(b, s + 1, ds1[j]!, ys1[j]!);
      }
      [ds0, ds1, ys0, ys1] = [ds1, ds0, ys1, ys0];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    chunks.push(new THREE.Mesh(geometry, material));
  }
  return chunks;
}

/** Append a band lying on the surface from `s0` to `s1`. */
function band(out: number[], s0: number, s1: number, d: (s: number) => number, half: (s: number) => number, lift: number, surface = height): void {
  const steps = Math.max(1, Math.ceil((s1 - s0) / .5));
  const push = (s: number, side: number) => {
    const across = d(s) + side * half(s), p = at(s, across, surface(s, across) + lift);
    out.push(p.x, p.y, p.z);
  };
  for (let i = 0; i < steps; i++) {
    const a = s0 + (s1 - s0) * i / steps, b = s0 + (s1 - s0) * (i + 1) / steps;
    push(a, -1); push(a, 1); push(b, -1);
    push(a, 1); push(b, 1); push(b, -1);
  }
}

function paint(positions: number[], colour: string, opacity: number): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: colour, transparent: opacity < 1, opacity, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
}

function chalk(stakes: boolean): THREE.Mesh[] {
  const meshes = LINES.map(line => {
    const points = line.points, out: number[] = [];
    const d = (s: number) => {
      let i = 1;
      while (i < points.length - 1 && points[i]![0] < s) i++;
      const [sa, da] = points[i - 1]!, [sb, db] = points[i]!;
      return da + (db - da) * clamp((s - sa) / (sb - sa), 0, 1);
    };
    const end = points[points.length - 1]![0];
    for (let s = points[0]![0]; s < end; s += 1.5) band(out, s, Math.min(end, s + .85), d, () => .08, .045);
    return paint(out, line.name === 'safe' ? '#c4e4ff' : '#ff8f2a', .7);
  });
  // The middle height of the berm wall: something to aim for.
  const stripe: number[] = [];
  const aim = BERM.top * Math.SQRT1_2;
  band(stripe, BERM.s0 + 2, BERM.s1 - 2, () => aim, s => .24 * Math.min(1, (s - BERM.s0) / 8, (BERM.s1 - s) / 8), .035);
  meshes.push(paint(stripe, '#ffdf9e', .85));
  const lip: number[] = [];
  if (stakes) {
    const lane = (GAP.edge + HALF) / 2;
    const width = HALF - lane - .08;
    band(lip, JUMP.lip - .6, JUMP.lip, () => lane, () => width, .05, stakesHeight);
    const gold: number[] = [], bold: number[] = [];
    for (let s = LAST_BANK - 5; s < GAP.from; s += 1.5) {
      band(gold, s, s + .8, () => -1.1, () => .12, .05, stakesHeight);
      band(bold, s, s + .8, () => lane, () => .12, .05, stakesHeight);
    }
    band(gold, LAST_BANK - .35, LAST_BANK + .15, () => (GAP.edge - HALF) / 2, () => (HALF + GAP.edge) / 2 - .08, .05);
    meshes.push(paint(gold, '#ffd66c', .95), paint(bold, '#ff934e', .95));
  } else {
    band(lip, JUMP.lip - .5, JUMP.lip, () => 0, () => HALF - .12, .05);
  }
  meshes.push(paint(lip, '#8fe3ff', .9));
  return meshes;
}

/** Colour a solid face by face: `top` where it faces up, `side` elsewhere. */
function tint(source: THREE.BufferGeometry, top: string, side: string): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute('normal'), colours = new Float32Array(normal.count * 3);
  const up = new THREE.Color(top), flank = new THREE.Color(side), colour = new THREE.Color();
  for (let i = 0; i < normal.count; i += 3) {
    colour.copy(flank).lerp(up, smooth((normal.getY(i) - .15) / .6)).multiplyScalar(.9 + .2 * noise(i, 3));
    for (let v = i; v < i + 3; v++) colour.toArray(colours, v * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

function disc(radius: number, opacity: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.CircleGeometry(radius, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#2a150c', transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  );
}

function rocks(material: THREE.Material): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  BOULDERS.forEach((b, index) => {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const p = geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      // Hashing the vertex itself keeps faces that share it joined.
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = .88 + .2 * noise(Math.round(x * 100), Math.round(y * 100) + index, Math.round(z * 100));
      p.setXYZ(i, x * k * b.r, y * k * b.r * .85, z * k * b.r);
    }
    const rock = new THREE.Mesh(tint(geometry, '#e4ded2', '#4d4758'), material);
    const ground = height(b.s, b.d);
    rock.position.copy(at(b.s, b.d, ground + b.r * .35));
    rock.rotation.y = index * 1.7;
    const shadow = disc(b.r * 1.2, .4);
    shadow.position.copy(at(b.s, b.d, ground + .03));
    shadow.rotation.set(PITCH, -centre(b.s).heading, 0, 'YXZ');
    out.push(rock, shadow);
  });

  const blocks = 3, width = (STEP_UP.d1 - STEP_UP.d0) / blocks, tall = STEP_UP.height + .3, deep = .55;
  for (let i = 0; i < blocks; i++) {
    const d = STEP_UP.d0 + width * (i + .5), s = STEP_UP.s + deep / 2;
    const block = new THREE.Mesh(tint(new THREE.BoxGeometry(width - .04, tall, deep), '#fff0cc', '#5b4a4a'), material);
    block.position.copy(at(s, d, height(s, d) + STEP_UP.height - tall / 2 - .03 * noise(i, 9)));
    block.rotation.set(PITCH, -centre(s).heading, 0, 'YXZ');
    out.push(block);
  }
  return out;
}

function arches(material: (colour: string) => THREE.Material, stakes: boolean): THREE.Group[] {
  const box = new THREE.BoxGeometry(1, 1, 1);
  return (stakes ? [CHECKPOINTS[0], LAST_BANK, LENGTH] : CHECKPOINTS).map(s => {
    const group = new THREE.Group(), finish = s === LENGTH;
    const left = -HALF - .25, right = s === LAST_BANK ? GAP.edge : rightEdge(s) + .25, tall = 2.9;
    const add = (colour: string, x: number, y: number, w: number, h: number) => {
      const mesh = new THREE.Mesh(box, material(colour));
      mesh.position.set(x, y, 0);
      mesh.scale.set(w, h, .18);
      group.add(mesh);
    };
    add('#7a3f27', left, tall / 2 - .2, .22, tall + .4);
    add('#7a3f27', right, tall / 2 - .2, .22, tall + .4);
    if (finish) {
      const cells = 12, w = (right - left) / cells;
      for (let i = 0; i < cells; i++) {
        for (let row = 0; row < 2; row++) add((i + row) % 2 ? '#2b2024' : '#fff6e4', left + w * (i + .5), tall - row * .22, w, .22);
      }
    } else {
      add('#ffc23d', (left + right) / 2, tall - .1, right - left, .4);
    }
    const c = centre(s);
    group.position.set(c.x, c.y, c.z);
    group.rotation.y = -c.heading;
    return group;
  });
}

/** Trees and tufts beside the dirt, mostly there to make speed readable. */
function scenery(material: (colour: string) => THREE.Material, stakes: boolean): THREE.InstancedMesh[] {
  const trunkShape = new THREE.CylinderGeometry(.12, .18, 1, 5).translate(0, .5, 0);
  const crownShape = new THREE.ConeGeometry(1, 2.6, 6).translate(0, 2.1, 0);
  const tuftShape = new THREE.ConeGeometry(.16, .4, 4).translate(0, .18, 0);
  const trees = Math.ceil((LAST - FIRST) / 3.5), tufts = Math.ceil((LAST - FIRST) / 1.2);
  const trunks = new THREE.InstancedMesh(trunkShape, material('#6b4029'), trees);
  const crowns = new THREE.InstancedMesh(crownShape, material('#ffffff'), trees);
  const grass = new THREE.InstancedMesh(tuftShape, material('#b3a54a'), tufts);
  const dummy = new THREE.Object3D(), colour = new THREE.Color();
  const put = (s: number, d: number) => dummy.position.copy(at(s, d, sectionHeight(s, d) - .05));
  const greens = stakes ? ['#173e3e', '#295754', '#3c6851', '#668353'] : ['#4f6b34', '#647a35', '#8a7a2f', '#b4662c'];
  let n = 0;
  for (let i = 0; i < trees; i++) {
    const s = FIRST + i * 3.5 + noise(i, 1) * 2;
    const inside = s > BERM.s0 - 16 && s < BERM.s1;
    const side = inside || i % 2 ? 1 : -1;
    const out = 2.2 + noise(i, 2) * 5;
    put(s, side < 0 ? -HALF - out : rightEdge(s) + out);
    dummy.rotation.set(0, noise(i, 3) * 6, 0);
    dummy.scale.setScalar(.7 + noise(i, 4) * .6);
    dummy.updateMatrix();
    trunks.setMatrixAt(n, dummy.matrix);
    crowns.setMatrixAt(n, dummy.matrix);
    crowns.setColorAt(n, colour.set(greens[Math.floor(noise(i, 5) * greens.length)]!));
    n++;
  }
  for (let i = 0; i < tufts; i++) {
    const s = FIRST + i * 1.2 + noise(i, 6);
    const out = .3 + noise(i, 7) * 1.1;
    put(s, noise(i, 8) < .5 ? -HALF - out : rightEdge(s) + out);
    dummy.rotation.set(0, noise(i, 9) * 6, 0);
    dummy.scale.setScalar(.7 + noise(i, 10) * .8);
    dummy.updateMatrix();
    grass.setMatrixAt(i, dummy.matrix);
  }
  return [trunks, crowns, grass];
}

/** Bike and rider facing -z with the tyres on y = 0, plus the parts the pose moves. */
interface BikeModel { body: THREE.Group; wheels: THREE.Group[]; legs: THREE.Group; torso: THREE.Group }

function bike(material: (colour: string) => THREE.Material, stakes: boolean): BikeModel {
  const body = new THREE.Group();
  const limb = new THREE.CylinderGeometry(1, 1, 1, 5), box = new THREE.BoxGeometry(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0), along = new THREE.Vector3();
  const rod = (parent: THREE.Object3D, colour: string, r: number, a: [number, number, number], b: [number, number, number]) => {
    const mesh = new THREE.Mesh(limb, material(colour));
    along.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    mesh.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    mesh.scale.set(r, along.length(), r);
    mesh.quaternion.setFromUnitVectors(up, along.normalize());
    parent.add(mesh);
  };
  const tyre = new THREE.TorusGeometry(.33, .075, 5, 14).rotateY(Math.PI / 2);
  const wheels = [-.6, .6].map(z => {
    const wheel = new THREE.Group();
    wheel.add(new THREE.Mesh(tyre, material('#2d2328')));
    for (const turn of [0, Math.PI / 2]) {
      const spoke = new THREE.Mesh(box, material('#d8cbb8'));
      spoke.scale.set(.03, .6, .03);
      spoke.rotation.x = turn;
      wheel.add(spoke);
    }
    wheel.position.set(0, .4, z);
    body.add(wheel);
    return wheel;
  });
  const frame = stakes ? KITS.local.frame : '#e0432f';
  rod(body, frame, .05, [0, .4, .6], [0, .42, .08]);
  rod(body, frame, .06, [0, .42, .08], [0, .82, -.4]);
  rod(body, frame, .045, [0, .42, .08], [0, .78, .22]);
  rod(body, frame, .045, [0, .72, .18], [0, .84, -.4]);
  rod(body, '#d8cbb8', .045, [0, .4, -.6], [0, 1, -.42]);
  rod(body, '#2d2328', .035, [-.34, 1.02, -.42], [.34, 1.02, -.42]);
  rod(body, '#2d2328', .06, [0, .8, .14], [0, .82, .36]);

  // Legs stretch from the pedals to the hips, so squashing them lowers the hips.
  const legs = new THREE.Group();
  legs.position.y = .42;
  body.add(legs);
  for (const x of [-.15, .15]) {
    const pants = stakes ? KITS.local.pants : '#33486b';
    rod(legs, pants, .07, [x, 0, .06], [x, .34, -.08]);
    rod(legs, pants, .085, [x, .34, -.08], [x * .8, .66, .24]);
  }
  const torso = new THREE.Group();
  torso.position.set(0, 1.08, .24);
  body.add(torso);
  if (stakes) {
    const kit = new RiderKit();
    kit.wear('local');
    kit.torso.position.set(0, .27, -.18);
    kit.torso.rotation.set(-.68, Math.PI / 2, 0, 'XYZ');
    kit.torso.scale.setScalar(.8);
    kit.head.position.set(0, .62, -.44);
    kit.head.rotation.y = Math.PI / 2;
    kit.flutter(0, 0, false);
    torso.add(kit.torso, kit.head);
  } else {
    rod(torso, '#ffd34d', .17, [0, 0, 0], [0, .44, -.34]);
    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(.17, 1), material('#fff3dd'));
    head.position.set(0, .63, -.46);
    torso.add(head);
  }
  for (const x of [-.2, .2]) rod(torso, stakes ? KITS.local.jersey : '#ffd34d', .055, [x, .4, -.3], [x * 1.45, -.06, -.66]);
  return { body, wheels, legs, torso };
}

/** Short page-sized strokes rather than one line that boils in sync along the whole descent. */
function courseStrokes(): Stroke[] {
  const strokes: Stroke[] = [];
  const trace = (from: number, to: number, across: (s: number) => number, kind: Stroke['kind'], width: number) => {
    const pts: number[] = [];
    for (let s = from; s < to; s += 1) {
      const d = across(s), p = at(s, d, stakesHeight(s, d) + .045);
      pts.push(p.x, p.y, p.z);
    }
    strokes.push({ pts, kind, width, seed: strokes.length + 1 });
  };
  for (let s = FIRST; s < LAST; s += 9) {
    trace(s, s + 10, () => -HALF, 'edge', .9);
    trace(s, s + 10, rightEdge, 'edge', .9);
  }
  trace(GAP.from, GAP.to + 1, () => GAP.edge - .12, 'lip', 1.25);
  return strokes;
}

export class View {
  #canvas: HTMLCanvasElement;
  #renderer: THREE.WebGLRenderer;
  #scene = new THREE.Scene();
  #camera = new THREE.PerspectiveCamera(48, 2, .3, 220);
  #raycaster = new THREE.Raycaster();
  #ground: THREE.Mesh[];
  #valley: THREE.Mesh;

  #root = new THREE.Group();
  #lean = new THREE.Group();
  #tumble = new THREE.Group();
  #bike: BikeModel;
  #shadow = disc(.55, .35);
  #marker = new THREE.Group();

  #trail: THREE.Mesh;
  #trailPositions = new THREE.BufferAttribute(new Float32Array(PATH_SAMPLES * 6), 3);
  #trailS = new Float32Array(PATH_SAMPLES);
  #trailCount = 0;
  #trailFrom = 0;
  #path: readonly PathPoint[] | null = null;

  /** One mesh holds every planned pop's marker. */
  #popMarks: THREE.Mesh;
  #popPositions = new THREE.BufferAttribute(new Float32Array(POP_LIMIT * POP_PAIRS * 6), 3);
  #pops: readonly PathPoint[] | null = null;

  /** x, y, z, heading every SPINE metres, so frames don't allocate a pose per lookup. */
  #spine = new Float64Array((Math.ceil((LAST + 20 - FIRST) / SPINE) + 1) * 4);
  #pose: Pose = { x: 0, y: 0, z: 0, heading: 0 };
  #look = new THREE.Vector3();
  #lastS = Infinity;
  #lastD = 0;
  #slide = 0;
  #camD = 0;
  #crouch = 0;
  /** The lens for this screen, and how far a pump has stretched it (0..1). */
  #fov = 48;
  #rush = 0;
  #surface: typeof height;
  #comic?: { ink: Ink; rider: InkGroup; ridges: THREE.Mesh; res: THREE.Vector2 };

  constructor(canvas: HTMLCanvasElement, stakes = false) {
    this.#canvas = canvas;
    this.#surface = stakes ? stakesHeight : height;
    this.#renderer = new THREE.WebGLRenderer({ canvas, alpha: stakes, antialias: true, powerPreference: 'high-performance' });
    const scene = this.#scene;
    if (stakes) canvas.style.background = INK.sky;
    else scene.background = new THREE.Color(SKY);
    scene.fog = new THREE.Fog(stakes ? INK.paper : SKY, 38, 110);
    const sun = new THREE.DirectionalLight('#ffdcaa', 2);
    sun.position.set(-4, 7, 3);
    scene.add(new THREE.HemisphereLight('#fff2df', '#70503c', 1.5), sun);

    const cache = new Map<string, THREE.Material>();
    const flat = (colour: string): THREE.Material => {
      let material = cache.get(colour);
      if (!material) {
        const params = { color: colour, flatShading: true };
        material = stakes ? new THREE.MeshStandardMaterial(params) : new THREE.MeshLambertMaterial(params);
        cache.set(colour, material);
      }
      return material;
    };
    const vertexParams = { vertexColors: true, flatShading: true };
    const vertexColoured = stakes ? new THREE.MeshStandardMaterial(vertexParams) : new THREE.MeshLambertMaterial(vertexParams);

    for (let i = 0; i < this.#spine.length / 4; i++) {
      const c = centre(FIRST + i * SPINE);
      this.#spine.set([c.x, c.y, c.z, c.heading], i * 4);
    }

    this.#ground = terrain(vertexColoured, stakes);
    this.#valley = new THREE.Mesh(new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), flat(stakes ? '#527c74' : '#7d7042'));
    const landscape = new THREE.Group();
    landscape.add(...rocks(vertexColoured), ...arches(flat, stakes), ...scenery(flat, stakes));
    for (const ground of this.#ground) ground.userData.inkNoHull = true;
    landscape.add(...this.#ground);
    scene.add(this.#valley, landscape, ...chalk(stakes));

    this.#bike = bike(flat, stakes);
    this.#bike.body.position.y = -.7;
    this.#tumble.position.y = .7;
    this.#tumble.add(this.#bike.body);
    this.#lean.add(this.#tumble);
    this.#root.add(this.#lean);

    const bright = new THREE.MeshBasicMaterial({ color: '#fff06a', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(.3, .46, 18).rotateX(-Math.PI / 2), bright);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(.1, 10).rotateX(-Math.PI / 2), bright);
    this.#marker.add(ring, dot);

    const geometry = new THREE.BufferGeometry();
    this.#trailPositions.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.#trailPositions);
    const index = new Uint16Array((PATH_SAMPLES - 1) * 6);
    for (let i = 0; i < PATH_SAMPLES - 1; i++) {
      const a = i * 2;
      index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.#trail = new THREE.Mesh(geometry, bright);
    this.#trail.frustumCulled = false;
    this.#trail.visible = false;

    const popGeometry = new THREE.BufferGeometry();
    this.#popPositions.setUsage(THREE.DynamicDrawUsage);
    popGeometry.setAttribute('position', this.#popPositions);
    const popIndex = new Uint16Array(POP_LIMIT * (POP_BAR + POP_RING) * 6);
    for (let i = 0, n = 0; i < POP_LIMIT * POP_PAIRS; i++) {
      // The last pair of a bar or a ring has nothing to join on to.
      const pair = i % POP_PAIRS;
      if (pair === POP_BAR || pair === POP_PAIRS - 1) continue;
      const a = i * 2;
      popIndex.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], n);
      n += 6;
    }
    popGeometry.setIndex(new THREE.BufferAttribute(popIndex, 1));
    this.#popMarks = new THREE.Mesh(popGeometry, new THREE.MeshBasicMaterial({
      color: '#8fe3ff', polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    this.#popMarks.frustumCulled = false;
    this.#popMarks.visible = false;
    scene.add(this.#root, this.#shadow, this.#marker, this.#trail, this.#popMarks);
    if (stakes) {
      const ink = new Ink(scene), world = ink.group(.35, INK.wobble);
      const rider = ink.group(2.2, INK.riderWobble, { hero: true });
      const ridges = coastRange();
      // Keep the same Coast Range silhouette within the prototype camera's far plane.
      ridges.scale.setScalar(.17);
      scene.add(ridges);
      ink.dress(ridges, ink.group(.01, INK.wobble, { fog: false }));
      ink.dress(landscape, world);
      ink.dress(this.#root, rider);
      ink.strokes(landscape, courseStrokes(), world);
      ink.set(true);
      this.#comic = { ink, rider, ridges, res: new THREE.Vector2() };
    }
  }

  resize(width: number, height: number, dpr: number): void {
    this.#renderer.setPixelRatio(Math.min(dpr, 2));
    this.#renderer.setSize(width, height, false);
    const aspect = width / Math.max(1, height);
    this.#camera.aspect = aspect;
    // Narrower than a landscape phone: widen vertically so the sides of the trail stay in frame.
    this.#fov = aspect >= 1.9 ? 48 : Math.min(75, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(24)) * 1.9 / aspect)));
    this.#camera.fov = this.#fov;
    this.#camera.updateProjectionMatrix();
  }

  pick(clientX: number, clientY: number): PathPoint | null {
    const box = this.#canvas.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const ndc = new THREE.Vector2((clientX - box.left) / box.width * 2 - 1, 1 - (clientY - box.top) / box.height * 2);
    this.#raycaster.setFromCamera(ndc, this.#camera);
    const uv = this.#raycaster.intersectObjects(this.#ground, false)[0]?.uv;
    if (!uv) return null;
    const s = uv.x, d = uv.y, edge = rightEdge(s);
    // A finger is blunt: just off the dirt still means the edge of it.
    if (d < -HALF - .4 || d > edge + .4) return null;
    return { s, d: clamp(d, -HALF, edge) };
  }

  /** Centreline pose at `s`, written into the shared scratch. */
  #centre(s: number): Pose {
    const spine = this.#spine, u = clamp((s - FIRST) / SPINE, 0, spine.length / 4 - 1.001);
    const i = Math.floor(u), t = u - i, a = i * 4, b = a + 4, out = this.#pose;
    out.x = spine[a]! + (spine[b]! - spine[a]!) * t;
    out.y = spine[a + 1]! + (spine[b + 1]! - spine[a + 1]!) * t;
    out.z = spine[a + 2]! + (spine[b + 2]! - spine[a + 2]!) * t;
    out.heading = spine[a + 3]! + (spine[b + 3]! - spine[a + 3]!) * t;
    return out;
  }

  #put(target: THREE.Vector3, s: number, d: number, lift: number): Pose {
    const c = this.#centre(s);
    target.set(c.x + Math.cos(c.heading) * d, c.y + lift, c.z + Math.sin(c.heading) * d);
    return c;
  }

  #sample(s: number, d: number): void {
    if (this.#trailCount === PATH_SAMPLES) return;
    const i = this.#trailCount++, c = this.#centre(s), p = this.#trailPositions.array;
    this.#trailS[i] = s;
    for (let side = 0; side < 2; side++) {
      const across = d + (side ? .13 : -.13), v = (i * 2 + side) * 3;
      p[v] = c.x + Math.cos(c.heading) * across;
      p[v + 1] = c.y + this.#surface(s, across) + .07;
      p[v + 2] = c.z + Math.sin(c.heading) * across;
    }
  }

  /** Rebuild the drawn line when the sim swaps it, and eat it up as the bike rides over. */
  #drawn(sim: Sim): void {
    const path = sim.path;
    if (path !== this.#path) {
      this.#path = path;
      this.#trailCount = this.#trailFrom = 0;
      for (let i = 0; i < path.length; i++) {
        const b = path[i]!, a = path[i - 1];
        if (a) {
          // Subdivide so long segments hug the wall instead of cutting through it.
          const steps = Math.ceil((b.s - a.s) / .5);
          for (let k = 1; k < steps; k++) this.#sample(a.s + (b.s - a.s) * k / steps, a.d + (b.d - a.d) * k / steps);
        }
        this.#sample(b.s, b.d);
      }
      this.#trailPositions.needsUpdate = true;
    }
    while (this.#trailFrom < this.#trailCount && this.#trailS[this.#trailFrom]! < sim.s) this.#trailFrom++;
    const segments = this.#trailCount - 1 - this.#trailFrom;
    this.#trail.visible = sim.mode === 'draw' && segments > 0;
    if (this.#trail.visible) this.#trail.geometry.setDrawRange(this.#trailFrom * 6, segments * 6);
  }

  #popVertex(vertex: number, s: number, d: number): void {
    const c = this.#centre(s), p = this.#popPositions.array, v = vertex * 3;
    p[v] = c.x + Math.cos(c.heading) * d;
    p[v + 1] = c.y + this.#surface(s, d) + .09;
    p[v + 2] = c.z + Math.sin(c.heading) * d;
  }

  /** Rebuild the planned-pop markers when the sim swaps the list: a bar across the trail through a small ring. */
  #planned(sim: Sim): void {
    const pops = sim.pops;
    if (pops !== this.#pops) {
      this.#pops = pops;
      let n = 0;
      for (let i = 0; i < pops.length; i++) {
        const { s, d } = pops[i]!;
        for (let k = 0; k <= POP_BAR; k++) {
          const across = d + 1.2 * (k / POP_BAR - .5);
          this.#popVertex(n++, s + .11, across);
          this.#popVertex(n++, s - .11, across);
        }
        for (let k = 0; k <= POP_RING; k++) {
          const turn = k / POP_RING * Math.PI * 2, along = Math.cos(turn), across = Math.sin(turn);
          this.#popVertex(n++, s + along * .46, d + across * .46);
          this.#popVertex(n++, s + along * .32, d + across * .32);
        }
      }
      this.#popPositions.needsUpdate = true;
      this.#popMarks.geometry.setDrawRange(0, pops.length * (POP_BAR + POP_RING) * 6);
    }
    this.#popMarks.visible = sim.mode === 'draw' && pops.length > 0;
  }

  render(sim: Sim, dt: number): void {
    const { s, d } = sim, down = sim.down > 0;
    // A restart or a respawn moves the rider backwards: cut, don't glide.
    if (s < this.#lastS - 1) {
      this.#camD = d * .7;
      this.#lastD = d;
      this.#slide = this.#crouch = 0;
      this.#path = this.#pops = null;
    }
    this.#lastS = s;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    if (dt > 0) this.#slide += ((down ? 0 : (d - this.#lastD) / dt) - this.#slide) * ease(12);
    this.#lastD = d;
    this.#camD += (d * .7 - this.#camD) * ease(5);
    this.#crouch += ((sim.loading && !down ? 1 : 0) - this.#crouch) * ease(16);

    const surface = this.#surface(s, d), slope = bankSlope(s, d), k = curvature(s);
    const c = this.#put(this.#root.position, s, d, (sim.air > 0 ? height(s, d) : surface) + sim.air);
    const yaw = -c.heading - clamp(Math.atan2(this.#slide, Math.max(3, sim.v)), -.45, .45);
    this.#root.rotation.set(PITCH + sim.air * .25, yaw, 0, 'YXZ');
    // Positive z rolls left: with the wall and into the left-hander, against a move to the right.
    this.#lean.rotation.z = down ? 0 : Math.atan(slope) * .75 + Math.atan(sim.v * sim.v * k / 9.81) * .25 - clamp(this.#slide * .12, -.5, .5);

    if (down) {
      const t = Math.max(0, 1.1 - sim.down);
      this.#tumble.rotation.set(-t * 8, 0, t * 3.5);
      this.#tumble.position.y = .7 + Math.abs(Math.sin(t * 6)) * Math.max(0, 1 - t) * .9;
    } else {
      const pose = sim.trickPose;
      const whip = sim.trick === 'whip-left' ? -pose : sim.trick === 'whip-right' ? pose : 0;
      this.#tumble.rotation.set(0, whip * .95, sim.trick === 'tabletop' ? pose * 1.15 : whip * .25);
      this.#tumble.position.y = .7;
    }
    const { wheels, legs, torso } = this.#bike, crouch = this.#crouch;
    if (!down && !sim.finished) for (const wheel of wheels) wheel.rotation.x -= sim.v * dt / .4;
    legs.scale.y = 1 - .34 * crouch;
    torso.position.y = 1.08 - .24 * crouch;
    torso.rotation.x = -.45 * crouch;

    this.#put(this.#shadow.position, s, d, surface + .035);
    this.#shadow.rotation.set(PITCH, -this.#pose.heading, Math.atan(slope), 'YXZ');

    this.#marker.visible = sim.mode === 'place' && !down && !sim.finished;
    if (this.#marker.visible) {
      const ahead = s + 4.5, across = clamp(sim.target, -HALF, rightEdge(ahead));
      const m = this.#put(this.#marker.position, ahead, across, height(ahead, across) + .08);
      this.#marker.rotation.set(PITCH, -m.heading, Math.atan(bankSlope(ahead, across)), 'YXZ');
    }
    this.#drawn(sim);
    this.#planned(sim);

    const camera = this.#camera, back = s - 6, ahead = s + 8, aim = this.#camD * .6;
    this.#put(camera.position, back, this.#camD, Math.max(0, this.#surface(back, this.#camD)) + 4.4 + sim.air * .3);
    this.#put(this.#look, ahead, aim, Math.max(0, this.#surface(ahead, aim)) * .6 + .2);
    camera.lookAt(this.#look);
    // A pump widens the lens, so the extra speed can be seen and not only read.
    this.#rush += (Math.min(1, sim.boost / PUMP) - this.#rush) * ease(8);
    const fov = this.#fov + 12 * this.#rush;
    if (Math.abs(camera.fov - fov) > .05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    this.#valley.position.set(this.#look.x, this.#look.y - 15, this.#look.z);
    if (this.#comic) {
      const { ink, rider, ridges, res } = this.#comic;
      ridges.position.copy(camera.position);
      rider.u.uInkAnchor.value.copy(this.#root.position);
      rider.u.uInkWobble.value = INK.riderWobble + INK.riderWobblePerSpeed * sim.v;
      this.#renderer.getDrawingBufferSize(res);
      ink.update(reducedMotion() ? 0 : dt, sim.v, res, this.#renderer.getPixelRatio());
    }
    this.#renderer.render(this.#scene, camera);
  }
}

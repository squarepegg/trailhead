import * as THREE from 'three';
import { riders } from './rivals.ts';
import { gradeAt, signText, type Course } from './course.ts';
import { FEEL } from './feel.ts';
import { focusY } from './camera.ts';
import { groundStrokes, Ink, INK, type InkGroup } from './ink.ts';
import type { Pose } from './plan.ts';
import { LABEL, ratingMark, type View } from './render.ts';
import type { TrickId } from './tricks.ts';

/**
 * The 2.5D view. The sim is still the side profile: this file only reads a `Run` and a `Course` and draws them in 3D along the
 * route the course's `Plan` gives, with a follow camera. It never feeds anything back into the sim, so the 2D and 3D views play
 * identically. Metres throughout; the rider's frame is x forward, y up, z right.
 */
export const R3 = {
  /** Half-width of the ridden trail (m) and the wall step beside it, so a gap reads as a slot. */
  trailHalf: 2.4,
  wall: 0.2,
  /** Cross-section sample offsets (m, right of travel is +). Dense across the trail, wide enough to fill the screen. */
  columns: [-90, -45, -24, -12, -6, -2.6, -2.4, -0.8, 0.8, 2.4, 2.6, 6, 12, 24, 45, 90],
  /** Fall slope of the mountain along world +X (rise over run): the side terrain tilts with the heading so switchbacks sit on a hillside. */
  fall: 0.08,
  /** Small crown so a neighbouring leg of the route is not buried under this one's bank. */
  crown: 0.025,
  /** Banking in a turn: height gained on the outer side (per metre out, up to 5 m) and the turn rate (rad/m) that gives all of it. */
  bank: 0.3,
  bankTurn: 0.03,
  /** Chase camera: metres behind, to the right of, and above the rider (so travel reads left to right, as in 2D); how far ahead it looks. */
  camBack: 7,
  camSide: 11,
  camUp: 5,
  /** The camera stays at least this far above the terrain beside the route. */
  camClear: 1.8,
  headingRate: 2.5,
  fov: 52,
  fovPerSpeed: 0.5,
  fovMax: 12,
  /** Shake in the 2D view is pixels; this turns it into metres. */
  shakeScale: 0.004,
} as const;

const rand = (n: number): number => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

const V = (x: number, y: number, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const tmp = V(0, 0, 0);
const srgb = (h: number, s: number, l: number): THREE.Color => new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace);

/** Orient a unit cylinder (radius 1, height 1, along y) so it runs from a to b with radius r. */
function bone(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  tmp.subVectors(b, a);
  const len = Math.max(1e-4, tmp.length());
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, tmp.multiplyScalar(1 / len));
  m.scale.set(r, len, r);
}

/** Middle joint of a two-bone limb from `root` to `target`, bent toward `pole`. */
function ik2(root: THREE.Vector3, target: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3): THREE.Vector3 {
  const dir = target.clone().sub(root);
  const d = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, dir.length()));
  dir.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const side = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  return root.clone().addScaledVector(dir, a).addScaledVector(side, h);
}

const lerp3 = (a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 => a.clone().lerp(b, t);

interface BikeLook {
  frame: string;
  jersey: string;
  pants: string;
  helmet: string;
  /** Translucent ghost (a rival). */
  ghost: boolean;
}

interface BikePose {
  ext: number;
  spin: number;
  pose: { id: TrickId; p: number } | null;
  crashed: boolean;
  squash: number;
}

const BB = V(0, -0.12);
const WHEEL_X = 0.55;
const SEAT = V(-0.05, 0.1);
const HEAD_TUBE = V(0.45, 0.1);
const BARS = V(0.42, 0.3);

const CYL = new THREE.CylinderGeometry(1, 1, 1, 8);
const SPHERE = new THREE.SphereGeometry(1, 12, 8);
const TYRE = new THREE.TorusGeometry(0.31, 0.045, 8, 24);
const SPOKE = new THREE.BoxGeometry(0.62, 0.02, 0.02);
const BAR = new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6).rotateX(Math.PI / 2);
const SADDLE = new THREE.BoxGeometry(0.26, 0.05, 0.12);

/** Bike and rider from primitives. `root` is placed at the chassis centre; the squash and trick poses are applied by `update`. */
class BikeModel {
  readonly root = new THREE.Group();
  readonly #body = new THREE.Group();
  readonly #frame = new THREE.Group();
  readonly #bars = new THREE.Group();
  readonly #wheels = [new THREE.Group(), new THREE.Group()] as const;
  readonly #frameBones: { m: THREE.Mesh; a: () => THREE.Vector3; b: () => THREE.Vector3; r: number }[] = [];
  readonly #limbs: THREE.Mesh[] = [];
  readonly #torso: THREE.Mesh;
  readonly #head: THREE.Mesh;
  readonly #helmet: THREE.Mesh;
  readonly #frameMat: THREE.MeshStandardMaterial;
  readonly #frameColor: THREE.Color;
  #wy = -0.35;

  constructor(look: BikeLook) {
    const mat = (color: string): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.7, flatShading: true, transparent: look.ghost, opacity: look.ghost ? 0.5 : 1 });
    this.#frameMat = mat(look.frame);
    this.#frameColor = this.#frameMat.color.clone();
    const jersey = mat(look.jersey);
    const pants = mat(look.pants);
    const skin = mat('#d9a679');
    const helmet = mat(look.helmet);
    const tyre = mat('#161616');
    const part = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = !look.ghost;
      parent.add(mesh);
      return mesh;
    };
    this.root.add(this.#body);
    this.#body.add(this.#frame);
    this.#frame.position.copy(BB);
    // Frame tubes: points are relative to the bottom bracket because the group sits there (it is what whips and rolls).
    const local = (v: THREE.Vector3): THREE.Vector3 => v.clone().sub(BB);
    const wheelPoint = (sign: number): THREE.Vector3 => local(V(sign * WHEEL_X, this.#wy));
    const tubes: [() => THREE.Vector3, () => THREE.Vector3, number][] = [
      [() => wheelPoint(-1), () => local(SEAT), 0.025],
      [() => wheelPoint(-1), () => local(BB), 0.025],
      [() => local(SEAT), () => local(BB), 0.03],
      [() => local(SEAT), () => local(HEAD_TUBE), 0.03],
      [() => local(BB), () => local(HEAD_TUBE), 0.035],
      [() => local(HEAD_TUBE), () => wheelPoint(1), 0.03],
      [() => local(HEAD_TUBE), () => local(BARS), 0.025],
    ];
    for (const [a, b, r] of tubes) this.#frameBones.push({ m: part(CYL, this.#frameMat, this.#frame), a, b, r });
    part(SADDLE, mat('#222'), this.#frame).position.copy(local(SEAT)).add(V(-0.02, 0.05));
    this.#frame.add(this.#bars);
    this.#bars.position.copy(local(BARS));
    part(BAR, this.#frameMat, this.#bars);
    for (const w of this.#wheels) {
      this.#frame.add(w);
      part(TYRE, tyre, w);
      for (const rot of [0, Math.PI / 2]) {
        const s = part(SPOKE, this.#frameMat, w);
        s.rotation.z = rot;
      }
    }
    // Rider.
    this.#torso = part(CYL, jersey, this.#body);
    this.#head = part(SPHERE, skin, this.#body);
    this.#head.scale.setScalar(0.17);
    this.#helmet = part(SPHERE, helmet, this.#body);
    this.#helmet.scale.set(0.2, 0.17, 0.2);
    for (let i = 0; i < 8; i++) this.#limbs.push(part(CYL, i < 4 ? pants : jersey, this.#body));
    this.update({ ext: 0, spin: 0, pose: null, crashed: false, squash: 0 });
  }

  /** Lay the bike and rider out for this frame. */
  update(s: BikePose): void {
    const id = s.pose?.id;
    const p = s.pose?.p ?? 0;
    this.#wy = -(0.35 + s.ext);
    this.#body.scale.set(1 + 0.5 * s.squash, 1 - s.squash, 1);
    this.#body.position.y = -0.7 * s.squash;
    this.#frame.rotation.set(id === 'table' ? -1.2 * p : 0, id === 'whip' ? Math.sin(Math.PI * p) : 0, 0);
    this.#bars.rotation.y = id === 'barspin' ? 4 * Math.PI * p : 0;
    this.#frameMat.color.set(s.crashed ? '#cc3333' : this.#frameColor);
    const local = (v: THREE.Vector3): THREE.Vector3 => v.clone().sub(BB);
    this.#wheels.forEach((w, i) => {
      w.position.copy(local(V((i ? 1 : -1) * WHEEL_X, this.#wy)));
      w.rotation.z = -s.spin;
    });
    for (const f of this.#frameBones) bone(f.m, f.a(), f.b(), f.r);

    // A point on the frame, in body coordinates (so feet and hands follow a whip or tabletop).
    const onFrame = (v: THREE.Vector3): THREE.Vector3 => v.clone().sub(BB).applyEuler(this.#frame.rotation).add(BB);
    const sup = id === 'superman' ? p : 0;
    const lift = id === 'table' ? 0.25 * p : 0;
    const hip = lerp3(V(-0.25, 0.3 + lift), V(-0.85, 0.34), sup);
    const shoulder = lerp3(V(0.1, 0.82 + lift), V(-0.15, 0.42), sup);
    const head = shoulder.clone().add(lerp3(V(0.1, 0.2), V(0.18, 0.1), sup));
    bone(this.#torso, hip, shoulder, 0.1);
    this.#head.position.copy(head);
    this.#helmet.position.copy(head).add(V(-0.02, 0.05));
    const out = Math.sin(Math.PI * p);
    for (const side of [-1, 1] as const) {
      const pedal = onFrame(V(side * 0.08, BB.y - side * 0.03, side * 0.17));
      let foot = lerp3(pedal, V(-1.55, 0.32, side * 0.12), sup);
      if (id === 'kick' && side === 1) foot = lerp3(foot, onFrame(V(0.35, 0.4, -0.5)), out);
      const hipSide = hip.clone().add(V(0, 0, side * 0.1));
      const knee = ik2(hipSide, foot, 0.43, 0.43, V(1, 0.15, side * 0.4));
      const i = side === -1 ? 0 : 1;
      bone(this.#limbs[i]!, hipSide, knee, 0.075);
      bone(this.#limbs[i + 2]!, knee, foot, 0.06);
      const shoulderSide = shoulder.clone().add(V(0, 0, side * 0.17));
      const grip = onFrame(BARS.clone().add(V(0, 0, side * 0.32)));
      const hand = id === 'hands' ? lerp3(grip, shoulder.clone().add(V(0.05, 0.55, side * 0.5)), p) : grip;
      const elbow = ik2(shoulderSide, hand, 0.3, 0.3, V(0, -0.4, side));
      bone(this.#limbs[4 + i]!, shoulderSide, elbow, 0.055);
      bone(this.#limbs[6 + i]!, elbow, hand, 0.045);
    }
  }
}

/** A canvas-textured sign: a flat label that always faces where the rider comes from. */
function textPlane(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  draw(c.getContext('2d')!, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, fog: false }));
  m.castShadow = true;
  return m;
}

const FEATURE_COLOR: Partial<Record<string, string>> = { logs: '#4a321c', whoops: '#a98a5c', berm: '#c9a77a', kicker: '#a98a5c', gap: '#a98a5c', double: '#a98a5c', table: '#b8925f', steep: '#8b6a45', bridge: '#b98b52', stepup: '#b8925f', stepdown: '#a98a5c', manual: '#c9a77a' };

export interface Label {
  text: string;
  hue: number;
  x: number;
  y: number;
}

/**
 * Camera roll (rad, for `rotateZ` after `lookAt`) that shows the run's `grade` at (1 + tilt) times its true angle between two route
 * points a and b (b downhill of a, same height: the grade is applied here). A chase camera above and behind shows a gentle descent as
 * level or even climbing, because the far trail rises toward the horizon; this makes up for it. Null when the route runs into the
 * screen there and has no angle to read.
 */
export function rollFor(cam: THREE.PerspectiveCamera, a: THREE.Vector3, b: THREE.Vector3, grade: number, tilt = FEEL.tilt): number | null {
  const half = a.distanceTo(b) / 2;
  cam.updateMatrixWorld();
  const pa = a.clone().setY(a.y + half * grade).project(cam);
  const pb = b.clone().setY(b.y - half * grade).project(cam);
  const dx = (pb.x - pa.x) * cam.aspect;
  const dy = pb.y - pa.y;
  if (Math.hypot(dx, dy) < 0.02) return null;
  // Positive is downhill to the right: the route travels left to right on screen.
  const shown = Math.atan2(-dy, Math.abs(dx));
  const want = (1 + tilt) * Math.atan(Math.max(0, grade));
  return Math.max(-0.6, Math.min(0.6, want - shown));
}

/**
 * The two points `rollFor` reads, 3 m either side of `x` along the route, on the trail line under the bike.
 * Anchored on the ground, not the rider, so the roll keeps reading the trail's grade while the bike is in the air.
 */
export function rollAnchors(plan: { at(x: number): Pick<Pose, 'x' | 'z'> }, ground: { line(x: number): number }, x: number): [THREE.Vector3, THREE.Vector3] {
  const y = ground.line(x);
  const p0 = plan.at(x - 3);
  const p1 = plan.at(x + 3);
  return [V(p0.x, y, p0.z), V(p1.x, y, p1.z)];
}

/** The 3D world of one course plus the follow camera. Call `load` for a course, then `render` every frame. */
export class Scene3D {
  readonly canvas: HTMLCanvasElement;
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene = new THREE.Scene();
  readonly #camera = new THREE.PerspectiveCamera(R3.fov, 1, 0.3, 1500);
  readonly #sun = new THREE.DirectionalLight(0xfff0d6, 2.4);
  readonly #ridges: THREE.Mesh[] = [];
  readonly #bike = new BikeModel({ frame: '#23272e', jersey: '#d23b3b', pants: '#2a2e36', helmet: '#f2f2f2', ghost: false });
  #ghosts: BikeModel[] = [];
  #world: THREE.Group | null = null;
  #ground: Group3D | null = null;
  #dust: THREE.InstancedMesh | null = null;
  #course: Course | null = null;
  #run: View['run'] | null = null;
  #w = 0;
  #h = 0;
  #ch = 0;
  #cy = 0;
  #ly = 0;
  /** Camera roll about its view axis (rad), eased: see `FEEL.tilt`. */
  #roll = 0;
  /** Set on a new run: the first frame takes the roll at once instead of easing from the last run's. */
  #snapRoll = true;
  #lean = 0;
  #time = 0;
  /** Chase offsets in metres, `?cam=back,side,up` overrides them. */
  readonly #rig = (() => {
    // A missing or empty part keeps its default (`Number('')` is 0, which would put the camera on the rider).
    const [back, side, up] = (new URLSearchParams(location.search).get('cam') ?? '').split(',').map((p) => (p.trim() === '' ? NaN : Number(p)));
    const pick = (x: number | undefined, dflt: number): number => (x === undefined || Number.isNaN(x) ? dflt : x);
    return { back: pick(back, R3.camBack), side: pick(side, R3.camSide), up: pick(up, R3.camUp) };
  })();
  labels: Label[] = [];
  /** The ink look (see `ink.ts`): made on first use, so the plain view pays nothing for it. */
  #ink: Ink | null = null;
  #inkWorld: InkGroup | null = null;
  #inkRidges: InkGroup | null = null;
  /** Ink groups that move with a bike: their wobble is anchored to it. */
  readonly #inkBikes = new Map<THREE.Object3D, InkGroup>();
  readonly #plainSky: string;
  readonly #res = new THREE.Vector2();

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', zIndex: '0', width: '100vw', height: '100vh', background: 'linear-gradient(#5f98c9 0%, #a9cbe0 38%, #dbe6ea 62%)' });
    parent.prepend(this.canvas);
    this.#plainSky = this.canvas.style.background;
    this.#renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.#renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.#renderer.setClearColor(0x000000, 0);
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.#scene.fog = new THREE.Fog(0xdbe6ea, 70, 360);
    this.#scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6b5a45, 1.15));
    this.#sun.castShadow = true;
    this.#sun.shadow.mapSize.set(2048, 2048);
    const sc = this.#sun.shadow.camera;
    Object.assign(sc, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 });
    this.#sun.shadow.bias = -0.0004;
    this.#sun.shadow.normalBias = 0.06;
    this.#scene.add(this.#sun, this.#sun.target, this.#bike.root);
    const ridgeMat = new THREE.MeshBasicMaterial({ color: '#9db4c4', fog: false });
    for (let i = 0; i < 20; i++) {
      const h = 260 + rand(i) * 220;
      const m = new THREE.Mesh(new THREE.ConeGeometry(180 + rand(i + 40) * 160, h, 6), ridgeMat);
      m.userData.h = h;
      m.userData.a = (i / 20) * Math.PI * 2;
      this.#ridges.push(m);
      this.#scene.add(m);
    }
  }

  /** The scene, for headless checks. */
  get scene(): THREE.Scene {
    return this.#scene;
  }

  /** The camera, for headless checks. */
  get camera(): THREE.PerspectiveCamera {
    return this.#camera;
  }

  get course(): Course | null {
    return this.#course;
  }

  /** True while the ink look is on. */
  get ink(): boolean {
    return this.#ink?.on ?? false;
  }

  /** Switch between the plain look and ink (hand drawn, redrawn a few times a second). */
  setInk(on: boolean): void {
    if (on && !this.#ink) {
      this.#ink = new Ink(this.#scene);
      this.#inkWorld = this.#ink.group(0.35, INK.wobble);
      this.#inkRidges = this.#ink.group(0.01, INK.wobble, { fog: false });
    }
    if (!this.#ink) return;
    this.#ink.set(on);
    this.#dressInk();
    this.canvas.style.background = on ? INK.sky : this.#plainSky;
    (this.#scene.fog as THREE.Fog).color.set(on ? INK.paper : 0xdbe6ea);
  }

  /** Ink everything that is not inked yet: after `setInk(true)`, and after `load` builds a new world while ink is on. */
  #dressInk(): void {
    const ink = this.#ink;
    if (!ink?.on) return;
    const bike = (root: THREE.Object3D, alpha: number): void => {
      let g = this.#inkBikes.get(root);
      if (!g) this.#inkBikes.set(root, (g = ink.group(2.2, INK.riderWobble, { alpha })));
      ink.dress(root, g);
    };
    bike(this.#bike.root, 1);
    for (const gh of this.#ghosts) bike(gh.root, 0.5);
    for (const [root] of this.#inkBikes) if (!root.parent) this.#inkBikes.delete(root);
    for (const r of this.#ridges) ink.dress(r, this.#inkRidges!);
    if (this.#dust) ink.dress(this.#dust, this.#inkWorld!);
    if (this.#world && this.#ground && !this.#world.userData.inkDressed) {
      ink.dress(this.#world, this.#inkWorld!);
      const ground = this.#ground;
      ink.strokes(this.#world, groundStrokes(this.#course!, (x, d) => ground.at(x, d), R3.trailHalf), this.#inkWorld!);
    }
  }

  /** Take a rival's bike out of the scene and free what it owns on the GPU: its materials and its ink group (shared geometry stays). */
  #retire(gm: BikeModel): void {
    this.#scene.remove(gm.root);
    gm.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mat of [m.material, m.userData.plain, m.userData.inked].flat() as (THREE.Material | undefined)[]) mat?.dispose();
    });
    const g = this.#inkBikes.get(gm.root);
    if (g) {
      this.#ink?.release(g);
      this.#inkBikes.delete(gm.root);
    }
  }

  /** Build the world for a course (and drop the previous one). */
  load(course: Course): void {
    if (this.#world) {
      this.#scene.remove(this.#world);
      this.#world.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) {
          (mat as THREE.MeshBasicMaterial).map?.dispose();
          mat.dispose();
        }
      });
    }
    for (const gh of this.#ghosts) this.#retire(gh);
    this.#course = course;
    this.#ground = new Group3D(course);
    this.#world = this.#ground.group;
    this.#scene.add(this.#world);
    this.#ghosts = riders(course).map((v) => {
      const gm = new BikeModel({ frame: `hsl(${v.hue} 55% 30%)`, jersey: `hsl(${v.hue} 60% 45%)`, pants: '#2a2e36', helmet: `hsl(${v.hue} 40% 80%)`, ghost: true });
      this.#scene.add(gm.root);
      return gm;
    });
    if (this.#dust) {
      this.#scene.remove(this.#dust);
      this.#dust.geometry.dispose();
      (this.#dust.material as THREE.Material).dispose();
      this.#dust.dispose();
    }
    this.#dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, fog: false }), 300);
    this.#dust.frustumCulled = false;
    this.#dust.count = 0;
    this.#scene.add(this.#dust);
    this.#run = null;
    this.#dressInk();
  }

  /** Put the world pose of profile distance x (and height y) on an object. */
  #place(o: THREE.Object3D, pose: Pose, y: number, pitch: number, roll = 0): void {
    o.position.set(pose.x, y, pose.z);
    o.rotation.order = 'YZX';
    o.rotation.set(roll, -pose.h, pitch);
  }

  render(v: View): void {
    const course = this.#course;
    if (!course) return;
    const dt = Math.min(0.1, Math.max(0, v.time - this.#time));
    this.#time = v.time;
    if (v.W !== this.#w || v.H !== this.#h) {
      this.#w = v.W;
      this.#h = v.H;
      this.#renderer.setSize(v.W, v.H, false);
      this.#camera.aspect = v.W / v.H;
    }
    const run = v.run;
    const b = run.bike;
    const g = course.ground;
    const plan = course.plan;
    const here = plan.at(b.x);
    if (this.#run !== run) {
      this.#run = run;
      this.#ch = here.h;
      this.#cy = Math.max(b.y, g.line(b.x));
      this.#ly = g.line(b.x + 8) + 1;
      this.#lean = 0;
      this.#roll = 0;
      this.#snapRoll = true;
    }

    // Lean into the turn the way a rider would: the angle where gravity and the turn's acceleration balance.
    const lean = b.grounded ? Math.atan((b.speed * b.speed * plan.turn(b.x)) / b.tuning.gravity) * 0.8 : 0;
    this.#lean += (lean - this.#lean) * Math.min(1, dt * 6);
    this.#place(this.#bike.root, here, b.y, b.angle, this.#lean);
    this.#bike.update({ ext: b.ext, spin: b.spinRear, pose: b.jumpTricks.pose, crashed: b.crashed, squash: v.fx.squash });

    run.rivals.forEach((r, i) => {
      const gm = this.#ghosts[i]!;
      const rb = r.run.bike;
      this.#place(gm.root, plan.at(rb.x), rb.y, rb.angle, 0);
      gm.update({ ext: rb.ext, spin: rb.spinRear, pose: rb.jumpTricks.pose, crashed: rb.crashed, squash: 0 });
    });

    // Camera: behind and to the left, looking down the route; the heading is smoothed so a corner swings the view.
    this.#ch += (plan.at(b.x + 4).h - this.#ch) * Math.min(1, dt * R3.headingRate);
    this.#cy += (focusY(b, g.line(b.x), FEEL) - this.#cy) * Math.min(1, dt * FEEL.followY);
    const f = V(Math.cos(this.#ch), 0, Math.sin(this.#ch));
    const right = V(-Math.sin(this.#ch), 0, Math.cos(this.#ch));
    const lead = plan.at(b.x + Math.min(9, Math.max(2, b.speed * 0.3)));
    const cam = this.#camera;
    cam.position.set(here.x, this.#cy + this.#rig.up, here.z).addScaledVector(f, -this.#rig.back).addScaledVector(right, this.#rig.side);
    // Never sit inside a bank: stay clear above the terrain where the camera is.
    const bank = Math.max(...[-this.#rig.back, 0].flatMap((dx) => [-3, 0, 3].map((dd) => this.#ground!.heightAt(b.x + dx, this.#rig.side + dd))));
    cam.position.y = Math.max(cam.position.y, bank + R3.camClear);
    cam.position.x += v.shakeX * R3.shakeScale;
    cam.position.y += v.shakeY * R3.shakeScale;
    // Look at the trail ahead, not level: a steep face tilts the view down, so the drop reads.
    this.#ly += (g.line(b.x + 8) + 1 - this.#ly) * Math.min(1, dt * 3);
    cam.lookAt(lead.x, 0.5 * (this.#cy + 0.9) + 0.5 * this.#ly, lead.z);
    cam.fov = R3.fov + Math.min(R3.fovMax, b.speed * R3.fovPerSpeed);
    cam.updateProjectionMatrix();
    // Roll so the run's grade reads (see `rollFor`).
    const [a0, a1] = rollAnchors(plan, g, b.x);
    const target = rollFor(cam, a0, a1, gradeAt(run.course, b.x));
    if (target !== null) {
      this.#roll += (target - this.#roll) * (this.#snapRoll ? 1 : Math.min(1, dt * FEEL.tiltRate));
      this.#snapRoll = false;
    }
    cam.rotateZ(this.#roll);

    this.#sun.position.set(here.x - 28, b.y + 55, here.z + 18);
    this.#sun.target.position.set(here.x, b.y, here.z);
    for (const r of this.#ridges) {
      const a = r.userData.a as number;
      r.position.set(cam.position.x + Math.cos(a) * 1000, cam.position.y - 140 + (r.userData.h as number) / 2, cam.position.z + Math.sin(a) * 1000);
    }
    this.#particles(v);
    if (this.#ink?.on) {
      for (const [root, g] of this.#inkBikes) {
        g.u.uInkAnchor.value.copy(root.position);
        if (root === this.#bike.root) g.u.uInkWobble.value = INK.riderWobble + INK.riderWobblePerSpeed * b.speed;
      }
      this.#renderer.getDrawingBufferSize(this.#res);
      this.#ink.update(dt, b.speed, this.#res, this.#renderer.getPixelRatio());
    }
    this.#renderer.render(this.#scene, cam);

    // Names above rivals, drawn by the 2D overlay.
    this.labels = [];
    for (const r of run.rivals) {
      const p = plan.at(r.x);
      const s = V(p.x, r.run.bike.y + 1.5, p.z).project(cam);
      if (s.z < 1) this.labels.push({ text: r.name, hue: r.hue, x: (s.x * 0.5 + 0.5) * v.W, y: (-s.y * 0.5 + 0.5) * v.H });
    }
  }

  #particles(v: View): void {
    const mesh = this.#dust;
    if (!mesh || !this.#course) return;
    const plan = this.#course.plan;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    const tints = { dust: '#c4aa80', chip: '#966b3c', scrub: '#555555' } as const;
    let n = 0;
    for (const p of v.fx.particles) {
      const pose = plan.at(p.x);
      const k = p.age / p.life;
      const jitter = ((p.life * 1000) % 1) - 0.5;
      const s = p.size * (1 + 1.6 * k) * (1 - k * k);
      m.compose(V(pose.x - Math.sin(pose.h) * jitter * 1.4, p.y, pose.z + Math.cos(pose.h) * jitter * 1.4), q, V(s, s, s));
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, color.set(tints[p.kind]));
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Rival names, over the 3D view. */
  drawLabels(ctx: CanvasRenderingContext2D): void {
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const l of this.labels) {
      ctx.fillStyle = `hsl(${l.hue} 50% 22%)`;
      ctx.fillText(l.text, l.x, l.y);
    }
  }
}

/** Everything that stands still: terrain, trail, decks, signs, trees. */
class Group3D {
  readonly group = new THREE.Group();
  readonly #course: Course;

  constructor(course: Course) {
    this.#course = course;
    this.group.add(this.#terrain(), ...this.#decks(), ...this.#signs(), ...this.#flags(), ...this.#logs(), ...this.#rocks(), ...this.#trees());
  }

  /** World point on the terrain at profile distance x and lateral offset d (right is +), as the terrain mesh places it. */
  at(x: number, d: number): [number, number, number] {
    const pose = this.#course.plan.at(x);
    const k = this.#course.plan.turn(x);
    const e = this.#lat(d, k);
    return [pose.x - Math.sin(pose.h) * e, this.#side(x, e, pose, this.#course.ground.height(x), this.#bridged(x), k), pose.z + Math.cos(pose.h) * e];
  }

  /** Terrain height at profile distance x and lateral offset d (right is +), for the camera to stay above it. */
  heightAt(x: number, d: number): number {
    const k = this.#course.plan.turn(x);
    return this.#side(x, this.#lat(d, k), this.#course.plan.at(x), this.#course.ground.height(x), this.#bridged(x), k);
  }

  /** Inside a turn the offset lines cross at the centre of curvature and the mesh would fold: past 85% of the turn radius they bunch up instead. */
  #lat(d: number, k: number): number {
    if (d * k <= 0) return d;
    const lim = 0.85 / Math.abs(k);
    const ad = Math.abs(d);
    return ad <= lim ? d : Math.sign(d) * (lim + (ad - lim) * 0.03);
  }

  /** The ground height beside the route. Row quantities are passed in because the terrain builder has them already. */
  #side(x: number, d: number, pose: Pose, y0: number, yb: number, k: number): number {
    const ad = Math.abs(d);
    let y = ad <= R3.trailHalf ? y0 : yb + R3.fall * Math.sin(pose.h) * d - R3.crown * ad + Math.sin(x * 0.13 + d * 0.21) * Math.cos(d * 0.07 + x * 0.05) * 0.5 * Math.min(1, (ad - R3.trailHalf) / 10);
    // Bank into a turn: the outside rises toward a berm wall.
    if (d * k < 0) y += Math.min(1, Math.abs(k) / R3.bankTurn) * R3.bank * Math.min(ad, 5);
    return y;
  }

  /** Ground height with pits bridged (the terrain beside a gap does not drop). */
  #bridged(x: number): number {
    const g = this.#course.ground;
    const pit = g.pits.find((p) => x > p.x0 && x < p.x1);
    if (!pit) return g.height(x);
    const a = g.height(pit.x0);
    return a + ((g.height(pit.x1) - a) * (x - pit.x0)) / (pit.x1 - pit.x0);
  }

  #terrain(): THREE.Mesh {
    const c = this.#course;
    const g = c.ground;
    const cols = R3.columns;
    const rows = g.xs.length;
    const pos = new Float32Array(rows * cols.length * 3);
    const col = new Float32Array(rows * cols.length * 3);
    const trail = srgb(0.09, 0.38, 0.5);
    const forest = srgb(0.3, 0.3, 0.27);
    const dark = srgb(0.07, 0.3, 0.16);
    const feat = new THREE.Color();
    const tmpc = new THREE.Color();
    for (let i = 0; i < rows; i++) {
      const x = g.xs[i]!;
      const pose = c.plan.at(x);
      const k = c.plan.turn(x);
      const yb = this.#bridged(x);
      const s = c.stretches.find((st) => x >= st.x0 && x < st.x1);
      const inPit = g.pits.some((p) => x > p.x0 && x < p.x1);
      const f = c.features.find((ft) => x >= ft.x0 && x < ft.x1 && FEATURE_COLOR[ft.kind]);
      const tint = s ? srgb(s.view.hue / 360, 0.3, 0.3) : forest;
      cols.forEach((d, j) => {
        const o = (i * cols.length + j) * 3;
        const e = this.#lat(d, k);
        const y = this.#side(x, e, pose, g.ys[i]!, yb, k);
        pos[o] = pose.x - Math.sin(pose.h) * e;
        pos[o + 1] = y;
        pos[o + 2] = pose.z + Math.cos(pose.h) * e;
        const onTrail = Math.abs(d) <= R3.trailHalf;
        if (onTrail) tmpc.copy(trail).lerp(tint, 0.12);
        else tmpc.copy(forest).lerp(tint, 0.3).lerp(dark, Math.min(1, (Math.abs(d) - 2.6) / 60));
        if (onTrail && f) tmpc.lerp(feat.set(FEATURE_COLOR[f.kind]!), 0.7);
        if (onTrail && inPit) tmpc.set('#2e2419');
        if (g.onRock(x)) {
          if (onTrail) tmpc.set('#8e8b86');
          else if (Math.abs(d) < 14) tmpc.lerp(feat.set('#7d7a76'), 0.6);
        }
        const jitter = 0.94 + rand(i * 31 + j) * 0.12;
        col[o] = tmpc.r * jitter;
        col[o + 1] = tmpc.g * jitter;
        col[o + 2] = tmpc.b * jitter;
      });
    }
    const index = new Uint32Array((rows - 1) * (cols.length - 1) * 6);
    let n = 0;
    for (let r = 0; r < rows - 1; r++) {
      for (let j = 0; j < cols.length - 1; j++) {
        const a = r * cols.length + j;
        const b = a + 1;
        const cc = a + cols.length;
        const dd = cc + 1;
        index.set([a, cc, b, b, cc, dd], n);
        n += 6;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
    mesh.receiveShadow = true;
    // Ink draws the ground with strokes, not an outline.
    mesh.userData.inkNoHull = true;
    return mesh;
  }

  /** Plank decks (skinnies, bridges, wallride walls) on posts. A wall is a darker, wider deck: the 2D sim has no side wall to show. */
  #decks(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const wood = new THREE.MeshStandardMaterial({ color: '#b98b52', roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
    const wallWood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
    const postMat = new THREE.MeshStandardMaterial({ color: '#6b4a2a', roughness: 1, flatShading: true });
    const posts: THREE.Matrix4[] = [];
    for (const deck of c.ground.decks) {
      const n = deck.xs.length;
      const w = deck.wall ? 1.4 : 1;
      const section: [number, number][] = [[-w, -0.35], [-w, 0], [w, 0], [w, -0.35]];
      const pos = new Float32Array(n * 4 * 3);
      deck.xs.forEach((x, i) => {
        const pose = c.plan.at(x);
        section.forEach(([d, dy], j) => {
          pos.set([pose.x - Math.sin(pose.h) * d, deck.ys[i]! + dy, pose.z + Math.cos(pose.h) * d], (i * 4 + j) * 3);
        });
      });
      const index: number[] = [];
      for (let r = 0; r < n - 1; r++) for (let j = 0; j < 3; j++) {
        const a = r * 4 + j;
        index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(index);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, deck.wall ? wallWood : wood);
      m.castShadow = m.receiveShadow = true;
      m.userData.inkNoHull = true;
      out.push(m);
      for (let x = deck.xs[0]! + 1; x < deck.xs[n - 1]!; x += 2.2) {
        const i = deck.xs.findIndex((px) => px >= x);
        if (i < 0) break;
        const pose = c.plan.at(deck.xs[i]!);
        const ground = c.ground.height(deck.xs[i]!);
        const h = deck.ys[i]! - 0.35 - ground;
        if (h <= 0.05) continue;
        for (const d of [-0.85, 0.85]) {
          posts.push(new THREE.Matrix4().compose(V(pose.x - Math.sin(pose.h) * d, ground + h / 2, pose.z + Math.cos(pose.h) * d), new THREE.Quaternion(), V(0.1, h, 0.1)));
        }
      }
    }
    if (posts.length) {
      const inst = new THREE.InstancedMesh(CYL, postMat, posts.length);
      posts.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.castShadow = true;
      out.push(inst);
    }
    return out;
  }

  /** Log cylinders on each bump of a logs feature (the profile's bumps are the collision; these are what they look like). */
  #logs(): THREE.Object3D[] {
    const g = this.#course.ground;
    const mat = new THREE.MeshStandardMaterial({ color: '#4a321c', roughness: 1, flatShading: true });
    const out: THREE.Object3D[] = [];
    for (const f of this.#course.features) {
      if (f.kind !== 'logs') continue;
      let last = -Infinity;
      for (let i = g.seg(f.x0) + 4; i < g.xs.length - 4 && g.xs[i]! < f.x1; i++) {
        const x = g.xs[i]!;
        const bump = g.ys[i]! - (g.ys[i - 4]! + g.ys[i + 4]!) / 2;
        if (bump < 0.08 || g.ys[i]! < g.ys[i - 1]! || g.ys[i]! < g.ys[i + 1]! || x - last < 3) continue;
        last = x;
        const pose = this.#course.plan.at(x);
        const m = new THREE.Mesh(CYL, mat);
        m.scale.set(0.3, 5, 0.3);
        m.position.set(pose.x, g.ys[i]! - 0.12, pose.z);
        m.rotation.order = 'YXZ';
        m.rotation.set(Math.PI / 2, -pose.h, 0);
        m.castShadow = m.receiveShadow = true;
        out.push(m);
      }
    }
    return out;
  }

  /** Feature signs and a billboard per repo, on the right of the route, facing the rider. */
  #signs(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const post = new THREE.MeshStandardMaterial({ color: '#3a2a1a', roughness: 1 });
    const at = (x: number, d: number, up: number, plane: THREE.Mesh, poleTo: number): void => {
      const pose = c.plan.at(x);
      const yb = this.#bridged(x);
      const base = V(pose.x - Math.sin(pose.h) * d, this.#side(x, d, pose, c.ground.height(x), yb, 0), pose.z + Math.cos(pose.h) * d);
      plane.position.copy(base).add(V(0, up, 0));
      plane.rotation.y = -pose.h;
      const pole = new THREE.Mesh(CYL, post);
      pole.scale.set(0.07, poleTo, 0.07);
      pole.position.copy(base).add(V(0, poleTo / 2, 0));
      pole.castShadow = true;
      out.push(plane, pole);
    };
    for (const f of c.features) {
      const label = LABEL[f.kind];
      if (!label) continue;
      const sign = textPlane(4.4, 1.5, (ctx, w, h) => {
        ctx.fillStyle = label[1];
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.round(h * 0.55)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label[0], w / 2, h / 2);
      });
      at(f.x0 - 4, -4.6, 2.6, sign, 3.3);
    }
    for (const s of c.stretches) {
      const board = textPlane(11, 3.8, (ctx, w, h) => {
        ctx.fillStyle = 'rgba(255,255,255,0.93)';
        ctx.fillRect(0, 0, w, h);
        const wide = s.rating === 'double-black' || s.rating === 'pro';
        ratingMark(ctx, s.rating, h * 0.4, h * 0.42, h * (wide ? 0.15 : 0.2));
        const nameX = wide ? h * 1.05 : h * 0.8;
        ctx.fillStyle = `hsl(${s.view.hue} 50% 25%)`;
        ctx.font = `700 ${Math.round(h * 0.34)}px system-ui, sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(s.view.name, nameX, h * 0.36, w - nameX - h * 0.2);
        ctx.fillStyle = '#333';
        ctx.font = `${Math.round(h * 0.17)}px system-ui, sans-serif`;
        ctx.fillText(signText(s), h * 0.8, h * 0.75, w - h);
      });
      at(s.x0, -8.5, 6.2, board, 7.2);
    }
    return out;
  }

  /** Boulders on both sides of a rock slab. */
  #rocks(): THREE.Object3D[] {
    const c = this.#course;
    const at: { x: number; y: number; z: number; s: number; q: number }[] = [];
    for (const r of c.ground.rocks) {
      for (let x = r.x0; x < r.x1; x += 2.2) {
        for (const side of [-1, 1]) {
          const q = rand(x * 1.7 + side * 5.3);
          if (q < 0.25) continue;
          const k = c.plan.turn(x);
          const d = this.#lat(side * (side > 0 ? 7 + q * 4 : 3.4 + q * 5), k);
          const pose = c.plan.at(x);
          const y = this.#side(x, d, pose, c.ground.height(x), this.#bridged(x), k);
          at.push({ x: pose.x - Math.sin(pose.h) * d, y, z: pose.z + Math.cos(pose.h) * d, s: 0.5 + q * 1.4, q });
        }
      }
    }
    if (!at.length) return [];
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), at.length);
    const m = new THREE.Matrix4();
    const e = new THREE.Euler();
    at.forEach((b, i) => {
      m.compose(V(b.x, b.y + 0.3 * b.s, b.z), new THREE.Quaternion().setFromEuler(e.set(b.q * 6, b.q * 11, b.q * 3)), V(b.s * 1.2, b.s * 0.8, b.s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, srgb(0.08, 0.05, 0.42 + b.q * 0.2));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    return [mesh];
  }

  /** A flag at each lip, so a jump reads from the side. */
  #flags(): THREE.Object3D[] {
    const c = this.#course;
    const out: THREE.Object3D[] = [];
    const post = new THREE.MeshStandardMaterial({ color: '#3a2a1a', roughness: 1 });
    for (const f of c.features) {
      if (f.lip === undefined) continue;
      const pose = c.plan.at(f.lip);
      const d = -3.2;
      const base = V(pose.x - Math.sin(pose.h) * d, this.#side(f.lip, d, pose, c.ground.height(f.lip), this.#bridged(f.lip), 0), pose.z + Math.cos(pose.h) * d);
      const mast = new THREE.Mesh(CYL, post);
      mast.scale.set(0.05, 2.4, 0.05);
      mast.position.copy(base).add(V(0, 1.2, 0));
      mast.castShadow = true;
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), new THREE.MeshBasicMaterial({ color: LABEL[f.kind]?.[1] ?? '#e8a33d', side: THREE.DoubleSide, fog: false }));
      flag.position.copy(base).add(V(Math.cos(pose.h) * 0.6, 2.05, Math.sin(pose.h) * 0.6));
      flag.rotation.y = -pose.h;
      out.push(mast, flag);
    }
    return out;
  }

  /** Pines on the banks: dropped when they would stand on another leg of the route. */
  #trees(): THREE.Object3D[] {
    const c = this.#course;
    const g = c.ground;
    const route: [number, number][] = [];
    for (let x = -20; x <= g.length + 20; x += 2.5) {
      const p = c.plan.at(x);
      route.push([p.x, p.z]);
    }
    const at: { x: number; y: number; z: number; s: number; hue: number; r: number }[] = [];
    for (let x = -50; x < g.length + 30; x += 3) {
      for (const side of [-1, 1]) {
        const r = rand(x * 0.37 + side * 11.1);
        if (r < 0.3) continue;
        const xx = x + rand(x + side * 3.3) * 3;
        const k = c.plan.turn(xx);
        const raw = side * (6 + rand(x * 1.9 + side) * 45);
        // The camera rides on the right: keep that corridor clear.
        if (side > 0 && raw < 18) continue;
        const d = this.#lat(raw, k);
        const pose = c.plan.at(xx);
        const wx = pose.x - Math.sin(pose.h) * d;
        const wz = pose.z + Math.cos(pose.h) * d;
        if (route.some(([rx, rz]) => (rx - wx) ** 2 + (rz - wz) ** 2 < 36)) continue;
        const y = this.#side(xx, d, pose, g.height(xx), this.#bridged(xx), k);
        at.push({ x: wx, y, z: wz, s: 0.8 + rand(xx * 7.7) * 1.1, hue: 0.28 + rand(xx * 3.1) * 0.06, r });
      }
    }
    const cone = new THREE.InstancedMesh(new THREE.ConeGeometry(1.5, 6.5, 7), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), at.length);
    const trunk = new THREE.InstancedMesh(CYL, new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 1 }), at.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    at.forEach((t, i) => {
      m.compose(V(t.x, t.y + 3.8 * t.s, t.z), q, V(t.s, t.s, t.s));
      cone.setMatrixAt(i, m);
      cone.setColorAt(i, srgb(t.hue, 0.35, 0.2 + t.r * 0.1));
      m.compose(V(t.x, t.y + 0.9 * t.s, t.z), q, V(0.3 * t.s, 1.8 * t.s, 0.3 * t.s));
      trunk.setMatrixAt(i, m);
    });
    cone.castShadow = trunk.castShadow = true;
    return [cone, trunk];
  }
}

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { hash32, SEGMENTS, type ProjectView } from '@viz/core';
import type { Assets, BikeKind } from './assets.ts';
import { JUMP, LANDING_HEIGHT, LIFT_COLORS, type Leg, type Route, type RouteName } from './course.ts';
import { CABIN_SPEED, createCabin, RACK } from './lift.ts';
import { groundTop, RIDER_SCALE, PUB_DOOR, pubSpot, yardSlot } from './terrain.ts';
import { BERM_RIDE, bermAt, bermProfile } from './dirt.ts';
import { addTripleCrown } from './triple-crown.ts';
import { simplify } from './lod.ts';
import type { World } from './world.ts';
import { GRADE_AIR, LANE_MAX, LINE_TOLERANCE, popGrade, resolveTrick, type Grade, type Trick } from './play.ts';

const DAY = 86_400_000;
const { PI } = Math;

const unit = (s: string): number => hash32(s) / 0xffffffff;
const shortest = (from: number, to: number): number => ((to - from + PI * 3) % (PI * 2)) - PI;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function ago(ms: number): string {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d < 14 ? `${d}d` : d < 90 ? `${Math.round(d / 7)}w` : `${Math.round(d / 30)}mo`;
}


/** Slot for resting at the viewpoint: rows behind and to either side of where the ways up end, a bike's length between neighbours. */
function summitSlot(i: number, end: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
  const side = ((i % 4) - 1.5) * 3.2;
  const back = Math.floor(i / 4) % 6 * 3.8;
  return new THREE.Vector3(end.x - dir.x * back - dir.z * side, 0, end.z - dir.z * back + dir.x * side);
}

// --- tuning ------------------------------------------------------------
/** World units per second on each kind of ground, before the course scale. Lifts run at the cabins' own speed. */
const SPEED: Record<Leg, number> = { return: 4.2, climb: 2.7, lift: 0, flow: 4.6, jump: 6.5 };
/** Top speed of a played run, world units per second: slower than the autopilot's so the air time and the pop window are readable. */
export const JUMP_RUN_SPEED = SPEED.jump * RIDER_SCALE * 0.7;
/** Busy repos hustle, dormant ones plod. */
const PACE = { summit: 1.15, climb: 1.0, descent: 0.9, pub: 0.75 } as const;
const MODEL_SCALE = 1.7; // metres to world units: big enough to read from the overview
/** Beyond this many world units from the camera a rider draws light geometry and skips parts smaller than `TINY`; it comes back at `FAR_FROM - FAR_BAND`. */
const FAR_FROM = 40;
const FAR_BAND = 8;
/** Height of a cabin bench above the cabin floor (see `createCabin`). */
const SEAT_TOP = 0.45;
const TINY = 0.4;
const PERSON_SCALE = 1.06; // the cyclist is a touch short for this bike
const SIDE = -0.95; // where the rider stands beside the parked bike (model space, -x faces the camera)
const PARK_LEAN = 0.32;
/** A glyph in each label for what the rider is doing, since position in the park no longer says. */
const BADGE = { climb: '🚵', summit: '⛰', descent: '🚴', pub: '🍺' } as const;
const DISMOUNT_SECONDS = 1.6;
/** Walking pace with a bike, in world units per second. */
const WALK_SPEED = 5;
/** A bike rolling along a cubic curve between two stops: into a parking slot, or out of one onto a route. */
interface Roll {
  p: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  time: number;
  t: number;
  ease: (x: number) => number;
  /** The heading to settle on at the end, or null to follow the curve all the way. */
  yawEnd: number | null;
  /** Heights above the ground at either end (a lift station's platform stands above the ground). */
  liftFrom: number;
  liftTo: number;
}
const EASE = { out: (x: number) => 1 - (1 - x) ** 2, in: (x: number) => x * x, inOut: (x: number) => x * x * (3 - 2 * x) };

function cubic(p: readonly THREE.Vector3[], u: number, out: THREE.Vector3): THREE.Vector3 {
  const v = 1 - u;
  return out.set(0, 0, 0).addScaledVector(p[0]!, v * v * v).addScaledVector(p[1]!, 3 * v * v * u).addScaledVector(p[2]!, 3 * v * u * u).addScaledVector(p[3]!, u * u * u);
}

function cubicTangent(p: readonly THREE.Vector3[], u: number, out: THREE.Vector3): THREE.Vector3 {
  const v = 1 - u;
  return out.set(0, 0, 0).addScaledVector(p[0]!, -3 * v * v).addScaledVector(p[1]!, 3 * v * v - 6 * v * u).addScaledVector(p[2]!, 6 * v * u - 3 * u * u).addScaledVector(p[3]!, 3 * u * u);
}

/** `arrive` and `depart` roll the bike to and from its parking slot with the rider on it; the rest is on foot beside the parked bike (`goto` and `return` walk to and from the pub's door). */
type Mode = 'ride' | 'arrive' | 'dismount' | 'goto' | 'stand' | 'return' | 'mount' | 'depart';
type Spot = 'summit' | 'pub';
type Rest = 'view' | 'beer';
/** What the player is doing to the bike; the rider reads it every frame. */
export interface PlayControl {
  /** -1..1 across the trail. */
  steer: number;
  brake: boolean;
  boost: boolean;
  /** Held at the gate. */
  hold: boolean;
  /** The trick the arrow keys are asking for right now. */
  trick: Trick;
  /** Clock time of the last pop key press. */
  pressedAt: number;
}

const TRICKS: Trick[] = ['spin', 'tabletop', 'backflip', 'whip', 'sideflip', 'cork'];

/** Where the rider's hips sit relative to the bike's bottom bracket (x lateral, y up, z forward, metres). */
const POSES = {
  seated: { hip: new THREE.Vector3(0, 0.56, -0.2), lean: 0.8 },
  standing: { hip: new THREE.Vector3(0, 0.66, -0.34), lean: 1.05 },
} as const;

/** Grip radius in bike metres, and how the fingers wrap: proximal, middle and distal joint, radians. */
const GRIP_RADIUS = 0.019;
const CURL = [1.0, 1.25, 0.9] as const;

// --- two-bone IK, in world space ---------------------------------------
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();

/** Rotate `bone` by the world-space rotation `rotation`. */
function reorient(bone: THREE.Object3D, rotation: THREE.Quaternion): void {
  bone.getWorldQuaternion(q2).premultiply(rotation);
  bone.parent!.getWorldQuaternion(q3);
  bone.quaternion.copy(q3.invert().multiply(q2));
  bone.updateWorldMatrix(false, true);
}

/** Rotate `bone` so that world direction `from` becomes `to`. */
function swing(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  reorient(bone, q1.setFromUnitVectors(from, to));
}

const wa = new THREE.Vector3();
const wb = new THREE.Vector3();
const wc = new THREE.Vector3();
const u = new THREE.Vector3();
const p = new THREE.Vector3();
const tb = new THREE.Vector3();
const dirOld = new THREE.Vector3();
const dirNew = new THREE.Vector3();

/** Bend a root/mid/end chain so the end reaches `target`, with the middle joint pushed towards `pole`. */
function twoBone(a: THREE.Object3D, b: THREE.Object3D, c: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number): void {
  a.updateWorldMatrix(true, true);
  a.getWorldPosition(wa);
  const dist = Math.max(1e-4, wa.distanceTo(target));
  const d = Math.min(dist, l1 + l2 - 1e-3);
  u.copy(target).sub(wa).divideScalar(dist);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  p.copy(pole).addScaledVector(u, -pole.dot(u));
  if (p.lengthSq() < 1e-6) p.set(0, 1, 0).addScaledVector(u, -u.y);
  p.normalize();
  tb.copy(wa).addScaledVector(u, along).addScaledVector(p, off); // desired middle joint

  b.getWorldPosition(wb);
  swing(a, dirOld.copy(wb).sub(wa).normalize(), dirNew.copy(tb).sub(wa).normalize());
  b.getWorldPosition(wb);
  c.getWorldPosition(wc);
  const end = wa.clone().addScaledVector(u, d);
  swing(b, dirOld.copy(wc).sub(wb).normalize(), dirNew.copy(end).sub(wb).normalize());
}

interface Chain {
  a: THREE.Object3D;
  b: THREE.Object3D;
  c: THREE.Object3D;
  l1: number;
  l2: number;
}

// Scratch for the grip pose.
const middleDir = new THREE.Vector3();
const knuckles = new THREE.Vector3();
const normalWant = new THREE.Vector3();
const knucklesWant = new THREE.Vector3();
const normalNow = new THREE.Vector3();
const basisNow = new THREE.Matrix4();
const basisWant = new THREE.Matrix4();

/** A hand and what the grip pose reads from it: the knuckle line (index to pinky), the fingers to curl, which way the palm faces. */
interface Hand {
  bone: THREE.Object3D;
  index: THREE.Object3D;
  middle: THREE.Object3D;
  pinky: THREE.Object3D;
  /** Index, middle, ring, pinky; each proximal to distal. */
  fingers: THREE.Object3D[][];
  /** +1 if (fingers x knuckle line) points to the palm side, -1 if to the back of the hand. */
  palm: 1 | -1;
  /** Wrist to palm centre, world units. */
  reach: number;
}

/** One project, drawn as a mountain biker who laps the whole loop, stopping to look at the view and, at the pub, for a beer. */
export class Rider {
  readonly root = new THREE.Group();
  readonly element = document.createElement('div');
  view: ProjectView;
  /** Place in the yard or at the viewpoint while resting; the park hands these out so no two riders share one. */
  slot = -1;
  /** Distance to the rider ahead on the same route, along it; they slow to keep clear of it. */
  gapAhead = Infinity;
  /** The player's inputs while this rider is being played, else null and the rider follows its data. */
  control: PlayControl | null = null;
  /** Called on landing a jump while played. */
  onJump: ((index: number, wanted: Trick, trick: Trick, grade: Grade) => void) | null = null;

  readonly #air = new THREE.Group();
  readonly #model = new THREE.Group();
  readonly #bike: THREE.Object3D;
  readonly #person: THREE.Object3D;
  readonly #bones = new Map<string, THREE.Object3D>();
  readonly #rest = new Map<THREE.Object3D, THREE.Quaternion>();
  readonly #hipsRest = new THREE.Vector3();
  readonly #hands: [Hand, Hand];
  readonly #bb: THREE.Vector3;
  readonly #legs: [Chain, Chain];
  readonly #arms: [Chain, Chain];
  readonly #wheelNodes: { rear: THREE.Object3D[]; front: THREE.Object3D[] };
  readonly #cranks: THREE.Object3D;
  readonly #pedals: [THREE.Object3D, THREE.Object3D];
  readonly #grips: [THREE.Vector3, THREE.Vector3];
  readonly #mixer: THREE.AnimationMixer;
  readonly #actions = new Map<string, THREE.AnimationAction>();
  readonly #mug = new THREE.Group();
  readonly #seed: number;
  readonly #personScale: number;
  readonly #pace: number;
  readonly #lane: number;
  readonly #wheelRadius: number;

  #current: THREE.AnimationAction | null = null;
  #mode: Mode = 'ride';
  #phase = 1;
  #timer = 0;
  #spot: Spot = 'summit';
  #route: Route;
  #cabin: THREE.Object3D | null = null;
  #lean = 0;
  #rest_: Rest = 'view';
  #s = 0;
  #yaw = 0;
  #pitch = 0;
  #speed = 0;
  #placed = false;
  /** Where the summit rest grid is anchored, and the way it faces. */
  readonly #summit: { pos: THREE.Vector3; dir: THREE.Vector3 };
  #walk = DISMOUNT_SECONDS;
  /** The bike rolling in or out, once it has somewhere to go; where it is now. */
  #roll: Roll | null = null;
  readonly #rollPose = { pos: new THREE.Vector3(), yaw: 0, lift: 0 };
  /** Where the bike stands while its rider is off it. */
  #park: { pos: THREE.Vector3; yaw: number } | null = null;
  /** Where the rider walks (in the world) from the bike to the bar and back; both ends the same once there. */
  #stroll: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  #personYaw = 0;
  /** Sideways offset from the trail's centre (eased, so changing lane or entering a berm never snaps) and the speed (eased, so the field's gaps never jerk the bike). */
  #laneNow = 0;
  #vel = 0;
  #spin = 0;
  #pedal = 0;
  #dustClock = 0;
  /** The rider's legs and the bike's travel as one damped spring: positive is compressed. Landings and dips in the trail push it. */
  #sag = 0;
  #sagVel = 0;
  #landing: THREE.Vector3 | null = null;
  /** Meshes with a light version for when the rider is far from the camera. */
  readonly #detail: { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry; tiny: boolean }[] = [];
  #far = false;
  #air_: { lip: number; trick: Trick; wanted: Trick; grade: Grade | null; index: number } | null = null;
  #laps = 0;
  #leg: Leg = 'climb';

  /** `startProgress` overrides where on the loop the rider begins (default: where its data puts it). */
  constructor(view: ProjectView, assets: Assets, world: World, startProgress = view.progress) {
    this.view = view;
    this.#seed = unit(view.path) * PI * 2;
    this.#pace = 0.85 + unit(view.path + 'pace') * 0.3;
    this.#lane = (unit(view.path + 'lane') - 0.5) * 2.4;
    this.#route = world.routes.pedal;

    // glTF faces +Z; the world's forward is +x.
    this.#model.rotation.y = PI / 2;
    this.#air.add(this.#model);
    this.root.add(this.#air);
    this.root.scale.setScalar(MODEL_SCALE * view.size);
    this.root.rotation.order = 'YZX';

    // Bike: the project's colours on its own materials. Newest repos send the big stuff, so they get the downhill rig.
    const pick = unit(view.path + 'bike');
    const kind: BikeKind = this.#showOff ? (pick < 0.8 ? 'downhill' : 'bmx') : pick < 0.3 ? 'trail' : pick < 0.55 ? 'enduro' : pick < 0.8 ? 'hardtail' : 'ebike';
    const spec = assets.bikes[kind];
    this.#wheelRadius = spec.wheelRadius;
    this.#summit = world.routes.pedal.at(world.routes.pedal.length);
    this.#bike = cloneSkinned(spec.scene);
    const hue = view.hue / 360;
    const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.75, 0.5), roughness: 0.4, metalness: 0.3 });
    const accent = spec.accent ? new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((hue + 0.5) % 1, 0.85, 0.5), roughness: 0.35, metalness: 0.4 }) : paint;
    this.#bike.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
      if (o.material.name === spec.paint) o.material = paint;
      else if (spec.accent && o.material.name === spec.accent) o.material = accent;
    });
    this.#model.add(this.#bike);
    const bike = (n: string) => this.#bike.getObjectByName(n)!;
    if (spec.tripleCrown) addTripleCrown(bike(spec.tripleCrown), accent, 1 + Math.floor(unit(view.path + 'number') * 98));
    this.#wheelNodes = { rear: spec.wheelsRear.map(bike), front: spec.wheelsFront.map(bike) };
    this.#cranks = bike(spec.cranks);
    this.#pedals = [bike(spec.pedals[0]), bike(spec.pedals[1])];
    this.#bb = this.#cranks.position.clone();
    // Hands go on the ends of the bar: its bounds, in bike space.
    this.#model.updateMatrixWorld(true);
    const barBox = new THREE.Box3();
    bike(spec.grips.part).traverse((o) => {
      if (o instanceof THREE.Mesh && (!spec.grips.material || (!Array.isArray(o.material) && o.material.name === spec.grips.material))) barBox.expandByObject(o);
    });
    barBox.applyMatrix4(new THREE.Matrix4().copy(this.#bike.matrixWorld).invert());
    const gripX = (barBox.max.x - barBox.min.x) / 2 - 0.05;
    const gripY = barBox.min.y + (barBox.max.y - barBox.min.y) * 0.55;
    const gripZ = (barBox.min.z + barBox.max.z) / 2;
    this.#grips = [new THREE.Vector3(gripX, gripY, gripZ), new THREE.Vector3(-gripX, gripY, gripZ)];

    // Rider.
    // One of the cast, picked by the repo: the cyclist about 40% of the time, the rest share the other characters.
    const who = unit(view.path + 'who');
    const person = assets.people[who < 0.4 ? 0 : Math.min(assets.people.length - 1, 1 + Math.floor(((who - 0.4) / 0.6) * (assets.people.length - 1)))]!;
    this.#personScale = PERSON_SCALE * person.fit;
    this.#person = cloneSkinned(person.scene);
    this.#person.scale.setScalar(this.#personScale);
    this.#model.add(this.#person);
    this.#person.traverse((o) => {
      if (o instanceof THREE.Bone) this.#bones.set(o.name, o);
      if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false;
    });
    for (const bone of this.#bones.values()) {
      this.#rest.set(bone, bone.quaternion.clone());
    }
    this.#hipsRest.copy(this.#b('hips').position);
    this.#mixer = new THREE.AnimationMixer(this.#person);
    for (const name of ['idle', 'look_around', 'walk']) {
      const clip = person.clips.get(name);
      if (clip) this.#actions.set(name, this.#mixer.clipAction(clip));
    }

    this.root.updateMatrixWorld(true);
    const chain = (a: string, b: string, c: string): Chain => {
      const A = this.#b(a);
      const B = this.#b(b);
      const C = this.#b(c);
      return { a: A, b: B, c: C, l1: A.getWorldPosition(wa).distanceTo(B.getWorldPosition(wb)), l2: B.getWorldPosition(wb).distanceTo(C.getWorldPosition(wc)) };
    };
    this.#legs = [chain('thigh_L', 'calf_L', 'foot_L'), chain('thigh_R', 'calf_R', 'foot_R')];
    this.#arms = [chain('upperarm_L', 'forearm_L', 'hand_L'), chain('upperarm_R', 'forearm_R', 'hand_R')];
    const hand = (side: 'L' | 'R'): Hand => {
      const bone = this.#b(`hand_${side}`);
      const index = this.#b(`index_01_${side}`);
      const middle = this.#b(`middle_01_${side}`);
      const pinky = this.#b(`pinky_01_${side}`);
      const fingers = ['index', 'middle', 'ring', 'pinky'].map((name) => [1, 2, 3].map((k) => this.#b(`${name}_0${k}_${side}`)));
      // At rest the palms face the body: that tells us which side of the hand the palm is.
      const f = middle.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3()));
      const t = pinky.getWorldPosition(new THREE.Vector3()).sub(index.getWorldPosition(new THREE.Vector3()));
      const inward = new THREE.Vector3().setFromMatrixColumn(this.#model.matrixWorld, 0).normalize().multiplyScalar(side === 'L' ? -1 : 1);
      return { bone, index, middle, pinky, fingers, palm: f.clone().cross(t).dot(inward) >= 0 ? 1 : -1, reach: f.length() * 0.8 };
    };
    this.#hands = [hand('L'), hand('R')];

    // Beer.
    const glass = new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.25, transparent: true, opacity: 0.92 });
    const foam = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.13, 14), glass);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.03, 14), foam);
    head.position.y = 0.075;
    this.#mug.add(cup, head);
    this.#mug.visible = false;
    this.root.add(this.#mug);

    const size = new THREE.Vector3();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        const heavy = o.geometry.index !== null && o.geometry.index.count > 450;
        this.#detail.push({
          mesh: o,
          near: o.geometry,
          far: heavy ? simplify(o.geometry, 0.1, 0.3) : o.geometry,
          tiny: new THREE.Box3().setFromObject(o).getSize(size).length() < TINY,
        });
      }
    });

    const anchor = new THREE.Object3D();
    anchor.position.y = 2.1;
    this.root.add(anchor);
    anchor.add(new CSS2DObject(this.element));
    this.element.className = 'rider';
    this.element.style.setProperty('--hue', String(view.hue));
    this.element.append(document.createElement('b'), document.createElement('small'));
    this.element.addEventListener('click', () => {
      if (this.view.url) window.open(this.view.url, '_blank', 'noopener');
    });
    this.#applyText();

    this.#startAt(world, startProgress);
  }

  setView(view: ProjectView): void {
    this.view = view;
    this.#applyText();
  }

  /** Where this rider just landed a jump (once), for the dust it kicks up. */
  takeLanding(): THREE.Vector3 | null {
    const at = this.#landing;
    this.#landing = null;
    return at;
  }

  /** Move along the route by `metres` (a spawn adjustment), never past either end. */
  shift(metres: number): void {
    this.#s = Math.min(this.#route.length - 1, Math.max(0, this.#s + metres));
  }

  /** Call each frame with the camera's distance: far riders swap to light geometry (shared between riders on the same model). */
  setDistance(metres: number): void {
    const far = metres > (this.#far ? FAR_FROM - FAR_BAND : FAR_FROM);
    if (far === this.#far) return;
    this.#far = far;
    for (const d of this.#detail) {
      d.mesh.geometry = far ? d.far : d.near;
      d.mesh.visible = !(far && d.tiny);
    }
  }

  // --- what the ride cam needs ---------------------------------------------
  /** Unit heading on the ground plane. */
  get forward(): THREE.Vector3 {
    return new THREE.Vector3(Math.cos(this.#yaw), 0, -Math.sin(this.#yaw));
  }
  get speed(): number {
    return this.#speed;
  }
  /** Slope of the ground under the rider, radians (positive uphill). */
  get pitch(): number {
    return this.#pitch;
  }
  /** Distance along the route it is on. */
  get distance(): number {
    return this.#s;
  }
  get leg(): Leg {
    return this.#leg;
  }
  get route(): Route {
    return this.#route;
  }
  /** Where it is resting, or null while on the move. */
  get resting(): Spot | null {
    return this.#mode === 'ride' ? null : this.#spot;
  }
  /** On the bike and moving, rather than parked and standing about. */
  get riding(): boolean {
    return this.#mode === 'ride';
  }
  get airborne(): boolean {
    return this.#air_ !== null;
  }
  get trick(): Trick | null {
    return this.#air_?.trick ?? null;
  }
  /** World position of the rider's head, after this frame's pose. */
  headPosition(out: THREE.Vector3): THREE.Vector3 {
    const head = this.#b('head');
    head.updateWorldMatrix(true, false);
    return head.getWorldPosition(out);
  }

  #b(name: string): THREE.Object3D {
    const bone = this.#bones.get(name);
    if (!bone) throw new Error(`cyclist model has no bone ${name}`);
    return bone;
  }

  /** The newest repos do tricks. */
  get #showOff(): boolean {
    return this.view.stage === 'climb';
  }

  /** Which way it goes next: the choice is the repo's, steady for a lap. Newest repos send the jump line; some like the lift, some the climb. */
  #choose(world: World, up: boolean): Route {
    const r = unit(this.view.path + 'route' + this.#laps + (up ? 'u' : 'd'));
    const name: RouteName = up ? (r < 0.28 ? 'pedal' : r < 0.64 ? 'gondola' : 'express') : this.#showOff || r < 0.2 ? 'jump' : 'flow';
    return world.routes[name];
  }

  /** Where the rider begins: where its data puts it on the way up or down, so the opening picture matches the data. */
  #startAt(world: World, progress: number): void {
    this.#laps = Math.floor(unit(this.view.path + 'laps') * 4);
    // Nudged so riders sharing a stage don't all arrive at the same stop together.
    const p = Math.min(1, Math.max(0, progress + (progress >= 1 ? 0 : (unit(this.view.path + 'j') - 0.5) * 0.1)));
    if (p < SEGMENTS.climbEnd) {
      // Pedalling up the fire road.
      this.#route = world.routes.pedal;
      const [from, to] = this.#route.legRange('climb')!;
      this.#s = from + (p / SEGMENTS.climbEnd) * (to - from) * 0.96;
    } else if (p <= SEGMENTS.summitEnd) {
      // At the viewpoint, having come up by lift or pedal.
      this.#route = this.#choose(world, true);
      this.#s = this.#route.length;
      this.#restAt('summit', unit(this.view.path + 'linger') * 8);
    } else if (p < 1) {
      this.#route = this.#choose(world, false);
      this.#s = ((p - SEGMENTS.summitEnd) / (1 - SEGMENTS.summitEnd)) * this.#route.length * 0.97;
    } else {
      // Already in the village: linger a random while so the yard doesn't all leave together.
      this.#route = this.#choose(world, false);
      this.#s = this.#route.length;
      this.#restAt('pub', unit(this.view.path + 'linger') * 14);
    }
  }

  /** Stand about at the end of the route it is on. */
  #restAt(spot: Spot, extra = 0): void {
    this.#spot = spot;
    this.#air_ = null;
    this.slot = -1;
    this.#beginStand(extra);
    this.#mode = 'stand';
    this.#phase = 1;
    this.#play('idle');
  }

  #beginStand(extra = 0): void {
    this.#rest_ = this.#spot === 'summit' ? 'view' : 'beer';
    const base = { view: 2.5, beer: 9 }[this.#rest_];
    this.#timer = base + extra + unit(this.view.path + this.#laps) * (this.#rest_ === 'beer' ? 3 : 1) + unit(this.view.path + this.#laps + 'wait') * 9 + (this.#rest_ === 'beer' && this.view.stage === 'summit' ? 6 : 0);
  }

  #play(name: string): void {
    const next = this.#actions.get(name) ?? null;
    if (next === this.#current) return;
    next?.reset().fadeIn(0.25).play();
    this.#current?.fadeOut(0.25);
    this.#current = next;
  }

  /** Dust is requested by returning a world position to puff at, or null. */
  update(dt: number, time: number, world: World): THREE.Vector3 | null {
    const route = this.#route;
    const stage = this.view.stage;
    const leg = route.legAt(this.#s);
    this.#leg = leg;
    let speed = 0;
    let lift = 0;

    if (this.#mode === 'ride') {
      if (leg === 'lift') {
        // Cabins can't slow down: wait in the station until the cabin ahead is well clear.
        speed = this.#s < 8 && this.gapAhead < 16 ? 0 : CABIN_SPEED;
        this.#vel = speed;
      } else if (this.control) {
        // Player's bike: the gate holds it, brake and boost change its pace, nothing else slows it.
        const ctl = this.control;
        const pace = ctl.hold ? 0 : JUMP_RUN_SPEED * (ctl.brake ? 0.45 : ctl.boost ? 1.2 : 1);
        this.#vel += (pace - this.#vel) * Math.min(1, dt * (ctl.hold || ctl.brake ? 4 : 2.5));
        speed = this.#vel;
      } else {
        // Riders ahead set the pace: no one rides up the back of the rider in front, so the field spreads out.
        const room = Math.min(1, Math.max(0.15, (this.gapAhead - 5) / 11));
        const pace = SPEED[leg] * RIDER_SCALE * PACE[stage] * this.#pace * (this.#showOff && leg === 'jump' ? 1.08 : 1) * room;
        this.#vel += (pace - this.#vel) * Math.min(1, dt * 2.5);
        speed = this.#vel;
      }
      const prev = this.#s;
      this.#s += speed * dt;
      if (this.#s >= route.length) {
        this.#s = route.length;
        this.#startRest(route.up ? 'summit' : 'pub');
      } else {
        this.#updateAir(prev, route, time);
      }
      lift = this.#airHeight(route);
    } else if (this.#mode === 'arrive' || this.#mode === 'depart') {
      speed = this.#stepRoll(dt);
      lift = this.#rollPose.lift;
    } else {
      this.#advanceRest(dt, world);
    }

    this.#speed = speed;
    this.#sagVel += (-60 * this.#sag - 9 * this.#sagVel) * dt;
    this.#sag = Math.min(1.2, Math.max(-0.6, this.#sag + this.#sagVel * dt));
    const riding = this.#leg === 'lift' && this.#mode === 'ride';
    this.#hangOnCabin(world, riding);
    this.#place(dt, lift);
    this.#animateBike(dt, riding ? 0 : speed, leg);
    this.root.updateMatrixWorld(true);
    if (riding) this.#sitInCabin();
    else this.#animatePerson(dt, time);
    return this.#dust(dt, speed, leg);
  }

  /** On a lift the rider sits in a cabin (drawn here) with the bike on its rack; off it, everything is back to normal. */
  #hangOnCabin(world: World, on: boolean): void {
    if (!on) {
      if (this.#cabin) {
        world.scene.remove(this.#cabin);
        this.#cabin = null;
      }
      this.#bike.position.set(0, 0, 0);
      return;
    }
    if (!this.#cabin) {
      this.#cabin = createCabin(LIFT_COLORS[this.#route.name as 'gondola' | 'express'] ?? 0x2f7d57);
      world.scene.add(this.#cabin);
    }
    this.#cabin.position.copy(this.root.position);
    this.#cabin.rotation.y = this.root.rotation.y;
    // The bike hangs on the cabin's rack, in model units.
    this.#bike.position.set(RACK.side / (MODEL_SCALE * this.view.size), RACK.y / (MODEL_SCALE * this.view.size), 0);
  }

  /** Sit on the cabin's bench opposite the bike rack, facing forward: hips on the seat, feet on the floor, hands on the knees. */
  #sitInCabin(): void {
    this.#mug.visible = false;
    for (const [bone, q] of this.#rest) bone.quaternion.copy(q);
    const cabin = this.#cabin!;
    cabin.updateMatrixWorld(true);
    const scale = MODEL_SCALE * this.view.size;
    const up = new THREE.Vector3(0, 1, 0);
    const fwd = this.#model.getWorldDirection(new THREE.Vector3());
    const left = new THREE.Vector3().setFromMatrixColumn(this.#model.matrixWorld, 0).normalize();
    const seat = cabin.localToWorld(new THREE.Vector3(0, SEAT_TOP, -0.7)).addScaledVector(up, 0.1 * scale);
    this.#b('hips').position.copy(this.#model.worldToLocal(seat.clone())).divideScalar(this.#personScale);
    this.#leanSpine(0);
    this.root.updateMatrixWorld(true);
    this.#legs.forEach((leg, i) => {
      const side = i === 0 ? 1 : -1;
      const foot = cabin.localToWorld(new THREE.Vector3(0.65, 0.2, -0.7)).addScaledVector(left, side * 0.2 * scale);
      twoBone(leg.a, leg.b, leg.c, foot, fwd.clone().addScaledVector(up, 0.3), leg.l1, leg.l2);
      swing(leg.c, this.#b(i === 0 ? 'toe_L' : 'toe_R').getWorldPosition(wb).sub(leg.c.getWorldPosition(wa)).normalize(), fwd.clone().addScaledVector(up, -0.12).normalize());
    });
    this.#arms.forEach((arm, i) => {
      const side = i === 0 ? 1 : -1;
      const knee = seat.clone().addScaledVector(fwd, 0.55 * scale).addScaledVector(up, 0.12 * scale).addScaledVector(left, side * 0.2 * scale);
      twoBone(arm.a, arm.b, arm.c, knee, left.clone().multiplyScalar(side * 0.9).addScaledVector(up, -0.4), arm.l1, arm.l2);
    });
  }

  /** Remove what this rider put in the world besides its own group. */
  detach(world: World): void {
    if (this.#cabin) world.scene.remove(this.#cabin);
    this.#cabin = null;
  }

  #startRest(spot: Spot): void {
    this.#spot = spot;
    this.slot = -1;
    this.#air_ = null;
    this.#mode = 'arrive';
    this.#roll = null;
    this.#park = null;
    this.#stroll = null;
    this.#beginStand();
  }

  /** Where the bike parks: a slot in the yard, or at the viewpoint. */
  #slotPos(): THREE.Vector3 {
    const slot = this.#spot === 'pub' ? yardSlot(this.slot) : summitSlot(this.slot, this.#summit.pos, this.#summit.dir);
    return new THREE.Vector3(slot.x, 0, slot.z);
  }

  /** Roll between two stops on a curve that leaves along `yawFrom` and arrives along `arriveHeading`. */
  #rollBetween(from: THREE.Vector3, yawFrom: number, to: THREE.Vector3, arriveHeading: number, yawEnd: number | null, ease: keyof typeof EASE, liftFrom: number, liftTo: number): void {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    const k = Math.min(8, Math.max(2, length * 0.4));
    const f = new THREE.Vector3(Math.cos(yawFrom), 0, -Math.sin(yawFrom));
    const e = new THREE.Vector3(Math.cos(arriveHeading), 0, -Math.sin(arriveHeading));
    const a = from.clone();
    const d = to.clone();
    this.#roll = {
      p: [a, a.clone().addScaledVector(f, k), d.clone().addScaledVector(e, -k), d],
      time: ease === 'out' ? Math.max(1.6, length / 3) : ease === 'in' ? Math.max(1.8, length / 4) : Math.max(2, length / 3.5),
      t: 0,
      ease: EASE[ease],
      yawEnd,
      liftFrom,
      liftTo,
    };
  }

  /** Roll the bike along its curve; returns its speed. Waits at the end of the route until it has a slot to roll to. */
  #stepRoll(dt: number): number {
    const route = this.#route;
    if (!this.#roll) {
      if (this.#mode === 'arrive') {
        const end = route.at(route.length);
        const yaw = -Math.atan2(end.dir.z, end.dir.x);
        if (this.slot < 0) {
          this.#rollPose.pos.copy(end.pos);
          this.#rollPose.yaw = yaw;
          this.#rollPose.lift = route.lift(route.length);
          return 0;
        }
        const yawEnd = this.#spot === 'pub' ? 0 : yaw; // the yard faces the pub
        this.#rollBetween(end.pos, yaw, this.#slotPos(), yawEnd, yawEnd, 'out', route.lift(route.length), 0);
      } else {
        const start = route.at(0);
        const ease = route.up && route.legAt(0) === 'lift' ? 'inOut' : 'in';
        this.#rollBetween(this.#park!.pos, this.#park!.yaw, start.pos, -Math.atan2(start.dir.z, start.dir.x), null, ease, 0, route.lift(0));
      }
    }
    const roll = this.#roll!;
    const before = this.#rollPose.pos.clone();
    roll.t = Math.min(roll.time, roll.t + dt);
    const u = roll.ease(roll.t / roll.time);
    cubic(roll.p, u, this.#rollPose.pos);
    const tangent = cubicTangent(roll.p, u, new THREE.Vector3());
    let yaw = -Math.atan2(tangent.z, tangent.x);
    if (roll.yawEnd !== null) yaw += shortest(yaw, roll.yawEnd) * smooth(0.8, 1, u);
    this.#rollPose.yaw = yaw;
    this.#rollPose.lift = roll.liftFrom + (roll.liftTo - roll.liftFrom) * u;
    const speed = dt > 0 ? this.#rollPose.pos.distanceTo(before) / dt : 0;
    if (roll.t >= roll.time) {
      this.#roll = null;
      if (this.#mode === 'arrive') {
        this.#park = { pos: roll.p[3].clone(), yaw: roll.yawEnd ?? yaw };
        this.#mode = 'dismount';
        this.#walk = DISMOUNT_SECONDS;
        this.#phase = 0;
        this.#play('walk');
      } else {
        this.#mode = 'ride';
        this.#s = 0;
        this.#vel = speed;
        this.#laneNow = 0;
        this.#park = null;
        this.#mixer.stopAllAction();
        this.#current = null;
      }
    }
    return speed;
  }

  /** Park the bike in its slot (for riders that start the page already resting) and, at the pub, put the rider at the bar. */
  #parkInSlot(): void {
    const end = this.#route.at(this.#route.length);
    this.#park = { pos: this.#slotPos(), yaw: this.#spot === 'pub' ? 0 : -Math.atan2(end.dir.z, end.dir.x) };
    if (this.#spot === 'pub') {
      const at = pubSpot(this.slot);
      this.#stroll = { from: new THREE.Vector3(at.x, 0, at.z), to: new THREE.Vector3(at.x, 0, at.z) };
    }
  }

  #advanceRest(dt: number, world: World): void {
    if (!this.#park && this.slot >= 0) this.#parkInSlot();
    const mode = this.#mode;
    if (mode === 'dismount' || mode === 'goto' || mode === 'return' || mode === 'mount') {
      this.#phase = Math.min(1, this.#phase + dt / this.#walk);
      if (this.#phase < 1) return;
      this.#phase = 0;
      if (mode === 'dismount') {
        if (this.#spot === 'pub') {
          // On to the pub for a beer.
          const to = pubSpot(this.slot);
          const from = this.#model.localToWorld(new THREE.Vector3(SIDE, 0, 0));
          this.#stroll = { from, to: new THREE.Vector3(to.x, 0, to.z) };
          this.#walk = Math.max(DISMOUNT_SECONDS, Math.hypot(to.x - from.x, to.z - from.z) / WALK_SPEED);
          this.#mode = 'goto';
        } else {
          this.#mode = 'stand';
          this.#play('look_around');
        }
      } else if (mode === 'goto') {
        this.#mode = 'stand';
        this.#play('idle');
      } else if (mode === 'return') {
        this.#walk = DISMOUNT_SECONDS;
        this.#mode = 'mount';
      } else {
        // On the bike again: roll out to the start of the next route.
        this.#mode = 'depart';
        this.#mixer.stopAllAction();
        this.#current = null;
      }
    } else if (mode === 'stand') {
      if (this.#timer === 0) this.#play(this.#rest_ === 'view' ? 'look_around' : 'idle');
      this.#timer -= dt;
      if (this.#timer <= 0) {
        // Off again: down from the viewpoint, up from the village. The new route starts where this one ends.
        const goingUp = this.#spot === 'pub';
        if (goingUp) this.#laps++;
        this.#route = this.#choose(world, goingUp);
        this.#s = 0;
        this.#phase = 0;
        this.#play('walk');
        if (goingUp && this.#stroll) {
          // Back from the bar to the bike.
          const bike = this.#model.localToWorld(new THREE.Vector3(SIDE, 0, 0));
          this.#stroll = { from: bike, to: this.#stroll.to };
          this.#walk = Math.max(DISMOUNT_SECONDS, Math.hypot(this.#stroll.to.x - bike.x, this.#stroll.to.z - bike.z) / WALK_SPEED);
          this.#mode = 'return';
        } else {
          this.#walk = DISMOUNT_SECONDS;
          this.#mode = 'mount';
        }
      }
    }
  }

  /** Start an air time when passing a jump's lip. Everyone gets a hop; the newest repos get tricks. */
  #updateAir(prev: number, route: Route, time: number): void {
    if (this.#air_) {
      const air = this.#air_;
      if (this.#s >= air.lip + JUMP.gap) {
        // Landing: the legs take it, and the dirt flies.
        const cased = air.wanted !== air.trick;
        this.#sagVel += cased ? 20 : air.trick === 'hop' ? 7 : 12;
        if (cased) this.#vel *= 0.6;
        this.#landing = this.root.position.clone();
        this.#air_ = null;
        if (air.grade) this.onJump?.(air.index, air.wanted, air.trick, air.grade);
      }
      return;
    }
    for (const [k, lip] of route.jumps.entries()) {
      if (prev < lip && this.#s >= lip) {
        const ctl = this.control;
        let wanted: Trick = 'hop';
        let trick: Trick;
        let grade: Grade | null = null;
        if (ctl) {
          // The player's pop: timed against the pop key and lined up on the ramp.
          grade = Math.abs(this.#laneNow) > LINE_TOLERANCE ? 'weak' : popGrade(time - ctl.pressedAt);
          ctl.pressedAt = -Infinity;
          wanted = ctl.trick;
          trick = resolveTrick(wanted, grade);
        } else trick = this.#showOff ? TRICKS[(this.#laps + k + Math.floor(this.#seed * 3)) % TRICKS.length]! : 'hop';
        // The pop off the lip: legs extend first.
        this.#sagVel -= 5;
        this.#air_ = { lip, trick, wanted: ctl ? wanted : trick, grade, index: k };
      }
    }
  }

  #airProgress(): number {
    return this.#air_ ? Math.min(1, Math.max(0, (this.#s - this.#air_.lip) / JUMP.gap)) : 0;
  }

  /** Height above the ground from the ramp, the arc of a jump, the landing mound, or a cabin's cable. */
  #airHeight(route: Route): number {
    if (!this.#air_) return route.lift(this.#s);
    const t = this.#airProgress();
    const peak = (this.#air_.trick === 'hop' ? 1.1 : 3.8) * (this.#air_.grade ? GRADE_AIR[this.#air_.grade] : 1);
    return JUMP.ramp.height * (1 - t) + LANDING_HEIGHT * t + 4 * peak * t * (1 - t);
  }

  #place(dt: number, lift: number): void {
    const route = this.#route;
    const mode = this.#mode;
    const riding = mode === 'ride';
    const rolling = mode === 'arrive' || mode === 'depart';
    let pos: THREE.Vector3;
    let yaw: number;
    let bank = 0;
    if (riding) {
      pos = route.at(this.#s).pos;
      // Heading from the chord across a few units of path, not the segment under the wheels, so the bike turns smoothly.
      const ahead = route.at(this.#s + 2).pos;
      const behind = route.at(this.#s - 2).pos;
      yaw = -Math.atan2(ahead.z - behind.z, ahead.x - behind.x);
      // Ride the wall of a berm through its turn: out towards the crest, up its face, banked into the turn.
      const wall = route.name === 'flow' || route.name === 'jump' ? bermAt(route, this.#s) : { along: 0, side: 1 as const };
      let target = this.#leg === 'lift' ? 0 : this.control ? this.control.steer * LANE_MAX : this.#lane;
      target += (wall.side * BERM_RIDE - target) * wall.along;
      this.#laneNow += (target - this.#laneNow) * Math.min(1, dt * (this.control ? 6 : 3));
      pos.x += Math.sin(yaw) * this.#laneNow;
      pos.z += Math.cos(yaw) * this.#laneNow;
      const up = this.#laneNow * wall.side;
      if (wall.along > 0 && up > 0) {
        lift += bermProfile(up) * wall.along;
        bank = -wall.side * Math.atan2(bermProfile(up + 0.1) - bermProfile(up - 0.1), 0.2) * wall.along;
      }
    } else if (rolling) {
      pos = this.#rollPose.pos.clone();
      yaw = this.#rollPose.yaw;
    } else {
      const park = this.#park;
      const end = route.at(route.length);
      pos = park ? park.pos.clone() : end.pos;
      yaw = park ? park.yaw : -Math.atan2(end.dir.z, end.dir.x);
    }

    const ground = groundTop(pos.x, pos.z);
    this.root.position.set(pos.x, ground + lift, pos.z);

    if (!this.#placed) {
      this.#placed = true;
      this.#yaw = yaw;
    }
    const before = this.#yaw;
    this.#yaw = riding ? this.#yaw + shortest(this.#yaw, yaw) * Math.min(1, dt * 8) : yaw;
    this.root.rotation.y = this.#yaw;

    // Pitch with the slope and the ramp under it; in the air keep the last attitude.
    if (!this.#air_) {
      let rise = 0;
      if (riding) {
        const ahead = route.at(this.#s + 1);
        const behind = route.at(this.#s - 1);
        rise = groundTop(ahead.pos.x, ahead.pos.z) + route.lift(this.#s + 1) - (groundTop(behind.pos.x, behind.pos.z) + route.lift(this.#s - 1));
      } else if (rolling) {
        const f = new THREE.Vector3(Math.cos(this.#yaw), 0, -Math.sin(this.#yaw));
        rise = groundTop(pos.x + f.x, pos.z + f.z) - groundTop(pos.x - f.x, pos.z - f.z);
      }
      const pitch = this.#pitch + (Math.atan2(rise, 2) - this.#pitch) * Math.min(1, dt * 8);
      // Rolling from a steep into a flat (the pitch rising) squashes the suspension; the opposite lets it out.
      if (riding) this.#sagVel += (pitch - this.#pitch) * 40;
      this.#pitch = pitch;
    }
    this.root.rotation.z = riding || rolling ? this.#pitch : 0;
    // Lean into the turn, and bank along a berm's wall.
    const turn = dt > 0 ? shortest(before, this.#yaw) / dt : 0;
    const lean = riding && !this.#air_ && this.#leg !== 'lift' ? Math.max(-0.4, Math.min(0.4, -turn * 0.07 * Math.min(1, this.#speed / 3))) + bank : 0;
    this.#lean += (lean - this.#lean) * Math.min(1, dt * 6);
    this.root.rotation.x = this.#lean;

    // Jump attitude: pivot about the rider's middle.
    const t = this.#airProgress();
    const trick = this.#air_?.trick;
    const ease = t * t * (3 - 2 * t);
    this.#air.position.y = 0.9;
    this.#model.position.y = -0.9;
    this.#air.rotation.set(0, 0, 0);
    this.#bike.rotation.set(0, 0, 0);
    if (trick === 'spin') this.#air.rotation.y = PI * 2 * ease;
    else if (trick === 'backflip') this.#air.rotation.z = PI * 2 * ease;
    else if (trick === 'whip') {
      this.#air.rotation.y = 0.5 * Math.sin(PI * t);
      this.#bike.rotation.z = 1.0 * Math.sin(PI * t);
    } else if (trick === 'tabletop') this.#bike.rotation.z = 1.35 * Math.sin(PI * Math.min(1, t * 1.05)) ** 0.7;
    else if (trick === 'sideflip') this.#air.rotation.x = PI * 2 * ease;
    else if (trick === 'cork') {
      this.#air.rotation.y = PI * 2 * ease;
      this.#air.rotation.x = 0.7 * Math.sin(PI * t);
    }

    // Parked: the bike leans over on its side while its rider is off it.
    const parked = mode === 'stand' || mode === 'goto' || mode === 'return' ? 1 : mode === 'dismount' ? smooth(0, 1, this.#phase) : mode === 'mount' ? 1 - smooth(0, 1, this.#phase) : 0;
    this.#bike.rotation.z += PARK_LEAN * parked;
  }

  /** Take this rider down the jump line from the gate under the player's control; `control` steers it until it reaches the pub. */
  startRun(world: World, control: PlayControl): void {
    this.control = control;
    this.#route = world.routes.jump;
    this.#mode = 'ride';
    this.#roll = null;
    this.#park = null;
    this.#stroll = null;
    this.#air_ = null;
    this.slot = -1;
    this.gapAhead = Infinity;
    this.#s = 0;
    this.#vel = 0;
    this.#laneNow = 0;
    this.#sag = 0;
    this.#sagVel = 0;
    this.#placed = false;
  }

  /** Hand the bike back to its own data. */
  releaseControl(): void {
    this.control = null;
  }

  /** Put the rider off the bike: stepping off or on beside it, or (at the pub) walking between the bike and the door. Needs this frame's matrices. */
  #placePerson(dt: number): void {
    const mode = this.#mode;
    const stroll = this.#stroll;
    if (this.#spot === 'pub' && stroll && (mode === 'goto' || mode === 'stand' || mode === 'return')) {
      const f = mode === 'goto' || mode === 'return' ? smooth(0, 1, this.#phase) : 1;
      const at = stroll.from.clone().lerp(stroll.to, mode === 'return' ? 1 - f : f);
      at.y = groundTop(at.x, at.z);
      // Face where they are heading; at the bar, the door.
      const heading = mode === 'stand' ? new THREE.Vector3(PUB_DOOR.x - at.x, 0, PUB_DOOR.z - at.z) : stroll.to.clone().sub(stroll.from).setY(0);
      if (mode === 'return') heading.negate();
      const here = this.#model.worldToLocal(at.clone());
      const ahead = this.#model.worldToLocal(at.clone().add(heading.normalize()));
      this.#person.position.copy(here);
      this.#personYaw += shortest(this.#personYaw, Math.atan2(ahead.x - here.x, ahead.z - here.z)) * Math.min(1, dt * 8);
      this.#person.rotation.y = this.#personYaw;
    } else {
      const park = mode === 'stand' ? 1 : mode === 'dismount' ? smooth(0, 1, this.#phase) : mode === 'mount' ? 1 - smooth(0, 1, this.#phase) : 0;
      this.#person.position.set(SIDE * park, 0, 0);
      // Step out facing the side they are heading to, then turn back to face the way the bike points.
      const stepping = mode === 'dismount' || mode === 'mount';
      this.#person.rotation.y = stepping ? (-PI / 2) * smooth(0, 0.15, this.#phase) * (1 - smooth(0.85, 1, this.#phase)) : 0;
      this.#personYaw = this.#person.rotation.y;
    }
  }

  #animateBike(dt: number, speed: number, leg: Leg): void {
    const radius = this.#wheelRadius * MODEL_SCALE * this.view.size;
    this.#spin += (speed * dt) / radius;
    for (const w of this.#wheelNodes.rear) w.rotation.x = this.#spin;
    for (const w of this.#wheelNodes.front) w.rotation.x = this.#spin;
    // Pedal on the flat and uphill; coast down the steeps with the cranks level.
    const rolling = this.#mode === 'arrive' || this.#mode === 'depart';
    const pedalling = this.#mode === 'ride' && (leg === 'climb' || leg === 'return' || (leg === 'flow' && this.#pitch > -0.1));
    if (pedalling) this.#pedal += (speed / radius / 1.2) * dt;
    this.#cranks.rotation.x = pedalling || (this.#mode !== 'ride' && !rolling) ? this.#pedal : 0;
    this.#pedals[0].rotation.x = -this.#cranks.rotation.x;
    this.#pedals[1].rotation.x = -this.#cranks.rotation.x;
  }

  #animatePerson(dt: number, time: number): void {
    if (this.#mode === 'ride' || this.#mode === 'arrive' || this.#mode === 'depart') {
      this.#mixer.stopAllAction();
      this.#person.position.set(0, 0, 0);
      this.#person.rotation.y = 0;
      this.#poseOnBike(time);
    } else {
      this.#placePerson(dt);
      this.#mixer.update(dt);
      this.#person.updateWorldMatrix(true, true);
      this.#mug.visible = this.#rest_ === 'beer' && this.#mode === 'stand';
      if (this.#mug.visible) this.#holdBeer(time);
    }
  }

  /** Put the rider on the bike: hips and lean from the stage's pose, hands and feet inverse-kinematically on grips and pedals. */
  #poseOnBike(time: number): void {
    this.#mug.visible = false;
    for (const [bone, q] of this.#rest) bone.quaternion.copy(q);
    const standing = this.#mode === 'ride' && (this.#leg === 'jump' || (this.#leg === 'flow' && this.#pitch < -0.12));
    const pose = standing ? POSES.standing : POSES.seated;
    const bob = standing ? Math.sin(time * 6 + this.#seed) * 0.025 : 0;
    const hips = this.#b('hips');
    hips.position.set((this.#bb.x + pose.hip.x) / this.#personScale, (this.#bb.y + pose.hip.y + bob - 0.1 * this.#sag) / this.#personScale, (this.#bb.z + pose.hip.z) / this.#personScale);
    this.#leanSpine(pose.lean + 0.3 * this.#sag);
    this.root.updateMatrixWorld(true);

    const fwd = this.#model.getWorldDirection(new THREE.Vector3());
    const left = new THREE.Vector3().setFromMatrixColumn(this.#model.matrixWorld, 0).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = MODEL_SCALE * this.view.size;

    this.#legs.forEach((leg, i) => {
      const side = i === 0 ? 1 : -1;
      const pedal = this.#pedals[i]!.getWorldPosition(new THREE.Vector3());
      const target = pedal.addScaledVector(up, 0.095 * this.#personScale * scale);
      const pole = fwd.clone().multiplyScalar(1).addScaledVector(left, side * 0.25).addScaledVector(up, 0.2);
      twoBone(leg.a, leg.b, leg.c, target, pole, leg.l1, leg.l2);
      // Foot flat on the pedal.
      const toe = this.#b(i === 0 ? 'toe_L' : 'toe_R');
      const foot = leg.c;
      swing(foot, toe.getWorldPosition(wb).sub(foot.getWorldPosition(wa)).normalize(), fwd.clone().addScaledVector(up, -0.12).normalize());
    });
    this.#arms.forEach((arm, i) => {
      const side = i === 0 ? 1 : -1;
      const hand = this.#hands[i]!;
      const grip = this.#bike.localToWorld(this.#grips[i]!.clone());
      // Palm on top of the grip, a touch inboard, fingers along the bike: the wrist sits behind the palm.
      const palm = up.clone().multiplyScalar(-1).addScaledVector(left, -side * 0.3).normalize();
      const along = fwd.clone().addScaledVector(palm, -fwd.dot(palm)).normalize();
      const wrist = grip.clone().addScaledVector(palm, -GRIP_RADIUS * scale).addScaledVector(along, -hand.reach);
      const pole = left.clone().multiplyScalar(side * 0.9).addScaledVector(up, -0.4).addScaledVector(fwd, -0.3);
      twoBone(arm.a, arm.b, arm.c, wrist, pole, arm.l1, arm.l2);
      this.#gripHand(hand, palm, along);
    });
  }

  /** Wrap a hand round a grip: turn it so the palm faces `palm` and the fingers point `along`, then curl the fingers about the knuckle line. */
  #gripHand(hand: Hand, palm: THREE.Vector3, along: THREE.Vector3): void {
    const f = middleDir.copy(hand.middle.getWorldPosition(wa)).sub(hand.bone.getWorldPosition(wb)).normalize();
    const t = knuckles.copy(hand.pinky.getWorldPosition(wa)).sub(hand.index.getWorldPosition(wb));
    t.addScaledVector(f, -t.dot(f)).normalize();
    const now = basisNow.makeBasis(f, t, normalNow.crossVectors(f, t));
    const nD = normalWant.copy(palm).multiplyScalar(hand.palm);
    const tD = knucklesWant.crossVectors(nD, along);
    const want = basisWant.makeBasis(along, tD, nD);
    reorient(hand.bone, q1.setFromRotationMatrix(want.multiply(now.transpose())));
    // Curl towards the palm: about the knuckle line, the way that moves the fingertips onto the palm side.
    const axis = knucklesWant.multiplyScalar(-hand.palm);
    for (const finger of hand.fingers) finger.forEach((bone, k) => reorient(bone, q1.setFromAxisAngle(axis, CURL[k]!)));
  }

  /** Tip the spine forward by `lean` radians, and keep the head looking ahead. */
  #leanSpine(lean: number): void {
    const x = new THREE.Vector3(1, 0, 0);
    const turn = (name: string, angle: number) => {
      const b = this.#b(name);
      b.quaternion.copy(this.#rest.get(b)!).multiply(new THREE.Quaternion().setFromAxisAngle(x, angle));
    };
    turn('spine', lean * 0.34);
    turn('spine1', lean * 0.33);
    turn('chest', lean * 0.33);
    turn('neck', -lean * 0.4);
    turn('head', -lean * 0.4);
  }

  /** Beer in the right hand at chest height, raised to the mouth now and then. */
  #holdBeer(time: number): void {
    const arm = this.#arms[1];
    const fwd = this.#person.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().setFromMatrixColumn(this.#person.matrixWorld, 0).normalize().multiplyScalar(-1);
    const scale = MODEL_SCALE * this.view.size * this.#personScale;
    const chest = this.#b('chest').getWorldPosition(new THREE.Vector3());
    const mouth = this.#b('head').getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 0.1 * scale).addScaledVector(new THREE.Vector3(0, 1, 0), -0.03 * scale);
    const hold = chest.clone().addScaledVector(fwd, 0.26 * scale).addScaledVector(new THREE.Vector3(0, 1, 0), -0.14 * scale).addScaledVector(right, 0.1 * scale);
    const sip = Math.max(0, Math.sin(time * 0.7 + this.#seed)) ** 3;
    const target = hold.lerp(mouth, sip);
    const pole = new THREE.Vector3(0, -1, 0).addScaledVector(right, 0.7).addScaledVector(fwd, -0.3);
    twoBone(arm.a, arm.b, arm.c, target, pole, arm.l1, arm.l2);
    const hand = arm.c.getWorldPosition(new THREE.Vector3()).addScaledVector(new THREE.Vector3(0, 1, 0), 0.06 * scale);
    this.#mug.position.copy(this.root.worldToLocal(hand));
    this.#mug.rotation.set(0, 0, -0.5 * sip);
    this.#mug.scale.setScalar(1);
  }

  #dust(dt: number, speed: number, leg: Leg): THREE.Vector3 | null {
    this.#dustClock -= dt;
    if (this.#dustClock > 0 || this.#mode !== 'ride' || speed < 4 || this.#air_ || (leg !== 'flow' && leg !== 'jump')) return null;
    this.#dustClock = 0.07;
    const fwd = this.#model.getWorldDirection(new THREE.Vector3());
    return this.root.position.clone().addScaledVector(fwd, -1.6).setY(this.root.position.y + 0.15);
  }

  #applyText(): void {
    const v = this.view;
    const [name, small] = this.element.children as unknown as [HTMLElement, HTMLElement];
    name.textContent = `${BADGE[v.stage]} ${v.name}`;
    small.textContent = v.stage === 'summit' ? `${v.heat.toFixed(0)}` : ago(Date.now() - v.lastTouched);
    this.element.className = `rider stage-${v.stage}${v.url ? ' has-url' : ''}`;
    this.element.title = `${v.url || v.path}\nheat ${v.heat.toFixed(1)} · ${v.events} events · last touched ${ago(Date.now() - v.lastTouched)} ago`;
  }
}

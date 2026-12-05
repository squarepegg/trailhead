import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { hash32, type ProjectView } from '@viz/core';
import type { Assets, BikeKind } from './assets.ts';
import { addTripleCrown } from './triple-crown.ts';
import { COURSE, groundTop, RAMP, yardSlot, type Leg, type World } from './world.ts';

const DAY = 86_400_000;
const { PI } = Math;

const unit = (s: string): number => hash32(s) / 0xffffffff;
const shortest = (from: number, to: number): number => ((to - from + PI * 3) % (PI * 2)) - PI;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function ago(ms: number): string {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d < 14 ? `${d}d` : d < 90 ? `${Math.round(d / 7)}w` : `${Math.round(d / 30)}mo`;
}


// --- tuning ------------------------------------------------------------
/** World units per second along the loop. */
const SPEED = { climb: 2.7, summit: 2, descent: 6.5, return: 4.2 } as const;
/** Busy repos hustle, dormant ones plod. */
const PACE = { summit: 1.15, climb: 1.0, descent: 0.9, pub: 0.75 } as const;
const MODEL_SCALE = 1.7; // metres to world units: big enough to read from the overview
const PERSON_SCALE = 1.06; // the cyclist is a touch short for this bike
const SIDE = -0.95; // where the rider stands beside the parked bike (model space, -x faces the camera)
const PARK_LEAN = 0.32;
const DISMOUNT_SECONDS = 0.9;
const AIR_SECONDS = 1.0;

type Mode = 'ride' | 'dismount' | 'stand' | 'mount';
type Spot = 'summit' | 'pub';
type Rest = 'view' | 'beer' | 'breather';
type Trick = 'hop' | 'spin' | 'tabletop' | 'backflip' | 'whip';

const TRICKS: Trick[] = ['spin', 'tabletop', 'backflip', 'whip'];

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
  /** Index in the pub yard when parking there. */
  yardIndex = 0;
  /** Distance to the rider ahead on the bike, along the loop; they slow to keep clear of it. */
  gapAhead = Infinity;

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
  readonly #summitSpot: number;

  #current: THREE.AnimationAction | null = null;
  #mode: Mode = 'ride';
  #phase = 1;
  #timer = 0;
  #spot: Spot = 'summit';
  #rest_: Rest = 'view';
  #s = 0;
  #yaw = 0;
  #pitch = 0;
  #speed = 0;
  #placed = false;
  #spin = 0;
  #pedal = 0;
  #dustClock = 0;
  #air_: { lip: number; len: number; trick: Trick } | null = null;
  #laps = 0;
  #leg: Leg = 'climb';

  /** `startProgress` overrides where on the loop the rider begins (default: where its data puts it). */
  constructor(view: ProjectView, assets: Assets, world: World, startProgress = view.progress) {
    this.view = view;
    this.#seed = unit(view.path) * PI * 2;
    this.#pace = 0.85 + unit(view.path + 'pace') * 0.3;
    this.#lane = (unit(view.path + 'lane') - 0.5) * 2.4;
    this.#summitSpot = (unit(view.path + 'spot') - 0.5) * 6;

    // glTF faces +Z; the world's forward is +x.
    this.#model.rotation.y = PI / 2;
    this.#air.add(this.#model);
    this.root.add(this.#air);
    this.root.scale.setScalar(MODEL_SCALE * view.size);
    this.root.rotation.order = 'YZX';

    // Bike: the project's colours on its own materials. Newest repos send the big stuff, so they get the downhill rig.
    const kind: BikeKind = this.#showOff ? 'downhill' : unit(view.path + 'bike') < 0.5 ? 'trail' : 'enduro';
    const spec = assets.bikes[kind];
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

    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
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
  /** Distance along the loop. */
  get distance(): number {
    return this.#s;
  }
  get leg(): Leg {
    return this.#leg;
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

  /** Where the rider begins: at the point on the loop its data puts it, so the opening picture matches the data. */
  #startAt(world: World, progress: number): void {
    const c = world.circuit;
    // Where the data puts it, nudged so riders sharing a stage don't all arrive at the same stop together.
    const jitter = progress >= 1 ? 0 : (unit(this.view.path + 'j') - 0.5) * 0.14;
    this.#s = c.fromProgress(Math.min(0.999, Math.max(0, progress + jitter)));
    this.#laps = Math.floor(unit(this.view.path + 'laps') * 4);
    if (this.#s >= c.marks.descentEnd - 0.01) {
      // Already at the pub: linger a random while so the yard doesn't all leave together.
      this.#spot = 'pub';
      this.#beginStand(unit(this.view.path + 'linger') * 14);
      this.#mode = 'stand';
      this.#phase = 1;
      this.#play('idle');
    }
  }

  #beginStand(extra = 0): void {
    this.#rest_ = this.#spot === 'summit' ? 'view' : this.view.stage === 'summit' ? 'beer' : 'breather';
    const base = { view: 2.5, beer: 10, breather: 1.5 }[this.#rest_];
    this.#timer = base + extra + unit(this.view.path + this.#laps) * (this.#rest_ === 'beer' ? 3 : 1) + unit(this.view.path + this.#laps + 'wait') * 9;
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
    const c = world.circuit;
    const stage = this.view.stage;
    const trailLeg = c.legAt(this.#s);
    this.#leg = trailLeg;
    let speed = 0;
    let lift = 0;

    if (this.#mode === 'ride') {
      // Riders ahead set the pace: no one rides up the back of the rider in front, so the field spreads out.
      const room = Math.min(1, Math.max(0.3, (this.gapAhead - 5) / 9));
      speed = SPEED[trailLeg] * COURSE * PACE[stage] * this.#pace * (this.#showOff && trailLeg === 'descent' ? 1.08 : 1) * room;
      const prev = this.#s;
      this.#s += speed * dt;
      let crossedPrev = prev;
      if (this.#s >= c.length) {
        this.#s -= c.length;
        crossedPrev -= c.length;
        this.#laps++;
      }
      if (crossedPrev < c.marks.summitMid && this.#s >= c.marks.summitMid) this.#startRest('summit', c.marks.summitMid);
      else if (crossedPrev < c.marks.descentEnd && this.#s >= c.marks.descentEnd) this.#startRest('pub', c.marks.descentEnd);
      else this.#updateAir(prev, c, speed);
      lift = this.#airHeight(c);
    } else {
      this.#advanceRest(dt);
    }

    this.#speed = speed;
    this.#place(c, dt, lift);
    this.#animateBike(dt, speed, trailLeg);
    this.root.updateMatrixWorld(true);
    this.#animatePerson(dt, time);
    return this.#dust(dt, speed, trailLeg);
  }

  #startRest(spot: Spot, at: number): void {
    this.#s = at;
    this.#spot = spot;
    this.#air_ = null;
    this.#mode = 'dismount';
    this.#phase = 0;
    this.#beginStand();
    this.#play('walk');
  }

  #advanceRest(dt: number): void {
    if (this.#mode === 'dismount' || this.#mode === 'mount') {
      this.#phase = Math.min(1, this.#phase + dt / DISMOUNT_SECONDS);
      if (this.#phase >= 1) {
        if (this.#mode === 'dismount') {
          this.#mode = 'stand';
          this.#play(this.#rest_ === 'view' ? 'look_around' : 'idle');
        } else {
          this.#mode = 'ride';
          this.#mixer.stopAllAction();
          this.#current = null;
        }
      }
    } else if (this.#mode === 'stand') {
      if (this.#timer === 0) this.#play(this.#rest_ === 'view' ? 'look_around' : 'idle');
      this.#timer -= dt;
      if (this.#timer <= 0) {
        this.#mode = 'mount';
        this.#phase = 0;
        this.#play('walk');
      }
    }
  }

  /** Start an air time when passing a kicker's lip. Everyone gets a hop; the newest repos get tricks. */
  #updateAir(prev: number, c: World['circuit'], speed: number): void {
    if (this.#air_) {
      if (this.#s >= this.#air_.lip + this.#air_.len) this.#air_ = null;
      return;
    }
    for (const [k, lip] of c.marks.kickers.entries()) {
      if (prev < lip && this.#s >= lip) {
        const trick: Trick = this.#showOff ? TRICKS[(this.#laps + k + Math.floor(this.#seed * 3)) % TRICKS.length]! : 'hop';
        this.#air_ = { lip, len: speed * AIR_SECONDS, trick };
      }
    }
  }

  #airProgress(): number {
    return this.#air_ ? Math.min(1, Math.max(0, (this.#s - this.#air_.lip) / this.#air_.len)) : 0;
  }

  /** Height above the ground from the kicker ramp and the arc of a jump. */
  #airHeight(c: World['circuit']): number {
    if (!this.#air_) return c.rampLift(this.#s);
    const t = this.#airProgress();
    const peak = this.#air_.trick === 'hop' ? 0.8 : 3.8;
    return RAMP.height * (1 - t) + 4 * peak * t * (1 - t);
  }

  #place(c: World['circuit'], dt: number, lift: number): void {
    const { pos, dir } = c.at(this.#s);
    const normalX = -dir.z;
    const normalZ = dir.x;
    const resting = this.#mode !== 'ride';
    let yaw = -Math.atan2(dir.z, dir.x);
    let lane = this.#lane;

    if (resting && this.#spot === 'summit') lane = this.#summitSpot;
    pos.x += normalX * lane;
    pos.z += normalZ * lane;

    if (resting && this.#spot === 'pub') {
      yaw = 0; // facing the pub
      const slot = yardSlot(this.yardIndex);
      // Ride into the yard on the way in, roll back to the door on the way out.
      const f = this.#mode === 'dismount' ? smooth(0, 1, this.#phase) : this.#mode === 'mount' ? 1 - smooth(0, 1, this.#phase) : 1;
      pos.x += (slot.x - pos.x) * f;
      pos.z += (slot.z - pos.z) * f;
    }

    const ground = groundTop(pos.x, pos.z);
    this.root.position.set(pos.x, ground + lift, pos.z);

    if (!this.#placed) {
      this.#placed = true;
      this.#yaw = yaw;
    }
    this.#yaw += shortest(this.#yaw, yaw) * Math.min(1, dt * 6);
    this.root.rotation.y = this.#yaw;

    // Pitch with the slope; in the air keep the last attitude.
    if (!this.#air_) {
      const ahead = c.at(this.#s + 1).pos;
      const behind = c.at(this.#s - 1).pos;
      const slope = Math.atan2(groundTop(ahead.x, ahead.z) - groundTop(behind.x, behind.z), 2);
      this.#pitch += (slope - this.#pitch) * Math.min(1, dt * 8);
    }
    this.root.rotation.z = resting ? 0 : this.#pitch;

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

    // Parked: the bike leans over and the rider stands beside it.
    const park = this.#mode === 'stand' ? 1 : this.#mode === 'dismount' ? smooth(0, 1, this.#phase) : this.#mode === 'mount' ? 1 - smooth(0, 1, this.#phase) : 0;
    this.#bike.rotation.z += PARK_LEAN * park;
    this.#person.position.set(SIDE * park, 0, 0);
    // Walk out facing the side they are heading to, then turn back to face the way the bike points.
    const walking = this.#mode === 'dismount' || this.#mode === 'mount';
    this.#person.rotation.y = walking ? (-PI / 2) * smooth(0, 0.15, this.#phase) * (1 - smooth(0.85, 1, this.#phase)) : 0;
  }

  #animateBike(dt: number, speed: number, leg: Leg): void {
    const radius = 0.37 * MODEL_SCALE * this.view.size;
    this.#spin += (speed * dt) / radius;
    for (const w of this.#wheelNodes.rear) w.rotation.x = this.#spin;
    for (const w of this.#wheelNodes.front) w.rotation.x = this.#spin;
    const climbing = this.#mode === 'ride' && leg === 'climb';
    if (climbing) this.#pedal += dt * 6;
    this.#cranks.rotation.x = climbing || this.#mode !== 'ride' ? this.#pedal : 0;
    this.#pedals[0].rotation.x = -this.#cranks.rotation.x;
    this.#pedals[1].rotation.x = -this.#cranks.rotation.x;
  }

  #animatePerson(dt: number, time: number): void {
    if (this.#mode === 'ride') {
      this.#mixer.stopAllAction();
      this.#poseOnBike(time);
    } else {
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
    const standing = this.#leg === 'descent';
    const pose = standing ? POSES.standing : POSES.seated;
    const bob = standing ? Math.sin(time * 6 + this.#seed) * 0.025 : 0;
    const hips = this.#b('hips');
    hips.position.set((this.#bb.x + pose.hip.x) / this.#personScale, (this.#bb.y + pose.hip.y + bob) / this.#personScale, (this.#bb.z + pose.hip.z) / this.#personScale);
    this.#leanSpine(pose.lean);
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
    if (this.#dustClock > 0 || this.#mode !== 'ride' || speed < 4 || this.#air_ || leg === 'return') return null;
    this.#dustClock = 0.07;
    const fwd = this.#model.getWorldDirection(new THREE.Vector3());
    return this.root.position.clone().addScaledVector(fwd, -1.6).setY(this.root.position.y + 0.15);
  }

  #applyText(): void {
    const v = this.view;
    const [name, small] = this.element.children as unknown as [HTMLElement, HTMLElement];
    name.textContent = v.name;
    small.textContent = v.stage === 'summit' ? `${v.heat.toFixed(0)}` : ago(Date.now() - v.lastTouched);
    this.element.className = `rider stage-${v.stage}${v.url ? ' has-url' : ''}`;
    this.element.title = `${v.url || v.path}\nheat ${v.heat.toFixed(1)} · ${v.events} events · last touched ${ago(Date.now() - v.lastTouched)} ago`;
  }
}

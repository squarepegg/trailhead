import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { hash32, type ProjectView } from '@viz/core';
import { groundTop, PUB_DOOR, type World } from './world.ts';

const DAY = 86_400_000;

/** A point in the bike's side-on plane: x forward, y up. */
type V = readonly [number, number];

const BOX = new THREE.BoxGeometry(1, 1, 1);
const TIRE = new THREE.CylinderGeometry(0.5, 0.5, 0.17, 14);
const RIM = new THREE.CylinderGeometry(0.36, 0.36, 0.2, 14);
const mat = (color: number) => new THREE.MeshLambertMaterial({ color });
const BLACK = mat(0x181818);
const STEEL = mat(0xb8bcc4);
const SKIN = mat(0xf1c27d);
const PANTS = mat(0x2b2f3a);
const SHOE = mat(0x111111);
const BEER = mat(0xf2b632);
const FOAM = mat(0xffffff);
const SPOKE = new THREE.MeshBasicMaterial({ color: 0xdddddd });

const unit = (s: string): number => hash32(s) / 0xffffffff;
const shortest = (from: number, to: number): number => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

function ago(ms: number): string {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d < 14 ? `${d}d` : d < 90 ? `${Math.round(d / 7)}w` : `${Math.round(d / 30)}mo`;
}

/** Slot in the pub yard: a 5x8 grid in front of the door, filled in path order. */
function yardSlot(i: number): THREE.Vector3 {
  const col = i % 5;
  const row = Math.floor(i / 5) % 8;
  return new THREE.Vector3(PUB_DOOR.x - col * 3.2, 0, 3.5 + row * 2.3);
}

/** A box stretched between two side-view points: the building block of frame, limbs and torso. */
function strut(parent: THREE.Object3D, material: THREE.Material, thick: number, depth: number, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(BOX, material);
  m.scale.set(1, thick, depth);
  m.position.z = z;
  parent.add(m);
  return m;
}

function place(m: THREE.Mesh, a: V, b: V): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  m.position.x = (a[0] + b[0]) / 2;
  m.position.y = (a[1] + b[1]) / 2;
  m.scale.x = Math.hypot(dx, dy) + 0.05; // overlap joints so no gaps show
  m.rotation.z = Math.atan2(dy, dx);
}

/** Two-link IK with the knee pointing forward. */
function knee(hip: V, foot: V, l1: number, l2: number): V {
  const dx = foot[0] - hip[0];
  const dy = foot[1] - hip[1];
  const d = Math.min(Math.hypot(dx, dy), l1 + l2 - 0.001) || 0.001;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dx / Math.hypot(dx, dy);
  const uy = dy / Math.hypot(dx, dy);
  return [hip[0] + ux * a - uy * h, hip[1] + uy * a + ux * h];
}

// Bike geometry (side view).
const R_HUB: V = [-0.8, 0.5];
const F_HUB: V = [0.8, 0.5];
const BB: V = [-0.05, 0.55];
const SEAT: V = [-0.3, 1.25];
const HEAD_TOP: V = [0.55, 1.22];
const HEAD_LOW: V = [0.5, 1.0];
const BARS: V = [0.52, 1.36];
const CRANK_LEN = 0.34;
const LEG = 0.62;

interface Pose {
  hip: V;
  shoulder: V;
  footA: V;
  footB: V;
  handA: V;
  handB: V;
}

/** One project, drawn as a voxel mountain biker whose behaviour reflects its stage. */
export class Rider {
  readonly root = new THREE.Group();
  readonly element = document.createElement('div');
  view: ProjectView;
  /** Index in the pub yard when parked there. */
  yardIndex = 0;

  readonly #bike = new THREE.Group();
  readonly #person = new THREE.Group();
  readonly #wheels: THREE.Group[] = [];
  readonly #crank = new THREE.Group();
  readonly #head = new THREE.Group();
  readonly #mug = new THREE.Group();
  readonly #torso: THREE.Mesh;
  readonly #pack: THREE.Mesh;
  readonly #legs: { thigh: THREE.Mesh; shin: THREE.Mesh; shoe: THREE.Mesh; arm: THREE.Mesh }[] = [];
  readonly #seed: number;
  #shown: number;
  #yaw = 0;
  #y = 0;
  #placed = false;
  #spin = 0;
  #pedal = 0;
  #dustClock = 0;

  constructor(view: ProjectView) {
    this.view = view;
    this.#shown = view.progress;
    this.#seed = unit(view.path) * Math.PI * 2;
    this.root.add(this.#bike, this.#person);

    const h = view.hue / 360;
    const frame = mat(new THREE.Color().setHSL(h, 0.75, 0.5).getHex());
    const jersey = mat(new THREE.Color().setHSL((h + 0.08) % 1, 0.65, 0.58).getHex());
    const helmet = mat(new THREE.Color().setHSL(h, 0.85, 0.35).getHex());

    // Wheels: tyre, lighter rim, two crossed spokes so the spin is visible.
    for (const hub of [R_HUB, F_HUB]) {
      const pivot = new THREE.Group();
      pivot.position.set(hub[0], hub[1], 0);
      for (const [geo, m] of [[TIRE, BLACK], [RIM, STEEL]] as const) {
        const disc = new THREE.Mesh(geo, m);
        disc.rotation.x = Math.PI / 2;
        pivot.add(disc);
      }
      for (const rot of [0, Math.PI / 2]) {
        const spoke = new THREE.Mesh(BOX, SPOKE);
        spoke.scale.set(0.72, 0.035, 0.22);
        spoke.rotation.z = rot;
        pivot.add(spoke);
      }
      this.#bike.add(pivot);
      this.#wheels.push(pivot);
    }

    // Frame: diamond, chain/seat stays and a fat suspension fork.
    const tube = (a: V, b: V, m: THREE.Material, t = 0.1, z = 0) => place(strut(this.#bike, m, t, t, z), a, b);
    tube(BB, SEAT, frame);
    tube(SEAT, HEAD_TOP, frame);
    tube(BB, HEAD_LOW, frame, 0.14);
    tube(HEAD_LOW, HEAD_TOP, frame, 0.14);
    for (const z of [-0.1, 0.1]) {
      tube(BB, R_HUB, frame, 0.07, z);
      tube(SEAT, R_HUB, frame, 0.07, z);
      tube([HEAD_LOW[0] + 0.02, HEAD_LOW[1] + 0.05], F_HUB, BLACK, 0.1, z);
    }
    tube(HEAD_TOP, BARS, BLACK, 0.08);
    tube([-0.33, 1.2], [-0.37, 1.34], BLACK, 0.07);
    place(strut(this.#bike, BLACK, 0.1, 0.24), [-0.6, 1.36], [-0.2, 1.36]); // saddle
    const bar = strut(this.#bike, BLACK, 0.07, 0.72);
    bar.scale.x = 0.09;
    bar.position.set(BARS[0], BARS[1], 0);

    // Cranks: a rotating group with an arm and pedal on each side.
    this.#crank.position.set(BB[0], BB[1], 0);
    for (const side of [1, -1]) {
      const arm = strut(this.#crank, STEEL, 0.06, 0.06, side * 0.14);
      place(arm, [0, 0], [CRANK_LEN * side, 0]);
      const pedal = strut(this.#crank, BLACK, 0.05, 0.2, side * 0.2);
      pedal.scale.x = 0.26;
      pedal.position.x = CRANK_LEN * side;
    }
    this.#bike.add(this.#crank);

    // Rider.
    this.#torso = strut(this.#person, jersey, 0.4, 0.5);
    this.#pack = strut(this.#person, mat(0x34495e), 0.5, 0.36);
    for (const z of [-0.17, 0.17]) {
      this.#legs.push({
        thigh: strut(this.#person, PANTS, 0.22, 0.2, z),
        shin: strut(this.#person, PANTS, 0.17, 0.17, z),
        shoe: strut(this.#person, SHOE, 0.13, 0.17, z),
        arm: strut(this.#person, jersey, 0.14, 0.14, z * 1.55),
      });
    }
    for (const leg of this.#legs) leg.shoe.scale.x = 0.34;
    const face = strut(this.#head, SKIN, 0.34, 0.34);
    face.scale.x = 0.34;
    const shell = strut(this.#head, helmet, 0.2, 0.42);
    shell.scale.x = 0.44;
    shell.position.set(-0.02, 0.2, 0);
    const visor = strut(this.#head, helmet, 0.05, 0.4);
    visor.scale.x = 0.2;
    visor.position.set(0.28, 0.17, 0);
    const goggles = strut(this.#head, BLACK, 0.12, 0.38);
    goggles.scale.x = 0.08;
    goggles.position.set(0.19, 0.06, 0);
    this.#person.add(this.#head);

    const cup = strut(this.#mug, BEER, 0.3, 0.2);
    cup.scale.x = 0.2;
    const foam = strut(this.#mug, FOAM, 0.08, 0.22);
    foam.scale.x = 0.22;
    foam.position.y = 0.19;
    this.#person.add(this.#mug);

    const anchor = new THREE.Object3D();
    anchor.position.y = 3.2;
    this.root.add(anchor);
    anchor.add(new CSS2DObject(this.element));
    this.element.className = 'rider';
    this.element.style.setProperty('--hue', String(view.hue));
    this.element.append(document.createElement('b'), document.createElement('small'));
    this.element.addEventListener('click', () => {
      if (this.view.url) window.open(this.view.url, '_blank', 'noopener');
    });
    this.#applyText();

    this.root.scale.setScalar(view.size * 1.35);
  }

  setView(view: ProjectView): void {
    this.view = view;
    this.#applyText();
  }

  /** Dust is requested by returning a world position to puff at, or null. */
  update(dt: number, time: number, world: World): THREE.Vector3 | null {
    const stage = this.view.stage;
    const diff = this.view.progress - this.#shown;
    const moving = Math.abs(diff) > 0.0015;
    if (moving) {
      const step = (diff > 0 ? 0.09 : 0.22) * dt;
      this.#shown += Math.sign(diff) * Math.min(Math.abs(diff), step);
    }

    const { pos, yaw, dir } = this.#target(Math.sign(diff) < 0 && moving ? Math.PI : 0, world);
    if (!this.#placed) {
      this.#placed = true;
      this.#y = pos.y;
      this.#yaw = yaw;
    }
    this.root.position.x = pos.x;
    this.root.position.z = pos.z;
    this.#y += (pos.y - this.#y) * Math.min(1, dt * 8);
    this.root.position.y = this.#y;
    this.#yaw += shortest(this.#yaw, yaw) * Math.min(1, dt * 6);
    this.root.rotation.y = this.#yaw;

    const t = time + this.#seed;
    let spinRate = 0;
    if (stage === 'climb') spinRate = 4;
    else if (stage === 'descent') spinRate = moving ? 10 : 2.5;
    this.#spin += dt * spinRate;
    for (const w of this.#wheels) w.rotation.z = -this.#spin;
    if (stage === 'climb') this.#pedal += dt * 5;
    this.#crank.rotation.z = stage === 'climb' ? this.#pedal : 0;

    this.#applyPose(this.#poseFor(stage, t));
    return this.#dust(dt, stage, moving, pos, dir);
  }

  #poseFor(stage: ProjectView['stage'], t: number): Pose {
    const grip: V = [BARS[0], BARS[1]];
    const pedalAt = (a: number): V => [BB[0] + Math.cos(a) * CRANK_LEN, BB[1] + Math.sin(a) * CRANK_LEN];
    switch (stage) {
      case 'climb': {
        const a = this.#pedal;
        return { hip: [-0.34, 1.32 + Math.abs(Math.sin(t * 5)) * 0.03], shoulder: [0.04, 2.02], footA: pedalAt(a), footB: pedalAt(a + Math.PI), handA: grip, handB: grip };
      }
      case 'descent':
        // Out of the saddle, weight back, pedals level.
        return { hip: [-0.38, 1.5 + Math.sin(t * 3) * 0.04], shoulder: [0.16, 2.08], footA: pedalAt(0), footB: pedalAt(Math.PI), handA: grip, handB: grip };
      case 'summit':
        // Feet down, one hand shading the eyes.
        return { hip: [-0.25, 1.25], shoulder: [-0.22, 2.05 + Math.sin(t * 1.2) * 0.02], footA: [0.1, 0.06], footB: [-0.5, 0.06], handA: [0.1, 2.52], handB: [-0.45, 1.4] };
      case 'pub':
        return {
          hip: [-0.1, 1.22],
          shoulder: [-0.08, 2.02 + Math.sin(t * 1.8) * 0.02],
          footA: [0.15, 0.06],
          footB: [-0.3, 0.06],
          handA: [0.3, 1.55 + Math.max(0, Math.sin(t * 0.9)) * 0.5], // sip
          handB: [-0.2, 1.3],
        };
    }
  }

  #applyPose(p: Pose): void {
    const pub = this.view.stage === 'pub';
    const summit = this.view.stage === 'summit';
    this.#person.position.z = pub ? 1.25 : 0;
    this.#bike.rotation.x = pub ? -0.42 : 0;

    place(this.#torso, p.hip, p.shoulder);
    const mid: V = [(p.hip[0] + p.shoulder[0]) / 2 - 0.26, (p.hip[1] + p.shoulder[1]) / 2 + 0.05];
    this.#pack.position.set(mid[0], mid[1], 0);
    this.#pack.scale.x = 0.3;

    const ux = p.shoulder[0] - p.hip[0];
    const uy = p.shoulder[1] - p.hip[1];
    const len = Math.hypot(ux, uy);
    this.#head.position.set(p.shoulder[0] + (ux / len) * 0.3 + 0.04, p.shoulder[1] + (uy / len) * 0.3, 0);
    this.#head.rotation.y = summit ? Math.sin(this.#seed + performance.now() / 1400) * 0.9 : 0;

    const feet = [p.footA, p.footB];
    const hands = [p.handA, p.handB];
    this.#legs.forEach((leg, i) => {
      const foot = feet[i]!;
      const k = knee(p.hip, foot, LEG, LEG);
      place(leg.thigh, p.hip, k);
      place(leg.shin, k, foot);
      leg.shoe.position.set(foot[0] + 0.08, foot[1], leg.shoe.position.z);
      leg.shoe.rotation.z = 0;
      place(leg.arm, p.shoulder, hands[i]!);
    });

    this.#mug.visible = pub;
    this.#mug.position.set(p.handA[0] + 0.05, p.handA[1] + 0.12, 0.26);
  }

  #dust(dt: number, stage: ProjectView['stage'], moving: boolean, pos: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null {
    this.#dustClock -= dt;
    if (this.#dustClock > 0 || (stage !== 'descent' && !moving)) return null;
    this.#dustClock = moving ? 0.08 : 0.9 + (Math.sin(this.#seed * 7) + 1);
    return pos.clone().addScaledVector(dir, -1.1).setY(this.#y + 0.2);
  }

  #applyText(): void {
    const v = this.view;
    const [name, small] = this.element.children as unknown as [HTMLElement, HTMLElement];
    name.textContent = v.name;
    small.textContent = v.stage === 'summit' ? `${v.heat.toFixed(0)}` : ago(Date.now() - v.lastTouched);
    this.element.className = `rider stage-${v.stage}${v.url ? ' has-url' : ''}`;
    this.element.title = `${v.url || v.path}\nheat ${v.heat.toFixed(1)} · ${v.events} events · last touched ${ago(Date.now() - v.lastTouched)} ago`;
  }

  /** Where the rider belongs at the currently shown progress. `extraYaw` flips them when pushing back uphill. */
  #target(extraYaw: number, world: World): { pos: THREE.Vector3; yaw: number; dir: THREE.Vector3 } {
    const { pos, dir } = world.trailAt(this.#shown);
    const stage = this.view.stage;

    const lateral = (unit(this.view.path + 'l') - 0.5) * (stage === 'summit' ? 1.6 : 1.2);
    pos.x += -dir.z * lateral;
    pos.z += dir.x * lateral;

    let yaw = -Math.atan2(dir.z, dir.x) + extraYaw;
    if (stage === 'summit') yaw = -Math.atan2(0.4, 1); // side-on, gazing down the valley
    if (stage === 'pub') {
      const f = Math.min(1, Math.max(0, (this.#shown - 0.96) / 0.04));
      const slot = yardSlot(this.yardIndex);
      pos.x += (slot.x - pos.x) * f;
      pos.z += (slot.z - pos.z) * f;
      yaw = 0; // facing the pub
    }
    pos.y = groundTop(pos.x, pos.z);
    return { pos, yaw, dir };
  }
}

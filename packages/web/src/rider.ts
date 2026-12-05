import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hash32, SEGMENTS, type ProjectView } from '@viz/core';
import { groundTop, PUB_DOOR, type World } from './world.ts';

const DAY = 86_400_000;

/** A point in the bike's side-on plane: x forward, y up. */
type V = readonly [number, number];

// --- shared geometry and materials -------------------------------------
const CYL = new THREE.CylinderGeometry(1, 1, 1, 16); // unit tube; scaled per use
const BALL = new THREE.SphereGeometry(1, 14, 10);
const TIRE = new THREE.TorusGeometry(0.45, 0.07, 10, 36);
const RIM = new THREE.TorusGeometry(0.375, 0.016, 6, 36);
const ROTOR = new THREE.CylinderGeometry(0.1, 0.1, 0.008, 18).rotateX(Math.PI / 2);
const SPOKES = (() => {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.035, 0.035, 0.12, 12).rotateX(Math.PI / 2)];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const spoke = new THREE.CylinderGeometry(0.004, 0.004, 0.38, 4).translate(0, 0.19, 0);
    spoke.rotateZ(a);
    spoke.translate(0, 0, i % 2 ? 0.02 : -0.02);
    parts.push(spoke);
  }
  return mergeGeometries(parts)!;
})();
const SADDLE = new RoundedBoxGeometry(0.36, 0.06, 0.15, 2, 0.025);
const PEDAL = new RoundedBoxGeometry(0.14, 0.03, 0.1, 2, 0.01);
const SHOE = new RoundedBoxGeometry(0.28, 0.1, 0.11, 3, 0.04);
const PACK = new RoundedBoxGeometry(0.2, 0.36, 0.3, 3, 0.07);
const VISOR = new RoundedBoxGeometry(0.2, 0.025, 0.22, 2, 0.01);
const GOGGLES = new RoundedBoxGeometry(0.06, 0.09, 0.27, 2, 0.025);
const HELMET = new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.62);

const std = (color: number, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const RUBBER = std(0x161616, 0.95);
const STEEL = std(0xc9ccd2, 0.3, 0.9);
const BLACK = std(0x1b1b1f, 0.5, 0.3);
const GOLD = std(0xd4a72c, 0.3, 0.8);
const SKIN = std(0xe9b98a, 0.7);
const PANTS = std(0x272b36, 0.8);
const GLOVE = std(0x1d1d20, 0.8);
const PACKMAT = std(0x2f4358, 0.8);
const LENS = new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.6, emissive: 0x1a2a3a });
const BEER = std(0xf2b632, 0.3);
const FOAM = std(0xffffff, 0.9);

const unit = (s: string): number => hash32(s) / 0xffffffff;
const shortest = (from: number, to: number): number => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function ago(ms: number): string {
  const d = Math.floor(ms / DAY);
  return d <= 0 ? 'today' : d < 14 ? `${d}d` : d < 90 ? `${Math.round(d / 7)}w` : `${Math.round(d / 30)}mo`;
}

/** Slot in the pub yard: a 5x8 grid in front of the door, filled in path order. */
function yardSlot(i: number): THREE.Vector3 {
  const col = i % 5;
  const row = Math.floor(i / 5) % 8;
  return new THREE.Vector3(PUB_DOOR.x - 1 - col * 2.5, 0, 1.5 + row * 2.1);
}

/** A straight tube stretched between two side-view points. Used for frame, limbs and torso. */
class Tube {
  readonly mesh: THREE.Mesh;
  constructor(parent: THREE.Object3D, material: THREE.Material, radius: number, z = 0) {
    this.mesh = new THREE.Mesh(CYL, material);
    this.mesh.scale.set(radius, 1, radius);
    this.mesh.position.z = z;
    parent.add(this.mesh);
  }
  set(a: V, b: V): void {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const m = this.mesh;
    m.position.x = (a[0] + b[0]) / 2;
    m.position.y = (a[1] + b[1]) / 2;
    m.scale.y = Math.hypot(dx, dy);
    m.rotation.z = Math.atan2(dy, dx) - Math.PI / 2;
  }
}

class Ball {
  readonly mesh: THREE.Mesh;
  constructor(parent: THREE.Object3D, material: THREE.Material, radius: number, z = 0) {
    this.mesh = new THREE.Mesh(BALL, material);
    this.mesh.scale.setScalar(radius);
    this.mesh.position.z = z;
    parent.add(this.mesh);
  }
  set(p: V): void {
    this.mesh.position.x = p[0];
    this.mesh.position.y = p[1];
  }
}

/** Two-link IK. `sign` +1 bends the middle joint forward/up (knees), -1 backward/down (elbows). */
function joint(a: V, b: V, l1: number, l2: number, sign: 1 | -1): V {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dist = Math.hypot(dx, dy) || 0.001;
  const d = Math.min(dist, l1 + l2 - 0.001);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const ux = dx / dist;
  const uy = dy / dist;
  return [a[0] + ux * along - uy * off * sign, a[1] + uy * along + ux * off * sign];
}

// Bike geometry (side view).
const R_HUB: V = [-0.82, 0.52];
const F_HUB: V = [0.82, 0.52];
const BB: V = [-0.02, 0.56];
const SEAT: V = [-0.3, 1.22];
const HEAD_TOP: V = [0.56, 1.18];
const HEAD_LOW: V = [0.5, 0.98];
const BARS: V = [0.58, 1.34];
const CRANK_LEN = 0.17;
const LEG = 0.62;
const ARM = 0.46;

interface Pose {
  hip: V;
  shoulder: V;
  footA: V;
  footB: V;
  handA: V;
  handB: V;
}

/** Lap behaviour: how far down (or up) its own stretch of trail a rider rolls before looping, and how fast, in progress units. */
const LAPS = {
  climb: { span: 0.07, speed: 0.0125 },
  descent: { span: 0.17, speed: 0.05 },
} as const;
const FADE = 0.1; // fraction of a lap spent fading in and out

/** One project, drawn as a mountain biker whose behaviour reflects its stage. */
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
  readonly #mug = new THREE.Group();
  readonly #head = new THREE.Group();
  readonly #torso: Tube;
  readonly #hipBall: Ball;
  readonly #shoulderBall: Ball;
  readonly #pack: THREE.Mesh;
  readonly #limbs: { thigh: Tube; shin: Tube; knee: Ball; shoe: THREE.Mesh; upper: Tube; fore: Tube; elbow: Ball; glove: Ball }[] = [];
  readonly #seed: number;
  #shown: number;
  #lap: number;
  #yaw = 0;
  #y = 0;
  #placed = false;
  #spin = 0;
  #pedal = 0;
  #dustClock = 0;
  #fade = 1;

  constructor(view: ProjectView) {
    this.view = view;
    this.#shown = view.progress;
    this.#seed = unit(view.path) * Math.PI * 2;
    this.#lap = unit(view.path + 'lap');
    this.root.add(this.#bike, this.#person);

    const h = view.hue / 360;
    const hsl = (hh: number, s: number, l: number) => new THREE.Color().setHSL(((hh % 1) + 1) % 1, s, l).getHex();
    const frame = std(hsl(h, 0.8, 0.48), 0.35, 0.35);
    const jersey = std(hsl(h + 0.08, 0.65, 0.58), 0.75);
    const helmet = std(hsl(h, 0.85, 0.36), 0.4, 0.1);

    // Wheels: rubber tyre, metal rim, 24 spokes, hub and disc rotor.
    for (const hub of [R_HUB, F_HUB]) {
      const pivot = new THREE.Group();
      pivot.position.set(hub[0], hub[1], 0);
      pivot.add(new THREE.Mesh(TIRE, RUBBER), new THREE.Mesh(RIM, STEEL), new THREE.Mesh(SPOKES, STEEL));
      const rotor = new THREE.Mesh(ROTOR, STEEL);
      rotor.position.z = 0.045;
      pivot.add(rotor);
      this.#bike.add(pivot);
      this.#wheels.push(pivot);
    }

    // Frame: diamond, with chain/seat stays, a shock and a suspension fork.
    const tube = (a: V, b: V, r: number, m: THREE.Material = frame, z = 0) => new Tube(this.#bike, m, r, z).set(a, b);
    const node = (p: V, r: number, m: THREE.Material = frame, z = 0) => new Ball(this.#bike, m, r, z).set(p);
    tube(BB, SEAT, 0.026);
    tube(SEAT, HEAD_TOP, 0.028);
    tube(BB, HEAD_LOW, 0.04);
    tube(HEAD_LOW, HEAD_TOP, 0.042);
    for (const p of [BB, SEAT, HEAD_TOP, HEAD_LOW]) node(p, 0.04);
    for (const z of [-0.075, 0.075]) {
      tube(BB, R_HUB, 0.016, frame, z);
      tube([-0.31, 1.18], R_HUB, 0.014, frame, z);
      const crownTop: V = [HEAD_LOW[0] + 0.015, HEAD_LOW[1] + 0.03];
      tube(crownTop, [F_HUB[0] - 0.02, F_HUB[1] + 0.3], 0.02, BLACK, z); // stanchion
      tube([F_HUB[0] - 0.02, F_HUB[1] + 0.3], F_HUB, 0.026, GOLD, z); // lower leg
    }
    tube([-0.18, 0.82], [-0.5, 0.58], 0.03, GOLD, 0); // rear shock
    tube(HEAD_TOP, BARS, 0.03, BLACK); // stem
    const bar = new THREE.Mesh(CYL, BLACK);
    bar.scale.set(0.016, 0.72, 0.016);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(BARS[0], BARS[1], 0);
    this.#bike.add(bar);
    for (const z of [-0.3, 0.3]) {
      const grip = new THREE.Mesh(CYL, RUBBER);
      grip.scale.set(0.024, 0.1, 0.024);
      grip.rotation.x = Math.PI / 2;
      grip.position.set(BARS[0], BARS[1], z);
      this.#bike.add(grip);
    }
    const saddle = new THREE.Mesh(SADDLE, BLACK);
    saddle.position.set(-0.42, 1.33, 0);
    this.#bike.add(saddle);
    tube([-0.33, 1.2], [-0.38, 1.31], 0.02, STEEL);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 20).rotateX(Math.PI / 2), STEEL);
    ring.position.set(BB[0], BB[1], 0.06);
    this.#bike.add(ring);

    // Cranks: arm and pedal on each side, rotating together.
    this.#crank.position.set(BB[0], BB[1], 0);
    for (const side of [1, -1]) {
      new Tube(this.#crank, STEEL, 0.016, side * 0.1).set([0, 0], [CRANK_LEN * side, 0]);
      const pedal = new THREE.Mesh(PEDAL, BLACK);
      pedal.position.set(CRANK_LEN * side, 0, side * 0.15);
      this.#crank.add(pedal);
    }
    this.#bike.add(this.#crank);

    // Rider.
    this.#torso = new Tube(this.#person, jersey, 0.16);
    this.#hipBall = new Ball(this.#person, PANTS, 0.162);
    this.#shoulderBall = new Ball(this.#person, jersey, 0.17);
    this.#pack = new THREE.Mesh(PACK, PACKMAT);
    this.#person.add(this.#pack);
    const shoe = (z: number): THREE.Mesh => {
      const m = new THREE.Mesh(SHOE, BLACK);
      m.position.z = z;
      return m;
    };
    for (const side of [-1, 1]) {
      this.#limbs.push({
        thigh: new Tube(this.#person, PANTS, 0.085, side * 0.1),
        shin: new Tube(this.#person, PANTS, 0.065, side * 0.1),
        knee: new Ball(this.#person, PANTS, 0.075, side * 0.1),
        shoe: shoe(side * 0.1),
        upper: new Tube(this.#person, jersey, 0.055, side * 0.23),
        fore: new Tube(this.#person, SKIN, 0.048, side * 0.25),
        elbow: new Ball(this.#person, jersey, 0.058, side * 0.24),
        glove: new Ball(this.#person, GLOVE, 0.06, side * 0.27),
      });
    }
    for (const l of this.#limbs) this.#person.add(l.shoe);

    const skull = new THREE.Mesh(BALL, SKIN);
    skull.scale.setScalar(0.13);
    const shell = new THREE.Mesh(HELMET, helmet);
    shell.scale.set(0.17, 0.165, 0.16);
    shell.position.set(-0.01, 0.025, 0);
    const visor = new THREE.Mesh(VISOR, helmet);
    visor.position.set(0.16, 0.07, 0);
    visor.rotation.z = -0.25;
    const goggles = new THREE.Mesh(GOGGLES, LENS);
    goggles.position.set(0.12, 0.03, 0);
    this.#head.add(skull, shell, visor, goggles);
    this.#person.add(this.#head);

    const cup = new THREE.Mesh(CYL, BEER);
    cup.scale.set(0.055, 0.14, 0.055);
    const foam = new THREE.Mesh(BALL, FOAM);
    foam.scale.set(0.06, 0.04, 0.06);
    foam.position.y = 0.075;
    this.#mug.add(cup, foam);
    this.#person.add(this.#mug);

    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    const anchor = new THREE.Object3D();
    anchor.position.y = 2.7;
    this.root.add(anchor);
    anchor.add(new CSS2DObject(this.element));
    this.element.className = 'rider';
    this.element.style.setProperty('--hue', String(view.hue));
    this.element.append(document.createElement('b'), document.createElement('small'));
    this.element.addEventListener('click', () => {
      if (this.view.url) window.open(this.view.url, '_blank', 'noopener');
    });
    this.#applyText();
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

    // Ambient laps: climbers and descenders keep rolling along their own stretch of trail, fading out at the end of each lap.
    const lapCfg = !moving && (stage === 'climb' || stage === 'descent') ? LAPS[stage] : null;
    let progress = this.#shown;
    let speedUnits = 0;
    let fade = 1;
    if (lapCfg) {
      this.#lap = (this.#lap + (dt * lapCfg.speed) / lapCfg.span) % 1;
      const start = stage === 'climb' ? Math.min(this.#shown, SEGMENTS.climbEnd - lapCfg.span) : Math.min(this.#shown, 1 - lapCfg.span);
      progress = Math.max(0, start) + lapCfg.span * this.#lap;
      fade = smooth(0, FADE, this.#lap) * (1 - smooth(1 - FADE, 1, this.#lap));
      speedUnits = stage === 'climb' ? 2.5 : 6.5;
    } else if (moving) {
      speedUnits = diff > 0 ? 4 : 9;
    }
    this.#fade += (fade - this.#fade) * Math.min(1, dt * 12);
    this.root.scale.setScalar(Math.max(0.001, this.#fade) * this.view.size * 1.5);
    this.element.style.opacity = String(Math.min(1, this.#fade * 1.4));

    const { pos, yaw, dir } = this.#target(Math.sign(diff) < 0 && moving ? Math.PI : 0, world, progress);
    if (!this.#placed) {
      this.#placed = true;
      this.#y = pos.y;
      this.#yaw = yaw;
    }
    this.root.position.x = pos.x;
    this.root.position.z = pos.z;
    this.#y += (pos.y - this.#y) * Math.min(1, dt * 10);
    this.root.position.y = this.#y;
    this.#yaw += shortest(this.#yaw, yaw) * Math.min(1, dt * 7);
    this.root.rotation.y = this.#yaw;

    const t = time + this.#seed;
    this.#spin += (dt * speedUnits) / 0.52;
    for (const w of this.#wheels) w.rotation.z = -this.#spin;
    if (stage === 'climb') this.#pedal += dt * (lapCfg ? 6 : 8);
    this.#crank.rotation.z = stage === 'climb' ? this.#pedal : 0;

    this.#applyPose(this.#poseFor(stage, t));
    return this.#dust(dt, stage, speedUnits > 4, pos, dir);
  }

  #poseFor(stage: ProjectView['stage'], t: number): Pose {
    const grip: V = [BARS[0], BARS[1]];
    const pedalAt = (a: number): V => [BB[0] + Math.cos(a) * CRANK_LEN, BB[1] + Math.sin(a) * CRANK_LEN];
    switch (stage) {
      case 'climb': {
        const a = this.#pedal;
        return { hip: [-0.36, 1.34 + Math.abs(Math.sin(t * 5)) * 0.02], shoulder: [0.06, 2.0], footA: pedalAt(a), footB: pedalAt(a + Math.PI), handA: grip, handB: grip };
      }
      case 'descent':
        // Out of the saddle, weight back, pedals level, riding the bumps.
        return { hip: [-0.42, 1.52 + Math.sin(t * 6) * 0.05], shoulder: [0.14, 2.06 + Math.sin(t * 6 + 1) * 0.03], footA: pedalAt(0), footB: pedalAt(Math.PI), handA: grip, handB: grip };
      case 'summit':
        // Feet down, one hand shading the eyes.
        return { hip: [-0.25, 1.28], shoulder: [-0.22, 2.06 + Math.sin(t * 1.2) * 0.015], footA: [0.14, 0.06], footB: [-0.5, 0.06], handA: [0.12, 2.5], handB: [-0.45, 1.4] };
      case 'pub':
        return {
          hip: [-0.1, 1.24],
          shoulder: [-0.08, 2.03 + Math.sin(t * 1.8) * 0.015],
          footA: [0.16, 0.06],
          footB: [-0.3, 0.06],
          handA: [0.3, 1.5 + Math.max(0, Math.sin(t * 0.9)) * 0.55], // sip
          handB: [-0.2, 1.3],
        };
    }
  }

  #applyPose(p: Pose): void {
    const pub = this.view.stage === 'pub';
    const summit = this.view.stage === 'summit';
    this.#person.position.z = pub ? 1.3 : 0;
    this.#bike.rotation.x = pub ? -0.3 : 0;

    this.#torso.set(p.hip, p.shoulder);
    this.#hipBall.set(p.hip);
    this.#shoulderBall.set(p.shoulder);
    const ux = p.shoulder[0] - p.hip[0];
    const uy = p.shoulder[1] - p.hip[1];
    const len = Math.hypot(ux, uy);
    this.#pack.position.set((p.hip[0] + p.shoulder[0]) / 2 - 0.2, (p.hip[1] + p.shoulder[1]) / 2 + 0.06, 0);
    this.#pack.rotation.z = Math.atan2(uy, ux) - Math.PI / 2;
    this.#head.position.set(p.shoulder[0] + (ux / len) * 0.27 + 0.04, p.shoulder[1] + (uy / len) * 0.27, 0);
    this.#head.rotation.y = summit ? Math.sin(this.#seed + performance.now() / 1400) * 0.9 : 0;

    const feet = [p.footA, p.footB];
    const hands = [p.handA, p.handB];
    this.#limbs.forEach((l, i) => {
      const foot = feet[i]!;
      const k = joint(p.hip, foot, LEG, LEG, 1);
      l.thigh.set(p.hip, k);
      l.shin.set(k, foot);
      l.knee.set(k);
      l.shoe.position.set(foot[0] + 0.07, foot[1] + 0.02, l.shoe.position.z);

      const hand = hands[i]!;
      const e = joint(p.shoulder, hand, ARM, ARM, hand[1] > p.shoulder[1] ? 1 : -1);
      l.upper.set(p.shoulder, e);
      l.fore.set(e, hand);
      l.elbow.set(e);
      l.glove.set(hand);
    });

    this.#mug.visible = pub;
    this.#mug.position.set(p.handA[0] + 0.04, p.handA[1] + 0.1, -0.27); // handA is the left-side limb
  }

  #dust(dt: number, stage: ProjectView['stage'], fast: boolean, pos: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 | null {
    this.#dustClock -= dt;
    if (this.#dustClock > 0 || !fast || stage === 'pub' || stage === 'summit') return null;
    this.#dustClock = 0.07;
    return pos.clone().addScaledVector(dir, -1.0).setY(this.#y + 0.15);
  }

  #applyText(): void {
    const v = this.view;
    const [name, small] = this.element.children as unknown as [HTMLElement, HTMLElement];
    name.textContent = v.name;
    small.textContent = v.stage === 'summit' ? `${v.heat.toFixed(0)}` : ago(Date.now() - v.lastTouched);
    this.element.className = `rider stage-${v.stage}${v.url ? ' has-url' : ''}`;
    this.element.title = `${v.url || v.path}\nheat ${v.heat.toFixed(1)} · ${v.events} events · last touched ${ago(Date.now() - v.lastTouched)} ago`;
  }

  /** Where the rider belongs at trail progress `progress`. `extraYaw` flips them when pushing back uphill. */
  #target(extraYaw: number, world: World, progress: number): { pos: THREE.Vector3; yaw: number; dir: THREE.Vector3 } {
    const { pos, dir } = world.trailAt(progress);
    const stage = this.view.stage;

    const lateral = (unit(this.view.path + 'l') - 0.5) * (stage === 'summit' ? 1.8 : 1.0);
    pos.x += -dir.z * lateral;
    pos.z += dir.x * lateral;

    let yaw = -Math.atan2(dir.z, dir.x) + extraYaw;
    if (stage === 'summit') yaw = -Math.atan2(0.4, 1); // side-on, gazing down the valley
    if (stage === 'pub') {
      const f = smooth(0.96, 1, this.#shown);
      const slot = yardSlot(this.yardIndex);
      pos.x += (slot.x - pos.x) * f;
      pos.z += (slot.z - pos.z) * f;
      yaw = 0; // facing the pub
    }
    pos.y = groundTop(pos.x, pos.z);
    return { pos, yaw, dir };
  }
}

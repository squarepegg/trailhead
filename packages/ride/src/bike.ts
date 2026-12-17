import { WALL, type Ground } from './ground.ts';
import type { Digest } from './digest.ts';
import { NO_TRICKS, TrickTracker, type TrickId, type Tricks } from './tricks.ts';
import * as fm from './fmath.ts';
import { atan, atan2 } from './fmath.ts';

/** Every tunable of the bike. Mutable on purpose: `?tune` edits it live. SI units, angles in radians, y up. */
export interface Tuning {
  mass: number;
  inertia: number;
  gravity: number;
  wheelRadius: number;
  /** Wheel centres relative to the chassis centre. */
  wheelbase: number;
  wheelDrop: number;
  /** Contact spring (N/m) and damper (N s/m): the suspension. */
  spring: number;
  /** Compression damping; rebound damping is higher so a landing does not bounce. */
  damper: number;
  reboundDamper: number;
  /** Tyre friction coefficient and slip stiffness (N per m/s). */
  grip: number;
  /** Fraction of `grip` on bare rock (a slab). Brake and drive torque are capped by grip, so below about 0.4 the brakes lose bite on rock. */
  rockGrip: number;
  slipStiffness: number;
  wheelInertia: number;
  /** Pedalling torque on the rear wheel, fading to zero at pedalSpeed. */
  pedalTorque: number;
  pedalSpeed: number;
  brakeTorque: number;
  /** Quadratic air drag, N per (m/s)^2. */
  airDrag: number;
  /**
   * Pump: holding it lowers the rider's weight (depth, m, at rate `pumpIn` m/s); letting go pushes back up to `pumpReach` times
   * how far you got (at rate `pumpOut` m/s), then settles. The push goes through the wheels, so it launches a hop on flat ground
   * and adds speed when timed with a dip or face. In the air it does nothing.
   */
  pumpDepth: number;
  pumpReach: number;
  pumpIn: number;
  pumpOut: number;
  /** A touchdown harder than this (m/s into the surface) is a crash: you land flat, case a gap, or hit a face. */
  bailImpact: number;
  /**
   * Pedal strokes (the tap modes): each stroke drives the rear wheel for `strokeTime` s at torque min(strokeTorque, strokePower / wheel
   * speed), so a stroke is worth less the faster you already go, like a gear. Scaled by the stroke strength (0..1).
   */
  strokeTorque: number;
  strokePower: number;
  strokeTime: number;
  /** On the ground: lean torque (back/forward) and angular damping. */
  leanTorque: number;
  angularDamping: number;
  /**
   * Manual: holding back on the ground with the rear wheel down shifts the rider's weight back and lifts the front toward
   * `manualBalance` (rad over the surface) with this gain (N m per rad). The balance point drifts up `manualCreep` rad/s for as long
   * as you hold, so a held manual loops out: let go and press again to bring it back. Past `loopOut` the rider steps off the back.
   */
  manualHold: number;
  manualBalance: number;
  manualCreep: number;
  loopOut: number;
  /** In the air: leaning commands this spin rate (rad/s); the bike follows it with a rate controller of this gain (N m per rad/s). */
  airSpin: number;
  airRate: number;
  /** Air alignment help when not leaning: 0 off, 1 full. Torque toward the slope the bike will land on. */
  landingAssist: number;
  /** Landing misalignment below this (rad) with a surviving landing is clean. */
  cleanAngle: number;
  /** Air shorter than this is a hop: not graded. */
  minAir: number;
  /** Flow charge per distinct trick in a clean landing, and per flip. Riding alone never charges it. */
  flowTrick: number;
  flowFlip: number;
  /** Flow lost per second (the meter empties on its own in 1 / this seconds). */
  flowDecay: number;
  /** Seconds of braking that drain a full meter. */
  flowBrakeTime: number;
  /** A full flow meter multiplies every landing by 1 + this. */
  flowBonus: number;
  /** Points per metre of height over the ground at the top of a jump (only clean landings pay). */
  heightPts: number;
}

export const TUNING: Tuning = {
  mass: 85,
  inertia: 28,
  gravity: 9.81,
  wheelRadius: 0.34,
  wheelbase: 1.1,
  wheelDrop: 0.35,
  spring: 22000,
  damper: 1400,
  reboundDamper: 6000,
  grip: 1.1,
  rockGrip: 0.3,
  slipStiffness: 500,
  wheelInertia: 0.4,
  pedalTorque: 80,
  pedalSpeed: 12,
  brakeTorque: 120,
  airDrag: 0.6,
  pumpDepth: 0.2,
  pumpReach: 0.25,
  pumpIn: 1.5,
  pumpOut: 2.4,
  bailImpact: 12.5,
  strokeTorque: 110,
  strokePower: 700,
  strokeTime: 0.3,
  leanTorque: 330,
  angularDamping: 56,
  manualHold: 1500,
  manualBalance: 0.4,
  manualCreep: 0.3,
  loopOut: 0.9,
  airSpin: 8,
  airRate: 250,
  landingAssist: 1,
  cleanAngle: 0.6,
  minAir: 0.6,
  flowTrick: 0.3,
  flowFlip: 0.4,
  flowDecay: 0.04,
  flowBrakeTime: 1.5,
  flowBonus: 1,
  heightPts: 10,
};

export const STEP = 1 / 120;
/** Extra angular damping (N m per rad/s) while a manual is held, so it settles on its balance point instead of swinging past it. */
const MANUAL_DAMPING = 300;
const SUBSTEPS = 4;
const TAU = Math.PI * 2;
export const wrap = (a: number): number => a - TAU * Math.round(a / TAU);

export interface Controls {
  pedal: boolean;
  brake: boolean;
  /** Pump: hold to load, release to push (also the bunny hop). */
  pump: boolean;
  /** A pedal stroke this tick, strength 0..1 (0 = none). Held `pedal` and strokes are separate inputs. */
  stroke: number;
  /** Air tricks held or tapped this tick. Ignored on the ground and for the first moments of a jump. */
  tricks: Tricks;
  /** +1 leans forward (nose down, front flip), -1 leans back (nose up, back flip). */
  lean: -1 | 0 | 1;
}

export interface Landing {
  clean: boolean;
  /** |bike angle - slope angle| at first touch. */
  misalign: number;
  airTime: number;
  flips: number;
  /** Points awarded (0 when sketchy). */
  points: number;
  /** Distinct air tricks completed in this jump, and what they were worth before the combo multiplier. */
  tricks: TrickId[];
  trickPoints: number;
  /** Highest the bike got over the ground in this jump (m). */
  height: number;
  /** Where the wheels touched down. */
  x: number;
  /** Touched down on a table's deck, short of the knuckle: never clean, however square the bike was. */
  cased?: boolean;
}

export const NO_INPUT: Controls = { pedal: false, brake: false, pump: false, lean: 0, stroke: 0, tricks: NO_TRICKS };

const HEAD = { x: 0.1, y: 1.05, r: 0.22 };
const FRAME = { x: 0, y: -0.15, r: 0.2 };

/** Deterministic fixed-step bike and rider. No DOM, no clock: call `step(controls)` once per STEP. */
export class Bike {
  x: number;
  y: number;
  angle: number;
  vx: number;
  vy: number;
  w = 0;
  /** Wheel spin, clockwise positive (forward roll). */
  spinRear: number;
  spinFront: number;
  rearOn = false;
  frontOn = false;
  crashed = false;
  /** Why the last crash happened. */
  crashCause: 'head' | 'landing' | 'trick' | 'loopout' | null = null;
  /** Rider weight offset along the bike's up axis (m): negative loaded, positive pushed. */
  ext = 0;
  time = 0;
  airTime = 0;
  /** Chassis rotation accumulated this jump, counter-clockwise positive. */
  airRot = 0;
  readonly ground: Ground;
  readonly tuning: Tuning;
  /** Last graded landing, and a counter so a renderer can notice a new one. */
  last: Landing | null = null;
  landings = 0;
  flips = 0;
  clean = 0;
  sketchy = 0;
  combo = 0;
  /** 0 to 1: charged by tricks and flips landed clean, drained by braking and slowness, emptied by a sloppy landing or a crash. */
  flow = 0;
  points = 0;
  /**
   * Whether a clean landing at x pays points and builds the combo. The run turns it off over roots and rock gardens: they are not jumps,
   * and bouncing off them is a mistake the trail already punishes, not a trick. Derived from the course, so not hashed.
   */
  pays: (x: number) => boolean = () => true;
  totalAir = 0;
  /** Normal speed (m/s) of the last touchdown, and a counter so audio and effects notice a new one. Every touchdown counts, hops included. */
  impact = 0;
  impactSeq = 0;
  #extVel = 0;
  #pushTo: number | null = null;
  /** How fast the rider is sinking onto the bike while loading (m/s). */
  #loadVel = 0;
  #wasHeld = false;
  #strokeLeft = 0;
  #strokeAmp = 0;
  #pending: { at: number; landing: Landing } | null = null;
  #wasAir = false;
  #peak = 0;
  #approach = 0;
  /** The air tricks of the jump in progress (pose to draw, whether landing now would botch). */
  readonly jumpTricks = new TrickTracker();
  /** Slid off the wall you are on: it does not take you back until you are past it. */
  #offWall = false;
  /** Seconds the current manual has been held (lean back on the ground with the rear down), and the rear wheel's surface angle. */
  #manualTime = 0;
  /** In a manual the rider pulled up (held back with the front off), until the front comes down or the rear leaves the ground. */
  #inManual = false;
  #rearSurf = 0;
  /** Where a wheel first met the ground since the bike was last in the air, this step: what casing is judged on. */
  #touch: number[] = [];
  /** Where the wheels met the ground on the last touchdown from the air: what a landing crash is judged on (`landingCrash`). Derived, so not hashed. */
  touchdown: number[] = [];
  /** Which wheels (rear, front) have met the ground since the bike was last in the air. */
  #down: [boolean, boolean] = [false, false];

  /** A wall holds you: you are at least `WALL.stickSpeed` and have not slid off this wall. */
  get holdingWall(): boolean {
    return !this.#offWall && this.speed >= WALL.stickSpeed;
  }

  constructor(ground: Ground, tuning: Tuning = TUNING, x = 2, speed = 10) {
    this.ground = ground;
    this.tuning = tuning;
    this.x = x;
    this.angle = atan(ground.slope(x));
    this.vx = speed * fm.cos(this.angle);
    this.vy = speed * fm.sin(this.angle);
    this.spinRear = this.spinFront = speed / tuning.wheelRadius;
    this.y = 0;
    this.#settle();
  }

  /** Put the chassis where both wheels just touch the surface. */
  #settle(): void {
    const t = this.tuning;
    const gy = this.ground.height(this.x);
    this.y = gy + t.wheelRadius + t.wheelDrop + 0.05;
  }

  get speed(): number {
    return fm.hypot(this.vx, this.vy);
  }

  /** What the wheels are on, for sound and dust. */
  /** Nose-up angle (rad) over the surface under the rear wheel. */
  get pitch(): number {
    return wrap(this.angle - this.#rearSurf);
  }

  /** On the back wheel: rear down, front up. */
  get manualing(): boolean {
    return this.rearOn && !this.frontOn && this.pitch > 0.05;
  }

  get surface(): 'air' | 'dirt' | 'wood' | 'rock' {
    return this.grounded ? this.ground.surfaceAt(this.x, this.y) : 'air';
  }

  /**
   * Seconds until the wheels meet the ground on the current flight (drag ignored), or null if beyond 2.5 s or already down. A guide for
   * the HUD and bots; the sim never uses it.
   */
  get timeToLand(): number | null {
    if (this.grounded) return null;
    const t = this.tuning;
    const clearance = t.wheelRadius + t.wheelDrop;
    for (let s = 0.02; s <= 2.5; s += 0.02) {
      const x = this.x + this.vx * s;
      const y = this.y + this.vy * s - 0.5 * t.gravity * s * s;
      if (y - clearance <= this.ground.height(x)) return s;
    }
    return null;
  }

  /** A touchdown is waiting out its 0.4 s before it counts as a landing (see `#resolve`). */
  get landingPending(): boolean {
    return this.#pending !== null;
  }

  get grounded(): boolean {
    return this.rearOn || this.frontOn;
  }

  get multiplier(): number {
    return (1 + Math.min(this.combo, 5)) * (1 + this.tuning.flowBonus * this.flow);
  }

  /**
   * The same rider in the same state on another ground (one that matches this one where the rider is): what a course builder uses to
   * ride on from a point without riding the whole course again. Tricks in progress are not carried; call it with the rider grounded,
   * or on its first tick off a lip, before any trick starts (air time and rotation are carried).
   */
  fork(ground: Ground): Bike {
    const b = new Bike(ground, this.tuning, this.x, 0);
    const pub = ['x', 'y', 'angle', 'vx', 'vy', 'w', 'spinRear', 'spinFront', 'rearOn', 'frontOn', 'crashed', 'crashCause', 'ext', 'time', 'airTime', 'airRot', 'last', 'landings', 'flips', 'clean', 'sketchy', 'combo', 'flow', 'points', 'totalAir', 'impact', 'impactSeq'] as const;
    for (const k of pub) (b as unknown as Record<string, unknown>)[k] = this[k];
    b.#extVel = this.#extVel;
    b.#pushTo = this.#pushTo;
    b.#loadVel = this.#loadVel;
    b.#wasHeld = this.#wasHeld;
    b.#strokeLeft = this.#strokeLeft;
    b.#strokeAmp = this.#strokeAmp;
    // Its own copy: a pending landing is still marked (cased, points) before it counts.
    b.#pending = this.#pending && { at: this.#pending.at, landing: { ...this.#pending.landing } };
    b.#wasAir = this.#wasAir;
    b.#peak = this.#peak;
    b.#approach = this.#approach;
    b.#offWall = this.#offWall;
    b.#manualTime = this.#manualTime;
    b.#inManual = this.#inManual;
    b.#rearSurf = this.#rearSurf;
    b.#touch = [...this.#touch];
    b.touchdown = [...this.touchdown];
    b.#down = [...this.#down];
    return b;
  }

  /** Every value of the bike's state, private ones included, into `d`: what replays compare tick by tick (`replay.ts`). */
  digest(d: Digest): Digest {
    for (const n of [this.x, this.y, this.angle, this.vx, this.vy, this.w, this.spinRear, this.spinFront, this.ext, this.time, this.airTime, this.airRot]) d.num(n);
    for (const n of [this.landings, this.flips, this.clean, this.sketchy, this.combo, this.flow, this.points, this.totalAir, this.impact, this.impactSeq]) d.num(n);
    d.bool(this.rearOn).bool(this.frontOn).bool(this.crashed).str(this.crashCause).json(this.last);
    d.num(this.#extVel).num(this.#pushTo ?? NaN).num(this.#loadVel).bool(this.#wasHeld).num(this.#strokeLeft).num(this.#strokeAmp);
    d.json(this.#pending).bool(this.#wasAir).num(this.#peak).num(this.#approach).bool(this.#offWall).num(this.#manualTime).bool(this.#inManual).num(this.#rearSurf);
    d.num(this.#touch.length);
    for (const n of this.#touch) d.num(n);
    d.bool(this.#down[0]).bool(this.#down[1]);
    this.jumpTricks.digest(d);
    return d;
  }

  /** Teleport back onto the course at x, rolling, upright on the slope. Combo is lost. */
  respawn(x: number, speed: number): void {
    this.x = x;
    this.angle = atan(this.ground.slope(x));
    this.vx = speed * fm.cos(this.angle);
    this.vy = speed * fm.sin(this.angle);
    this.w = 0;
    this.spinRear = this.spinFront = speed / this.tuning.wheelRadius;
    this.crashed = false;
    this.crashCause = null;
    this.#offWall = false;
    this.#manualTime = 0;
    this.#inManual = false;
    this.ext = 0;
    this.#extVel = 0;
    this.#pushTo = null;
    this.#loadVel = 0;
    this.#wasHeld = false;
    this.#strokeLeft = 0;
    this.jumpTricks.reset();
    this.combo = 0;
    this.flow = 0;
    this.#peak = 0;
    this.#pending = null;
    this.airRot = 0;
    this.airTime = 0;
    this.#wasAir = false;
    this.#settle();
  }

  step(c: Controls): void {
    if (!this.ground.inWall(this.x)) this.#offWall = false;
    else if (this.speed < WALL.stickSpeed) this.#offWall = true;
    this.#pump(c.pump);
    if (!this.grounded) this.jumpTricks.update(STEP, c.tricks, this.airTime);
    if (c.stroke > 0) {
      this.#strokeLeft = this.tuning.strokeTime;
      this.#strokeAmp = Math.min(1, c.stroke);
    }
    const dt = STEP / SUBSTEPS;
    for (let i = 0; i < SUBSTEPS; i++) this.#sub(c, dt);
    this.time += STEP;
    const t = this.tuning;
    this.flow = Math.max(0, this.flow - STEP * (t.flowDecay + (c.brake && this.grounded ? 1 / t.flowBrakeTime : 0)));
    this.#strokeLeft = Math.max(0, this.#strokeLeft - STEP);
    this.#manualTime = c.lean === -1 && this.rearOn ? this.#manualTime + STEP : 0;
    if (!this.rearOn || this.frontOn) this.#inManual = false;
    else if (this.#manualTime > 0) this.#inManual = true;
    // Past the loop-out angle a manual cannot be saved, held or not: letting go there still falls back over.
    if (this.#inManual && this.pitch > this.tuning.loopOut && !this.crashed) {
      this.crashed = true;
      this.crashCause = 'loopout';
    }
    this.#grade();
  }

  /** Rider extension, rate limited: hold to load, release to push up by what you loaded, then settle back to neutral. */
  #pump(held: boolean): void {
    const t = this.tuning;
    const before = this.ext;
    if (held) {
      this.#pushTo = null;
      // Loading lets the body sink onto the bike: on the ground it can only drop as fast as gravity takes it, so the legs never yank
      // the wheels up off the dirt (they used to, at `pumpIn` from the first tick, and the bike floated over every crest it was loaded on).
      // In the air the legs tuck at `pumpIn`; the sink on the ground starts from rest each time the wheels are down.
      this.#loadVel = this.grounded ? Math.min(t.pumpIn, this.#loadVel + t.gravity * STEP) : 0;
      this.ext = Math.max(-t.pumpDepth, this.ext - (this.grounded ? this.#loadVel : t.pumpIn) * STEP);
    } else {
      this.#loadVel = 0;
      if (this.#wasHeld && this.ext < -0.01) this.#pushTo = (t.pumpReach * -this.ext) / t.pumpDepth;
      if (this.#pushTo !== null) {
        this.ext = Math.min(this.#pushTo, this.ext + t.pumpOut * STEP);
        if (this.ext >= this.#pushTo) this.#pushTo = null;
      } else {
        const step = t.pumpIn * STEP;
        this.ext = Math.abs(this.ext) <= step ? 0 : this.ext - Math.sign(this.ext) * step;
      }
    }
    this.#wasHeld = held;
    this.#extVel = (this.ext - before) / STEP;
  }

  #sub(c: Controls, dt: number): void {
    const t = this.tuning;
    const cos = fm.cos(this.angle);
    const sin = fm.sin(this.angle);
    let fx = -t.airDrag * this.speed * this.vx;
    let fy = -t.mass * t.gravity - t.airDrag * this.speed * this.vy;
    let torque = 0;
    let rearOn = false;
    let frontOn = false;
    let dRear = 0;
    let dFront = 0;

    const wheels = [
      { lx: -t.wheelbase / 2, rear: true },
      { lx: t.wheelbase / 2, rear: false },
    ];
    for (const wh of wheels) {
      const D = t.wheelDrop + this.ext;
      const rx = wh.lx * cos + D * sin;
      const ry = wh.lx * sin - D * cos;
      const px = this.x + rx;
      const py = this.y + ry;
      const spin = wh.rear ? this.spinRear : this.spinFront;
      let drive = wh.rear && c.pedal ? t.pedalTorque * Math.max(0, 1 - spin / (t.pedalSpeed / t.wheelRadius)) : 0;
      if (wh.rear && this.#strokeLeft > 0) drive += this.#strokeAmp * Math.min(t.strokeTorque, t.strokePower / Math.max(Math.abs(spin), 4));
      if (c.brake) drive -= Math.sign(spin) * Math.min(t.brakeTorque, Math.abs(spin) * t.wheelInertia * 60);
      let reaction = 0;
      const hit = this.ground.nearest(px, py, t.wheelRadius, this.holdingWall);
      if (hit) {
        const nx = hit.below ? hit.nx : hit.d > 1e-6 ? (px - hit.qx) / hit.d : hit.nx;
        const ny = hit.below ? hit.ny : hit.d > 1e-6 ? (py - hit.qy) / hit.d : hit.ny;
        const pen = hit.below ? t.wheelRadius + hit.d : t.wheelRadius - hit.d;
        const vcx = this.vx - this.w * ry + this.#extVel * sin;
        const vcy = this.vy + this.w * rx - this.#extVel * cos;
        const vn = vcx * nx + vcy * ny;
        if (!this.rearOn && !this.frontOn && vn < 0) this.#approach = Math.max(this.#approach, -vn);
        const fn = Math.max(0, t.spring * pen - (vn < 0 ? t.damper : t.reboundDamper) * vn);
        const tx = ny;
        const ty = -nx;
        const slip = vcx * tx + vcy * ty - spin * t.wheelRadius;
        const lim = t.grip * (this.ground.onRock(hit.qx) ? t.rockGrip : 1) * fn;
        const ft = Math.max(-lim, Math.min(lim, -t.slipStiffness * slip));
        const Fx = fn * nx + ft * tx;
        const Fy = fn * ny + ft * ty;
        fx += Fx;
        fy += Fy;
        const cx = hit.below ? px - nx * hit.d : hit.qx;
        const cy = hit.below ? py - ny * hit.d : hit.qy;
        torque += (cx - this.x) * Fy - (cy - this.y) * Fx;
        reaction = t.wheelRadius * ft;
        if (wh.rear) this.#rearSurf = atan2(-nx, ny);
        const w = wh.rear ? 0 : 1;
        if (!this.#down[w]) {
          this.#down[w] = true;
          this.#touch.push(cx);
        }
        if (wh.rear) rearOn = true;
        else frontOn = true;
      } else if (this.holdingWall) {
        // A held wall pulls a wheel that has come off it back on: you stick over its curve.
        const w = this.ground.nearestWall(px, py, t.wheelRadius + WALL.reach);
        if (w && !w.below) {
          const pull = Math.min(1, (w.d - t.wheelRadius) / WALL.reach) * WALL.pull * t.mass * t.gravity * 0.5;
          fx -= pull * w.nx;
          fy -= pull * w.ny;
          torque -= (w.qx - this.x) * pull * w.ny - (w.qy - this.y) * pull * w.nx;
          if (wh.rear) rearOn = true;
          else frontOn = true;
        }
      }
      const d = (drive - reaction - 0.05 * spin) / t.wheelInertia;
      if (wh.rear) dRear = d;
      else dFront = d;
    }

    for (const [pt, soft, isHead] of [[HEAD, 1, true], [FRAME, 0.5, false]] as const) {
      const rx = pt.x * cos - pt.y * sin;
      const ry = pt.x * sin + pt.y * cos;
      const px = this.x + rx;
      const py = this.y + ry;
      const hit = this.ground.nearest(px, py, pt.r, this.holdingWall, true);
      if (!hit) continue;
      if (isHead) {
        if (!this.crashed) this.crashCause = 'head';
        this.crashed = true;
      }
      const nx = hit.below ? hit.nx : (px - hit.qx) / Math.max(hit.d, 1e-6);
      const ny = hit.below ? hit.ny : (py - hit.qy) / Math.max(hit.d, 1e-6);
      const pen = hit.below ? pt.r + hit.d : pt.r - hit.d;
      const vn = (this.vx - this.w * ry) * nx + (this.vy + this.w * rx) * ny;
      const fn = Math.max(0, soft * t.spring * pen - (vn < 0 ? t.damper : t.reboundDamper) * vn);
      fx += fn * nx;
      fy += fn * ny;
      torque += rx * fn * ny - ry * fn * nx;
    }

    const airborne = !rearOn && !frontOn;
    if (airborne) {
      // Rate control: lean sets the spin, letting go stops it (or, with the assist, turns toward the landing slope).
      let target = c.lean * -t.airSpin;
      if (c.lean === 0 && t.landingAssist > 0) {
        const ahead = this.x + this.vx * 0.35;
        const err = wrap(atan(this.ground.slope(ahead)) - this.angle);
        target = t.landingAssist * Math.max(-4, Math.min(4, 4 * err));
      }
      torque += Math.max(-600, Math.min(600, t.airRate * (target - this.w)));
    } else {
      if (c.lean === -1 && rearOn) {
        // Manual: the rider's weight goes back and holds the front up at a balance point, which drifts up for as long as you hold.
        const target = t.manualBalance + t.manualCreep * this.#manualTime;
        torque += t.manualHold * (target - wrap(this.angle - this.#rearSurf)) - (t.angularDamping + MANUAL_DAMPING) * this.w;
      } else torque -= c.lean * t.leanTorque + t.angularDamping * this.w;
    }

    this.vx += (fx / t.mass) * dt;
    this.vy += (fy / t.mass) * dt;
    this.w += (torque / t.inertia) * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.angle += this.w * dt;
    this.spinRear += dRear * dt;
    this.spinFront += dFront * dt;
    this.rearOn = rearOn;
    this.frontOn = frontOn;
    if (airborne) this.airRot += this.w * dt;
  }

  #grade(): void {
    const t = this.tuning;
    if (!this.grounded) {
      this.airTime += STEP;
      this.#wasAir = true;
      this.#peak = Math.max(this.#peak, this.y - this.ground.height(this.x));
      // A wheel that only grazed something and left again in this step did not land: keep only the touches of the step that lands.
      this.#touch = [];
      this.#down = [false, false];
      this.#resolve();
      return;
    }
    if (this.#wasAir) {
      this.#wasAir = false;
      this.impact = this.#approach;
      this.impactSeq++;
      this.#approach = 0;
      this.touchdown = [...this.#touch];
      const trick = this.jumpTricks.finish();
      if (this.impact >= t.bailImpact && !this.crashed) {
        this.crashed = true;
        this.crashCause = 'landing';
      }
      if (trick.botched === 'hold' && !this.crashed) {
        this.crashed = true;
        this.crashCause = 'trick';
      }
      if (this.airTime >= t.minAir) {
        const misalign = Math.abs(wrap(this.angle - atan(this.ground.slope(this.x))));
        const flips = Math.floor(Math.abs(this.airRot) / TAU + 0.2);
        // Cased if any wheel that touched down came down on a deck.
        const cased = this.#touch.some((x) => this.ground.casedAt(x));
        this.#pending = { at: this.time + 0.4, landing: { clean: misalign < t.cleanAngle && trick.botched !== 'tap' && !cased, misalign, airTime: this.airTime, flips, points: 0, tricks: trick.names, trickPoints: trick.points, height: this.#peak, x: this.x, ...(cased ? { cased } : {}) } };
      }
      this.airTime = 0;
      this.airRot = 0;
      this.#peak = 0;
    } else {
      this.#approach = 0;
      // The second wheel of a landing still waiting to count comes down on a deck: that cases it too.
      const l = this.#pending?.landing;
      if (l && !l.cased && this.#touch.some((x) => this.ground.casedAt(x))) {
        l.cased = true;
        l.clean = false;
      }
    }
    this.#touch = [];
    this.#resolve();
  }

  /** A landing counts once it has had 0.4 s to prove itself (a bounce or a crash inside that window cancels or voids it). */
  #resolve(): void {
    const p = this.#pending;
    if (p && this.time >= p.at) {
      this.#pending = null;
      const l = p.landing;
      this.totalAir += l.airTime;
      if (l.clean && !this.pays(l.x)) {
        this.clean++;
        this.flips += l.flips;
      } else if (l.clean) {
        l.points = Math.round((20 + l.flips * 150 + l.airTime * 40 + l.height * this.tuning.heightPts + l.trickPoints) * this.multiplier);
        this.points += l.points;
        this.combo++;
        this.flow = Math.min(1, this.flow + l.tricks.length * this.tuning.flowTrick + l.flips * this.tuning.flowFlip);
        this.clean++;
        this.flips += l.flips;
      } else {
        this.combo = 0;
        this.flow = 0;
        this.sketchy++;
      }
      this.last = l;
      this.landings++;
    }
  }
}

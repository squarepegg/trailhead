import type { Bike } from './bike.ts';
import { FEEL, type Feel } from './feel.ts';
import type { Ground } from './ground.ts';
import type { Trail } from './park.ts';
import { exposure, RUSH, type Rush } from './rush.ts';
import type { Rival } from './rivals.ts';
import { enhanced, Pressure } from './pressure.ts';

export interface Particle {
  offset: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Cross-trail velocity in metres per second, positive to rider's right. */
  vz: number;
  age: number;
  life: number;
  /** Radius in metres at birth; it grows as the puff spreads. */
  size: number;
  kind: 'dust' | 'chip' | 'scrub' | 'grit' | 'mote';
}

const MAX = 300;
const DILATION = .56;
const lostTime = (pulse: number) => .66 * DILATION * (pulse > .5 ? pulse - .25 : pulse * pulse);

/** Shared breaks in the canopy for the light and helmet wind. */
export function openSky(ground: Ground, x: number, trail?: Trail): number {
  let open = Math.max(exposure(x, trail), (24 - x) / 12, (x - ground.length + 55) / 20);
  for (const gap of ground.pits) open = Math.max(open, (16 - Math.max(gap.x0 - x, x - gap.x1)) / 10);
  return Math.min(1, open);
}

function rearOffset(b: Bike, r: Rush): number {
  return r.offset - Math.sin(r.heading - r.drift) * b.tuning.wheelbase / 2;
}

/** Dust, tyre scrub and landing squash. Pure and deterministic (own seeded generator): no DOM, no clock. */
export class Fx {
  readonly particles: Particle[] = [];
  readonly motion = new Pressure();
  get pressure(): number { return this.motion.danger; }
  get surge(): number { return Math.max(0, this.motion.lag * 2); }
  readonly #spares: Particle[] = [];
  readonly #rear = { x: 0, y: 0 };
  /** 0..squashMax: how much the rider is squashed right now. */
  squash = 0;
  /** Ink marks use the projected point between the wheels, in HUD pixels. */
  strikeX = 0;
  strikeY = 0;
  burst = 0;
  heartbeat = false;
  pulse = 0;
  freeze = 0;
  #save = 0;
  #bigCrash = false;
  #held = false;
  readonly #rush: Rush | null;
  #wipeout = 0;
  #seen = 0;
  #acc = 0;
  #plume = 0;
  #scrub = 0;
  #grit = 0;
  #motes = 0;
  #seed = 1;

  constructor(bike: Bike, rush: Rush | null = null) {
    this.#rush = rush;
    this.reset(bike);
  }

  /** Forget everything (new run). */
  reset(bike: Bike): void {
    this.motion.reset();
    while (this.particles.length) this.#spares.push(this.particles.pop()!);
    this.#seed = 1;
    this.squash = 0;
    this.#save = this.#rush?.handling.saveSeq ?? 0;
    this.#bigCrash = this.#held = this.heartbeat = false;
    this.freeze = this.burst = this.pulse = 0;
    this.#wipeout = 0;
    this.#seen = bike.impactSeq;
    this.#acc = this.#scrub = this.#plume = this.#grit = this.#motes = 0;
  }

  /** Only the display clock slows. Consume wall time even while no ticks
   * advance, and return any part of a frame left over after the hold. */
  pace(dt: number): number {
    if (this.freeze > 0) {
      const held = Math.min(dt, this.freeze);
      this.freeze -= held;
      return dt > 0 ? 1 - held / dt : 0;
    }
    if (this.pulse <= 0 || dt <= 0) return 1;
    // Integrate the release over this frame: the same number of ticks
    // pass across the pulse at 30, 60 and 144 Hz.
    const before = lostTime(this.pulse);
    this.pulse = Math.max(0, this.pulse - dt / DILATION);
    return 1 - (before - lostTime(this.pulse)) / dt;
  }

  #accent(b: Bike, r: Rush, dt: number, feel: Feel): void {
    this.heartbeat = false;
    this.burst = Math.max(0, this.burst - dt / .27);
    if (r.wipeout) {
      // Let the rider separate from the bike before arresting the fall.
      // A checkpoint remount and another crash can share a display frame.
      if (r.wipeout > this.#wipeout) {
        this.#held = false;
        this.#bigCrash = b.speed >= 8 || (b.crashed && b.impact >= 6);
      }
      this.burst = this.pulse = 0;
      if (this.#bigCrash && !this.#held && r.wipeout <= RUSH.wipeout - .17) {
        this.#held = true;
        this.freeze = .24;
      }
    } else {
      this.freeze = 0;
      if (r.handling.saveSeq > this.#save) {
        this.heartbeat = true;
        this.pulse = 1;
      }
      // The score is provisional for 400 ms. Use the actual wheel strike
      // rather than making the burst lag the contact by several metres.
      if (b.impactSeq !== this.#seen && b.grounded && !b.crashed && b.cleanTouchdown && Math.abs(b.touchdownPitch) < .2) {
        this.burst = 1;
        this.squash = Math.max(this.squash, feel.squashMax * .62);
      }
    }
    this.#save = r.handling.saveSeq;
  }

  #rnd(): number {
    this.#seed = (this.#seed * 1103515245 + 12345) & 0x7fffffff;
    return this.#seed / 0x7fffffff;
  }

  /** Where the rear tyre meets the surface. */
  #rearContact(b: Bike): { x: number; y: number } {
    const t = b.tuning;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    this.#rear.x = b.x - (t.wheelbase / 2) * c + (t.wheelDrop + t.wheelRadius) * s;
    this.#rear.y = b.y - (t.wheelbase / 2) * s - (t.wheelDrop + t.wheelRadius) * c;
    return this.#rear;
  }

  #emit(x: number, y: number, vx: number, vy: number, size: number, life: number, kind: Particle['kind'], offset = this.#rush?.offset ?? 0, vz = 0): void {
    if (this.particles.length >= MAX) return;
    const p = this.#spares.pop();
    if (!p) {
      this.particles.push({ x, y, offset, vx, vy, vz, age: 0, life, size, kind });
      return;
    }
    p.x = x; p.y = y; p.offset = offset;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0; p.life = life; p.size = size; p.kind = kind;
    this.particles.push(p);
  }

  /** Lit specks hang in the air ahead of the rider, not attached to the camera or tyres. */
  #sunlight(b: Bike, rush: Rush, dt: number): void {
    if (rush.condition !== 'bluebird' && rush.condition !== 'golden') return;
    this.#motes += Math.max(0, b.vx) * dt * 3;
    for (; this.#motes >= 1; this.#motes--) {
      if (this.particles.length >= MAX / 2) continue;
      const x = b.x + 5 + this.#rnd() * 11;
      const light = openSky(b.ground, x, rush.trail);
      if (this.#rnd() >= light) continue;
      this.#emit(x, b.ground.line(x) + 0.4 + this.#rnd() * 3.8, 0.1, 0.08 + 0.22 * this.#rnd(),
        0.012 + 0.018 * this.#rnd(), 0.85 + 0.7 * this.#rnd(), 'mote', (this.#rnd() - 0.5) * 6, 0.2 + this.#rnd() * 0.5);
    }
  }

  update(dt: number, b: Bike, brake: boolean, feel: Feel = FEEL, rivals?: readonly Rival[]): void {
    const drag = Math.max(0, 1 - 3 * dt);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        this.particles[i] = this.particles[this.particles.length - 1]!;
        this.particles.pop();
        this.#spares.push(p);
        continue;
      }
      if (p.kind === 'grit') p.vy -= 9.81 * dt;
      else if (p.kind !== 'mote') {
        p.vx *= drag;
        p.vy = p.vy * drag + (p.kind === 'chip' ? -9 * dt : 0.6 * dt);
        p.vz *= drag;
      }
      p.offset += p.vz * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.squash *= Math.exp(-feel.squashDecay * dt);

    const rush = this.#rush;
    if (rush && rivals && (this.#plume += dt) >= 0.085) {
      this.#plume %= 0.085;
      for (const rival of rivals) {
        const other = rival.run;
        const bike = other.bike;
        const r = other.rush;
        if (!r || other.over || r.wipeout || bike.x < b.x || bike.x > b.x + 34 || !bike.rearOn || bike.surface !== 'dirt' || rival.speed < feel.dustSpeed) continue;
        const contact = this.#rearContact(bike);
        const spray = Math.max(r.slip, r.rough, 0.5 * r.compression);
        // The wheel has long since left this patch when the following rider
        // reaches it. Dry dust hangs; a wet roost drops out almost immediately.
        const life = rush.condition === 'rain' ? 0.38 : 2.1 + spray * 0.55;
        this.#emit(contact.x, contact.y, -bike.vx * 0.08, 0.55 - bike.vy * 0.08 + spray, 0.15 + this.#rnd() * 0.16 + spray * 0.2,
          life, 'dust', rearOffset(bike, r), r.drift * 5 + this.#rnd() - 0.5);
      }
    }
    const wrecked = !!rush?.wipeout;
    if (rush) this.#accent(b, rush, dt, feel);
    if (enhanced && rush) this.motion.update(dt, b, rush);
    if ((rush && rush.wipeout > this.#wipeout) || b.impactSeq !== this.#seen) {
      this.#seen = b.impactSeq;
      const impact = wrecked ? 12 : b.impact;
      if (impact >= feel.landMin) {
        this.squash = Math.max(this.squash, Math.min(feel.squashMax, impact * feel.squashPerImpact));
        const n = Math.min(feel.burstMax, Math.round(impact * feel.burstPerImpact));
        const t = b.tuning;
        const c = Math.cos(b.angle);
        const s = Math.sin(b.angle);
        const x = b.x + (t.wheelDrop + t.wheelRadius) * s;
        const y = b.y - (t.wheelDrop + t.wheelRadius) * c;
        const kind = b.surface === 'wood' ? 'chip' : 'dust';
        for (let i = 0; i < n; i++) {
          const dir = this.#rnd() < 0.5 ? -1 : 1;
          const lateral = rush ? dir * impact * (0.15 + this.#rnd() * 0.35) : 0;
          this.#emit(x + (this.#rnd() - 0.5), y, b.vx * 0.3 + dir * impact * 0.3 * (0.3 + this.#rnd()), 0.4 + impact * 0.15 * this.#rnd(),
            0.15 + 0.2 * this.#rnd(), 0.5 + 0.5 * this.#rnd(), kind, rush?.offset, lateral);
          if (rush && kind === 'dust' && i % 2 === 0) {
            this.#emit(x, y, dir * this.#rnd() * 3, 1 + impact * 0.3 * this.#rnd(), 0.02 + 0.035 * this.#rnd(),
              0.35 + this.#rnd() * 0.4, 'grit', rush.offset, lateral);
          }
        }
      }
    }

    const stopped = wrecked || this.#wipeout > 0;
    this.#wipeout = rush?.wipeout ?? 0;
    const surface = b.surface;
    if (rush && !stopped) this.#sunlight(b, rush, dt);
    if (stopped || surface === 'air' || (rush && !b.rearOn)) {
      this.#acc = this.#scrub = this.#grit = 0;
      return;
    }
    const speed = b.speed;
    const rear = this.#rearContact(b);
    const offset = rush ? rearOffset(b, rush) : 0;
    const roost = rush ? Math.max(rush.slip, rush.rough * 0.7, rush.compression * 0.55) : 0;
    const throwSide = rush ? (rush.drift ? Math.sign(rush.drift) : -rush.carve) * rush.slip : 0;
    if (speed > feel.dustSpeed) {
      this.#acc += ((feel.dustRate * speed) / 10) * dt * (surface === 'wood' ? 0.4 : 1 + 2 * roost);
      for (; this.#acc >= 1; this.#acc--) {
        const trail = 0.12 + 0.1 * roost;
        const lift = rush ? 0.22 - b.vy * trail : 0;
        const drift = rush ? throwSide * 3 + (this.#rnd() - 0.5) * (1.5 + roost * 3) : 0;
        this.#emit(rear.x, rear.y, -b.vx * trail + (this.#rnd() - 0.5), 0.3 + lift + this.#rnd() * (0.8 + roost),
          0.1 + 0.15 * this.#rnd() + 0.16 * roost, 0.4 + 0.5 * this.#rnd() + 0.3 * roost, surface === 'wood' ? 'chip' : 'dust', offset, drift);
      }
    }
    if (rush && speed > 2 && surface !== 'wood') {
      this.#grit += dt * speed * (2.8 * roost + 0.8 * rush.braking);
      for (; this.#grit >= 1; this.#grit--) {
        const fling = 0.08 + this.#rnd() * 0.14;
        const side = throwSide || (this.#rnd() < 0.5 ? -1 : 1);
        this.#emit(rear.x, rear.y, -b.vx * fling, 0.8 - b.vy * fling + this.#rnd() * (1.2 + roost),
          0.02 + 0.035 * this.#rnd(), 0.25 + this.#rnd() * 0.32, 'grit', offset, side * (1.5 + this.#rnd() * 3));
      }
    }
    const scrub = rush ? Math.max(rush.slip, rush.braking * 0.45) : Number(brake);
    if (scrub && speed > 2) {
      this.#scrub += ((feel.scrubRate * speed) / 10) * dt * scrub;
      for (; this.#scrub >= 1; this.#scrub--) {
        // A sliding rear tyre spits clods to the outside of the turn.
        const side = rush ? offset + throwSide * this.#rnd() * 0.12 : 0;
        this.#emit(rear.x, rear.y, -b.vx * 0.25 + (this.#rnd() - 0.5), 0.2 + this.#rnd() * (0.5 + roost * 2) - (rush ? 0.25 * b.vy : 0),
          (rush ? 0.065 : 0.12) + 0.1 * this.#rnd(), 0.35 + 0.4 * this.#rnd(), 'scrub', side, rush ? throwSide * (1 + this.#rnd() * 4) : 0);
      }
    } else this.#scrub = 0;
  }
}

/** Speed-line strength 0..1: zero below lineSpeed, one at lineSpeed + 10 m/s. */
export function lineStrength(speed: number, feel: Feel = FEEL): number {
  return Math.min(1, Math.max(0, (speed - feel.lineSpeed) / 10));
}

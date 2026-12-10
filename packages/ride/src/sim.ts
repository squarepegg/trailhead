import type { Heightfield } from './terrain.ts';

/** Every tunable of the ride. Mutable on purpose: `?tune` edits it live. Units: metres, seconds, radians. */
export interface Tuning {
  gravity: number;
  /** Holding on the ground multiplies gravity by 1 + diveBoost (more speed down a slope, more cost up one). */
  diveBoost: number;
  /** Quadratic air/rolling drag, per metre. */
  drag: number;
  /** Ground speed never falls below this (the rider keeps rolling). */
  minSpeed: number;
  startSpeed: number;
  /** Pop speed along the surface normal on a tap release (no charge). */
  popMin: number;
  /** Pop speed after holding the full chargeTime. */
  popMax: number;
  /** Seconds of holding on the ground to reach popMax. */
  chargeTime: number;
  /** Releasing in a dip adds pop in proportion to the extra load there: 1 + loadGain * min(1, curvature * speed^2 / gravity). */
  loadGain: number;
  /** Angular speed while holding in the air (front flip). */
  spinRate: number;
  /** How fast the body eases toward the flight direction when not holding. */
  alignRate: number;
  /** Misalignment with the slope below this at touchdown is a clean landing. */
  cleanAngle: number;
  /** Speed multiplier on a clean landing. */
  cleanBoost: number;
  /** Speed multiplier on a bad landing. */
  badKeep: number;
  /** Air shorter than this is a hop: no score, no landing grade. */
  minAir: number;
  /** A bug is hit when the rider passes within this many metres of it and lower than bugHeight above the ground. */
  bugRadius: number;
  bugHeight: number;
  /** Speed multiplier after hitting a bug. */
  bugKeep: number;
  bugScore: number;
  distScore: number;
  airScore: number;
  cleanScore: number;
  flipScore: number;
}

export const TUNING: Tuning = {
  gravity: 22,
  diveBoost: 1.2,
  drag: 0.0012,
  minSpeed: 8,
  startSpeed: 12,
  popMin: 3,
  popMax: 12,
  chargeTime: 0.6,
  loadGain: 1,
  spinRate: 6.5,
  alignRate: 4,
  cleanAngle: 0.6,
  cleanBoost: 1.04,
  badKeep: 0.55,
  minAir: 0.25,
  bugRadius: 1.2,
  bugHeight: 1.6,
  bugKeep: 0.7,
  bugScore: 10,
  distScore: 0.1,
  airScore: 10,
  cleanScore: 25,
  flipScore: 100,
};

export const STEP = 1 / 120;
const TAU = Math.PI * 2;

export const wrap = (a: number): number => a - TAU * Math.round(a / TAU);

/** A ground obstacle. Hit it and lose speed; jump over it and score. */
export interface Bug {
  x: number;
  hit: boolean;
  cleared: boolean;
}

export interface Landing {
  clean: boolean;
  /** |body angle - slope angle| at touchdown, 0..pi. */
  misalign: number;
  airTime: number;
  flips: number;
}

/** Deterministic fixed-timestep rider. No DOM, no clock: call `step(hold)` once per STEP. */
export class Sim {
  x = 0;
  y: number;
  /** Air velocity (only meaningful when not grounded). */
  vx = 0;
  vy = 0;
  /** Speed along the surface (only meaningful when grounded). */
  speed: number;
  grounded = true;
  /** Body angle, radians counter-clockwise; a front flip decreases it. */
  angle: number;
  time = 0;
  airTime = 0;
  /** Rotation accumulated by holding in this jump. */
  spin = 0;
  totalAir = 0;
  clean = 0;
  bad = 0;
  flips = 0;
  over = false;
  /** Ascending by x. */
  readonly bugs: Bug[];
  last: Landing | null = null;
  /** Counts landings graded, so a renderer can notice a new one. */
  landings = 0;
  /** Seconds held on the ground so far, for the pop. */
  charge = 0;
  #held = false;

  readonly ground: Heightfield;
  readonly tuning: Tuning;
  #nextBug = 0;

  constructor(ground: Heightfield, tuning: Tuning = TUNING, bugXs: readonly number[] = []) {
    this.ground = ground;
    this.bugs = [...bugXs].sort((a, b) => a - b).map((x) => ({ x, hit: false, cleared: false }));
    this.tuning = tuning;
    this.y = ground.height(0);
    this.angle = Math.atan(ground.slope(0));
    this.speed = tuning.startSpeed;
  }

  get bugsCleared(): number {
    return this.bugs.filter((b) => b.cleared).length;
  }

  get bugsHit(): number {
    return this.bugs.filter((b) => b.hit).length;
  }

  get distance(): number {
    return this.x;
  }

  get score(): number {
    const t = this.tuning;
    return Math.round(this.x * t.distScore + this.totalAir * t.airScore + this.clean * t.cleanScore + this.flips * t.flipScore + this.bugsCleared * t.bugScore);
  }

  step(hold: boolean): void {
    if (this.over) return;
    if (this.grounded) this.#roll(hold);
    else this.#fly(hold);
    this.#bugs();
    this.#held = hold;
    this.time += STEP;
    if (this.x >= this.ground.length) this.over = true;
  }

  #roll(hold: boolean): void {
    const t = this.tuning;
    const g = this.ground;
    const k = g.slope(this.x);
    const cos = 1 / Math.sqrt(1 + k * k);
    const sin = k * cos;
    const grav = t.gravity * (hold ? 1 + t.diveBoost : 1);

    this.speed += (-grav * sin - t.drag * this.speed * this.speed) * STEP;
    if (this.speed < t.minSpeed) this.speed = t.minSpeed;

    // Release anywhere: the longer the hold, and the deeper in a dip, the bigger the pop away from the surface.
    if (hold) this.charge = Math.min(t.chargeTime, this.charge + STEP);
    else if (this.#held) {
      const load = Math.min(1, Math.max(0, (g.curve(this.x) * cos * cos * cos * this.speed * this.speed) / t.gravity));
      const pop = (t.popMin + (t.popMax - t.popMin) * (this.charge / t.chargeTime)) * (1 + t.loadGain * load);
      this.charge = 0;
      this.#launch(this.speed * cos - pop * sin, this.speed * sin + pop * cos);
      return;
    }

    this.x += this.speed * cos * STEP;
    const k2 = g.slope(this.x);
    const cos2 = 1 / Math.sqrt(1 + k2 * k2);
    this.y = g.height(this.x);
    this.angle = Math.atan(k2);

    // Crest: the surface falls away faster than gravity can bend the path, so the rider leaves it.
    const kappa = g.curve(this.x) * cos2 * cos2 * cos2;
    if (-kappa * this.speed * this.speed > grav * cos2) this.#launch(this.speed * cos2, this.speed * k2 * cos2);
  }

  #bugs(): void {
    const t = this.tuning;
    for (let b = this.bugs[this.#nextBug]; b; b = this.bugs[this.#nextBug]) {
      if (this.x < b.x - t.bugRadius) return;
      if (this.x > b.x + t.bugRadius) {
        // Passed without touching it: it was jumped.
        if (!b.hit) b.cleared = true;
        this.#nextBug++;
        continue;
      }
      if (!b.hit && this.y - this.ground.height(this.x) < t.bugHeight) {
        b.hit = true;
        if (this.grounded) this.speed = Math.max(t.minSpeed, this.speed * t.bugKeep);
        else {
          this.vx *= t.bugKeep;
          this.vy *= t.bugKeep;
        }
      }
      return;
    }
  }

  #launch(vx: number, vy: number): void {
    this.grounded = false;
    this.vx = vx;
    this.vy = vy;
    this.airTime = 0;
    this.spin = 0;
    this.charge = 0;
  }

  #fly(hold: boolean): void {
    const t = this.tuning;
    this.vy -= t.gravity * STEP;
    this.x += this.vx * STEP;
    this.y += this.vy * STEP;
    this.airTime += STEP;
    if (hold) {
      this.angle -= t.spinRate * STEP;
      this.spin += t.spinRate * STEP;
    } else {
      const heading = Math.atan2(this.vy, this.vx);
      this.angle += wrap(heading - this.angle) * Math.min(1, t.alignRate * STEP);
    }

    const gy = this.ground.height(this.x);
    if (this.y <= gy) this.#land(gy);
  }

  #land(gy: number): void {
    const t = this.tuning;
    const k = this.ground.slope(this.x);
    const theta = Math.atan(k);
    const misalign = Math.abs(wrap(this.angle - theta));
    const clean = misalign < t.cleanAngle;
    const graded = this.airTime >= t.minAir;
    const flips = clean && graded ? Math.floor(this.spin / TAU + 0.15) : 0;

    // Keep only the velocity along the surface; the rest is absorbed.
    const along = this.vx * Math.cos(theta) + this.vy * Math.sin(theta);
    this.speed = Math.max(t.minSpeed, along * (clean ? t.cleanBoost : t.badKeep));
    this.y = gy;
    this.angle = theta;
    this.grounded = true;

    if (graded) {
      this.totalAir += this.airTime;
      if (clean) this.clean++;
      else this.bad++;
      this.flips += flips;
      this.last = { clean, misalign, airTime: this.airTime, flips };
      this.landings++;
    }
  }
}

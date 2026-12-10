import type { Bike } from './bike.ts';
import { FEEL, type Feel } from './feel.ts';

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  /** Radius in metres at birth; it grows as the puff spreads. */
  size: number;
  kind: 'dust' | 'chip' | 'scrub';
}

const MAX = 300;

/** Dust, tyre scrub and landing squash. Pure and deterministic (own seeded generator): no DOM, no clock. */
export class Fx {
  readonly particles: Particle[] = [];
  /** 0..squashMax: how much the rider is squashed right now. */
  squash = 0;
  #seen: number;
  #acc = 0;
  #scrub = 0;
  #seed = 1;

  constructor(bike: Bike) {
    this.#seen = bike.impactSeq;
  }

  /** Forget everything (new run). */
  reset(bike: Bike): void {
    this.particles.length = 0;
    this.squash = 0;
    this.#seen = bike.impactSeq;
    this.#acc = this.#scrub = 0;
  }

  #rnd(): number {
    this.#seed = (this.#seed * 1103515245 + 12345) & 0x7fffffff;
    return this.#seed / 0x7fffffff;
  }

  /** Where the rear tyre meets the surface. */
  static rearContact(b: Bike): { x: number; y: number } {
    const t = b.tuning;
    const c = Math.cos(b.angle);
    const s = Math.sin(b.angle);
    return { x: b.x - (t.wheelbase / 2) * c + (t.wheelDrop + t.wheelRadius) * s, y: b.y - (t.wheelbase / 2) * s - (t.wheelDrop + t.wheelRadius) * c };
  }

  #emit(x: number, y: number, vx: number, vy: number, size: number, life: number, kind: Particle['kind']): void {
    if (this.particles.length >= MAX) return;
    this.particles.push({ x, y, vx, vy, age: 0, life, size, kind });
  }

  update(dt: number, b: Bike, brake: boolean, feel: Feel = FEEL): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.age += dt;
      if (p.age >= p.life) {
        this.particles[i] = this.particles[this.particles.length - 1]!;
        this.particles.pop();
        continue;
      }
      const drag = Math.max(0, 1 - 3 * dt);
      p.vx *= drag;
      p.vy = p.vy * drag + (p.kind === 'chip' ? -9 * dt : 0.6 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.squash *= Math.exp(-feel.squashDecay * dt);

    if (b.impactSeq !== this.#seen) {
      this.#seen = b.impactSeq;
      if (b.impact >= feel.landMin) {
        this.squash = Math.max(this.squash, Math.min(feel.squashMax, b.impact * feel.squashPerImpact));
        const n = Math.min(feel.burstMax, Math.round(b.impact * feel.burstPerImpact));
        const t = b.tuning;
        const c = Math.cos(b.angle);
        const s = Math.sin(b.angle);
        const x = b.x + (t.wheelDrop + t.wheelRadius) * s;
        const y = b.y - (t.wheelDrop + t.wheelRadius) * c;
        const kind = b.surface === 'wood' ? 'chip' : 'dust';
        for (let i = 0; i < n; i++) {
          const dir = this.#rnd() < 0.5 ? -1 : 1;
          this.#emit(x + (this.#rnd() - 0.5), y, b.vx * 0.3 + dir * b.impact * 0.3 * (0.3 + this.#rnd()), 0.4 + b.impact * 0.15 * this.#rnd(), 0.15 + 0.2 * this.#rnd(), 0.5 + 0.5 * this.#rnd(), kind);
        }
      }
    }

    const speed = b.speed;
    const surface = b.surface;
    if (surface === 'air') {
      this.#acc = this.#scrub = 0;
      return;
    }
    const rear = Fx.rearContact(b);
    if (speed > feel.dustSpeed) {
      this.#acc += ((feel.dustRate * speed) / 10) * dt * (surface === 'wood' ? 0.4 : 1);
      for (; this.#acc >= 1; this.#acc--) {
        this.#emit(rear.x, rear.y, -b.vx * 0.12 + (this.#rnd() - 0.5), 0.3 + this.#rnd() * 0.8, 0.1 + 0.15 * this.#rnd(), 0.4 + 0.5 * this.#rnd(), surface === 'wood' ? 'chip' : 'dust');
      }
    }
    if (brake && speed > 2) {
      this.#scrub += ((feel.scrubRate * speed) / 10) * dt;
      for (; this.#scrub >= 1; this.#scrub--) {
        this.#emit(rear.x, rear.y, -b.vx * 0.25 + (this.#rnd() - 0.5), 0.2 + this.#rnd() * 0.5, 0.12 + 0.1 * this.#rnd(), 0.35 + 0.4 * this.#rnd(), 'scrub');
      }
    } else this.#scrub = 0;
  }
}

/** Speed-line strength 0..1: zero below lineSpeed, one at lineSpeed + 10 m/s. */
export function lineStrength(speed: number, feel: Feel = FEEL): number {
  return Math.min(1, Math.max(0, (speed - feel.lineSpeed) / 10));
}

import type { Feature } from './ground.ts';
import { cos, sin } from './fmath.ts';

/**
 * The route seen from above. The sim is a side profile: x is distance down the trail and y is height. A `Plan` says where that
 * profile runs on the mountain (world X, Z) and which way it faces. The renderer and steering model share this curvature.
 * Pure: no DOM, no clock. World axes: Y up; heading `h` faces (cos h, sin h) in (X, Z); right of travel is
 * (-sin h, cos h).
 */
export interface Pose {
  x: number;
  z: number;
  h: number;
}

/** Features a turn may sit in: no one is in the air there. */
const TURNABLE: Partial<Record<Feature['kind'], true>> = { berm: true, swell: true, rollers: true, whoops: true, logs: true, steep: true };

export const PLAN = {
  /** Heading the route swings to either side of the fall line, by feature (rad). A berm is a real corner; the rest are bends. */
  bermSwing: 0.55,
  bendSwing: 0.35,
  /** Each swing is scaled by 1 +- this, picked by the seed. */
  jitter: 0.15,
  /** Turns closer than this (m) to the previous one are skipped, so a run is never one long wobble. */
  minGap: 45,
  /** A turn is at least this long (m), whatever the feature. */
  minTurn: 18,
  /** Table spacing (m). */
  step: 0.5,
} as const;

/** Deterministic value in [0, 1) from two integers. */
function rnd(seed: number, i: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i + 1, 0xc2b2ae35)) | 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
}

export interface Turn {
  x0: number;
  x1: number;
  from: number;
  to: number;
}

export function isHairpin(turn: Turn): boolean {
  return Math.abs(turn.to - turn.from) >= 2 * Math.PI / 3 - 1e-6;
}

export class Plan {
  readonly #xs: Float64Array;
  readonly #zs: Float64Array;
  readonly #hs: Float64Array;
  readonly length: number;
  readonly turns: readonly Turn[];

  /** `length` is the profile's length in x; `seed` makes the same features wind differently. */
  constructor(length: number, features: readonly (Feature & { corner?: { sweep: number; apex: number } })[], seed: number,
    weaves?: readonly { x0: number; x1: number; swing: number }[], bankSwing?: number, survey?: readonly Turn[]) {
    this.length = length;
    const turns: Turn[] = survey ? [...survey] : [];
    let sign = rnd(seed, 0) < 0.5 ? -1 : 1;
    let lastEnd = -Infinity;
    let heading = 0;
    if (!survey) [...features]
      .filter((f) => TURNABLE[f.kind])
      .sort((a, b) => a.x0 - b.x0)
      .forEach((f, i) => {
        // A berm's turn ends at its lip; the other kinds use their whole length.
        const x1 = f.kind === 'berm' ? (f.lip ?? f.x1) : f.x1;
        // Authored downhill banks have their own spacing: never skip one of
        // the connected corners just because there's no jump set between.
        if (x1 - f.x0 < PLAN.minTurn || bankSwing === undefined && f.x0 - lastEnd < PLAN.minGap) return;
        // A sculpted bank and its return share a movable apex. Coming back to
        // the entry bearing keeps repeated same-hand banks from looping back.
        if (f.corner) {
          const mid = f.x0 + (x1 - f.x0) * f.corner.apex;
          const to = heading + f.corner.sweep;
          turns.push({ x0: f.x0, x1: mid, from: heading, to }, { x0: mid, x1, from: to, to: heading });
          lastEnd = x1;
          return;
        }
        const swing = (bankSwing ?? (f.kind === 'berm' ? PLAN.bermSwing : PLAN.bendSwing)) * (1 + PLAN.jitter * (2 * rnd(seed, i + 1) - 1));
        // The first turn starts from its far side, so the route oscillates around the fall line.
        const to = sign * swing;
        turns.push({ x0: f.x0, x1, from: turns.length ? heading : -to, to });
        heading = to;
        sign = -sign;
        lastEnd = x1;
      });
    // Authored pairs between main bends return to the same bearing. Keep
    // them out of the seeded sequence so they don't move later corners.
    if (weaves) for (const { x0, x1, swing } of weaves) {
      const i = turns.findIndex(t => t.x0 > x0);
      const at = i < 0 ? turns.length : i;
      const from = turns[at - 1]?.to ?? turns[0]?.from ?? 0;
      const mid = (x0 + x1) / 2;
      turns.splice(at, 0, { x0, x1: mid, from, to: from + swing }, { x0: mid, x1, from: from + swing, to: from });
    }
    this.turns = turns;
    const n = Math.ceil(length / PLAN.step) + 1;
    this.#xs = new Float64Array(n);
    this.#zs = new Float64Array(n);
    this.#hs = new Float64Array(n);
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      const h = this.#heading(i * PLAN.step);
      if (i > 0) {
        const hm = (h + this.#hs[i - 1]!) / 2;
        // x is horizontal distance along the trail, so each step covers exactly `step` metres of ground.
        cx += PLAN.step * cos(hm);
        cz += PLAN.step * sin(hm);
      }
      this.#xs[i] = cx;
      this.#zs[i] = cz;
      this.#hs[i] = h;
    }
  }

  /** Alternate surveys can wind through more metres at the same race station. */
  protected setPose(i: number, point: Pick<Pose, 'x' | 'z'>, h: number): void {
    this.#xs[i] = point.x;
    this.#zs[i] = point.z;
    this.#hs[i] = h;
  }

  scale(_x: number): number { return 1; }

  #heading(x: number): number {
    let h = this.turns[0]?.from ?? 0;
    for (const t of this.turns) {
      if (x <= t.x0) return h;
      if (x >= t.x1) {
        h = t.to;
        continue;
      }
      const u = (x - t.x0) / (t.x1 - t.x0);
      return t.from + (t.to - t.from) * u * u * (3 - 2 * u);
    }
    return h;
  }

  /** Where profile distance `x` is on the mountain. Before 0 and past the end the route runs straight on. */
  at(x: number): Pose {
    const last = this.#hs.length - 1;
    if (x <= 0) {
      const h = this.#hs[0]!;
      return { x: x * cos(h), z: x * sin(h), h };
    }
    const f = x / PLAN.step;
    if (f >= last) {
      const h = this.#hs[last]!;
      const d = x - last * PLAN.step;
      return { x: this.#xs[last]! + d * cos(h), z: this.#zs[last]! + d * sin(h), h };
    }
    const i = Math.floor(f);
    const t = f - i;
    return {
      x: this.#xs[i]! + (this.#xs[i + 1]! - this.#xs[i]!) * t,
      z: this.#zs[i]! + (this.#zs[i + 1]! - this.#zs[i]!) * t,
      h: this.#hs[i]! + (this.#hs[i + 1]! - this.#hs[i]!) * t,
    };
  }

  /** Same interpolation as at(), without allocating poses for each tyre update. */
  #bearing(x: number): number {
    const f = Math.max(0, Math.min(this.#hs.length - 1, x / PLAN.step));
    const i = Math.min(this.#hs.length - 2, Math.floor(f));
    return this.#hs[i]! + (this.#hs[i + 1]! - this.#hs[i]!) * (f - i);
  }

  /** Heading change per metre at x: positive turns right. */
  turn(x: number, d = 1): number {
    return (this.#bearing(x + d) - this.#bearing(x - d)) / (2 * d);
  }
}

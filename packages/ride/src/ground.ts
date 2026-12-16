import { hypot } from './fmath.ts';
/** A raised surface (ramp, plank) that only collides from above, so a rider can pass under it. */
export interface Deck {
  xs: number[];
  ys: number[];
  /** A wallride's wall: it only holds a rider going at least `WALL.stickSpeed`. Slower, it is not there and the rider drops to the dirt under it. */
  wall?: boolean;
  /** A fork's high line: only wheels ride it, so a rider who does not hop onto it passes under it, body and all. */
  hop?: boolean;
}

/** The wallride rule. Mutable for `?tune`. */
export const WALL = {
  /** Speed (m/s) a wall holds you at. Below it you slide off onto the trail under the wall, and it does not take you back. */
  stickSpeed: 10,
  /** How hard a wall holds a wheel that is within `reach` metres of it (in g, per bike): what keeps you on over its curve. */
  pull: 1.5,
  reach: 0.5,
};

function segIndex(xs: ArrayLike<number>, x: number): number {
  let lo = 0;
  let hi = xs.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The ground as a polyline (x ascending), so walls, pits and planks collide like any other surface. */
export class Ground {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  /** Intervals where the surface is a pit; the design line (for pace ghosts) crosses these in a straight line. */
  readonly pits: readonly { x0: number; x1: number }[];
  readonly decks: readonly Deck[];
  readonly rocks: readonly { x0: number; x1: number }[];
  /** A table's deck, from its lip to the knuckle: a landing whose wheels touch down here cased the jump (`Bike` grades it sketchy). */
  readonly cases: readonly { x0: number; x1: number }[];

  constructor(xs: number[], ys: number[], pits: { x0: number; x1: number }[] = [], decks: Deck[] = [], rocks: { x0: number; x1: number }[] = [], cases: { x0: number; x1: number }[] = []) {
    this.decks = decks;
    this.rocks = rocks;
    this.cases = cases;
    if (xs.length < 2 || xs.length !== ys.length) throw new Error('ground needs matching points');
    for (let i = 1; i < xs.length; i++) if (!(xs[i]! > xs[i - 1]!)) throw new Error('ground x must ascend');
    this.xs = Float64Array.from(xs);
    this.ys = Float64Array.from(ys);
    this.pits = pits;
  }

  /** Whether x is on a table's deck, short of its knuckle. */
  casedAt(x: number): boolean {
    return this.cases.some((c) => x >= c.x0 && x < c.x1);
  }

  get length(): number {
    return this.xs[this.xs.length - 1]!;
  }

  /** Index of the segment containing x (clamped). */
  seg(x: number): number {
    return segIndex(this.xs, x);
  }

  height(x: number): number {
    const i = this.seg(x);
    const x0 = this.xs[i]!;
    const t = Math.min(1, Math.max(0, (x - x0) / (this.xs[i + 1]! - x0)));
    return this.ys[i]! + (this.ys[i + 1]! - this.ys[i]!) * t;
  }

  slope(x: number): number {
    const i = this.seg(x);
    return (this.ys[i + 1]! - this.ys[i]!) / (this.xs[i + 1]! - this.xs[i]!);
  }

  /** Height of what a rider rolls on at x: the ground, or a plank's deck over it (a skinny's lip is its plank's end, above the dirt). */
  top(x: number): number {
    let y = this.height(x);
    for (const d of this.decks) {
      if (d.wall || d.hop || x < d.xs[0]! || x > d.xs[d.xs.length - 1]!) continue;
      for (let i = 1; i < d.xs.length; i++) {
        if (x > d.xs[i]!) continue;
        const k = (x - d.xs[i - 1]!) / (d.xs[i]! - d.xs[i - 1]! || 1);
        y = Math.max(y, d.ys[i - 1]! + k * (d.ys[i]! - d.ys[i - 1]!));
        break;
      }
    }
    return y;
  }

  /** Surface height with pits bridged by a straight line: the path an ideal rider flies. */
  line(x: number): number {
    for (const d of this.decks) {
      if (x >= d.xs[0]! && x <= d.xs[d.xs.length - 1]!) {
        const i = segIndex(d.xs, x);
        const t = (x - d.xs[i]!) / (d.xs[i + 1]! - d.xs[i]!);
        return d.ys[i]! + (d.ys[i + 1]! - d.ys[i]!) * t;
      }
    }
    for (const p of this.pits) {
      if (x > p.x0 && x < p.x1) {
        const a = this.height(p.x0);
        return a + ((this.height(p.x1) - a) * (x - p.x0)) / (p.x1 - p.x0);
      }
    }
    return this.height(x);
  }

  /** What a chassis centred at (x, y) rides on: `wood` when a deck is 0.3 to 1.1 m below it (a rider on a deck sits about 0.7 m above it), `rock` on a slab, else `dirt`. */
  surfaceAt(x: number, y: number): 'dirt' | 'wood' | 'rock' {
    for (const d of this.decks) {
      if (x < d.xs[0]! || x > d.xs[d.xs.length - 1]!) continue;
      const i = segIndex(d.xs, x);
      const t = (x - d.xs[i]!) / (d.xs[i + 1]! - d.xs[i]!);
      const dy = y - (d.ys[i]! + (d.ys[i + 1]! - d.ys[i]!) * t);
      if (dy > 0.3 && dy < 1.1) return 'wood';
    }
    return this.onRock(x) ? 'rock' : 'dirt';
  }

  onRock(x: number): boolean {
    return this.rocks.some((r) => x >= r.x0 && x <= r.x1);
  }

  /**
   * Nearest surface point to (px, py) within `reach`, and the surface's upward normal there.
   * `below` is true when the point is under the ground (tunnelled), so callers can push it back out.
   * Decks only count from above, wall decks only when `walls` (the rider is holding a wall: `Bike`), and hop decks only for a wheel
   * (not `body`).
   */
  nearest(px: number, py: number, reach: number, walls = true, body = false): { qx: number; qy: number; nx: number; ny: number; d: number; below: boolean } | null {
    let best = this.#scan(this.xs, this.ys, true, px, py, reach, null);
    for (const d of this.decks) {
      if (px + reach < d.xs[0]! || px - reach > d.xs[d.xs.length - 1]!) continue;
      if ((d.wall && !walls) || (d.hop && body)) continue;
      best = this.#scan(d.xs, d.ys, false, px, py, reach, best);
    }
    return best && best.d <= reach ? best : null;
  }

  /** Nearest point on a wall deck within `reach`, from above: what a held wall pulls a wheel onto. */
  nearestWall(px: number, py: number, reach: number): { qx: number; qy: number; nx: number; ny: number; d: number; below: boolean } | null {
    let best: { qx: number; qy: number; nx: number; ny: number; d: number; below: boolean } | null = null;
    for (const d of this.decks) {
      if (!d.wall || px + reach < d.xs[0]! || px - reach > d.xs[d.xs.length - 1]!) continue;
      best = this.#scan(d.xs, d.ys, false, px, py, reach, best);
    }
    return best && best.d <= reach ? best : null;
  }

  /** True inside a wall's span. */
  inWall(x: number): boolean {
    return this.decks.some((d) => d.wall && x >= d.xs[0]! && x <= d.xs[d.xs.length - 1]!);
  }

  #scan(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    solid: boolean,
    px: number,
    py: number,
    reach: number,
    start: { qx: number; qy: number; nx: number; ny: number; d: number; below: boolean } | null,
  ): { qx: number; qy: number; nx: number; ny: number; d: number; below: boolean } | null {
    let best = start;
    for (let i = segIndex(xs, px - reach); i < xs.length - 1 && xs[i]! <= px + reach; i++) {
      const ax = xs[i]!;
      const ay = ys[i]!;
      const ex = xs[i + 1]! - ax;
      const ey = ys[i + 1]! - ay;
      const len2 = ex * ex + ey * ey;
      const t = Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / len2));
      const qx = ax + ex * t;
      const qy = ay + ey * t;
      const d = hypot(px - qx, py - qy);
      if (best && d >= best.d) continue;
      const len = Math.sqrt(len2);
      const nx = -ey / len;
      const ny = ex / len;
      const below = (px - qx) * nx + (py - qy) * ny < 0;
      if (below && !solid) continue;
      best = { qx, qy, nx, ny, d, below };
    }
    return best;
  }
}

/** Knot: absolute position and slope the surface passes through. */
export type Knot = readonly [x: number, y: number, slope: number];

export interface Feature {
  kind:
    | 'kicker' | 'drop' | 'bigdrop' | 'gap' | 'double' | 'bridge' | 'rollers' | 'whoops' | 'logs' | 'skinny' | 'berm' | 'swell' | 'steep' | 'slab' | 'table'
    | 'stepup' | 'stepdown' | 'rockroll' | 'wallride' | 'manual' | 'fork'
    // Park tech (`park.ts`): a steep chute, roots across the line, a rock garden, a ledge to drop off.
    | 'chute' | 'roots' | 'garden' | 'ledge';
  x0: number;
  x1: number;
  /** Take-off lip x for jumps. */
  lip?: number;
  /** The speed (m/s) a jump was built for at its lip: the A-Line jumps are shaped from the flight off it at this speed. */
  speed?: number;
  /**
   * Where the feature's natural move is judged (`moves.ts`): a step-up's top, a step-down's sweet spot, a rock roll's face, a wall, a
   * manual pad's top, a fork's high line (its deck).
   */
  zone?: { x0: number; x1: number };
  /**
   * Tech (`park.ts`): the fastest a rider can enter it and come out on two wheels (m/s), measured when the trail is built. Faster is a
   * crash waiting to happen; a rider who knows the line has scrubbed down to it by `x0` and holds it to `x1` (`overLimit`).
   */
  limit?: number;
  /** The entry speeds (m/s) the limit was picked from: the widest window a rider got through it at, slowest and fastest. */
  window?: [number, number];
}

/** How hard a rider who knows the line reckons the brakes slow the bike on a descent (m/s^2): where braking for a `limit` starts. */
export const BRAKE_PLAN = 3;

/** What `flightLength` adds to the throw off the ramp (m/s up): a pop. Measured so that no flight on the park trails comes out more than 2 m short. */
export const FLIGHT_POP = 2;

/**
 * How far along x (m) a rider who leaves the surface at `lip` going `speed` flies before it lands: a drag-free throw off the slope a
 * metre back on the ramp (the bike leaves along the ramp, not at its rounded end) plus `FLIGHT_POP`. The surface is what a rider rolls
 * on (`Ground.top`): a skinny's flight starts from its plank's end and lands on the dirt below it. An estimate for planning, which errs
 * long: over the flights of the expert on the park trails it is never more than 2 m short.
 */
export function flightLength(ground: Ground, lip: number, speed: number, gravity: number): number {
  const y0 = ground.top(lip);
  const m = y0 - ground.top(lip - 1);
  const c = 1 / Math.sqrt(1 + m * m);
  const vx = speed * c;
  const vy = speed * m * c + FLIGHT_POP;
  for (let t = 0.1; t < 4; t += 0.05) {
    const x = lip + vx * t;
    if (y0 + vy * t - 0.5 * gravity * t * t <= ground.top(x)) return x - lip;
  }
  return vx * 4;
}

/**
 * Whether a rider at `x` going `speed` should be braking for a feature's `limit`: inside it and over the limit, or before it and too fast
 * to scrub down to the limit by its start at `BRAKE_PLAN`. With `ground` (and `gravity`), braking only counts on the ground: each jump
 * between here and the feature, taken in track order (`features` is), takes the metres it flies out of the braking distance, at the
 * speed the rider would reach its lip at by braking on the ground metres before it (the earlier flights are not braked in). A jump the
 * rider is still airborne over is not taken.
 */
export function overLimit(features: readonly Feature[], x: number, speed: number, ground?: Ground, gravity = 9.81): boolean {
  for (const f of features) {
    if (f.limit === undefined || x >= f.x1 || speed <= f.limit) continue;
    if (x >= f.x0 - 1) return true;
    let room = f.x0 - x;
    if (ground) {
      let at = x;
      let braked = 0;
      for (const j of features) {
        if (j === f || j.lip === undefined || j.lip <= at || j.lip >= f.x0) continue;
        braked += j.lip - at;
        const flight = flightLength(ground, j.lip, Math.sqrt(Math.max(0, speed * speed - 2 * BRAKE_PLAN * braked)), gravity);
        room -= flight;
        at = j.lip + flight;
      }
    }
    if (room < (speed * speed - f.limit * f.limit) / (2 * BRAKE_PLAN) + 3) return true;
  }
  return false;
}

/** Builds a ground left to right. Chunks append through the cursor and always end on the baseline slope, so they compose. */
export class PathBuilder {
  xs: number[] = [0];
  ys: number[] = [0];
  slope: number;
  readonly pits: { x0: number; x1: number }[] = [];
  readonly decks: Deck[] = [];
  /** Stretches of bare rock: less grip, a different sound and colour. */
  readonly rocks: { x0: number; x1: number }[] = [];
  /** Table decks, lip to knuckle: landing on one is casing it (see `Ground.cases`). */
  readonly cases: { x0: number; x1: number }[] = [];
  readonly features: Feature[] = [];

  constructor(baseSlope: number) {
    this.slope = baseSlope;
  }

  get x(): number {
    return this.xs[this.xs.length - 1]!;
  }

  get y(): number {
    return this.ys[this.ys.length - 1]!;
  }

  /** A cubic Hermite spline through the knots (first knot must be the cursor); samples at most `step` metres apart. */
  spline(knots: readonly Knot[], step = 0.25): void {
    for (let k = 0; k + 1 < knots.length; k++) {
      const [xa, ya, ma] = knots[k]!;
      const [xb, yb, mb] = knots[k + 1]!;
      const w = xb - xa;
      const n = Math.max(1, Math.ceil(w / step));
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const t2 = t * t;
        const t3 = t2 * t;
        this.#push(xa + w * t, (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * w * ma + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * w * mb);
      }
    }
  }

  /** Straight run to (x, y). */
  line(x: number, y: number): void {
    this.#push(x, y);
  }

  #push(x: number, y: number): void {
    if (x <= this.x) return;
    this.xs.push(x);
    this.ys.push(y);
  }

  /** Eases from slope `from` onto `slope` over `len` metres (a smooth run-out). */
  blendTo(len: number, slope: number, from: number): void {
    const x = this.x;
    const y = this.y;
    this.spline([[x, y, from], [x + len, y + slope * len * 0.5 + from * len * 0.5, slope]]);
  }
}

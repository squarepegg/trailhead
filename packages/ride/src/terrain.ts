/** A 1D ground profile in metres: x to the right, height up. All three are analytic, so the sim needs no sampling. */
export interface Heightfield {
  /** The run ends at this x. */
  length: number;
  height(x: number): number;
  /** dh/dx */
  slope(x: number): number;
  /** d²h/dx² */
  curve(x: number): number;
}

/** Smooth ground through control points (x ascending): a half cosine between neighbours, so slope is 0 at every point. */
export function fromPoints(points: readonly (readonly [number, number])[]): Heightfield {
  if (points.length < 2) throw new Error('need at least two control points');
  const last = points[points.length - 1]!;
  const seg = (x: number) => {
    let lo = 0;
    let hi = points.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid]![0] <= x) lo = mid;
      else hi = mid - 1;
    }
    const [xa, ya] = points[lo]!;
    const [xb, yb] = points[lo + 1]!;
    const w = xb - xa;
    return { ya, dy: yb - ya, w, t: Math.min(1, Math.max(0, (x - xa) / w)) };
  };
  return {
    length: last[0],
    height(x) {
      const { ya, dy, t } = seg(x);
      return ya + (dy * (1 - Math.cos(Math.PI * t))) / 2;
    },
    slope(x) {
      const { dy, w, t } = seg(x);
      return (dy * Math.PI * Math.sin(Math.PI * t)) / (2 * w);
    },
    curve(x) {
      const { dy, w, t } = seg(x);
      return (dy * Math.PI * Math.PI * Math.cos(Math.PI * t)) / (2 * w * w);
    },
  };
}

/** A knot of a profile: offset from the profile start, height added to the ground there, and the slope added there. */
export type Knot = readonly [dx: number, dy: number, slope: number];

/** A local shape added to the ground: a cubic Hermite spline through `knots` (first at dx 0, first and last add nothing). */
export interface Profile {
  /** What it is, so the renderer can draw it distinctly. */
  kind: 'kicker' | 'drop';
  x: number;
  knots: readonly Knot[];
  /** Where the launch happens (kicker lip) or the edge is (drop), metres from `x`. */
  edge: number;
}

export const profileEnd = (p: Profile): number => p.x + p.knots[p.knots.length - 1]![0];

/** A ramp: eases up over `rise` metres to `height` with an upward slope at the lip, then falls away over `fall` metres. */
export function kicker(x: number, height: number, rise = 12, fall = 5, lipSlope = 0.9): Profile {
  return { kind: 'kicker', x, edge: rise, knots: [[0, 0, 0], [rise, height, lipSlope], [rise + fall, 0, 0]] };
}

/** A drop: flat to an edge, a steep face down `depth` metres in `face` metres, then a long gentle run-out back to the ground. */
export function drop(x: number, depth: number, face = 6, runout = 28): Profile {
  return { kind: 'drop', x, edge: 0, knots: [[0, 0, 0], [face, -depth, 0], [face + runout, 0, 0]] };
}

/** `base` plus non-overlapping profiles (any order). Derivatives stay analytic, so the sim needs no special case. */
export function withProfiles(base: Heightfield, profiles: readonly Profile[]): Heightfield {
  const sorted = [...profiles].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.x < profileEnd(sorted[i - 1]!)) throw new Error('profiles overlap');
  }
  /** The profile piece under x as Hermite terms, or null. */
  const find = (x: number) => {
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const p = sorted[mid]!;
      if (x < p.x) hi = mid - 1;
      else if (x >= profileEnd(p)) lo = mid + 1;
      else {
        const dx = x - p.x;
        let k = 0;
        while (p.knots[k + 1]![0] <= dx) k++;
        const [xa, ya, ma] = p.knots[k]!;
        const [xb, yb, mb] = p.knots[k + 1]!;
        const w = xb - xa;
        return { t: (dx - xa) / w, w, ya, yb, ma, mb };
      }
    }
    return null;
  };
  return {
    length: base.length,
    height(x) {
      const f = find(x);
      if (!f) return base.height(x);
      const { t, w } = f;
      const t2 = t * t;
      const t3 = t2 * t;
      return base.height(x) + (2 * t3 - 3 * t2 + 1) * f.ya + (t3 - 2 * t2 + t) * w * f.ma + (-2 * t3 + 3 * t2) * f.yb + (t3 - t2) * w * f.mb;
    },
    slope(x) {
      const f = find(x);
      if (!f) return base.slope(x);
      const { t, w } = f;
      const t2 = t * t;
      return base.slope(x) + ((6 * t2 - 6 * t) * (f.ya - f.yb)) / w + (3 * t2 - 4 * t + 1) * f.ma + (3 * t2 - 2 * t) * f.mb;
    },
    curve(x) {
      const f = find(x);
      if (!f) return base.curve(x);
      const { t, w } = f;
      return base.curve(x) + ((12 * t - 6) * (f.ya - f.yb)) / (w * w) + ((6 * t - 4) * f.ma + (6 * t - 2) * f.mb) / w;
    },
  };
}

/** The R0 toy ground: sines plus Gaussian bumps and a slight net descent, deterministic per seed. */
export function fakeTerrain(seed = 7, length = 1800): Heightfield {
  const rand = mulberry(seed);
  const bumps = Array.from({ length: Math.floor(length / 60) }, (_, i) => ({
    c: 30 + i * 60 + rand() * 40,
    a: (rand() < 0.5 ? -1 : 1) * (2 + rand() * 3),
    s: 4 + rand() * 4,
  }));
  const phase = rand() * 6;
  const DESCENT = 0.035;
  const gauss = (x: number, b: { c: number; a: number; s: number }) => {
    const d = x - b.c;
    return { e: b.a * Math.exp((-d * d) / (2 * b.s * b.s)), d, s2: b.s * b.s };
  };
  return {
    length,
    height(x) {
      let y = 9 * Math.sin(x / 22) + 3 * Math.sin(x / 9 + phase) - DESCENT * x;
      for (const b of bumps) if (Math.abs(x - b.c) < 5 * b.s) y += gauss(x, b).e;
      return y;
    },
    slope(x) {
      let y = (9 / 22) * Math.cos(x / 22) + (3 / 9) * Math.cos(x / 9 + phase) - DESCENT;
      for (const b of bumps) if (Math.abs(x - b.c) < 5 * b.s) { const g = gauss(x, b); y -= (g.e * g.d) / g.s2; }
      return y;
    },
    curve(x) {
      let y = -(9 / (22 * 22)) * Math.sin(x / 22) - (3 / 81) * Math.sin(x / 9 + phase);
      for (const b of bumps) if (Math.abs(x - b.c) < 5 * b.s) { const g = gauss(x, b); y += g.e * ((g.d * g.d) / (g.s2 * g.s2) - 1 / g.s2); }
      return y;
    },
  };
}

function mulberry(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

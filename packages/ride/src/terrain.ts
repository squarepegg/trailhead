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

/** A kicker: a smooth bump of `height` metres over `width` metres starting at `x`, zero height and slope at both ends. */
export interface Bump {
  x: number;
  width: number;
  height: number;
}

/** `base` plus non-overlapping bumps (any order). Extra features reuse the same analytic interface, so the sim needs no special case. */
export function withBumps(base: Heightfield, bumps: readonly Bump[]): Heightfield {
  const sorted = [...bumps].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i]!.x < sorted[i - 1]!.x + sorted[i - 1]!.width) throw new Error('bumps overlap');
  }
  /** The bump covering x and its phase 2*pi*t, or null. */
  const find = (x: number) => {
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const b = sorted[mid]!;
      if (x < b.x) hi = mid - 1;
      else if (x >= b.x + b.width) lo = mid + 1;
      else return { b, a: (2 * Math.PI * (x - b.x)) / b.width };
    }
    return null;
  };
  return {
    length: base.length,
    height(x) {
      const f = find(x);
      return base.height(x) + (f ? (f.b.height * (1 - Math.cos(f.a))) / 2 : 0);
    },
    slope(x) {
      const f = find(x);
      return base.slope(x) + (f ? (f.b.height * Math.PI * Math.sin(f.a)) / f.b.width : 0);
    },
    curve(x) {
      const f = find(x);
      return base.curve(x) + (f ? (f.b.height * 2 * Math.PI * Math.PI * Math.cos(f.a)) / (f.b.width * f.b.width) : 0);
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

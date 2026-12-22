/** Ground that changes from side to side, over the profile the whole trail
 * shares. Tyres, terrain mesh and camera all sample this one survey, so a
 * hole you can see is a hole you can fall in. Stations are profile metres;
 * d is metres right of centre. */
export type ReliefFeature =
  /** A dirt wall on one side of a bend. It steepens with height: speed decides how high the bike settles. */
  | { kind: 'berm'; x0: number; x1: number; side: 1 | -1; foot: number; top: number; rise: number }
  /** Broken rock right across the trail. The three below are cut into it. */
  | { kind: 'rock'; x0: number; x1: number }
  /** A smooth plate, a little proud of the rock around it. d moves from d0 to d1 along its length. */
  | { kind: 'slab'; x0: number; x1: number; d0: number; d1: number; half: number; rise: number }
  /** Too big to roll or hop: touch it and you're off. */
  | { kind: 'boulder'; x0: number; x1: number; d: number; half: number; rise: number }
  /** A shelf that levels out, then drops off at x1. */
  | { kind: 'ledge'; x0: number; x1: number; d: number; half: number; rise: number }
  /** A hollow with a rounded way in and an abrupt far lip at x1. */
  | { kind: 'hole'; x0: number; x1: number; d: number; half: number; depth: number };

export type ReliefEdge = Extract<ReliefFeature, { kind: 'hole' | 'ledge' }>;
export type ReliefSurface = 'granite' | 'slab' | 'blown';

const unit = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => { const t = unit(v); return t * t * (3 - 2 * t); };

function slabCentre(f: Extract<ReliefFeature, { kind: 'slab' }>, x: number): number {
  return f.d0 + (f.d1 - f.d0) * smooth((x - f.x0) / (f.x1 - f.x0));
}

function lift(f: ReliefFeature, x: number, d: number): number {
  if (x < f.x0 || x > f.x1) return 0;
  switch (f.kind) {
    case 'rock': return 0;
    case 'boulder':
      return f.rise * smooth((f.half - Math.abs(d - f.d)) / .3) * smooth(Math.min(x - f.x0, f.x1 - x) / .5);
    case 'berm': {
      const u = unit((d * f.side - f.foot) / (f.top - f.foot));
      return f.rise * u * u * smooth(Math.min(x - f.x0, f.x1 - x) / 11);
    }
    case 'slab':
      return f.rise * smooth((f.half + .12 - Math.abs(d - slabCentre(f, x))) / .3) * smooth(Math.min(x - f.x0, f.x1 - x) / 1.5);
    case 'ledge': {
      const u = (x - f.x0) / (f.x1 - f.x0);
      return f.rise * Math.min(u / .88, (1 - u) / .12) * smooth((f.half - Math.abs(d - f.d)) / .25);
    }
    case 'hole': {
      const u = (x - f.x0) / (f.x1 - f.x0);
      return -f.depth * Math.min(smooth(u / .55), smooth((1 - u) / .38)) * smooth((f.half - Math.abs(d - f.d)) / .25);
    }
  }
}

/** Height over the shared profile. Features are sorted by x0. */
export function reliefHeight(features: readonly ReliefFeature[], x: number, d: number): number {
  let y = 0;
  for (const f of features) {
    if (f.x0 > x) break;
    y += lift(f, x, d);
  }
  return y;
}

/** Rock under a tyre, or undefined on plain dirt. */
export function reliefSurface(features: readonly ReliefFeature[], x: number, d: number): ReliefSurface | undefined {
  let surface: ReliefSurface | undefined;
  for (const f of features) {
    if (f.x0 > x) break;
    if (x > f.x1) continue;
    if (f.kind === 'rock') surface ??= 'slab';
    else if (f.kind === 'slab' && Math.abs(d - slabCentre(f, x)) <= f.half) surface = 'granite';
    else if (f.kind === 'hole' && Math.abs(d - f.d) <= f.half) return 'blown';
  }
  return surface;
}

export function onBoulder(features: readonly ReliefFeature[] | undefined, x: number, d: number): boolean {
  if (features) for (const f of features) {
    if (f.kind === 'boulder' && x >= f.x0 && x <= f.x1 && Math.abs(d - f.d) < f.half - .1) return true;
  }
  return false;
}

export function onReliefRock(features: readonly ReliefFeature[] | undefined, x: number): boolean {
  if (features) for (const f of features) if (f.kind === 'rock' && x >= f.x0 && x <= f.x1) return true;
  return false;
}

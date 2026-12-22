import { sin } from './fmath.ts';
import { CHUTE_LINE, onLine } from './lines.ts';
import type { CrewEvent } from './mountain.ts';
import type { Trail } from './park.ts';
import type { Turn } from './plan.ts';
import { reliefSurface, type ReliefFeature } from './relief.ts';

/** Rush track notes, in profile metres. Physics and scenery sample the same
 * worn lines. d is the actual distance right of centre, not texture space. */
export type Tread = 'hardpack' | 'bumps' | 'marbles' | 'roots' | 'rut' | 'slab' | 'blown' | 'granite';

type Span = { x0: number; x1: number };
type Root = { x: number; skew: number };

export interface Natural {
  terrain: 'forest' | 'ridge' | 'summit';
  /** Surveyed half-width and optional stretch of machine-built banks. */
  widthAt?: (x: number) => number;
  banks?: Span;
  walls?: (Span & { side: 1 | -1 })[];
  bigAir?: boolean;
  /** Banks, plates, ledges and holes the tyres really ride over, sorted by x0. Also turns on the low stance. */
  relief?: readonly ReliefFeature[];
  ruts?: Span[];
  turns: Turn[];
  traverses: (Span & { side: 1 | -1 })[];
  gravel: Span[];
  loose: Span[];
}

export type TimberWall = NonNullable<Natural['walls']>[number];

export function wallAt(x: number, natural?: Natural): TimberWall | undefined {
  if (natural?.walls) for (const wall of natural.walls) {
    if (x < wall.x0) break;
    if (x <= wall.x1) return wall;
  }
}

// Ease the planks into dirt over the first and last twelve metres. The
// cross-section rises quadratically to a 67° tangent at the upper rail.
export function wallHeight(wall: TimberWall, x: number, d: number): number {
  const t = Math.max(0, Math.min(1, (x - wall.x0) / 12, (wall.x1 - x) / 12));
  const u = Math.max(0, Math.min(1, (d * wall.side - .6) / 3));
  return 3.5 * u * u * t * t * (3 - 2 * t);
}

export function banked(x: number, natural: Natural): boolean {
  return !!natural.banks && x >= natural.banks.x0 && x <= natural.banks.x1;
}

/** Facing downhill, which edge falls away? The opposite edge is rock. */
export function cliffSide(x: number, trail?: Trail): -1 | 0 | 1 {
  const natural = trail?.track?.natural;
  if (natural) for (const cut of natural.traverses) {
    if (x < cut.x0) break;
    if (x <= cut.x1) return cut.side;
  }
  return 0;
}

/** Physical bench dimensions (half-widths in metres), bank sweep in radians,
 * and the marks a crew would put on a trail map. No per-course bike tuning. */
export interface Track {
  timber?: Span;
  natural?: Natural;
  width: number;
  shoulder: number;
  swing: number;
  roots?: readonly Root[];
  rollers?: readonly number[];
  cuts?: readonly number[];
  slabs?: readonly Span[];
  ruts?: readonly Span[];
  blown?: readonly Span[];
}

export const ROLLERS = [32, 234, 564, 722] as const;
export const ROOTS = [
  { x: 51, skew: 0.55 }, { x: 53, skew: -0.9 },
  { x: 246.5, skew: -0.7 }, { x: 250, skew: -1.1 },
  { x: 401, skew: 1.3 }, { x: 404, skew: 0.55 }, { x: 407, skew: -0.7 },
  { x: 509, skew: 1.2 }, { x: 511, skew: -0.6 },
  { x: 708, skew: -0.85 },
] as const;

export const WEAVES = [
  { x0: 168, x1: 190, swing: 0.18 },
  { x0: 336, x1: 358, swing: -0.2 },
  { x0: 701, x1: 744, swing: -0.52 },
] as const;

const NO_ROOTS: readonly Root[] = [];
const NO_ROLLERS: readonly number[] = [];
const CUTS = [117.5, 411.5, 573];
export const A_LINE_SECRET = { name: 'Tunnel bypass', x0: 409, x1: 418, side: -1, offset: 1 };

export function rootsFor(trail?: Trail): readonly Root[] {
  return trail?.track ? trail.track.roots ?? NO_ROOTS : ROOTS;
}

export function rollersFor(trail?: Trail): readonly number[] {
  return trail?.track ? trail.track.rollers ?? NO_ROLLERS : ROLLERS;
}

/** A separate strip of packed earth fans out and rejoins over twelve metres. */
export function secretBlend(x: number, trail?: Trail): number {
  const s = trail ? trail.secret : A_LINE_SECRET;
  if (!s) return 0;
  const t = Math.max(0, 1 - Math.max(s.x0 - x, x - s.x1, 0) / 12);
  return t * t * (3 - 2 * t);
}

/** Along-trail distance to the nearest exposed rock cut's midpoint. */
export function cutDistance(x: number, trail?: Trail): number {
  const cuts = trail?.track ? trail.track.cuts : CUTS;
  let nearest = Infinity;
  if (cuts) for (const mid of cuts) nearest = Math.min(nearest, Math.abs(x - mid));
  return nearest;
}

export function rutLine(x: number, trail?: Trail): number {
  return 0.36 * sin(x * (trail?.track ? 0.23 : 0.31)) - 0.12;
}

/** The tyre meets each root along an oblique strip. Wide enough that a
 * wheel at racing speed cannot pass through a whole strip between ticks. */
export function rootSkew(x: number, d: number, trail?: Trail): number {
  for (const root of rootsFor(trail)) {
    if (root.x > x + 4) break;
    if (Math.abs(x - root.x - d * root.skew) < 0.25) return root.skew;
  }
  return 0;
}

function inside(x: number, spans?: readonly Span[]): boolean {
  if (spans) for (const span of spans) if (x >= span.x0 && x < span.x1) return true;
  return false;
}

export function treadAt(x: number, d: number, turn: number, trail?: Trail, event?: CrewEvent): Tread {
  if (event === 'storm' && x >= 24 && x < 35 && d < (trail?.track?.width ?? 1.1) * .43) return 'blown';
  const s = trail ? trail.secret : A_LINE_SECRET;
  if (s && d * s.side >= s.offset && x >= s.x0 && x <= s.x1) return 'hardpack';
  const track = trail?.track;
  if (track) {
    if (inside(x, track.slabs)) return 'slab';
    if (rootSkew(x, d, trail)) return 'roots';
    if (track.natural) {
      const rock = track.natural.relief && reliefSurface(track.natural.relief, x, d);
      if (rock) return rock;
      if (inside(x, track.natural.ruts) && Math.abs(d - rutLine(x, trail)) < .27) return 'rut';
      if (inside(x, track.natural.gravel)) return 'marbles';
      if (inside(x, track.natural.loose)) return 'blown';
      return 'hardpack';
    }
    if (inside(x, track.ruts) && Math.abs(d - rutLine(x, trail)) < 0.27) return 'rut';
    if (inside(x, track.blown) && Math.abs(d + Math.sign(turn) * 0.53) < 0.34) return 'blown';
    if (Math.abs(d) > track.width * 0.65 && (turn * d > 0 || d > 0 && cutDistance(x, trail) < 15)) return 'marbles';
    return 'hardpack';
  }
  if (x >= CHUTE_LINE.x0 && x <= CHUTE_LINE.x1 && onLine(CHUTE_LINE, d)) return 'hardpack';
  if (x >= 60 && x < 69.6 || x >= 181.6 && x < 191.2 || x >= 349.2 && x < 358.8 || x >= 515.8 && x < 525.4) return 'bumps';
  if (x >= 167.6 && x < 181.6) return 'slab';
  if (rootSkew(x, d)) return 'roots';
  if ((x > 110 && x < 127 || x > 337 && x < 349 || x > 498 && x < 514 || x > 579 && x < 587) && Math.abs(d - rutLine(x)) < 0.27) return 'rut';
  // Worn out middle of the berm. Both the high bank and the tight inside
  // cut are still packed, but the latter has less camber to lean against.
  if ((x > 202 && x < 219 || x > 368 && x < 385 || x > 535 && x < 548) && Math.abs(d + Math.sign(turn) * 0.53) < 0.34) return 'blown';
  // Gravel collects on the inside of the bends and spills over the downhill
  // edge of the cut. Finishing a turn wide leaves little grip to recover.
  if (Math.abs(d) > 0.64 && turn * d > 0 || d > 0.64 && cutDistance(x) < 15 ||
      x > 44 && x < 49 && d < 0.25 || x > 412 && x < 421 && d > -0.15) return 'marbles';
  return 'hardpack';
}

import * as C from './chunks.ts';
import type { Course } from './course.ts';
import type { Furniture } from './freestyle.ts';
import { PathBuilder, type Knot } from './ground.ts';
import { buildTrail, GATE_SPEED } from './park.ts';

/** Distances in metres, grades and positions in percent, lifts in decimetres.
 * Scenery travels with its host piece when the line is reordered or resized. */
export interface Prop {
  kind: 'fir' | 'cairn' | 'flag' | 'tent';
  at: number;
  side: -1 | 1;
  distance: number;
}
export type Piece = { grade: number; decor: Prop[] } & (
  | { kind: 'earth'; heights: number[] }
  | { kind: 'table' | 'gap'; ramp: number; rise: number; span: number; drop: number }
  | { kind: 'berm'; length: number; side: -1 | 1; sweep: number; apex: number }
  | { kind: 'bridge'; length: number; depth: number }
  | { kind: 'rail' | 'skinny'; length: number; offset: number }
  | { kind: 'wallride' | 'fork' | 'logs' }
);
export interface Blueprint {
  version: 1;
  name: string;
  pieces: Piece[];
  /** Session-only index. Not a world coordinate supplied by a link. */
  start?: number;
}
export const PIECES = 18;
export const PROPS = 3;
export const NODES = 8;
export const APPROACH = 14;
export const STEP_X = 10;
export const PIECE_NAMES: Record<Piece['kind'], string> = {
  earth: 'Sculpted dirt', table: 'Tabletop', gap: 'Gap jump', berm: 'Berm + return', bridge: 'Trestle bridge',
  rail: 'Grind rail', skinny: 'Skinny', wallride: 'Wallride', fork: 'High line', logs: 'Log steps',
};
export const LIMITS = {
  grade: [0, 32], height: [-20, 20], ramp: [6, 12], rise: [6, 40], span: [3, 13], drop: [0, 35],
  bank: [36, 80], sweep: [10, 48], apex: [35, 65], length: [10, 24], depth: [15, 60], offset: [-10, 10],
  at: [0, 100], distance: [3, 9],
} as const;

function requireValue(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid trail design');
}
function record(x: unknown): Record<string, unknown> {
  requireValue(x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype);
  return x as Record<string, unknown>;
}
function exact(o: Record<string, unknown>, keys: string[]) {
  requireValue(Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o, k)));
}
function integer(v: unknown, [min, max]: readonly [number, number]): number {
  requireValue(typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max);
  return v;
}
function side(v: unknown) {
  requireValue(v === -1 || v === 1);
  return v;
}
function list<T>(v: unknown, min: number, max: number, parse: (x: unknown) => T): T[] {
  requireValue(Array.isArray(v) && v.length >= min && v.length <= max);
  const out: T[] = [];
  for (let i = 0; i < v.length; i++) out.push(parse(v[i]));
  return out;
}
function readPiece(x: unknown): Piece {
  const p = record(x);
  const kind = p.kind;
  const grade = integer(p.grade, LIMITS.grade);
  const decor = list<Prop>(p.decor, 0, PROPS, x => {
    const d = record(x);
    exact(d, ['kind', 'at', 'side', 'distance']);
    const k = d.kind;
    requireValue(k === 'fir' || k === 'cairn' || k === 'flag' || k === 'tent');
    return { kind: k, at: integer(d.at, LIMITS.at), side: side(d.side), distance: integer(d.distance, LIMITS.distance) };
  });
  const keys = ['kind', 'grade', 'decor'];
  switch (kind) {
    case 'earth':
      exact(p, [...keys, 'heights']);
      return { kind, grade, decor, heights: list(p.heights, 1, NODES, h => integer(h, LIMITS.height)) };
    case 'table': case 'gap':
      exact(p, [...keys, 'ramp', 'rise', 'span', 'drop']);
      return { kind, grade, decor, ramp: integer(p.ramp, LIMITS.ramp), rise: integer(p.rise, LIMITS.rise),
        span: integer(p.span, LIMITS.span), drop: integer(p.drop, LIMITS.drop) };
    case 'berm':
      exact(p, [...keys, 'length', 'side', 'sweep', 'apex']);
      return { kind, grade, decor, length: integer(p.length, LIMITS.bank), side: side(p.side),
        sweep: integer(p.sweep, LIMITS.sweep), apex: integer(p.apex, LIMITS.apex) };
    case 'bridge':
      exact(p, [...keys, 'length', 'depth']);
      return { kind, grade, decor, length: integer(p.length, LIMITS.length), depth: integer(p.depth, LIMITS.depth) };
    case 'skinny': case 'rail':
      exact(p, [...keys, 'length', 'offset']);
      return { kind, grade, decor, length: integer(p.length, LIMITS.length), offset: integer(p.offset, LIMITS.offset) };
    case 'wallride': case 'fork': case 'logs':
      exact(p, keys);
      return { kind, grade, decor };
    default: throw new Error('Unknown trail feature');
  }
}

/** Only plain, bounded editor data crosses the recording, storage and URL boundaries. */
export function validateBlueprint(x: unknown): Blueprint {
  const o = record(x);
  const hasStart = Object.hasOwn(o, 'start');
  exact(o, hasStart ? ['version', 'name', 'pieces', 'start'] : ['version', 'name', 'pieces']);
  requireValue(o.version === 1 && typeof o.name === 'string' && o.name.trim() === o.name && /^[\p{L}\p{M}\p{N} .,’'!()+#-]{1,36}$/u.test(o.name));
  const pieces = list(o.pieces, 1, PIECES, readPiece);
  const b: Blueprint = { version: 1, name: o.name, pieces };
  if (hasStart) b.start = integer(o.start, [0, pieces.length - 1]);
  return b;
}

/** The editor draws these same polylines, without creating a race, field or 3D plan. */
export function drawPiece(p: PathBuilder, piece: Piece, furniture: Furniture[]) {
  const m = -piece.grade / 100;
  // Always leave a clean roll-in, including after a pit or raised deck.
  p.blendTo(APPROACH, m, p.slope);
  p.slope = m;
  const x0 = p.x, y = p.y, kind = piece.kind;
  switch (piece.kind) {
    case 'earth': {
      const knots: Knot[] = [[x0, y, m]];
      for (let i = 0; i <= piece.heights.length; i++) {
        const dx = STEP_X * (i + 1);
        knots.push([x0 + dx, y + dx * m + (piece.heights[i] ?? 0) / 10, m]);
      }
      p.spline(knots);
      p.features.push({ kind: 'swell', x0, x1: p.x });
      break;
    }
    case 'table': case 'gap': {
      p.blendTo(5, 0, m);
      const lip = p.x + piece.ramp, top = p.y + piece.rise / 10;
      const end = lip + piece.span, knuckle = top - piece.drop / 10;
      const face = 2 * piece.rise / (10 * piece.ramp);
      p.spline([[p.x, p.y, 0], [lip, top, face]]);
      if (kind === 'gap') {
        const floor = knuckle - 5;
        p.line(lip + .65, floor);
        p.line(end - .65, floor);
        p.line(end, knuckle);
        p.pits.push({ x0: lip, x1: end });
      } else {
        p.spline([[lip, top, 0], [end, knuckle, -.28]]);
        p.cases.push({ x0: lip, x1: end });
      }
      p.spline([[end, knuckle, -.28], [end + 6, knuckle - 3.6, -.74], [end + 16, knuckle - 7.3 + m * 5, m]]);
      p.features.push({ kind: piece.kind, x0, lip, x1: p.x, zone: { x0: end, x1: end + 10 } });
      break;
    }
    case 'berm': {
      const { length, side, sweep, apex } = piece;
      p.line(x0 + length, y + m * length);
      const bank = { kind: 'berm' as const, x0, x1: p.x, corner: { sweep: side * sweep * Math.PI / 180, apex: apex / 100 } };
      p.features.push(bank);
      break;
    }
    case 'bridge': {
      const length = piece.length, x1 = x0 + length;
      p.spline([[x0, y, m], [x0 + length / 2, y + m * length / 2 - piece.depth / 10, m], [x1, y + m * length, m]]);
      const xs = [], ys = [];
      for (let i = 0; i <= length; i++) { xs.push(x0 + i); ys.push(y + i * m); }
      p.decks.push({ xs, ys });
      p.features.push({ kind: 'bridge', x0, x1 });
      break;
    }
    case 'rail': case 'skinny':
      p.line(x0 + piece.length, y + m * piece.length);
      furniture.push({ kind: piece.kind, x0, x1: p.x, d: piece.offset / 10 });
      break;
    case 'wallride': C.wallride(p); break;
    case 'fork': C.fork(p); break;
    case 'logs': C.logs(p); break;
  }
}

export function customCourse(b: Blueprint): Course {
  const blueprint = validateBlueprint(b);
  let furniture: Furniture[];
  const course = buildTrail({
    id: 'custom', name: blueprint.name, grade: 'blue', downhill: true, real: null, hue: 169,
    track: { width: 1.65, shoulder: .9, swing: .42 }, about: 'Custom trail', line: {}, brake: true,
    build(t) {
      furniture = [];
      for (const piece of blueprint.pieces) {
        t.section(piece.kind === 'gap' || piece.kind === 'table' ? 'send' : 'flow', PIECE_NAMES[piece.kind], () => {
          drawPiece(t.p, piece, furniture);
          t.m = t.p.slope;
        });
      }
    },
  });
  course.activity = { kind: 'custom', trail: 'custom', blueprint };
  course.furniture = furniture!;
  course.field = [];
  course.checkpoints = [0, ...course.stretches[0]!.sections.slice(0, -1).map(s => s.x0)];
  course.respawn = course.checkpoints.map(() => GATE_SPEED);
  return course;
}

export function customStart(course: Course): number {
  const index = course.activity?.blueprint?.start;
  return index === undefined ? 0 : course.stretches[0]!.sections[index]!.x0;
}

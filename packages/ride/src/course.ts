import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import * as C from './chunks.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';
import { Plan } from './plan.ts';

/** How repo fields become course. Every number here is a named mapping, not decoration. */
export const MAP = {
  /** events -> kickers in the jump train: 1 + floor(log2(1 + events) / 1.5), capped. */
  maxKickers: 3,
  /** age span (days between firstSeen and lastTouched) -> rollers before the jumps: 1 + floor(sqrt(days) / 6), capped. Old repos get long, easy flow. */
  maxRolls: 3,
  /** touched within this many days: the repo has a fresh line, a gap jump. */
  freshDays: 7,
  /** idle this long: dormant. A gentle drop-in, rollers and one small kicker only, so a quiet repo is mellow, never harder. */
  dormantDays: 60,
  /** Drop-in slope (rise over run, downhill) = run grade + 0.08 + 0.15 * (1 - exp(-heat / 6)): hot repos drop in steeper. Dormant ones use grade + `dormantPitch`. */
  pitchBase: 0.08,
  pitchRange: 0.15,
  dormantPitch: 0.05,
  heatScale: 6,
  /** Length of the steep face of a drop-in (m). */
  dropLen: 30,
  /** A lap is the most recently touched repos, so a ride stays around three minutes. */
  maxStretches: 6,
  /** Heat at which a repo earns a third man-made feature. */
  threeFeatureHeat: 3,
  /** Run-in before the first repo. */
  startLen: 40,
} as const;

/** What a stretch is like to ride. Picked by a hash of the repo path: decoration, not repo data. */
export type Style = 'flow' | 'tech' | 'send' | 'woods';

/**
 * Baseline grade of a run (downhill rise over run, positive) by style; dormant repos get the mellow one whatever their style.
 * Every chunk in the run sits on this grade and ends on it. Mutable for `?tune` (R rebuilds the course).
 * Coasting top speed on each (measured, airDrag 0.6): 0.14 13.2 m/s, 0.16 14.1, 0.18 15.0, 0.20 15.8, 0.22 16.6.
 */
export const GRADE: Record<Style | 'dormant', number> = {
  flow: 0.18,
  tech: 0.21,
  send: 0.2,
  woods: 0.16,
  dormant: 0.14,
};

export interface Stretch {
  view: ProjectView;
  x0: number;
  x1: number;
  fresh: boolean;
  dormant: boolean;
  kickers: number;
  rolls: number;
  /** Trail rating on the sign: green dormant, blue normal, black fresh. */
  rating: 'green' | 'blue' | 'black';
  /** Slope of the opening drop-in, from heat (positive, downhill). */
  pitch: number;
  /** Baseline grade of the run (positive, downhill), from its style: every feature in the stretch sits on it. */
  grade: number;
  /** The opening drop-in: dirt, or rock for a tech stretch. */
  dropIn: 'steep' | 'slab';
  style: Style;
  /** Man-made features before and after the jump train, picked by a hash of the repo path from the style's pool. */
  extras: Extra[];
}

export type Extra = 'berm' | 'skinny' | 'logs' | 'whoops' | 'bigdrop' | 'bridge' | 'drop' | 'double' | 'table';

const STYLES: Record<Style, Extra[]> = {
  flow: ['berm', 'table', 'whoops', 'drop'],
  tech: ['logs', 'skinny', 'bridge', 'whoops'],
  send: ['bigdrop', 'table', 'double', 'drop'],
  woods: ['bridge', 'skinny', 'logs', 'berm'],
};
const STYLE_NAMES = Object.keys(STYLES) as Style[];

const place = (p: PathBuilder, e: Extra): void => {
  switch (e) {
    case 'berm': return C.berm(p);
    case 'skinny': return C.skinny(p);
    case 'logs': return C.logs(p);
    case 'whoops': return C.whoops(p);
    case 'bigdrop': return C.bigDrop(p);
    case 'bridge': return C.bridge(p);
    case 'drop': return C.drop(p);
    case 'double': return C.double(p);
    case 'table': return C.table(p);
  }
};

export interface Course {
  ground: Ground;
  stretches: Stretch[];
  features: Feature[];
  /** The route from above: where the profile runs on the mountain. Only a 3D renderer reads it; the sim is the profile. */
  plan: Plan;
  /** Respawn points: the start of each stretch. */
  checkpoints: number[];
}

export function kickersFor(v: ProjectView): number {
  return Math.min(MAP.maxKickers, 1 + Math.floor(Math.log2(1 + v.events) / 1.5));
}

export function rollsFor(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(MAP.maxRolls, 1 + Math.floor(Math.sqrt(days) / 6));
}

/** Slope of a repo's drop-in on a run of `grade`: hotter is steeper. */
export function pitchFor(v: ProjectView, grade = -C.S0): number {
  return grade + MAP.pitchBase + MAP.pitchRange * (1 - Math.exp(-Math.max(0, v.heat) / MAP.heatScale));
}

/** A repo's baseline grade: its style's, or the mellow one when dormant. */
export function gradeFor(style: Style, dormant: boolean): number {
  return dormant ? GRADE.dormant : GRADE[style];
}

/** Baseline grade (positive, downhill) of the run at x; the first or last run's grade before and after the stretches. */
export function gradeAt(c: Course, x: number): number {
  const s = stretchAt(c, x) ?? (x < (c.stretches[0]?.x0 ?? 0) ? c.stretches[0] : c.stretches[c.stretches.length - 1]);
  return s?.grade ?? -C.S0;
}

/** Oldest repo first. One stretch per repo; its fields decide what is in it. */
export function buildCourse(views: readonly ProjectView[], now = Date.now()): Course {
  if (views.length === 0) throw new Error('no repos to build a course from');
  const recent = [...views].sort((a, b) => b.lastTouched - a.lastTouched || a.name.localeCompare(b.name)).slice(0, MAP.maxStretches);
  const sorted = recent.sort((a, b) => a.firstSeen - b.firstSeen || a.name.localeCompare(b.name));
  const styleOf = (v: ProjectView) => STYLE_NAMES[hash32(v.path) % STYLE_NAMES.length]!;
  const dormantOf = (v: ProjectView) => (now - v.lastTouched) / DAY_MS >= MAP.dormantDays;
  // The run-in is on the first run's grade.
  const p = new PathBuilder(-gradeFor(styleOf(sorted[0]!), dormantOf(sorted[0]!)));
  // Ground behind the start, so the camera never sees the edge of the world.
  p.xs = [-60];
  p.ys = [60 * -p.slope];
  p.line(0, 0);
  p.line(MAP.startLen, MAP.startLen * p.slope);
  const stretches: Stretch[] = [];
  const checkpoints: number[] = [0];
  for (const v of sorted) {
    const x0 = p.x;
    const idle = (now - v.lastTouched) / DAY_MS;
    const dormant = dormantOf(v);
    const fresh = idle <= MAP.freshDays;
    const kickers = dormant ? 1 : kickersFor(v);
    const rolls = rollsFor(v);
    const h = hash32(v.path);
    const style = styleOf(v);
    const pool = STYLES[style];
    // Rotate the style's pool by the hash; the first two (three for a hot repo) are this repo's features.
    const offset = (h >>> 3) % pool.length;
    const picks = dormant ? 0 : v.heat >= MAP.threeFeatureHeat ? 3 : 2;
    const extras = Array.from({ length: picks }, (_, i) => pool[(offset + i) % pool.length]!);
    const dropIn = style === 'tech' && !dormant ? 'slab' : 'steep';
    const grade = gradeFor(style, dormant);
    // The drop-in starts on the previous run's grade and lands on this run's, so runs of different grades join smoothly.
    const from = p.slope;
    p.slope = -grade;
    const pitch = dropIn === 'slab' ? grade + C.SLAB_OVER : dormant ? grade + MAP.dormantPitch : pitchFor(v, grade);
    if (dropIn === 'slab') C.slab(p, from);
    else C.steep(p, -pitch, MAP.dropLen, 'steep', from);
    C.rollers(p, rolls);
    if (extras[0]) place(p, extras[0]);
    for (let i = 0; i < kickers; i++) {
      C.rollers(p, 1, 8, 0.5);
      C.kicker(p, dormant ? 1.1 : 1.6);
    }
    if (fresh) C.gap(p);
    if (extras[1]) place(p, extras[1]);
    if (extras[2]) {
      C.rollers(p, 1, 8, 0.5);
      place(p, extras[2]);
    }
    C.rollers(p, 1, 12, 0.6);
    stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers, rolls, pitch, grade, dropIn, style, extras, rating: dormant ? 'green' : fresh ? 'black' : 'blue' });
    checkpoints.push(p.x);
  }
  // Finish run-out.
  p.line(p.x + 30, p.y + 30 * p.slope);
  checkpoints.pop();
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks, p.rocks);
  return { ground, stretches, features: p.features, plan: new Plan(ground.length, p.features, hash32(sorted.map((v) => v.path).join('|'))), checkpoints };
}

export function stretchAt(c: Course, x: number): Stretch | null {
  return c.stretches.find((s) => x >= s.x0 && x < s.x1) ?? null;
}

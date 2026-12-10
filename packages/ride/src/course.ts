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
  /** idle this long: dormant. Rollers and one small kicker only, so a quiet repo is mellow, never harder. */
  dormantDays: 60,
  /** Opening swell amplitude = 1.5 + 4 * (1 - exp(-heat / 6)) metres: hot repos have the bigger hills. */
  swellBase: 1.5,
  swellRange: 4,
  heatScale: 6,
  /** A lap is the most recently touched repos, so a ride stays around two minutes. */
  maxStretches: 6,
  /** Heat at which a repo earns a second man-made feature. */
  twoFeatureHeat: 3,
  /** Run-in before the first repo. */
  startLen: 40,
} as const;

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
  /** Amplitude of the opening swell, from heat. */
  swell: number;
  /** Man-made features before and after the jump train, picked by a hash of the repo path. Decoration, not repo data. */
  extras: Extra[];
}

export type Extra = 'berm' | 'skinny' | 'logs' | 'whoops' | 'bigdrop' | 'bridge' | 'drop' | 'double';
const POOL: Extra[] = ['berm', 'skinny', 'logs', 'whoops', 'bigdrop', 'bridge', 'drop', 'double'];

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

/** Oldest repo first. One stretch per repo; its fields decide what is in it. */
export function buildCourse(views: readonly ProjectView[], now = Date.now()): Course {
  if (views.length === 0) throw new Error('no repos to build a course from');
  const recent = [...views].sort((a, b) => b.lastTouched - a.lastTouched || a.name.localeCompare(b.name)).slice(0, MAP.maxStretches);
  const sorted = recent.sort((a, b) => a.firstSeen - b.firstSeen || a.name.localeCompare(b.name));
  const p = new PathBuilder(C.S0);
  // Ground behind the start, so the camera never sees the edge of the world.
  p.xs = [-60];
  p.ys = [60 * -C.S0];
  p.line(0, 0);
  p.line(MAP.startLen, MAP.startLen * C.S0);
  const stretches: Stretch[] = [];
  const checkpoints: number[] = [0];
  for (const v of sorted) {
    const x0 = p.x;
    const idle = (now - v.lastTouched) / DAY_MS;
    const dormant = idle >= MAP.dormantDays;
    const fresh = idle <= MAP.freshDays;
    const kickers = dormant ? 1 : kickersFor(v);
    const rolls = rollsFor(v);
    const h = hash32(v.path);
    const first = h % POOL.length;
    const second = (first + 1 + ((h >>> 3) % (POOL.length - 1))) % POOL.length;
    // One man-made feature per stretch; hot repos get a second one after the jumps.
    const extras: Extra[] = dormant ? [] : v.heat >= MAP.twoFeatureHeat ? [POOL[first]!, POOL[second]!] : [POOL[first]!];
    const swell = MAP.swellBase + MAP.swellRange * (1 - Math.exp(-Math.max(0, v.heat) / MAP.heatScale));
    C.swell(p, swell);
    C.rollers(p, rolls);
    if (extras[0]) place(p, extras[0]);
    for (let i = 0; i < kickers; i++) {
      C.rollers(p, 1, 8, 0.5);
      C.kicker(p, dormant ? 1.1 : 1.6);
    }
    if (fresh) C.gap(p);
    if (extras[1]) place(p, extras[1]);
    C.rollers(p, 1, 12, 0.6);
    stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers, rolls, swell, extras, rating: dormant ? 'green' : fresh ? 'black' : 'blue' });
    checkpoints.push(p.x);
  }
  // Finish run-out.
  p.line(p.x + 30, p.y + 30 * C.S0);
  checkpoints.pop();
  const ground = new Ground(p.xs, p.ys, p.pits, p.decks);
  return { ground, stretches, features: p.features, plan: new Plan(ground.length, p.features, hash32(sorted.map((v) => v.path).join('|'))), checkpoints };
}

export function stretchAt(c: Course, x: number): Stretch | null {
  return c.stretches.find((s) => x >= s.x0 && x < s.x1) ?? null;
}

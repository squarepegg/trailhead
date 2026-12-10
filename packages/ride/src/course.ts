import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import * as C from './chunks.ts';
import { Ground, PathBuilder, type Feature } from './ground.ts';

/** How repo fields become course. Every number here is a named mapping, not decoration. */
export const MAP = {
  /** events -> kickers in the jump train: 1 + floor(log2(1 + events)), capped. */
  maxKickers: 4,
  /** age span (days between firstSeen and lastTouched) -> rollers before the jumps: 1 + floor(sqrt(days) / 6), capped. Old repos get long, easy flow. */
  maxRolls: 5,
  /** touched within this many days: the repo has a fresh line, a gap jump. */
  freshDays: 7,
  /** idle this long: dormant. Rollers and one small kicker only, so a quiet repo is mellow, never harder. */
  dormantDays: 60,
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
  /** Decoration, from a hash of the repo path (not repo data): a drop and bridge on the way to the jumps. */
  extra: 'drop' | 'bridge' | null;
}

export interface Course {
  ground: Ground;
  stretches: Stretch[];
  features: Feature[];
  /** Respawn points: the start of each stretch. */
  checkpoints: number[];
}

export function kickersFor(v: ProjectView): number {
  return Math.min(MAP.maxKickers, 1 + Math.floor(Math.log2(1 + v.events)));
}

export function rollsFor(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(MAP.maxRolls, 1 + Math.floor(Math.sqrt(days) / 6));
}

/** Oldest repo first. One stretch per repo; its fields decide what is in it. */
export function buildCourse(views: readonly ProjectView[], now = Date.now()): Course {
  if (views.length === 0) throw new Error('no repos to build a course from');
  const sorted = [...views].sort((a, b) => a.firstSeen - b.firstSeen || a.name.localeCompare(b.name));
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
    const bit = hash32(v.path) % 3;
    const extra = dormant ? null : bit === 0 ? 'drop' : bit === 1 ? 'bridge' : null;
    C.rollers(p, rolls);
    if (extra === 'drop') C.drop(p);
    if (extra === 'bridge') C.bridge(p);
    for (let i = 0; i < kickers; i++) {
      C.rollers(p, 1, 10, 0.5);
      C.kicker(p, dormant ? 1.1 : 1.6);
    }
    if (fresh) C.gap(p);
    C.rollers(p, 1, 12, 0.6);
    stretches.push({ view: v, x0, x1: p.x, fresh, dormant, kickers, rolls, extra });
    checkpoints.push(p.x);
  }
  // Finish run-out.
  p.line(p.x + 30, p.y + 30 * C.S0);
  checkpoints.pop();
  return { ground: new Ground(p.xs, p.ys, p.pits), stretches, features: p.features, checkpoints };
}

export function stretchAt(c: Course, x: number): Stretch | null {
  return c.stretches.find((s) => x >= s.x0 && x < s.x1) ?? null;
}

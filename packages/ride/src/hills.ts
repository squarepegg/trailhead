import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { fromPoints, withBumps, type Bump, type Heightfield } from './terrain.ts';

/** How repo fields become ground. Every number here is a named mapping, not decoration. */
export const HILL = {
  /** Width = minWidth + perSqrtDay * sqrt(days from firstSeen to lastTouched), capped. Old repos are wide and gentle. */
  minWidth: 60,
  perSqrtDay: 4,
  maxWidth: 110,
  /** Height = base + range * (1 - exp(-heat / heatScale)). Taller means more recent attention. */
  base: 8,
  range: 12,
  heatScale: 6,
  /** Metres the whole course falls per metre travelled: the energy that keeps the ride moving. Decoration, not data. */
  descent: 0.06,
  /** Kickers on a hill = 1 + floor(log2(1 + events)), capped; fewer if the hill is too narrow to fit them. More activity, more ramps. */
  maxKickers: 4,
  kickerWidth: 18,
  kickerMin: 2.5,
  /** Gentle (low) hills get taller kickers, up to this much extra, so a mellow hill is a playground and never a harder one. */
  kickerBonus: 2,
  /** Bugs are decoration: 0 to maxBugs per hill from a hash of the repo path, on the climb side. Not repo data. */
  maxBugs: 2,
  /** The run-in before the first hill. */
  startHeight: 14,
  startWidth: 40,
} as const;

export interface Hill {
  view: ProjectView;
  x0: number;
  x1: number;
  /** Peak height above the valley floor (before the course descent). */
  peak: number;
}

export interface Course {
  ground: Heightfield;
  hills: Hill[];
  /** Ascending x of every bug. Decoration. */
  bugs: number[];
}

export function hillWidth(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(HILL.maxWidth, HILL.minWidth + HILL.perSqrtDay * Math.sqrt(days));
}

/** Kickers for one hill, on its downslope half, evenly slotted so they never overlap or touch the valley points. */
export function kickersFor(h: Hill): Bump[] {
  const w = h.x1 - h.x0;
  const wanted = Math.min(HILL.maxKickers, 1 + Math.floor(Math.log2(1 + h.view.events)));
  const n = Math.max(1, Math.min(wanted, Math.floor((0.45 * w) / (HILL.kickerWidth * 0.9))));
  const slot = (0.45 * w) / n;
  const width = Math.min(HILL.kickerWidth, slot * 0.9);
  const gentle = 1 - (h.peak - HILL.base) / HILL.range;
  const height = HILL.kickerMin + HILL.kickerBonus * Math.max(0, Math.min(1, gentle));
  return Array.from({ length: n }, (_, i) => ({ x: h.x0 + 0.5 * w + slot * i + (slot - width) / 2, width, height }));
}

/** Decoration bugs on the climb side, deterministic per repo. */
export function bugsFor(h: Hill): number[] {
  const w = h.x1 - h.x0;
  const hash = hash32(h.view.path);
  const n = hash % (HILL.maxBugs + 1);
  return Array.from({ length: n }, (_, i) => h.x0 + w * (0.12 + 0.3 * ((i + 0.5 + ((hash >>> (4 * i + 3)) % 5) / 10) / n)));
}

export function hillHeight(v: ProjectView): number {
  return HILL.base + HILL.range * (1 - Math.exp(-Math.max(0, v.heat) / HILL.heatScale));
}

/** One hill per repo, oldest to newest left to right, with a valley between neighbours. */
export function buildCourse(views: readonly ProjectView[]): Course {
  if (views.length === 0) throw new Error('no repos to build a course from');
  const sorted = [...views].sort((a, b) => a.firstSeen - b.firstSeen || a.name.localeCompare(b.name));
  const drop = (x: number) => -HILL.descent * x;
  const points: [number, number][] = [[0, HILL.startHeight], [HILL.startWidth, drop(HILL.startWidth)]];
  const hills: Hill[] = [];
  let x = HILL.startWidth;
  for (const view of sorted) {
    const w = hillWidth(view);
    const peak = hillHeight(view);
    points.push([x + w / 2, drop(x + w / 2) + peak], [x + w, drop(x + w)]);
    hills.push({ view, x0: x, x1: x + w, peak });
    x += w;
  }
  const base = fromPoints(points);
  return { ground: withBumps(base, hills.flatMap(kickersFor)), hills, bugs: hills.flatMap(bugsFor) };
}

/** The hill under x, or null on the run-in. */
export function hillAt(hills: readonly Hill[], x: number): Hill | null {
  return hills.find((h) => x >= h.x0 && x < h.x1) ?? null;
}

/** Hills the rider reached, in ride order. */
export function riddenHills(hills: readonly Hill[], x: number): Hill[] {
  return hills.filter((h) => h.x0 < x);
}

import { DAY_MS, type ProjectView } from '@viz/core';
import { fromPoints, type Heightfield } from './terrain.ts';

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
  descent: 0.04,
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
}

export function hillWidth(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(HILL.maxWidth, HILL.minWidth + HILL.perSqrtDay * Math.sqrt(days));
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
  return { ground: fromPoints(points), hills };
}

/** The hill under x, or null on the run-in. */
export function hillAt(hills: readonly Hill[], x: number): Hill | null {
  return hills.find((h) => x >= h.x0 && x < h.x1) ?? null;
}

/** Hills the rider reached, in ride order. */
export function riddenHills(hills: readonly Hill[], x: number): Hill[] {
  return hills.filter((h) => h.x0 < x);
}

import { DAY_MS, hash32, type ProjectView } from '@viz/core';
import { drop, fromPoints, kicker, withProfiles, type Heightfield, type Profile } from './terrain.ts';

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
  /** Metres one kicker occupies (rise + fall in terrain.ts). */
  kickerSpan: 17,
  kickerSlot: 20,
  dropMinWidth: 95,
  dropDepth: 4,
  kickerMin: 3,
  /** Gentle (low) hills get taller kickers, up to this much extra, so a mellow hill is a playground and never a harder one. */
  kickerBonus: 2.5,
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
  /** Every kicker and drop, ascending x, for drawing. */
  features: Profile[];
}

export function hillWidth(v: ProjectView): number {
  const days = Math.max(0, v.lastTouched - v.firstSeen) / DAY_MS;
  return Math.min(HILL.maxWidth, HILL.minWidth + HILL.perSqrtDay * Math.sqrt(days));
}

/** True for roughly half the hills, by repo path: those get a drop and no bugs. */
const hasDrop = (h: Hill): boolean => (hash32(h.view.path) & 1) === 1 && h.x1 - h.x0 >= HILL.dropMinWidth;

/**
 * Features of one hill. Kickers sit on the downslope half, evenly slotted so they never overlap or touch the valley points.
 * A drop (decoration on some hills) sits on the climb side.
 */
export function featuresFor(h: Hill): Profile[] {
  const w = h.x1 - h.x0;
  const wanted = Math.min(HILL.maxKickers, 1 + Math.floor(Math.log2(1 + h.view.events)));
  const n = Math.max(1, Math.min(wanted, Math.floor((0.45 * w) / HILL.kickerSlot)));
  const slot = (0.45 * w) / n;
  const gentle = Math.max(0, Math.min(1, 1 - (h.peak - HILL.base) / HILL.range));
  const height = HILL.kickerMin + HILL.kickerBonus * gentle;
  const out: Profile[] = Array.from({ length: n }, (_, i) => kicker(h.x0 + 0.5 * w + slot * i + (slot - HILL.kickerSpan) / 2, height));
  if (hasDrop(h)) out.push(drop(h.x0 + 0.1 * w, HILL.dropDepth));
  return out;
}

/** Decoration bugs on the climb side, deterministic per repo; none where a drop is. */
export function bugsFor(h: Hill): number[] {
  if (hasDrop(h)) return [];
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
  const features = hills.flatMap(featuresFor);
  return { ground: withProfiles(base, features), hills, bugs: hills.flatMap(bugsFor), features };
}

/** The hill under x, or null on the run-in. */
export function hillAt(hills: readonly Hill[], x: number): Hill | null {
  return hills.find((h) => x >= h.x0 && x < h.x1) ?? null;
}

/** Hills the rider reached, in ride order. */
export function riddenHills(hills: readonly Hill[], x: number): Hill[] {
  return hills.filter((h) => h.x0 < x);
}

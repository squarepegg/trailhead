import { conditionText, type Condition } from '@viz/core';
import { LINE_JUMPS } from './aline.ts';
import type { Course, Stretch } from './course.ts';
import type { Feature } from './ground.ts';

/**
 * A repo's trail condition on its run of the repo lap (docs/TRAIL-CONDITIONS.md). Decoration only: nothing here reaches the sim, so a
 * course, its replays and the sweep are the same whatever the condition. A park trail's stretch, and a view with no condition (an older
 * recording, the collector's data), are open.
 */
export function stretchCondition(s: Stretch): Condition {
  return s.trail ? 'open' : (s.view.condition ?? 'open');
}

/** The condition on a sign or the HUD: "closed · CI: build". '' when open. */
export function stretchConditionText(s: Stretch): string {
  return conditionText(stretchCondition(s), s.view.health);
}

/** The jumps of a run, top to bottom. */
export function jumpsOf(course: Pick<Course, 'features'>, s: Pick<Stretch, 'x0' | 'x1'>): Feature[] {
  return course.features.filter((f) => f.x0 >= s.x0 && f.x0 < s.x1 && (LINE_JUMPS as readonly string[]).includes(f.kind));
}

/** Under construction: the first N jumps get stakes, string and fresh dirt, N = open PRs, capped at the run's jumps. */
export function buildingJumps(course: Pick<Course, 'features'>, s: Stretch): Feature[] {
  if (stretchCondition(s) !== 'building') return [];
  return jumpsOf(course, s).slice(0, Math.max(1, s.view.health?.openPrs ?? 1));
}

/** Where fresh dirt is, along the whole course: the jumps under construction on every run. */
export function freshDirt(course: Pick<Course, 'features' | 'stretches'>): { x0: number; x1: number }[] {
  return course.stretches.flatMap((s) => buildingJumps(course, s).map((f) => ({ x0: f.x0, x1: f.x1 })));
}

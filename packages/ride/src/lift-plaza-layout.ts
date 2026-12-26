import { CANYON_RETURN } from './canyon-return.ts';
import type { Course } from './course.ts';
import { MEADOW_RUN } from './downhill.ts';
import { A_LINE_RUSH } from './rush.ts';

/** Stations relative to the original timing line; positive lateral offsets are rider right. */
export const LIFT_PLAZA_LAYOUT = {
  chair: { x: 22, d: 5.8 },
  village: { x: 22, d: -5.8 },
  stop: 10,
  end: 27,
  width: 8,
} as const;

/** x is an absolute station; yaw is relative to the plan bearing. */
export type LiftPlazaPose = { x: number; d: number; yaw: number; speed: number };

export function hasPlazaRideOut(course: Course): boolean {
  const id = course.trail?.id;
  if (id === MEADOW_RUN.id || id === A_LINE_RUSH.id || id === CANYON_RETURN.id) return true;
  const survey = course.activity?.kind === 'living' ? course.activity.living : undefined;
  return !!(survey?.descent && !survey.race && survey.owner.toLowerCase() === 'squarepegg' &&
    (survey.repo.toLowerCase() === 'trailhead' || survey.repo.toLowerCase() === 'streaming-ops'));
}

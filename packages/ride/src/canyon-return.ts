import { rollers } from './chunks.ts';
import type { Course } from './course.ts';
import { buildTrail, type Trail } from './park.ts';
import { Plan } from './plan.ts';

export const CANYON_RETURN_START = 12;
export const CANYON_OUTPOST_X = 28;
export const CANYON_CREEK = { from: 29, to: 67, height: -.64 } as const;
export const CANYON_BLUFF = { from: 66, to: 88 } as const;
const pumps = 42;

/** An untimed connector, not part of the selectable park catalog. */
export const CANYON_RETURN: Trail = {
  id: 'canyon-return', name: 'Canyon Return', grade: 'green', hue: 173, downhill: true,
  about: 'Follow the creek from Canyon Outpost to the lift.', real: null, line: {}, brake: false,
  track: { width: 3.15, shoulder: .85, swing: 0, rollers: [pumps] },
  build(b) {
    b.section('flow', 'Riverside', () => b.go(-.10, 17, 5));
    b.section('pump', 'Creek rollers', () => b.chunk(p => rollers(p, 2, 6, .18, 'swell')));
    b.section('flow', 'Around the bluff', () => b.go(-.10, 23));
  },
};

export function canyonReturnCourse(): Course {
  const course = buildTrail(CANYON_RETURN);
  // A wide park tread, not a backcountry bench: lay out the connector's
  // gentle bend independently of the pump profile.
  course.plan = new Plan(course.ground.length, [], 0, undefined, undefined, [{ x0: 62, x1: 92, from: 0, to: .48 }]);
  course.field = [];
  return course;
}

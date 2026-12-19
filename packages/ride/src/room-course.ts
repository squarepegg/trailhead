import type { Activity } from './activity.ts';
import { customCourse, validateBlueprint, type Blueprint } from './blueprint.ts';
import type { Course } from './course.ts';
import { contestCourse } from './festivals.ts';
import { buildTrail, DOWNHILL } from './park.ts';

/** Only the course travels with a recording, never the invitation, players,
 * room state, URL, or the identity of the person who supplied the design. */
export function roomRide(trail: string, blueprint?: Blueprint): Activity {
  const a: Activity = { kind: 'room', trail, condition: 'bluebird' };
  if (trail === 'custom') a.blueprint = validateBlueprint(blueprint);
  return a;
}

export function validRoomRide(a: Activity): boolean {
  if (a.kind !== 'room' || (a.condition !== undefined && a.condition !== 'bluebird') ||
    Object.keys(a).some(key => !['kind', 'trail', 'condition', 'blueprint'].includes(key))) return false;
  if (a.trail !== 'custom') return a.blueprint === undefined && (a.trail === 'bike' || DOWNHILL.some(t => t.id === a.trail));
  try { return validateBlueprint(a.blueprint).start === undefined; }
  catch { return false; }
}

export function roomCourse(a: Activity): Course {
  if (!validRoomRide(a)) throw new Error('Invalid room trail');
  const course = a.trail === 'custom' ? customCourse(a.blueprint!) : a.trail === 'bike' ? contestCourse('bike') :
    buildTrail(DOWNHILL.find(t => t.id === a.trail)!);
  course.activity = a;
  return course;
}

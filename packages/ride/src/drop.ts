import { isContest, type Activity } from './activity.ts';
import { customCourse, validateBlueprint } from './blueprint.ts';
import type { Course } from './course.ts';
import { contestCourse } from './festivals.ts';
import { CONDITIONS } from './mountain.ts';
import { buildTrail, trailById } from './park.ts';
import { freeCourse, freeTrail } from './traverse.ts';
import { leagueCourse, validHeat } from './league.ts';
import { livingCourse, validLiving } from './living.ts';
import { roomCourse, validRoomRide } from './room-course.ts';
import { schoolCourse, validLesson } from './school.ts';
import { signatureCourse, validSignature } from './signature.ts';

const destinations = new Map<Activity['kind'], {
  valid: (a: Activity) => boolean;
  build: (a: Activity) => Course;
}>([
  ['league', { valid: validHeat, build: leagueCourse }],
  ['living', { valid: validLiving, build: livingCourse }],
  ['room', { valid: validRoomRide, build: roomCourse }],
  ['school', { valid: validLesson, build: schoolCourse }],
  ['signature', { valid: validSignature, build: signatureCourse }],
]);

/** Record the chosen leg, not the calendar, current draft or previous junction. */
export function validateActivity(a: Activity): void {
  if (!a || typeof a.trail !== 'string' || (a.condition !== undefined && !CONDITIONS.includes(a.condition))) throw new Error('Invalid mountain ride');
  const destination = destinations.get(a.kind);
  if (destination) {
    if (!destination.valid(a)) throw new Error(`Invalid ${a.kind} ride`);
  } else if (a.kind === 'custom') validateBlueprint(a.blueprint);
  else if (a.kind === 'freeride') {
    if (!freeTrail(a.trail)) throw new Error('Unknown mountain junction');
  } else if (!isContest(a.kind)) {
    if (!(a.kind === 'weekly' || a.kind === 'season' || a.kind === 'hardcore') || !trailById(a.trail)?.downhill) throw new Error('Invalid event');
    if (a.kind === 'season' && !['autumn', 'winter', 'spring'].includes(a.season!)) throw new Error('Invalid season');
  }
}

export function activityCourse(a: Activity): Course {
  const destination = destinations.get(a.kind);
  const course = destination ? destination.build(a) :
    a.kind === 'custom' ? customCourse(a.blueprint!) : a.kind === 'freeride' ? freeCourse(a) :
    isContest(a.kind) ? contestCourse(a.kind) : buildTrail(trailById(a.trail)!);
  course.activity = a;
  return course;
}

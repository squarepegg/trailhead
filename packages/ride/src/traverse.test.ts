import { expect, it } from 'vitest';
import { NO_INPUT, STEP } from './bike.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';
import { freeCourse, freeTrail, nextLeg, routeHint } from './traverse.ts';

// Independent of the sign data: what a rider actually reaches left, straight
// and right. These are steering inputs on dirt, not writes to the bike pose.
const routes = {
  summit: ['alpine-ridgeline', 'jump-park', 'technical-forest'],
  'alpine-ridgeline': ['hidden-cliffs', 'flow', 'flow'],
  'technical-forest': ['hidden-cliffs', 'north-shore', 'fox-hollow'],
  'jump-park': ['flow', 'flow', 'slopestyle'],
  flow: ['lower-mountain', 'lower-mountain', 'fox-hollow'],
  'fox-hollow': ['north-shore'],
  'hidden-cliffs': ['lower-mountain'],
  slopestyle: ['lower-mountain'],
  'north-shore': ['lower-mountain'],
  'lower-mountain': [undefined],
};

for (const [trail, destinations] of Object.entries(routes)) {
  it(`steers through ${trail} without menu input or a weather reset`, () => {
    const course = freeCourse({ kind: 'freeride', trail, condition: 'rain' });
    for (const [i, target] of destinations.entries()) {
      const aim = destinations.length === 1 ? 0 : (i - 1) * 1.4;
      const run = new Run(course, undefined, course.ground.length - 28, 12, false,
        { activity: course.activity, condition: 'rain', practice: true });
      const r = run.rush!;
      expect(nextLeg(run)).toBeUndefined();
      for (let tick = 0; tick < 5 / STEP && !run.over && !run.crashes; tick++) {
        const error = aim - r.offset - r.heading * 3;
        run.step({ ...NO_INPUT, pedal: true, steer: error > .08 ? 1 : error < -.08 ? -1 : 0 });
      }
      expect(run.over, `${trail} to ${target}: ${run.lastCrash}`).toBe(true);
      expect(nextLeg(run)).toEqual(target ? { kind: 'freeride', trail: target, condition: 'rain' } : undefined);
      if (target === 'hidden-cliffs' || target === 'fox-hollow') expect(routeHint(run)).toContain('Unmarked');
    }
  });
}

it('connects the lift to the village with the speed earned on each leg', () => {
  const ride = rushBot(14);
  let speed = 12;
  let trail: string | undefined = 'summit';
  for (const expected of ['summit', 'jump-park', 'flow', 'lower-mountain']) {
    expect(trail).toBe(expected);
    const course = freeCourse({ kind: 'freeride', trail: trail! });
    const run = new Run(course, undefined, 2, speed, false, { activity: course.activity, practice: true });
    for (let tick = 0; tick < 65 / STEP && !run.over; tick++) run.step(ride(run));
    expect(run.over, `${trail}: ${run.lastCrash}`).toBe(true);
    speed = Math.max(8, Math.min(22, run.bike.speed));
    trail = nextLeg(run)?.trail;
  }
  expect(trail).toBeUndefined();
});

it('does not admit inherited object names or ordinary race IDs in a freeride recording', () => {
  for (const trail of ['__proto__', 'constructor', 'toString', 'a-line-rush', ['summit']]) expect(freeTrail(trail)).toBe(false);
});

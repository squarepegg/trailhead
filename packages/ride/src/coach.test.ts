import { expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { rideCue } from './coach.ts';
import type { Course } from './course.ts';
import { shippedSurvey } from './descent-pair.ts';
import { Ground } from './ground.ts';
import { livingCourse } from './living.ts';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';
import { TROUGH } from './rush.ts';

const meadow = buildTrail(trailById('meadow-run')!);
const living = livingCourse({ kind: 'living', trail: 'living', living: {
  owner: 'park', repo: 'loop', id: 123, created: Date.UTC(2025, 0), pushed: Date.UTC(2026, 0), surveyed: Date.UTC(2026, 0),
  commits: 32, merges: 2, contributors: [], release: null, race: false, restored: false,
} });
const repoCourse = (repo: string) => livingCourse({ kind: 'living', trail: 'living', living: shippedSurvey('squarepegg', repo)! });
const sameMove = /Hold Crouch down the approach|Release Crouch up the face · hold to stay low/;

function groundedAt(course: Course, x: number, speed = 19): Run {
  const run = Run.solo(course, x, speed);
  run.bike.rearOn = true;
  return run;
}

it('teaches a loaded approach and a backside release at real roller stations without changing the ride', () => {
  for (const course of [meadow, living]) {
    const run = Run.solo(course), control = Run.solo(course);
    const x = course.trail!.track!.rollers![0]!;
    const pedal = { ...NO_INPUT, pedal: true };
    const seen = new Set<string>();
    while (run.bike.x < x + 12 && run.bike.time < 10) {
      run.step(pedal);
      control.step(pedal);
      const cue = rideCue(run, undefined);
      if (cue && run.bike.x >= x - 12) seen.add(cue);
    }
    expect([...seen].join(' ')).toMatch(/hold.*release/i);
    expect(run.bike.x).toBe(control.bike.x);
    expect(run.rush!.offset).toBe(control.rush!.offset);
  }
});

it('prioritises regaining grip over a secret detour, then stops asking after discovery or a fall', () => {
  const run = Run.solo(meadow);
  run.bike.rearOn = true;
  const branch = meadow.trail!.secret!;
  run.bike.x = branch.x0 - 10;
  expect(rideCue(run, undefined)).toMatch(/right/i);
  run.rush!.slip = .8;
  expect(rideCue(run, undefined)).toMatch(/grip/i);
  run.rush!.slip = 0;
  run.rush!.secret = true;
  expect(rideCue(run, undefined) ?? '').not.toMatch(/secret/i);
  run.rush!.wipeout = 1;
  expect(rideCue(run, undefined)).toBeUndefined();
});

it('keeps overspeed and recovery ahead of pop timing and preserves the canyon instruction', () => {
  const park = repoCourse('trailhead'), canyon = repoCourse('event-flow');
  const table = park.features.find(f => f.lip !== undefined)!;
  const gap = canyon.features.find(f => f.kind === 'gap')!;
  const run = groundedAt(park, table.x0 - 4, 28);
  expect(rideCue(run, undefined)).toMatch(/ease off Sprint/);
  run.bike.x = table.lip! - 2;
  expect(rideCue(run, undefined)).toBe('Hold Crouch over the lip · stay low');
  run.bike.vx = 19;
  run.rush!.slip = .8;
  expect(rideCue(run, undefined)).toMatch(/grip/i);
  const canyonRun = groundedAt(canyon, gap.x0 - 10, 28);
  expect(rideCue(canyonRun, undefined)).toMatch(/No brakes/);
  canyonRun.bike.x = gap.lip! - 2;
  expect(rideCue(canyonRun, undefined)).toBe('Let go of Crouch at the lip');
});

it('holds through the trough and follows the built rise, not the jump name or a fixed station', () => {
  const park = repoCourse('trailhead');
  const jump = park.features.find(f => f.lip !== undefined)!;
  const lip = jump.lip!, foot = jump.x0 + TROUGH;
  const run = groundedAt(park, jump.x0 - 4);
  expect(rideCue(run, undefined)).toBe('Hold Crouch down the approach');
  run.bike.x = foot + .5;
  expect(rideCue(run, undefined)).toMatch(/^Hold Crouch/);
  run.bike.x = foot + 1.2;
  expect(rideCue(run, undefined)).toMatch(/^Release Crouch up the face/);
  run.bike.x = lip;
  expect(rideCue(run, undefined) ?? '').not.toMatch(sameMove);

  const { xs, ys, pits, decks, rocks, cases } = park.ground;
  // Move the actual compression two metres later, preserving the feature's
  // start, lip, case, catch, and all repo metadata.
  const later = Array.from(xs, x => x <= jump.x0 || x >= lip ? x :
    x + 2 * (x <= foot ? (x - jump.x0) / (foot - jump.x0) : (lip - x) / (lip - foot)));
  const shifted = { ...park, ground: new Ground(later, Array.from(ys), [...pits], [...decks], [...rocks], [...cases]) };
  const shiftedRun = groundedAt(shifted, foot + 1.2);
  expect(rideCue(shiftedRun, undefined)).toMatch(/^Hold Crouch/);
  shiftedRun.bike.x = foot + 3;
  expect(rideCue(shiftedRun, undefined)).toMatch(/^Release Crouch up the face/);
});

it('does not teach pop timing on linked jumps, narrow transfers, or wide-looking features without solid runoff', () => {
  const park = repoCourse('trailhead');
  const jumps = park.features.filter(f => f.lip !== undefined);
  const first = jumps[0]!, linked = jumps[1]!, transfer = park.trail!.choice!.line;
  for (const x of [linked.lip! - 2, transfer.lip - 2]) {
    expect(rideCue(groundedAt(park, x), undefined) ?? '').not.toMatch(sameMove);
  }
  const { trail, ground } = park;
  const narrow = { ...park, trail: { ...trail!, track: { ...trail!.track!, width: 1.2 } } };
  const { xs, ys, pits, decks, rocks, cases } = ground;
  const start = first.x1 + 2, end = first.x1 + 6;
  const plank = { xs: [start, end], ys: [ground.height(start) + .6, ground.height(end) + .6] };
  const variants = [
    narrow,
    { ...park, trail: { ...trail!, track: { ...trail!.track!, cuts: [first.lip!] } } },
    { ...park, ground: new Ground(Array.from(xs), Array.from(ys), [...pits, { x0: start, x1: end }], [...decks], [...rocks], [...cases]) },
    { ...park, ground: new Ground(Array.from(xs), Array.from(ys), [...pits], [...decks, plank], [...rocks], [...cases]) },
    { ...park, ground: new Ground(Array.from(xs), Array.from(ys), [...pits], [...decks], [...rocks], []) },
  ];
  for (const course of variants) {
    expect(rideCue(groundedAt(course, first.x0 - 4), undefined) ?? '').not.toMatch(sameMove);
    expect(rideCue(groundedAt(course, first.lip! - 2), undefined) ?? '').not.toMatch(sameMove);
  }
});

it('only suggests chasing a ghost that is ahead on clear ground', () => {
  const run = Run.solo(meadow), ghost = Run.solo(meadow);
  run.bike.rearOn = true;
  run.bike.x = 17;
  for (const gap of [-8, 0, 8, 15]) {
    ghost.bike.x = run.bike.x + gap;
    expect(/ghost/i.test(rideCue(run, ghost) ?? '')).toBe(gap > 0);
  }
  run.over = true;
  expect(rideCue(run, ghost)).toBeUndefined();
});

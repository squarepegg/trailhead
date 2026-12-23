import { expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { rideCue } from './coach.ts';
import { shippedSurvey } from './descent-pair.ts';
import { livingCourse } from './living.ts';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';

const meadow = buildTrail(trailById('meadow-run')!);
const living = livingCourse({ kind: 'living', trail: 'living', living: {
  owner: 'park', repo: 'loop', id: 123, created: Date.UTC(2025, 0), pushed: Date.UTC(2026, 0), surveyed: Date.UTC(2026, 0),
  commits: 32, merges: 2, contributors: [], release: null, race: false, restored: false,
} });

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

it('warns a fast rider before a merge jump without asking the canyon rider to slow down', () => {
  const build = (repo: string) => Run.solo(livingCourse({ kind: 'living', trail: 'living', living: shippedSurvey('squarepegg', repo)! }));
  const park = build('trailhead'), canyon = build('event-flow');
  const table = park.course.features.find(f => f.lip !== undefined)!;
  const gap = canyon.course.features.find(f => f.kind === 'gap')!;
  for (const r of [park, canyon]) {
    r.bike.rearOn = true;
    r.bike.vx = 28;
  }
  park.bike.x = table.x0 - 10;
  expect(rideCue(park, undefined)).toMatch(/ease off Sprint/);
  park.bike.x = table.lip! - 2;
  expect(rideCue(park, undefined)).toMatch(/Crouch.*stay low/);
  park.bike.vx = 19;
  expect(rideCue(park, undefined)).toBeUndefined();
  canyon.bike.x = gap.x0 - 10;
  expect(rideCue(canyon, undefined)).toMatch(/No brakes/);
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

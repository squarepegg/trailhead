import { expect, it } from 'vitest';
import { livingCourse, livingFinish } from './living.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';

it('lets a contributor grid and rider reach the Cup sprint through all six merged tables', () => {
  const when = Date.UTC(2026, 8, 1);
  const contributors = ['jay', 'chi', 'lynn', 'nelly', 'ty'];
  const course = livingCourse({ kind: 'living', trail: 'living', living: {
    owner: 'owner', repo: 'line', id: 30, created: when, pushed: when, surveyed: when,
    commits: 30, merges: 8, contributors, release: { id: 44, tag: 'v1.0' }, race: true, restored: false,
  } });
  const run = new Run(course), bot = rushBot(15);
  expect(run.rivals.map(r => r.name)).toEqual(contributors);
  // The survey controls the length. Even the slowest rider must average
  // 10 m/s and clear every table without a checkpoint respawn.
  const deadline = (run.finishX - run.bike.x) / 10;
  while (!run.over && run.bike.time < deadline) run.step(bot(run));
  expect(run.over && !run.dead && !run.crashes, run.lastCrash ?? '').toBe(true);
  expect(livingFinish(run)).toContain('v1.0 Cup');
  for (const rival of run.rivals) {
    const lap = rival.run;
    while (!lap.over && lap.bike.time < deadline) lap.step(rival.bot(lap));
    expect(lap.over && !lap.dead && !lap.crashes, `${rival.name}: ${lap.lastCrash}`).toBe(true);
  }
});

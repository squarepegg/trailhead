import { expect, it } from 'vitest';
import { NO_INPUT, type Controls } from './bike.ts';
import { keyPlan } from './keyplan.ts';
import { Playback } from './replay.ts';
import { Run } from './run.ts';
import { lessons } from './school-lessons.ts';
import { evidence } from './school-tick.ts';
import { schoolCourse, schoolDemo } from './school.ts';

it.each(lessons)('$title: the local can teach it with playable keys, but auto-pedalling alone cannot pass', lesson => {
  const activity = { kind: 'school', trail: 'school', lesson: lesson.id } as const;
  const rec = schoolDemo(activity);
  expect(keyPlan(rec)).not.toHaveProperty('reason');
  const playback = new Playback(rec);
  try {
    while (!playback.done) playback.step();
    expect(playback.outcome()).toEqual(rec.expect);
    expect(playback.run.over && !playback.run.crashes).toBe(true);
    const grade = lesson.judge(playback.run);
    expect(grade.passed, grade.detail).toBe(true);
  } finally {
    playback.close();
  }
  const coaster = Run.solo(schoolCourse(activity));
  const controls = { ...NO_INPUT, pedal: true };
  while (!coaster.over) coaster.step(controls);
  expect(lesson.judge(coaster).passed).toBe(false);
});

it.each(['brake', 'rear', 'front'] as const)('no-brake line counts %s even after all pumps have linked', lever => {
  const lesson = lessons.find(l => l.id === 'chain')!;
  const r = Run.solo(schoolCourse({ kind: 'school', trail: 'school', lesson: lesson.id }));
  const c: Controls = { ...NO_INPUT, pedal: true };
  while (!r.over) {
    c.pump = lesson.keys.some(([, from, to]) => r.bike.x >= from && r.bike.x < to);
    c[lever] = r.bike.x > r.finishX - 2;
    r.step(c);
  }
  expect(r.crashes).toBe(0);
  expect(r.flow.links).toBe(4);
  expect(lesson.judge(r).passed).toBe(false);
});

it('a long manual before the rollers cannot substitute for carrying the front wheel over them', () => {
  const lesson = lessons.find(l => l.id === 'rollers')!;
  const r = Run.solo(schoolCourse({ kind: 'school', trail: 'school', lesson: lesson.id }));
  const c: Controls = { ...NO_INPUT, pedal: true };
  while (!r.over) {
    c.lean = r.bike.x > 4 && r.bike.x < 22 ? -1 : 0;
    r.step(c);
  }
  expect(evidence(r).best).toBeGreaterThan(12);
  expect(r.crashes).toBe(0);
  expect(lesson.judge(r).passed).toBe(false);
});

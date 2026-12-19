import { expect, it } from 'vitest';
import { NO_INPUT, STEP, TUNING } from './bike.ts';
import { Clip } from './clip.ts';
import { buildTrail } from './park.ts';
import { keepPhoto, shotScore } from './photographer.ts';
import { Recorder } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH } from './rush.ts';
import { set, snapshot } from './tunables.ts';

it('prefers the biggest visible whip in either direction, including a manually held tail', () => {
  const air = shotScore(25, 4, 0, null);
  const trick = shotScore(15, 2, 0, { id: 'superman', p: 1 });
  expect(air).toBeGreaterThan(shotScore(30, 0, 0, null));
  expect(trick).toBeGreaterThan(air);
  for (const sign of [-1, 1]) {
    let previous = trick;
    for (let i = 3; i <= 10; i++) {
      const whip = sign * i / 10;
      const manual = shotScore(15, 1, 0, { id: 'whip', p: 1, whip });
      expect(manual).toBeGreaterThan(previous);
      expect(shotScore(15, 1, whip, null)).toBe(manual);
      previous = manual;
    }
  }
  expect(shotScore(15, 1, 0, { id: 'whip', p: 0.5 })).toBeGreaterThan(shotScore(15, 1, 0, { id: 'whip', p: 0.9 }));
});

it('late JPEG or disk results cannot downgrade a print or evict a newer ride', () => {
  const candidates = Array.from({ length: 19 }, (_, id) => [1, 3, 2].map(score => ({
    id, score, title: `${id}:${score}`, image: new Blob([`${id}:${score}`]),
  }))).flat();
  const expected = candidates.filter(photo => photo.score === 3).reverse().slice(0, 12);
  for (const order of [candidates, [...candidates].reverse(), [...candidates].sort((a, b) => b.score - a.score)]) {
    const roll: typeof candidates = [];
    for (const frame of order) keepPhoto(roll, frame);
    expect(roll.map(p => p.title)).toEqual(expected.map(p => p.title));
    roll.forEach((p, i) => expect(p.image).toBe(expected[i]!.image));
  }
});

it('seeks both ways across a tuning change and trims without cutting the simulation lead-in', () => {
  const before = snapshot();
  let clip: Clip | undefined;
  try {
    const run = new Run(buildTrail(A_LINE_RUSH), TUNING, 2, 12, true, { practice: true });
    const recorder = new Recorder({ at: 2, build: 'test', source: 'park', rider: 'test',
      course: { now: 0, views: [], trail: A_LINE_RUSH.id, tune: {} } });
    const states = [run.digest().hex()];
    for (let i = 0; i < 90; i++) {
      if (i === 30) {
        TUNING.gravity = 7;
        recorder.tune('TUNING', 'gravity', TUNING.gravity);
      }
      recorder.step(run, { ...NO_INPUT, pedal: i < 50, brake: i >= 70 });
      states.push(run.digest().hex());
    }
    const rec = recorder.recording(run);
    TUNING.gravity = 11;
    clip = new Clip(rec);
    clip.mark('in', 27);
    clip.mark('out', 67);
    for (const tick of [27, 30, 31, 67, 90, 30, 31, 0, 67]) {
      clip.seek(tick);
      expect(clip.run.digest().hex()).toBe(states[tick]);
      expect(TUNING.gravity).toBe(tick > 30 ? 7 : before.TUNING!.gravity);
    }
    for (let i = 0; i <= 100; i++) expect(clip.at(i * STEP)).toBe(Math.min(67, 27 + i));
    clip.mark('in', 90);
    expect([clip.start, clip.end]).toEqual([66, 67]);
    clip.mark('in', 0);
    clip.mark('out', 0);
    expect(clip.seconds).toBe(STEP);
    clip.close();
    expect(TUNING.gravity).toBe(11);
  } finally {
    clip?.close();
    set({}, before);
  }
});

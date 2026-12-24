import { expect, it } from 'vitest';
import { assist } from './assist.ts';
import { factory } from './bikes.ts';
import { NO_INPUT, STEP } from './bike.ts';
import { challengeLink, readChallenge } from './challenge.ts';
import { activityCourse } from './drop.ts';
import { Digest } from './digest.ts';
import { REVIEWED } from './gallery.ts';
import { Keys } from './input.ts';
import { keyPlan } from './keyplan.ts';
import { DEFAULT_RIDE, DIFFICULTIES, routeRevision, SUPPORTED_PHYSICS } from './mountain.ts';
import { buildTrail, DOWNHILL, RIDES } from './park.ts';
import { Ghost } from './passport.ts';
import { check, Playback, Recorder, replay } from './replay.ts';
import { Run } from './run.ts';

function recorder(trail: string) {
  return new Recorder({ build: 'test', rider: 'private agent', source: 'private repo', at: 2, course: { trail, now: 0, tune: {}, views: [] } });
}

it('races the actual finished ride from a portable link, including bike wear and long holds, without private page data', () => {
  const setup = { ...factory('enduro'), padWear: 40, treadWear: 22 };
  const options = { ...DEFAULT_RIDE, setup, line: true, brake: true, landing: true };
  const course = buildTrail(DOWNHILL[0]!);
  const run = new Run(course, undefined, 2, 12, true, options);
  const rec = recorder(course.trail!.id);
  while (!run.over && rec.ticks < 10000) rec.step(run, assist(run, { ...NO_INPUT, pedal: true, sprint: rec.ticks < 240 }, options));
  expect(run.over && !run.dead).toBe(true);
  const tape = rec.recording(run);
  expect(tape.course.difficulty).toBeUndefined();
  expect(() => check({ ...tape, course: { ...tape.course, difficulty: 'casual' } })).toThrow(/difficulty/);
  const page = new URL(challengeLink(tape, options, 'https://example.org/ride/?repo=personal#other'));
  expect(page.search).toBe('');
  expect(page.pathname).toBe('/ride/');
  const match = readChallenge(page.hash);
  expect(match.options).toEqual(options);
  const racer = new Ghost(buildTrail(match.trail), { setup: match.options.setup, inputs: match.inputs }, match.options);
  for (let i = 0; i < match.ticks; i++) racer.step();
  expect(racer.run.over).toBe(true);
  expect(racer.run.bike.digest(new Digest()).hex()).toEqual(run.bike.digest(new Digest()).hex());
  expect(() => readChallenge(page.hash.split('.')[0] + '.')).toThrow();
  expect(() => readChallenge(page.hash.slice(0, page.hash.lastIndexOf('.') + 1) + btoa('\x01\x00\x80'))).toThrow();
  for (const start of [{ at: 14 }, { speed: 0 }, { speed: 14 }, { initialRuts: [4, 0, 2] }]) {
    const different = { ...tape, run: { ...tape.run, ...start } };
    expect(() => challengeLink(different, options, page.href)).toThrow(/full park race/);
  }
  const explicit = { ...tape, run: { ...tape.run, speed: 12, initialRuts: [] } };
  expect(challengeLink(explicit, options, page.href)).toBe(page.href);

  // A long descent can exceed both a 16-bit hold and ten minutes of riding.
  const trail = RIDES.find(t => t.wild)!;
  const courseInfo = { ...tape.course, trail: trail.id, revision: routeRevision(trail.id) };
  for (const ticks of [65536, 10 * 60 / STEP + 1, 15 * 60 / STEP]) {
    const inputs: typeof tape.inputs = [[1, ticks - 1], [3, 1]];
    const long = { ...tape, course: courseInfo, ticks, inputs };
    const link = new URL(challengeLink(long, options, page.href));
    expect(readChallenge(link.hash)).toMatchObject({ trail: { id: trail.id }, options: { difficulty: 'simulation' }, ticks, inputs });
  }
  for (const difficulty of DIFFICULTIES) {
    const long = { ...tape, course: { ...courseInfo, difficulty } };
    const link = new URL(challengeLink(long, { ...options, difficulty: 'casual' }, page.href));
    expect(readChallenge(link.hash).options.difficulty).toBe(difficulty);
  }
  const header = [trail.id, 'bluebird', 0, null, 1];
  const body = btoa('\x01\x01');
  for (const id of ['fern-gully', 'talus-falls']) {
    const old = [id, 'bluebird', 0, null, 1, 'sport'];
    expect(() => readChallenge(`#ghost=${SUPPORTED_PHYSICS}.${btoa(JSON.stringify(old))}.${body}`)).toThrow(/incompatible/);
  }
  for (const version of [4, 5, 7, 8]) {
    expect(() => readChallenge(page.hash.replace(/^#ghost=\d+/, `#ghost=${version}`))).toThrow(/physics/);
  }
  for (const bad of [header, [...header, 'extreme'], [...header, null]]) {
    expect(() => readChallenge(`#ghost=${SUPPORTED_PHYSICS}.${btoa(JSON.stringify(bad))}.${body}`)).toThrow();
  }
});

it.each(DIFFICULTIES)('rebuilds the recorded long ride in %s, including the event and steering response', difficulty => {
  const trail = RIDES.find(t => t.wild)!;
  const run = new Run(buildTrail(trail, 'storm', difficulty));
  const rec = recorder(trail.id);
  const input = { ...NO_INPUT, steer: .5, pedal: true };
  for (let i = 0; i < 60; i++) rec.step(run, input);
  const tape = check(JSON.parse(JSON.stringify(rec.recording(run))));
  expect(tape.course.difficulty).toBe(difficulty);
  expect(() => check({ ...tape, course: { ...tape.course, difficulty: 'extreme' } })).toThrow(/difficulty/);
  for (const physics of [undefined, 8]) {
    expect(() => check({ ...tape, course: { ...tape.course, physics } })).toThrow(/physics/);
  }
  const playback = new Playback(tape);
  try {
    expect(playback.course.trail!.wild!.difficulty ?? 'simulation').toBe(difficulty);
    expect(playback.run.event).toBe('storm');
    while (playback.step()) { /* play to the recorded tick */ }
    expect(playback.outcome()).toEqual(tape.expect);
  } finally {
    playback.close();
  }
});

it('rebuilds a custom run with independent brakes and the original wheel tracks after rewinding, not the latest draft', () => {
  const course = activityCourse({ kind: 'custom', trail: 'custom', blueprint: REVIEWED[0]! });
  const run = new Run(course, undefined, 2, 14, true, { setup: factory('hardtail'), initialRuts: [4, 0, 2] });
  const rec = recorder('custom');
  const keys = new Keys();
  keys.steering = true;
  keys.down('KeyB');
  for (let t = 0; t < 150; t++) {
    if (t === 12) keys.down('KeyE');
    if (t === 22) keys.up('KeyB');
    if (t === 34) keys.up('KeyE');
    if (t === 49) keys.down('KeyQ');
    if (t === 55) keys.up('KeyQ');
    rec.step(run, keys.take());
  }
  const branch = rec.rewind(run, 45, () => {});
  const tape = check(JSON.parse(JSON.stringify(branch.recorder.recording(branch.run))));
  expect(tape.ticks).toBe(105);
  expect(replay(tape).outcome).toEqual(tape.expect);
  expect(keyPlan(tape)).toMatchObject({ steps: expect.arrayContaining([
    expect.objectContaining({ t: 0, down: ['KeyB'] }), expect.objectContaining({ t: 12, down: ['KeyE'] }), expect.objectContaining({ t: 49, down: ['KeyQ'] }),
  ]) });
  for (const field of [{ initialRuts: [4, 1] }, { setup: { bike: 'unknown' } }, { activity: { kind: 'custom', trail: 'custom', blueprint: {} } }]) {
    expect(() => check({ ...tape, run: { ...tape.run, ...field } })).toThrow();
  }
});

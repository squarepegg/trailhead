import { expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { challengeLink, readChallenge } from './challenge.ts';
import { Digest } from './digest.ts';
import { Keys } from './input.ts';
import { keyPlan, keysFor } from './keyplan.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail, trailById } from './park.ts';
import { Ghost, Lap, Passport } from './passport.ts';
import { check, decode, encode, Recorder, replay, validMask } from './replay.ts';
import { Run } from './run.ts';

const trail = trailById('meadow-run')!;
const course = buildTrail(trail);
const meta = { build: 'test', rider: 'rider', source: 'park', at: 2, course: { trail: trail.id, now: 0, views: [], tune: {} } };

it('keeps both levers and both signed axes at every hundredth, including masks above 2^52', () => {
  for (let i = 1; i <= 100; i++) for (const sign of [-1, 1]) for (const sprint of [false, true]) {
    const c = { ...NO_INPUT, pedal: true, spin: true, ...(sprint && { sprint }), ...(i % 2 === 0 && { power: true }), steer: sign * i / 100,
      bodyX: -sign * i / 100, bodyY: sign * i / 100, front: i / 100, rear: (101 - i) / 100 };
    const mask = encode(c);
    expect(validMask(mask)).toBe(true);
    if (sign === -1 && i === 100) expect(mask).toBeGreaterThan(2 ** 52);
    expect(decode(mask)).toEqual(c);
  }
  expect(encode({ ...NO_INPUT, pedal: true, front: true, rear: true, steer: -1 })).toBe(1 + 8192 + 16384 + 2048);
  expect(validMask(Number.MAX_SAFE_INTEGER + 1)).toBe(false);
});

it('keeps sprint independent of digital and full-pressure braking at the limit of both sticks', () => {
  for (const front of [true, 1]) for (const rear of [true, 1]) {
    const c = { ...NO_INPUT, pedal: true, power: true, sprint: true, steer: -0.99, bodyX: -1, bodyY: -1, front, rear };
    const mask = encode(c);
    expect(validMask(mask)).toBe(true);
    expect(decode(mask)).toEqual(c);
  }
});

it('rejects stale downhill physics even for short laps with no difficulty', () => {
  const tape = new Recorder(meta).recording(new Run(course));
  for (const physics of [undefined, tape.course.physics! - 1]) {
    expect(() => check({ ...tape, course: { ...tape.course, physics } })).toThrow(/physics/);
  }
});

it('reproduces keyboard shifts and power without converting fractional sticks to full deflection', () => {
  const keys = new Keys();
  keys.steering = true;
  for (const key of ['KeyU', 'KeyH', 'KeyD', 'KeyG', 'ShiftLeft']) keys.down(key);
  const c = keys.take();
  expect(keysFor(decode(encode(c)), true).held).toEqual(keys.held);
  const rec = new Recorder(meta), run = new Run(course);
  rec.step(run, { ...c, steer: -1 / 3, bodyY: -0.999, rear: 0.267 });
  const tape = check(JSON.parse(JSON.stringify(rec.recording(run))));
  expect(replay(tape).outcome).toEqual(tape.expect);
  expect(keyPlan(tape)).toMatchObject({ reason: expect.stringContaining('analogue') });
});

it('preserves the same bike and trail contacts through a stored PB and portable ghost', () => {
  const run = Run.solo(course), rec = new Recorder(meta), lap = new Lap(course);
  while (!run.over && rec.ticks < 7000) {
    const c = rec.ticks < 35 ? { ...NO_INPUT, pedal: true, steer: 0.38, bodyX: -0.47, bodyY: -0.94, front: 0.11, rear: 0.08 } :
      { ...NO_INPUT, pedal: true, power: rec.ticks === 55, sprint: rec.ticks < 95 };
    rec.step(run, c);
    lap.tick(run);
  }
  const tape = rec.recording(run);
  const local = new Map<string, string>();
  const store = { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => local.set(k, v) };
  new Passport(store).finish(run, lap, tape, DEFAULT_RIDE);
  const pb = new Passport(store).ghost(course, DEFAULT_RIDE)!;
  const page = new URL(challengeLink(tape, DEFAULT_RIDE, 'https://example.org/ride/'));
  const link = readChallenge(page.hash);
  for (const ghost of [pb, new Ghost(course, link, DEFAULT_RIDE)]) {
    for (let t = 0; t < link.ticks; t++) ghost.step();
    expect(ghost.run.digest(new Digest()).hex()).toBe(run.digest(new Digest()).hex());
  }
  const prefix = page.hash.slice(0, page.hash.lastIndexOf('.') + 1);
  // A cut exactly between runs is still a syntactically complete stream.
  const bytes = atob(page.hash.slice(prefix.length));
  let end = 0;
  for (let fields = 0; fields < 2; fields++) {
    while (bytes.charCodeAt(end++) & 128) continue;
  }
  expect(() => readChallenge(prefix + btoa(bytes.slice(0, end)))).toThrow();
  expect(() => readChallenge(prefix + btoa('\x80'.repeat(7) + '\x10\x01'))).toThrow();
});

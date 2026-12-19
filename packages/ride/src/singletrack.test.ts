import { expect, it } from 'vitest';
import { NO_INPUT, STEP, type Controls } from './bike.ts';
import { NATURAL_RIDES } from './natural-rides.ts';
import { buildTrail } from './park.ts';
import { isHairpin } from './plan.ts';
import { Run } from './run.ts';
import { check, Recorder, replay } from './replay.ts';

const learner = NATURAL_RIDES.find(t => t.id === 'switchback')!;
const pedal = { ...NO_INPUT, pedal: true };

it('joins each hairpin to the preceding traverse with a clear braking checkpoint', () => {
  for (const trail of NATURAL_RIDES) {
    const c = buildTrail(trail), turns = c.plan.turns;
    expect(trail.track!.width * 2).toBeGreaterThanOrEqual(1);
    expect(trail.track!.width * 2).toBeLessThanOrEqual(2);
    const hands = new Set<number>();
    for (const t of turns) {
      if (!isHairpin(t)) continue;
      const sweep = t.to - t.from;
      hands.add(Math.sign(sweep));
      expect(Math.abs(sweep)).toBeLessThanOrEqual(Math.PI + 1e-6);
      expect(c.plan.at(t.x1).h - c.plan.at(t.x0).h).toBeCloseTo(sweep, 3);
      expect(c.checkpoints.some(x => x < t.x0 - 12 && x >= t.x0 - 28)).toBe(true);
    }
    expect(hands).toEqual(new Set([1, -1]));
  }
});

// Mirror the first corner to compare identical controls in either direction.
function firstCorner(sign: number) {
  const track = learner.track!, natural = track.natural!;
  const turns = natural.turns.map(t => ({ ...t, from: t.from * sign, to: t.to * sign }));
  return buildTrail({ ...learner, track: { ...track, natural: { ...natural, turns } } }, undefined, 'sport');
}

function manoeuvre(sign: number, approach: number, rear: number, counter = 0, speed = 12) {
  const c = firstCorner(sign), t = c.plan.turns[0]!;
  const r = Run.solo(c, t.x0 - 25, speed), b = r.bike, h = r.rush!;
  let elapsed = 0, rotation = 0, maxOffset = 0, catchAngle = 0;
  while (b.x < t.x1 + 4 && b.time < 14 && !r.crashes) {
    const x = b.x - t.x0;
    const correcting = elapsed >= rear && elapsed < rear + counter;
    const steer = x < 0 || b.x > t.x1 - 1 ? 0 : correcting ? -sign : sign;
    r.step({ ...pedal, steer, brake: x >= -approach && x < 0, rear: x >= 0 && elapsed < rear });
    if (x >= 0) elapsed += STEP;
    if (elapsed >= rear && elapsed < rear + .13) catchAngle = Math.abs(h.drift);
    rotation = Math.max(rotation, -sign * h.drift);
    maxOffset = Math.max(maxOffset, Math.abs(h.offset));
  }
  return { r, h, rotation, catchAngle, maxOffset, time: b.time, speed: b.speed, finished: b.x >= t.x1 + 4 };
}

it.each([-1, 1])('trades an earlier safe brake for a faster rear pivot, sign %i', sign => {
  const safe = manoeuvre(sign, 10, 0), flick = manoeuvre(sign, 0, .7);
  expect(safe.finished && flick.finished).toBe(true);
  expect(flick.rotation).toBeGreaterThan(.35);
  expect(flick.rotation).toBeGreaterThan(safe.rotation + .25);
  expect(flick.speed).toBeGreaterThan(safe.speed + .1);
  expect(flick.time).toBeLessThan(safe.time);
  expect(flick.h.brakeTurn).toBeNull();
  expect(Math.abs(flick.h.drift)).toBeLessThan(.08);
  // At gate speed you can salvage a late entry in the rough. At race
  // speed there isn't enough shoulder left, even at full steering lock.
  const wide = manoeuvre(sign, 0, 0);
  expect(wide.maxOffset).toBeGreaterThan(learner.track!.width);
  expect(wide.speed).toBeLessThan(safe.speed);
  expect(manoeuvre(sign, 0, 0, 0, 14).r.lastCrash).toBe('washout');
  expect(manoeuvre(sign, 0, .7, 0, 14).finished).toBe(true);
});

it.each([-1, 1])('can straighten a sliding rear with a dab of opposite steer, or spin out by holding on, sign %i', sign => {
  const caught = manoeuvre(sign, 0, .8, .13), released = manoeuvre(sign, 0, .8);
  expect(caught.finished).toBe(true);
  expect(caught.catchAngle).toBeLessThan(released.catchAngle * .65);
  const spin = manoeuvre(sign, 0, 2);
  expect(spin.rotation).toBeGreaterThan(1);
  expect(spin.r.lastCrash).toBe('spinout');
  for (let i = 0; i < 180 && spin.h.wipeout; i++) spin.r.step(pedal);
  expect(spin.h.spunOut).toBe(false);
  expect(spin.r.bike.x).toBeLessThan(learner.track!.natural!.turns[0]!.x0);
});

it('breaks loose more readily on gravel and loose soil, and on wet versus dry roots', () => {
  const c = buildTrail(learner, undefined, 'sport');
  function rotation(x: number, tread: string, condition: 'rain' | 'bluebird' = 'bluebird') {
    const r = new Run(c, undefined, x - 9, 11, false, { condition });
    let peak = 0;
    for (let i = 0; i < 120 && r.bike.x < x; i++) {
      const flick = r.bike.x >= x - 3;
      r.step({ ...pedal, steer: flick ? 1 : 0, rear: flick });
      if (r.rush!.tread === tread) peak = Math.max(peak, -r.rush!.drift);
    }
    expect(r.crashes).toBe(0);
    expect(peak).toBeGreaterThan(.1);
    return peak;
  }
  const track = learner.track!, natural = track.natural!;
  const dry = rotation(40, 'hardpack'), root = track.roots![0]!.x;
  expect(rotation(natural.loose[0]!.x0 + 12, 'blown')).toBeGreaterThan(dry);
  expect(rotation(natural.gravel[0]!.x0 + 12, 'marbles')).toBeGreaterThan(dry);
  expect(rotation(root, 'roots', 'rain')).toBeGreaterThan(rotation(root, 'roots'));
});

it('drops off the exposed side of a traverse, not through the uphill wall', () => {
  const trail = NATURAL_RIDES.find(t => t.id === 'ridgeline')!;
  const c = buildTrail(trail, undefined, 'sport');
  const cut = trail.track!.natural!.traverses[0]!;
  for (const side of [-1, 1]) {
    const r = Run.solo(c, cut.x0 + 2);
    r.rush!.offset = side * (trail.track!.width + .7);
    r.step(pedal);
    expect(r.lastCrash).toBe(side === cut.side ? 'cliff' : 'washout');
  }
});

it('replays a mid-slide recording with the same bike, angle and active brake turn', () => {
  const at = learner.track!.natural!.turns[0]!.x0 - 6;
  const r = new Run(buildTrail(learner, undefined, 'sport'), undefined, at);
  const rec = new Recorder({ build: 'test', rider: 'test', source: 'test', at, course: { trail: learner.id, now: 0, tune: {}, views: [] } });
  const input: Controls = { ...pedal, rear: true, steer: 1 };
  for (let i = 0; i < 144; i++) rec.step(r, r.bike.x < at + 6 ? pedal : input);
  expect(r.rush!.brakeTurn).not.toBeNull();
  const tape = check(rec.recording(r));
  expect(replay(tape).outcome).toEqual(tape.expect);
});

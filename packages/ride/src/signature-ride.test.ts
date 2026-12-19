import { describe, expect, it } from 'vitest';
import type { Activity } from './activity.ts';
import type { Condition } from './mountain.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';
import { signatureCourse, validSignature, WATERFALL, wetCrossing, type SignatureId } from './signature.ts';

const weather: Record<SignatureId, Condition> = {
  cathedral: 'golden', quarry: 'overcast', avalanche: 'bluebird', waterworks: 'rain', 'last-light': 'dusk', underground: 'bluebird',
};

for (const [trail, condition] of Object.entries(weather)) describe(trail, () => {
  const a: Activity = { kind: 'signature', trail, condition, season: trail === 'avalanche' ? 'winter' : undefined };
  const course = signatureCourse(a);
  const ride = rushBot(15);

  it('can ride the intended line from the gate using keyboard controls', () => {
    const run = new Run(course, undefined, 2, 12, false, { condition });
    const crossed = new Set<number>();
    let throughFalls = false;
    while (!run.over && !run.crashes && run.bike.time < 80) {
      run.step(ride(run));
      const b = run.bike;
      for (const d of course.ground.decks) {
        const middle = (d.xs[0]! + d.xs.at(-1)!) / 2;
        if (Math.abs(b.x - middle) < 1 && b.y > course.ground.height(b.x) + 2) crossed.add(middle);
      }
      if (trail === 'waterworks' && !b.grounded && wetCrossing(trail, b.x, true)) throughFalls = true;
    }
    expect(run.over && !run.dead && run.crashes === 0, `${run.bike.x}: ${run.lastCrash}`).toBe(true);
    if (trail === 'quarry' || trail === 'cathedral' || trail === 'waterworks') expect(crossed.size).toBeGreaterThanOrEqual(2);
    if (trail === 'waterworks') expect(throughFalls).toBe(true);
  });

  it('leaves room to build speed again after every checkpoint restart', () => {
    for (let i = 1; i < course.checkpoints.length; i++) {
      const x = course.checkpoints[i]!;
      const run = new Run(course, undefined, x, course.respawn![i], false, { condition });
      const end = course.checkpoints[i + 1] ?? run.finishX;
      while (!run.over && !run.crashes && run.bike.time < 25 && run.bike.x < end) run.step(ride(run));
      expect(run.bike.x >= end && !run.crashes, `from ${x} at ${run.bike.x}: ${run.lastCrash}`).toBe(true);
    }
  });
});

it('only wets the camera in contact with a ford or passing through the airborne curtain', () => {
  const course = signatureCourse({ kind: 'signature', trail: 'waterworks' });
  for (const { x0, x1 } of course.ground.rocks) {
    const x = (x0 + x1) / 2;
    expect(wetCrossing('waterworks', x)).toBe(true);
    expect(wetCrossing('waterworks', x, true)).toBe(false);
  }
  expect(wetCrossing('quarry', WATERFALL)).toBe(false);
  expect(wetCrossing('waterworks', WATERFALL + 3, true)).toBe(false);
});

it('rejects unknown IDs and other modes before building a signature replay', () => {
  for (const a of [{ kind: 'signature', trail: 'constructor' }, { kind: 'freeride', trail: 'quarry' }] as const) {
    expect(validSignature(a)).toBe(false);
    expect(() => signatureCourse(a)).toThrow(/signature/);
  }
});

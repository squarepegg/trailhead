import { expect, it } from 'vitest';
import type { Course } from './course.ts';
import { MEADOW_RUN } from './downhill.ts';
import { Ground } from './ground.ts';
import { survey } from './high-country.ts';
import { Audience, spectatorAreas } from './park-events.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';

function straight(length: number): Course {
  return {
    ground: new Ground([0, length], [0, -length / 8]), plan: new Plan(length, [], 1),
    trail: MEADOW_RUN, checkpoints: [0], stretches: [], features: [],
  };
}

it('reroutes the ford around a new balance line and never sends water over a deck', () => {
  for (const length of [280, 384, 540, 781]) {
    const c = straight(length);
    const ford = () => survey(c, spectatorAreas(c), []).find(s => s.kind === 'creek');
    const x = ford()!.x;
    c.furniture = [{ kind: 'rail', x0: x - 3, x1: x + 8, d: .45 }];
    const next = ford()!.x;
    expect(next < x - 4 || next > x + 9).toBe(true);
    c.ground = new Ground([0, length], [0, -length / 8], [], [{ xs: [0, length], ys: [1, 1] }]);
    expect(ford()).toBeUndefined();
  }
});

it('keeps the press on solid ground and leaves a free junction silent even on a big send', () => {
  const c = straight(440);
  c.features.push({ kind: 'stepdown', lip: 220, x0: 205, x1: 260 });
  c.ground = new Ground([0, 440], [0, -55], [{ x0: 222, x1: 235 }]);
  const areas = spectatorAreas(c);
  expect(areas.some(x => x >= 244 && x < 260)).toBe(true);
  expect(areas.every(x => x + 9 <= 222 || x - 9 >= 235)).toBe(true);
  c.activity = { kind: 'freeride', trail: MEADOW_RUN.id };
  const crowd = new Audience(c);
  const run = Run.solo(c);
  for (const x of [0, 223, 239, 416, 425]) {
    run.bike.x = x;
    run.bike.airTime = .5;
    crowd.update(run);
    expect(crowd.proximity).toBe(0);
    expect(crowd.shutter).toBe(false);
  }
});

import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { MEADOW_RUN } from './downhill.ts';
import { buildTrail } from './park.ts';
import { photoFinish, pressCamera } from './press-frame.ts';
import { Run } from './run.ts';

function finish() {
  const race = new Run(buildTrail(MEADOW_RUN));
  race.over = true;
  race.bike.x = race.finishX + .07;
  race.bike.time = 60;
  return race;
}

it('never calls a parked finisher close on position, or gives an unfinished rider a time gap', () => {
  const race = finish();
  const first = race.rivals[0]!.run;
  const chaser = race.rivals[1]!.run;
  first.over = true;
  first.bike.x = race.bike.x;
  first.bike.time = 59;
  chaser.bike.time = race.bike.time;
  for (const metres of [8, 2.01, 2, 1, .125]) {
    chaser.bike.x = race.finishX - metres;
    expect(photoFinish(race)).toEqual(metres <= 2 ? { index: 1, margin: { metres } } : undefined);
  }
  chaser.over = true;
  chaser.lives = 0;
  first.bike.time = race.bike.time - .0625;
  expect(photoFinish(race)).toEqual({ index: 0, margin: { seconds: .0625 } });
  first.bike.time = race.bike.time;
  expect(photoFinish(race)?.margin).toEqual({ seconds: 0 });
  race.lives = 0;
  expect(photoFinish(race)).toBeUndefined();
});

it('keeps both lanes in the photo and projects the timing plane to a single ruling', () => {
  const race = finish();
  const other = race.rivals[0]!.run;
  const p = race.course.plan.at(race.finishX);
  const c = Math.cos(p.h), s = Math.sin(p.h);
  const at = (x: number, y: number, d: number) => new Vector3(p.x + c * x - s * d, race.bike.y + y, p.z + s * x + c * d);
  for (const metres of [.05, 1, 2]) for (const offset of [-5.4, -1.1, -.5, 0, .5, 1.1, 5.4]) {
    race.rush!.offset = offset;
    other.rush!.offset = -offset;
    other.bike.x = race.finishX - metres;
    other.bike.y = race.bike.y;
    const camera = pressCamera(race, 1.6, photoFinish(race)!);
    const stripe = at(0, 0, 0).project(camera).x;
    expect(at(0, -.5, offset).project(camera).x).toBeCloseTo(stripe, 6);
    expect(at(0, .9, -offset).project(camera).x).toBeCloseTo(stripe, 6);
    for (const point of [at(.9, -.4, offset), at(.07, .94, offset), at(-metres - .9, -.4, -offset), at(-metres, .94, -offset)]) {
      point.project(camera);
      expect(Math.abs(point.x)).toBeLessThan(1);
      // Black strips occupy the first and last eighth of the print.
      expect(Math.abs(point.y)).toBeLessThan(.74);
    }
  }
});

it('keeps the complete bike below the masthead and above the cover lines', () => {
  const race = finish();
  const p = race.course.plan.at(race.bike.x);
  const c = Math.cos(p.h), s = Math.sin(p.h);
  for (const d of [-1.5, 0, .45, 1.5]) {
    race.rush!.offset = d;
    const camera = pressCamera(race, .75);
    for (const [x, y] of [[-.95, -.31], [.95, -.31], [.61, -.65], [.32, 1.04]] as const) {
      const point = new Vector3(p.x + c * x - s * d, race.bike.y + y, p.z + s * x + c * d).project(camera);
      expect(point.y).toBeGreaterThan(-.56);
      expect(point.y).toBeLessThan(.66);
      expect(Math.abs(point.x)).toBeLessThan(.97);
    }
  }
});

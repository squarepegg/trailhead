import { expect, it } from 'vitest';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { Ground } from './ground.ts';
import { Ruts, validRuts } from './handling.ts';
import { Plan } from './plan.ts';
import { ridingWidth, RUSH, Rush, shoulderWidth } from './rush.ts';

const flat = new Ground([0, 300], [0, 0]);
const straight = new Plan(flat.length, [], 1);

function rolling(speed = 14, travel = RUSH.travel) {
  const b = new Bike(flat, undefined, 3, speed, { ...RUSH, travel });
  const r = new Rush();
  const ride = (c: Controls, ticks: number) => {
    for (let i = 0; i < ticks && !b.crashed && !r.washedOut; i++) r.step(b, c, [], straight);
  };
  ride(NO_INPUT, 30);
  return { b, r, ride };
}

it('lifts the rear under front pressure, locks it under rear pressure and rolls free on release', () => {
  for (const speed of [12, 16]) {
    const front = rolling(speed), rear = rolling(speed);
    let lifted = false;
    for (let i = 0; i < 70; i++) {
      front.ride({ ...NO_INPUT, front: true }, 1);
      if (front.r.handling.stoppie && !front.b.rearOn && front.b.frontOn) lifted = true;
    }
    rear.ride({ ...NO_INPUT, rear: true }, 70);
    expect(lifted).toBe(true);
    expect(rear.r.handling.skid).toBeGreaterThan(0.45);
    expect(rear.b.spinRear).toBeLessThan(0.5 * rear.b.spinFront);
    const locked = rear.b.spinRear;
    rear.ride(NO_INPUT, 60);
    expect(rear.b.spinRear).toBeGreaterThan(locked);
    expect(rear.r.handling.skid).toBeLessThan(0.05);
  }
});

it('a rear brake pulse trims a rising manual instead of looping over backwards', () => {
  const hold = rolling(), trim = rolling();
  const back = { ...NO_INPUT, lean: -1 } as const;
  let balanced = 0;
  for (let i = 0; i < 360; i++) {
    hold.ride(back, 1);
    trim.ride({ ...back, rear: i % 42 >= 35 }, 1);
    if (trim.b.manualing) balanced += STEP;
  }
  expect(hold.b.crashCause).toBe('loopout');
  expect(trim.b.crashed).toBe(false);
  expect(balanced).toBeGreaterThan(2);
});

it('can pitch the frame either way in flight without rotating the rider or changing the ballistic arc', () => {
  for (const sign of [-1, 1]) {
    const plain = rolling(), reach = rolling();
    plain.b.y += 6;
    reach.b.y += 6;
    plain.ride(NO_INPUT, 35);
    reach.ride({ ...NO_INPUT, rear: sign > 0, front: sign < 0 }, 35);
    expect(sign * (reach.b.angle - plain.b.angle)).toBeGreaterThan(0.2);
    expect(reach.b.angle - reach.r.handling.airPitch).toBeCloseTo(plain.b.angle, 8);
    expect(reach.b.airRot).toBeCloseTo(plain.b.airRot, 8);
    expect(reach.b.y).toBe(plain.b.y);
    expect(reach.b.x).toBe(plain.b.x);
  }
});

it('an inward correction with a foot down trades speed for a save, never a second free save', () => {
  for (const side of [-1, 1] as const) {
    const { b, r, ride } = rolling();
    const edge = side * (ridingWidth(0, side, b.x) + shoulderWidth(b.x, side) + 0.03);
    const catchIt: Controls = { ...NO_INPUT, pump: true, steer: side > 0 ? -1 : 1 };
    const speed = b.speed;
    r.offset = edge;
    ride(catchIt, 1);
    expect(r.washedOut).toBe(false);
    expect(r.handling.dab).toBe(side);
    expect(r.handling.saveSeq).toBe(1);
    expect(b.speed).toBeLessThan(speed * 0.8);
    r.offset = edge;
    ride(catchIt, 1);
    expect(r.washedOut).toBe(true);
  }
});

it('short suspension bottoms on a flat drop and loses speed a longer fork can keep', () => {
  const short = rolling(12, 0.09), long = rolling(12, 0.32);
  for (const rider of [short, long]) {
    rider.b.y += 2;
    rider.ride(NO_INPUT, 68);
    expect(rider.b.crashed).toBe(false);
  }
  expect(short.r.handling.bottomOut).toBeGreaterThan(0);
  expect(long.r.handling.bottomOut).toBe(0);
  expect(short.b.vx).toBeLessThan(long.b.vx);
});

it('tapping a raised obstacle with the nose and pulling back redirects the bike upwards', () => {
  const obstacle = new Ground([0, 80], [0, 0], [], [{ xs: [5, 20], ys: [1, 1] }]);
  const b = new Bike(obstacle, undefined, 9, 10, RUSH);
  b.angle = -0.25;
  b.y = 1.88;
  b.vy = -2;
  b.airTime = 0.15;
  const r = new Rush();
  for (let i = 0; i < 10 && !b.impactSeq; i++) r.step(b, { ...NO_INPUT, lean: -1 }, [], straight);
  expect(r.handling.bonk).toBeGreaterThan(0);
  expect(b.frontOn && !b.rearOn).toBe(true);
  expect(b.vy).toBeGreaterThan(1);
});

it('pre-jumps before the roller, lower than a pop off its face', () => {
  const arc = (early: boolean) => {
    const r = new Rush();
    const b = new Bike(flat, undefined, 26, 14, RUSH);
    let released = false, takeoff = Infinity, height = 0;
    for (let i = 0; i < 145; i++) {
      const pump = b.x < (early ? 31 : 33.5);
      r.step(b, { ...NO_INPUT, pump, lean: early && !pump && !released ? 1 : 0 }, [], straight);
      if (!pump) released = true;
      if (released && !b.grounded) takeoff = Math.min(takeoff, b.x);
      height = Math.max(height, b.y);
    }
    return { takeoff, height };
  };
  const pre = arc(true), pop = arc(false);
  expect(pre.takeoff).toBeLessThan(32);
  expect(pop.takeoff).toBeGreaterThan(33);
  expect(pre.height).toBeLessThan(pop.height);
});

it('wear survives a remount and serialized retries, captures only the braked line and deepens per pass', () => {
  for (const side of [-1, 1]) {
    const { r, ride } = rolling();
    r.offset = side * 0.5;
    ride({ ...NO_INPUT, brake: true }, 60);
    r.remount();
    const marks = r.handling.ruts.snapshot();
    const retry = new Ruts();
    retry.restore(JSON.parse(JSON.stringify(marks)));
    retry.sample(9, side * 0.6);
    const first = retry.depth;
    expect(first).toBeGreaterThan(0);
    expect(retry.pull * side).toBeLessThan(0);
    retry.sample(9, -side * 0.5);
    expect(retry.depth).toBe(0);
    retry.cut(9, side * 0.5, 1);
    retry.cut(9.1, side * 0.5, 1);
    retry.sample(9, side * 0.6);
    expect(retry.depth).toBeCloseTo(first * 2);
    expect(r.handling.ruts.snapshot()).toEqual(marks);
  }
});

it('rejects truncated, aliased or impossible terrain before seeding a replay', () => {
  for (const bad of [[1, 0], [1, 0, 1, 1, 0, 2], [2, 64, 2], [3, -65, 1], [4, 1, 0], [3, 1, Infinity], [3.2, 0, 1]]) {
    expect(validRuts(bad)).toBe(false);
  }
});

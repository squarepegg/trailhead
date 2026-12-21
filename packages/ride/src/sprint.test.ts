import { expect, it } from 'vitest';
import { assist } from './assist.ts';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { Ground } from './ground.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail, trailById } from './park.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, RUSH, Rush } from './rush.ts';
import { ROLLERS } from './tread.ts';

const pedal = { ...NO_INPUT, pedal: true };
const sprint = { ...pedal, sprint: true };
const flat = new Ground([0, 500], [0, 0]);
const straight = new Plan(flat.length, [], 1);

function rolling(speed: number) {
  const bike = new Bike(flat, undefined, 3, speed, RUSH);
  const rush = new Rush({ ...A_LINE_RUSH, track: { width: 2, shoulder: 1, swing: 0, rollers: [], blown: [] } });
  function ride(c: Controls, ticks: number) {
    for (let i = 0; i < ticks; i++) rush.step(bike, c, [], straight);
    expect(bike.crashed || rush.washedOut).toBe(false);
  }
  ride(pedal, 24);
  return { bike, rush, ride };
}

it('accelerates past auto-pedal pace, fades over six seconds and never taxes ordinary riding', () => {
  for (const speed of [8, 12, 15]) {
    const fast = rolling(speed), steady = rolling(speed);
    fast.ride(sprint, 240);
    steady.ride(pedal, 240);
    expect(fast.bike.speed).toBeGreaterThan(steady.bike.speed + 1.5);
    fast.ride(sprint, 420);
    expect(fast.rush.sprint).toBeGreaterThan(0);
    expect(fast.rush.sprint).toBeLessThan(.6);
    fast.ride(sprint, 80);
    expect(fast.rush.stamina).toBe(0);
    expect(fast.rush.sprint).toBe(0);
    const empty = rolling(speed), fresh = rolling(speed);
    empty.rush.stamina = 0;
    empty.ride(sprint, 120);
    fresh.ride(pedal, 120);
    expect(empty.bike.speed).toBe(fresh.bike.speed);
    empty.ride(pedal, 120);
    expect(empty.rush.stamina).toBeGreaterThan(0);
    empty.ride(sprint, 1);
    expect(empty.rush.sprint).toBeGreaterThan(0);
  }
});

it('gets lower drag and faster recovery tucked at downhill speeds', () => {
  const tuck = rolling(21), coast = rolling(21);
  tuck.rush.stamina = coast.rush.stamina = .3;
  tuck.ride({ ...sprint, pump: true }, 360);
  coast.ride(pedal, 360);
  expect(tuck.bike.speed).toBeGreaterThan(coast.bike.speed);
  expect(tuck.rush.stamina).toBeGreaterThan(coast.rush.stamina);
  expect(tuck.rush.sprint).toBe(0);
});

it('lets braking and flight interrupt a held sprint without spending legs', () => {
  for (const input of [{ brake: true }, { rear: .3 }, { front: true }, { pump: true }, {}]) {
    const { bike, rush, ride } = rolling(14);
    ride(sprint, 60);
    if (!Object.keys(input).length) {
      bike.y += 3;
      ride(sprint, 1);
      expect(bike.grounded).toBe(false);
    }
    const left = rush.stamina;
    ride({ ...sprint, ...input }, 12);
    expect(rush.sprint).toBe(0);
    expect(rush.stamina).toBeGreaterThan(left);
  }
});

it('keeps brake assist available on the tick after sprinting into a bend', () => {
  const course = buildTrail(A_LINE_RUSH);
  const run = Run.solo(course, course.plan.turns[0]!.x0 - 16, 16);
  for (let i = 0; i < 40; i++) run.step(sprint);
  expect(run.rush!.sprint).toBeGreaterThan(0);
  const input = assist(run, { ...sprint }, { ...DEFAULT_RIDE, brake: true });
  expect(input.brake).toBe(true);
  run.step(input);
  expect(run.rush!.sprint).toBe(0);
});

it('restores legs once per newly linked feature rather than once per tick of Flow', () => {
  const x = ROLLERS[1], run = Run.solo(buildTrail(A_LINE_RUSH), x - 5, 14);
  run.rush!.stamina = .2;
  let restores = 0;
  while (run.bike.x < x + 12 && run.bike.time < 3) {
    const before = run.rush!.stamina;
    run.step({ ...NO_INPUT, pump: run.bike.x < x + 4.2 });
    if (run.rush!.stamina - before > STEP) restores++;
  }
  expect(run.flow.links).toBe(1);
  expect(restores).toBe(1);
});

it('recovers faster on Casual than Sport without needing a second input', () => {
  const recovery = (mode: 'casual' | 'sport') => {
    const run = Run.solo(buildTrail(trailById('fern-gully')!, undefined, mode));
    run.rush!.stamina = .2;
    for (let i = 0; i < 120; i++) run.step(pedal);
    return run.rush!.stamina;
  };
  expect(recovery('casual')).toBeGreaterThan(recovery('sport'));
});

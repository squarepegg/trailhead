import { expect, it, vi } from 'vitest';
import { Bike, NO_INPUT, type Controls } from './bike.ts';
import { rideInput, vibrateRide } from './gamepad.ts';
import { Ground } from './ground.ts';
import { Keys } from './input.ts';
import { buildTrail } from './park.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, Rush, RUSH } from './rush.ts';

const dirt = new Ground([0, 40], [0, 0]);
const straight = new Plan(40, [], 1);
function roll(ground = dirt) {
  const b = new Bike(ground, undefined, 3, 14, RUSH), r = new Rush();
  const ride = (ticks: number, input: Controls = NO_INPUT) => {
    for (let t = 0; t < ticks; t++) r.step(b, input, [], straight);
  };
  ride(30);
  return { b, r, ride };
}

it('delivers a sub-tick lever tap once, on the correct wheel', () => {
  const keys = new Keys();
  keys.steering = true;
  for (const code of ['KeyE', 'KeyB']) {
    keys.down(code);
    keys.up(code);
    const tap = keys.take();
    expect([!!tap.front, !!tap.rear]).toEqual([code === 'KeyE', code === 'KeyB']);
    const released = keys.take();
    expect(!!released.front || !!released.rear).toBe(false);
  }
});

it('progresses from light to firm on either wheel, including two different pressures at once', () => {
  for (const lever of ['front', 'rear']) {
    const speeds = [0, 0.15, 0.35].map(pressure => {
      const { b, ride } = roll();
      ride(24, { ...NO_INPUT, [lever]: pressure });
      return b.speed;
    });
    expect(speeds[0]!).toBeGreaterThan(speeds[1]!);
    expect(speeds[1]!).toBeGreaterThan(speeds[2]!);
  }
  const { b, ride } = roll();
  ride(50, { ...NO_INPUT, front: 0.13, rear: 1 });
  expect(b.spinRear).toBeLessThan(0.5 * b.spinFront);
});

it('lets the rider shift laterally and load either axle without rotating the bars', () => {
  for (const side of [-1, 1]) {
    const { r, ride } = roll();
    const keys = new Keys();
    keys.steering = true;
    keys.down(side < 0 ? 'KeyH' : 'KeyJ');
    keys.down(side < 0 ? 'KeyU' : 'KeyN');
    ride(60, keys.take());
    expect(r.carve).toBe(0);
    expect(side * r.offset).toBeGreaterThan(0.025);
    expect(-side * r.weight).toBeGreaterThan(0.6);
  }
});

it('only catches the pedal when the deep portion of the stroke overlaps the rock', () => {
  const rock = new Ground([0, 40], [0, 0], [], [], [{ x0: 8, x1: 8.9 }]);
  const power = { ...NO_INPUT, power: true };
  const caught = roll(rock), late = roll(rock), clear = roll();
  caught.ride(25, power);
  clear.ride(25, power);
  late.ride(20);
  late.ride(5, power);
  expect(caught.r.handling.strikeSeq).toBe(1);
  expect(caught.b.vx).toBeLessThan(late.b.vx);
  expect(Math.abs(caught.r.offset)).toBeGreaterThan(0.02);
  expect(clear.b.vx).toBeGreaterThan(late.b.vx);
  expect(late.r.handling.strikeSeq + clear.r.handling.strikeSeq).toBe(0);
});

it('catches a slide with a fresh correction, never with pre-held bars or a late stab', () => {
  for (const side of [-1, 1]) {
    const input = { ...NO_INPUT, steer: 0.7 * side };
    const held = roll(), timely = roll(), late = roll();
    held.ride(1, input);
    for (const rider of [held, timely, late]) {
      rider.r.drift = 0.32 * side;
      rider.r.slip = 0.75;
      if (rider === late) rider.ride(35);
      rider.ride(1, input);
    }
    expect(timely.r.handling.saveSeq).toBe(1);
    expect(held.r.handling.saveSeq + late.r.handling.saveSeq).toBe(0);
    expect(Math.abs(timely.r.drift)).toBeLessThan(Math.abs(held.r.drift) / 2);
    expect(timely.r.slip).toBeLessThan(held.r.slip);
  }
});

it('ignores stick drift, combines independent pad axes and emits distinct, non-repeating contact impulses', () => {
  const playEffect = vi.fn(async () => 'complete');
  const pad = { connected: true, mapping: 'standard', axes: [0.565, -0.08, -1, -0.565],
    buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: false, value: i === 6 ? 0.3 : i === 7 ? 0.8 : 0 })),
    vibrationActuator: { playEffect } };
  vi.stubGlobal('navigator', { getGamepads: () => [null, pad] });
  try {
    const input = rideInput({ ...NO_INPUT });
    expect(input).toMatchObject({ steer: 0.5, lean: 0, bodyX: -1, bodyY: 0.5 });
    expect(Number(input.front)).toBeGreaterThan(0);
    expect(Number(input.front)).toBeLessThan(Number(input.rear));
    expect(Number(input.rear)).toBeLessThan(1);
    pad.buttons[11]!.pressed = true;
    expect(rideInput({ ...NO_INPUT })).toEqual({ ...input, sprint: true });
    pad.buttons[11]!.pressed = false;
    expect(rideInput({ ...NO_INPUT })).toEqual(input);
    expect(rideInput({ ...NO_INPUT, sprint: true }).sprint).toBe(true);
    const run = Run.solo(buildTrail(A_LINE_RUSH));
    run.rush!.handling.rootSeq++;
    vibrateRide(run);
    vibrateRide(run);
    run.bike.impact = 8;
    run.bike.impactSeq++;
    vibrateRide(run);
    run.bike.time += 0.3;
    run.bike.rearOn = true;
    run.rush!.slip = 0.7;
    vibrateRide(run);
    vibrateRide(run);
    expect(playEffect).toHaveBeenCalledTimes(3);
    expect(playEffect).toHaveBeenNthCalledWith(2, 'dual-rumble', expect.objectContaining({ strongMagnitude: 0.8 }));
    pad.connected = false;
    expect(rideInput({ ...NO_INPUT })).toEqual(NO_INPUT);
  } finally {
    vi.unstubAllGlobals();
  }
});

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BaseSessions, pumpRun, street } from './base-sessions.ts';
import { baseTerrain, dirt, lips, practice, practiceLip, rails, railStart } from './base-terrain.ts';
import { Hillside, RangeRide } from './range-world.ts';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => { vi.unstubAllGlobals(); });

const hill = new Hillside();

/** Real range contacts at 90 Hz, with the HUD sampling every other step. */
function runIn(x: number, end: number, popAt: number[]) {
  const sessions = new BaseSessions();
  const ride = new RangeRide(hill, {
    ...baseTerrain, actions: [],
    tick: (t, x, z, grounded, _, grinding) => sessions.tick(t, x, z, grounded, grinding),
  }, 'base');
  ride.restore({ x, y: 0, z: 44, yaw: 0, speed: 0 });
  const landings: number[] = [];
  let i = 0;
  for (let frame = 0; frame < 1800 && ride.z < end; frame++) {
    const jump = i < popAt.length && ride.z >= popAt[i]!;
    if (jump) i++;
    const wasGrounded = ride.ground;
    ride.step(1 / 90, { turn: 0, pedal: 1, brake: 0, push: false, jump, trick: false });
    if (!wasGrounded && ride.ground) landings.push(ride.z);
    if (frame % 2 === 0) ride.park.tick(frame / 90, x, ride.z, ride.ground, ride.speed, ride.grinding);
  }
  return { sessions, landings };
}

it.each(dirt)('a full run-in can clear all three $name jumps and save the pennant', line => {
  const { sessions, landings } = runIn(line.x, 126, lips.map(z => z - .7));
  for (const [i, lip] of lips.entries()) expect(landings[i]).toBeGreaterThanOrEqual(lip + line.gap);
  expect(sessions.earned(line)).toBe(true);
  expect(new BaseSessions().earned(line)).toBe(true);
});

it.each(practice)('keeps a popped $name landing safe, but not off the edge', lane => {
  const { landings, sessions } = runIn(lane.x, 94, [practiceLip - .5]);
  expect(sessions.earned(lane)).toBe(true);
  const z = landings[0]!;
  for (const side of [-1, 1]) {
    expect(baseTerrain.safe(lane.x + side * 5.99, z)).toBe(true);
    expect(baseTerrain.safe(lane.x + side * 6.01, z)).toBe(false);
  }
});

it.each(rails)('requires a hop to lock onto the $top m skate rail', rail => {
  expect(runIn(rail.x, 79, []).sessions.earned(street)).toBe(false);
  expect(runIn(rail.x, 79, [railStart - 2]).sessions.earned(street)).toBe(true);
});

it('rejects infield shortcuts but clocks a continuous banked pump lap', () => {
  const sessions = new BaseSessions();
  let time = 0;
  function at(x: number, z: number) { sessions.tick(time += .05, x, z, true, false); }
  for (const cut of [true, false]) {
    for (let z = 65; z < 106; z += .5) at(0, z);
    for (let j = 0; j < 70; j++) at(-11 + 11 * Math.cos(j * Math.PI / 70), 106 + 11 * Math.sin(j * Math.PI / 70));
    for (let z = 106; z > 66; z -= .5) {
      at(cut ? -22 + 11 * Math.sin((z - 66) * Math.PI / 40) : -22, z);
    }
    for (let j = 0; j < 70; j++) at(-11 - 11 * Math.cos(j * Math.PI / 70), 66 - 11 * Math.sin(j * Math.PI / 70));
    at(0, 66);
    expect(sessions.earned(pumpRun)).toBe(!cut);
  }
});

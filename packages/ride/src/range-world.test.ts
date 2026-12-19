import { expect, it } from 'vitest';
import { baseTerrain } from './base-terrain.ts';
import { FieldNotes } from './range-map.ts';
import { bridges, cable, grade, Hillside, lines, marked, RangeRide, SUMMIT, type Drive } from './range-world.ts';

const hill = new Hillside();
const rideAt = (start: 'base' | 'summit') => new RangeRide(hill, { ...baseTerrain, actions: [], tick: () => '' }, start);
const dt = 1 / 90;
const pedal: Drive = { turn: 0, pedal: 1, brake: 0, push: false, jump: false, trick: false };

it('carries the same rider over the trestles, airborne off lips and into Main Street without resetting', () => {
  const ride = rideAt('summit');
  let jumps = 0, crossed = 0, biggestStep = 0;
  for (let i = 0; i < 4500 && ride.z < 20; i++) {
    const before = ride.z, wasGrounded = ride.ground;
    ride.step(dt, pedal);
    biggestStep = Math.max(biggestStep, Math.abs(ride.z - before));
    if (wasGrounded && !ride.ground) jumps++;
    for (const b of bridges) if (before <= b.z && ride.z > b.z) {
      expect(ride.y).toBeCloseTo(grade(ride.z), 2);
      crossed++;
    }
  }
  expect(crossed).toBe(bridges.length);
  expect(jumps).toBeGreaterThanOrEqual(3);
  expect(ride.z).toBeGreaterThanOrEqual(20);
  expect(ride.speed).toBeGreaterThan(8);
  expect(biggestStep).toBeLessThan(.25);
});

it.each(bridges)('can cross below the deck in both directions at z=$z, including with a hop', b => {
  for (const side of [-1, 1]) {
    const ride = rideAt('summit');
    ride.restore({ x: side * 9, z: b.z, y: hill.ground(side * 9, b.z), yaw: -side * Math.PI / 2, speed: 8 });
    let high = ride.y;
    for (let i = 0; i < 180; i++) {
      ride.step(dt, { ...pedal, jump: i === 50 });
      high = Math.max(high, ride.y);
    }
    expect(high).toBeLessThan(grade(b.z) - 5);
    expect(high).toBeGreaterThan(grade(b.z) - 6.5);
    expect(ride.x * side).toBeLessThan(-5);
  }
});

it('takes the chair uphill above the jump line, and can push uphill instead', () => {
  const ride = rideAt('base');
  ride.board();
  let clearance = Infinity;
  for (let i = 0; ride.lift && i < 1200; i++) {
    ride.step(dt, pedal);
    if (!ride.lift) break;
    clearance = Math.min(clearance, ride.y - ride.floor(ride.x, ride.z, ride.y));
    expect(ride.y).toBeCloseTo(cable(ride.z) - 2.9);
  }
  expect(clearance).toBeGreaterThan(1);
  expect(ride.lift).toBe(false);
  expect(ride.z).toBeLessThan(SUMMIT + 10);
  ride.restore({ x: 0, z: -47, y: grade(-47), yaw: Math.PI, speed: 0 });
  const push = { ...pedal, push: true, pedal: 0 };
  for (let i = 0; i < 400; i++) ride.step(dt, push);
  expect(ride.z).toBeLessThan(-60);
  expect(ride.y).toBeGreaterThan(grade(-60));
  expect(ride.ground).toBe(true);
});

it.each(['QuotaExceededError', 'SecurityError'])('keeps pins and discoveries through a failed save (%s)', name => {
  const notes = new FieldNotes(null);
  const hidden = lines[marked]!;
  notes.visit(hidden.x(-300), -300);
  notes.pin(rideAt('summit'));
  notes.save({ setItem() { throw new DOMException('Storage unavailable', name); } });
  expect(notes.pins[0]!.z).toBeLessThan(0);
  expect(notes.secrets.has(marked)).toBe(true);
  let raw = '';
  notes.save({ setItem: (_, data) => { raw = data; } });
  const restored = new FieldNotes(raw);
  expect(restored.pins).toEqual(notes.pins);
  expect(restored.secrets.has(marked)).toBe(true);
});

it('retains explored ground, hidden routes, and pin position, layer, heading and speed across sessions', () => {
  const notes = new FieldNotes(null);
  for (let i = marked; i < lines.length; i++) {
    const line = lines[i]!;
    expect(notes.visit(line.x(-300), -300)).toBe(line.name);
    expect(notes.visit(line.x(-300), -300)).toBeUndefined();
  }
  const b = bridges[0]!;
  const rider = rideAt('summit');
  rider.restore({ x: 0, z: b.z, y: hill.ground(0, b.z), yaw: .5 * Math.PI, speed: 6 });
  notes.pin(rider);
  rider.step(dt, pedal);
  let raw = '';
  notes.save({ setItem: (_, data) => { raw = data; } });
  const next = new FieldNotes(raw);
  expect(next.cells).toEqual(notes.cells);
  expect(next.secrets).toEqual(notes.secrets);
  const second = rideAt('base');
  second.restore(next.pins[0]!);
  second.step(dt, pedal);
  expect(second.x).toBeCloseTo(rider.x);
  expect(second.z).toBeCloseTo(rider.z);
  expect(second.y).toBeCloseTo(rider.y);
  expect(second.speed).toBeCloseTo(rider.speed);
});

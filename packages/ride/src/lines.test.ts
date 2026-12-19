import { expect, it } from 'vitest';
import { Bike, NO_INPUT, TUNING, type Controls } from './bike.ts';
import { B_LINE, CRANK_IT_UP, DEADFALL, MEADOW_RUN } from './downhill.ts';
import { GATE_COUNT, gatesFor, linesFor, onLine, rhythmLanding, transferSlot } from './lines.ts';
import type { CrewEvent } from './mountain.ts';
import { buildTrail, DOWNHILL, type Trail } from './park.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, RUSH, Rush, rushBot, TROUGH } from './rush.ts';

function rider(trail: Trail, start: number, speed: number, d: number, event?: CrewEvent) {
  const course = buildTrail(trail);
  const b = new Bike(course.ground, TUNING, start, speed, RUSH);
  const r = new Rush(trail, 'bluebird', event);
  r.offset = d;
  b.cleanAt = r.cleanAt;
  let air = 0;
  const ride = (to: number, control: (x: number) => Controls = () => NO_INPUT) => {
    const until = b.time + 7;
    while (b.x < to && !b.crashed && !r.washedOut && b.time < until) {
      r.step(b, control(b.x), course.features, course.plan);
      air = Math.max(air, b.airTime);
    }
    expect(b.x, `${trail.name}: ${b.crashCause ?? (r.washedOut ? 'washed out' : 'stalled')} at d=${r.offset}`).toBeGreaterThanOrEqual(to);
    return air;
  };
  return { b, r, ride };
}

it('cuts only the steered half of each transfer, never the deck on the opposite side', () => {
  const c = buildTrail(A_LINE_RUSH);
  for (const line of linesFor(A_LINE_RUSH, c.plan).filter(l => l.kind === 'transfer')) {
    for (const x of [line.lip + 2, line.lip + 5, line.lip + 7.99]) {
      expect(transferSlot(line, x, line.d)).toBe(true);
      expect(transferSlot(line, x, 0)).toBe(false);
      expect(transferSlot(line, x, -line.d)).toBe(false);
    }
    expect(transferSlot(line, line.lip + 8, line.d)).toBe(false);
    const slow = rider(A_LINE_RUSH, line.lip + 1, 8, line.d);
    const safe = rider(A_LINE_RUSH, line.lip + 1, 8, 0);
    while (!slow.b.crashed && slow.b.x < line.lip + 3 && slow.b.time < 1) slow.r.step(slow.b, NO_INPUT, c.features, c.plan);
    safe.ride(line.lip + 3);
    expect(slow.b.crashed).toBe(true);
    expect(slow.b.x).toBeLessThan(line.lip + 2); // front contact precedes the midpoint
    expect(safe.b.crashed).toBe(false);
  }
});

it('banks a transfer only after landing the pop on the matching side', () => {
  const c = buildTrail(A_LINE_RUSH), bot = rushBot(15);
  for (const line of linesFor(A_LINE_RUSH, c.plan).filter(l => l.kind === 'transfer')) {
    const face = c.features.find(f => f.lip !== undefined && Math.abs(f.lip - line.lip) < .01)!;
    for (const side of [-1, 1]) {
      const run = Run.solo(c, line.x0 - 5, 18);
      const b = run.bike, r = run.rush!;
      r.offset = side * line.d;
      while (!b.landings && !run.crashes && b.time < 5) {
        run.step({ ...bot(run), steer: 0, pump: b.x < face.x0 + TROUGH + 1 });
        if (!b.landings) expect(r.completedLine).toBeNull();
      }
      expect(b.last?.clean).toBe(true);
      expect(r.completedLine).toBe(side > 0 ? line.name : null);
    }
  }
});

it('converts a loaded berm into chute speed and launches from the wall on its outside', () => {
  for (const trail of [A_LINE_RUSH, CRANK_IT_UP]) {
    const { plan } = buildTrail(trail);
    const line = linesFor(trail, plan)[0]!;
    const wall = trail === CRANK_IT_UP;
    const enter = wall ? 98 : plan.turns[0]!.x0;
    const run = (pump: boolean) => {
      const { r, ride, b } = rider(trail, enter, 15, wall ? line.d : 0);
      const air = ride(line.x1 + .5, x => {
        const steer = plan.turn(x + 2) * 18 + (line.d - r.offset) * 1.4 - r.heading * 5;
        return { ...NO_INPUT, pedal: true, steer: steer > .12 ? 1 : steer < -.12 ? -1 : 0, pump: pump && x > 75 && x < 96 };
      });
      return { r, air, b };
    };
    const fast = run(!wall);
    expect(fast.r.completedLine).toBe(line.name);
    if (wall) expect(fast.air).toBeGreaterThan(.35);
    else {
      const coast = run(false);
      expect(coast.r.completedLine).toBeNull();
      expect(fast.b.time).toBeLessThan(coast.b.time);
      expect(fast.b.speed).toBeGreaterThan(coast.b.speed);
    }
  }
});

it('requires a real hop over the cedar on the inside of the switchback', () => {
  const course = buildTrail(B_LINE), line = linesFor(B_LINE, course.plan)[0]!;
  const d = Math.sign(course.plan.turn(214)) * 1.07;
  const ground = rider(B_LINE, 188, 13, d);
  const hop = rider(B_LINE, 188, 13, d);
  const outside = rider(B_LINE, 188, 13, -d);
  ground.ride(199);
  outside.ride(199);
  hop.ride(199, x => ({ ...NO_INPUT, pump: x < 194.5 }));
  expect(ground.r.failedLine).toBe(line.name);
  expect(outside.r.failedLine).toBeNull();
  expect(hop.b.grounded).toBe(false);
  expect(hop.r.activeLine).toBe(line.name);
  expect(hop.b.vx).toBeGreaterThan(ground.b.vx * 1.5);
  hop.ride(212, () => ({ ...NO_INPUT, steer: d > 0 ? 1 : -1 }));
  expect(hop.r.completedLine).toBe(line.name);
});

it('breaks an earned streak when the cedar is clipped even above stall speed', () => {
  const hill = buildTrail(B_LINE);
  const line = linesFor(B_LINE, hill.plan)[0]!;
  const run = Run.solo(hill, 190, 16);
  run.rush!.offset = line.d;
  run.flow.links = 3;
  while (run.bike.x < line.lip && run.bike.time < 1) run.step(NO_INPUT);
  expect(run.rush!.failedLine).toBe(line.name);
  expect(run.bike.speed).toBeGreaterThan(6);
  expect(run.flow.links).toBe(0);
});

it('only launches off the narrow deck when both wheels ride onto it from the approach', () => {
  const wood = rider(MEADOW_RUN, 47, 13, 1.55);
  const dirt = rider(MEADOW_RUN, 47, 13, 0);
  const late = rider(MEADOW_RUN, 47, 13, 0);
  late.ride(58);
  late.r.offset = 1.55;
  const air = wood.ride(75);
  expect(air).toBeGreaterThan(.3);
  expect(dirt.ride(75)).toBeLessThan(.2);
  expect(late.ride(75)).toBeLessThan(.2);
  expect(wood.r.completedLine).toBe('Timber drop');
  expect(wood.b.last?.clean).toBe(true);
  expect(dirt.r.completedLine).toBeNull();
  expect(late.r.completedLine).toBeNull();
});

it('distinguishes the front, saddle and overrun from either roller backside', () => {
  for (const x of [0, 4.9999, 9, 10, 10.999, 16.001, 21]) expect(rhythmLanding(x)).toBeNull();
  for (const x of [5, 6, 8.999]) expect(rhythmLanding(x)).toBe('double');
  for (const x of [11, 12, 16]) expect(rhythmLanding(x)).toBe('triple');
});

it('reaches the third roller by carrying more speed on the same approach', () => {
  const double = rider(CRANK_IT_UP, 234, 11, -1.08);
  const triple = rider(CRANK_IT_UP, 234, 17, -1.08);
  double.ride(268);
  triple.ride(268);
  expect(double.r.completedLine).toBe('Clover double');
  expect(triple.r.completedLine, `landed at ${triple.b.last?.x}`).toBe('Clover triple');
});

it('uses the granite as a takeoff over the roots rather than changing the whole chute', () => {
  const rock = rider(DEADFALL, 143, 14, .61);
  const dirt = rider(DEADFALL, 143, 14, 0);
  expect(rock.ride(160)).toBeGreaterThan(dirt.ride(160) + .2);
  expect(rock.r.chatter).toBeLessThan(dirt.r.chatter);
});

it('keeps temporary props and their contact out of normal runs, and remembers the kicker on retry', () => {
  for (const trail of DOWNHILL) {
    const d = .55 * (trail.track?.width ?? 1.1);
    const jump = rider(trail, 12, 12, d, 'jump');
    const normal = rider(trail, 12, 12, d);
    const storm = rider(trail, 12, 12, 0, 'storm');
    const bypass = rider(trail, 12, 12, d, 'storm');
    expect(jump.ride(28)).toBeGreaterThan(normal.ride(28) + .14);
    jump.r.crash();
    jump.r.remount();
    expect(jump.r.kicker).toBe(true);
    expect(normal.r.kicker).toBe(false);
    storm.ride(30);
    bypass.ride(30);
    expect(storm.b.vx).toBeLessThan(.7 * bypass.b.vx);
    expect(storm.r.failedLine).toBe('Windthrow');
  }
});

it('counts each slalom once in the right direction, including after a checkpoint retry', () => {
  for (const trail of DOWNHILL) {
    const course = buildTrail(trail);
    const gates = gatesFor(trail);
    const { b, r, ride } = rider(trail, 2, 12, 0, 'race');
    for (const [i, gate] of gates.entries()) {
      for (const side of [-1, 1, 1]) {
        r.crash();
        r.remount();
        b.respawn(gate.x - .4, 12);
        r.offset = gate.d * side;
        ride(gate.x + .2);
        expect(r.gates).toBe(i + Number(side > 0));
      }
      expect(course.ground.pits.some(p => gate.x >= p.x0 && gate.x < p.x1)).toBe(false);
    }
    expect(r.gates).toBe(GATE_COUNT);
    for (const line of linesFor(trail, course.plan)) {
      expect(onLine(line, -line.d)).toBe(false);
      for (const sign of [-1, 1]) {
        expect(onLine(line, line.d + sign * line.half)).toBe(true);
        expect(onLine(line, line.d + sign * (line.half + .01))).toBe(false);
      }
    }
  }
});

import { expect, it } from 'vitest';
import { NO_INPUT, STEP, type Controls } from './bike.ts';
import { DEMO_NOW } from './course.ts';
import { Keys } from './input.ts';
import { buildTrail } from './park.ts';
import { differences, Recorder, replay } from './replay.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, RUSH, rushBot, TROUGH } from './rush.ts';
import { ROLLERS } from './tread.ts';

const course = buildTrail(A_LINE_RUSH);
const pedal = { ...NO_INPUT, pedal: true };
const load = { ...pedal, pump: true };
const turn = course.plan.turns[0]!;
const first = course.features.find(f => f.lip !== undefined)!;
const lip = first.lip!;
const rider = rushBot(15);

it('holds the chosen line rather than pulling the bike back to the middle', () => {
  for (const steer of [-1, 1] as const) {
    const run = Run.solo(course);
    while (run.bike.time < 0.36) run.step({ ...pedal, steer });
    const offset = run.rush!.offset;
    expect(steer * offset).toBeGreaterThan(0.1);
    while (run.bike.time < 2) run.step(pedal);
    expect(steer * run.rush!.offset).toBeGreaterThan(steer * offset);
    expect(Math.abs(run.rush!.heading)).toBeLessThan(0.01);
  }
});

it('can correct a loose shoulder but cannot ride through the trees on either side', () => {
  for (const steer of [-1, 1] as const) for (const save of [true, false]) {
    const run = Run.solo(course);
    let slid = false;
    while (run.bike.time < 2.5 && !run.crashes) {
      const r = run.rush!;
      if (r.slip > 0.04) slid = true;
      run.step({ ...pedal, steer: save && slid ? (r.offset * steer > 0.7 ? (steer === 1 ? -1 : 1) : 0) : steer });
    }
    expect(slid).toBe(true);
    if (save) {
      expect(run.crashes).toBe(0);
      expect(Math.abs(run.rush!.offset)).toBeLessThan(1.1);
    } else expect(run.lastCrash).toBe('washout');
  }
});

it('requires steering and rewards shedding speed before rather than in the turn', () => {
  const laps = ['brake', 'hot', 'straight', 'wrong'].map(line => {
    const run = Run.solo(course);
    let maxSlip = 0;
    while (run.bike.x < turn.x1 + 5 && !run.crashes && run.bike.time < 15) {
      const c = rider(run);
      if (line === 'hot') c.brake = false;
      if (line === 'straight') c.steer = 0;
      if (line === 'wrong') c.steer = turn.to > turn.from ? -1 : 1;
      run.step(c);
      maxSlip = Math.max(maxSlip, run.rush!.slip);
    }
    return { run, maxSlip };
  });
  expect(laps[0]!.run.bike.x).toBeGreaterThan(turn.x1);
  expect(laps[1]!.maxSlip).toBeGreaterThan(laps[0]!.maxSlip);
  for (const l of laps.slice(2)) expect(l.run.lastCrash).toBe('washout');
});

it('can save the outside line with a short countersteer before the berm turns into a ledge', () => {
  for (const save of [true, false]) {
    const run = Run.solo(course, turn.x0, 19);
    let tail = 0;
    while (run.bike.x < turn.x1 + 13 && run.bike.time < 5 && !run.crashes) {
      const apex = run.bike.x - (turn.x0 + turn.x1) / 2;
      tail = Math.max(tail, run.rush!.drift);
      run.step({ ...pedal, steer: save && apex >= -2.5 && apex < 0.5 ? 1 : -1 });
    }
    expect(tail).toBeGreaterThan(0.15);
    if (save) {
      expect(run.crashes).toBe(0);
      expect(run.bike.x).toBeGreaterThan(turn.x1 + 12);
      expect(Math.abs(run.rush!.drift)).toBeLessThan(0.05);
    } else expect(run.lastCrash).toBe('cliff');
  }
});

/** Compare lines over the same piece of trail, not at a fixed time (the
 * faster rider may already be on different terrain). No auto-pedalling. */
function section(start: number, end: number, speed: number, ride: (x: number) => Controls, offset = 0) {
  const run = Run.solo(course, start, speed);
  const b = run.bike, r = run.rush!;
  r.offset = offset;
  let slip = 0, air = 0, manual = 0, chatter = 0, bank = 0;
  while (b.x < end && b.time < 8 && !run.crashes) {
    run.step(ride(b.x));
    slip = Math.max(slip, r.slip);
    air = Math.max(air, b.airTime);
    chatter = Math.max(chatter, r.chatter);
    bank = Math.max(bank, r.bank);
    if (b.manualing) manual += STEP;
  }
  expect(b.x, `${start} to ${end}: ${run.lastCrash}`).toBeGreaterThanOrEqual(end);
  return { b, r, slip, air, manual, chatter, bank };
}

it('trades front-wheel steering for rear grip when the rider moves back', () => {
  const corner = (lean: Controls['lean']) => section(70, 82, 16, () => ({ ...NO_INPUT, steer: -1, lean }));
  const rear = corner(-1), balanced = corner(0), front = corner(1);
  expect(rear.manual).toBeGreaterThan(balanced.manual);
  expect(rear.r.offset).toBeGreaterThan(balanced.r.offset);
  expect(front.slip).toBeGreaterThan(balanced.slip);
});

it('drives off the loaded berm on exit, but bucks the rider on an early extension', () => {
  for (const speed of [14, 15, 16]) {
    const corner = (release: number) => section(turn.x0, 104, speed, x => ({
      ...NO_INPUT, steer: x > 72 ? -1 : 0, pump: x > 74 && x < release,
    }));
    const coast = corner(0), early = corner(81), exit = corner(93);
    expect(exit.b.speed).toBeGreaterThan(coast.b.speed);
    expect(exit.b.time).toBeLessThan(coast.b.time);
    expect(early.b.speed).toBeLessThan(coast.b.speed);
    expect(early.air).toBeGreaterThan(exit.air);
  }
});

it('carves tighter and slips less when pressing into the high bank before release', () => {
  for (const speed of [18, 19, 20]) {
    // Settle both tyres before pushing into the bank.
    const line = (pump: boolean) => section(198, 208, speed, x => ({ ...NO_INPUT, steer: 1, pump: pump && x >= 200 }), -0.7);
    const upright = line(false), loaded = line(true);
    expect(loaded.slip).toBeLessThan(upright.slip);
    expect(loaded.r.offset).toBeGreaterThan(upright.r.offset);
  }
});

it('allows a tight shortcut or a supported high line around the chewed-out middle', () => {
  const line = (d: number) => section(202, 207, 16, () => ({ ...NO_INPUT, steer: 1 }), d);
  const high = line(-1.1), blown = line(-0.54), inside = line(0.25);
  expect(high.bank).toBeGreaterThan(inside.bank);
  expect(inside.b.time).toBeLessThan(high.b.time);
  expect(blown.slip).toBeGreaterThan(Math.max(high.slip, inside.slip));
  expect(blown.b.speed).toBeLessThan(inside.b.speed);
});

it('can double, absorb, manual or drive off the same rolling terrain', () => {
  for (const start of [ROLLERS[1], ROLLERS[2]]) {
    const over = (release: number, back = false) => section(start - 5, start + 13, 14, x => ({
      ...NO_INPUT, pump: x < start + release, lean: back && x > start && x < start + 7 ? -1 : 0,
    }));
    const coast = over(-5), low = over(14), pump = over(4.2), manual = over(-5, true);
    const double = section(start - 5, start + 9, 14, x => ({ ...NO_INPUT, pump: x < start + 1.5 }));
    expect(double.b.airTime).toBeGreaterThan(low.air);
    expect(double.b.y - course.ground.height(double.b.x)).toBeGreaterThan(1);
    expect(pump.b.speed).toBeGreaterThan(coast.b.speed);
    expect(pump.b.time).toBeLessThan(coast.b.time);
    expect(manual.manual).toBeGreaterThan(coast.manual + 0.1);
  }
});

it('carries roller speed into the road gap, where pushing too hard costs the high line', () => {
  const gap = (pump: boolean) => {
    const run = Run.solo(course, 229, 16);
    while (run.bike.x < 302 && !run.crashes && run.bike.time < 10) {
      run.step(run.bike.x < 248 ? { ...pedal, pump: pump && run.bike.x < 238.2 } : rider(run));
    }
    expect(run.bike.landings).toBe(1);
    return run;
  };
  const coast = gap(false), driven = gap(true);
  expect(coast.rush!.skips).toBe(1);
  expect(driven.bike.last!.x).toBeGreaterThan(coast.bike.last!.x);
  expect(driven.rush!.skips).toBe(0);
  expect(driven.rush!.lastMiss).toBe('LANDED FLAT · SPEED LOST');
  expect(driven.bike.speed).toBeLessThan(coast.bike.speed);
});

it('loses brake bite on bumps and slab, and deflects less over roots with soft arms', () => {
  const stop = (x: number) => {
    const coast = section(x, x + 5, 16, () => NO_INPUT);
    const brake = section(x, x + 5, 16, () => ({ ...NO_INPUT, brake: true }));
    return { buzz: brake.chatter, bite: coast.b.speed - brake.b.speed };
  };
  const packed = stop(5);
  for (const rough of [stop(60), stop(168)]) {
    expect(rough.buzz).toBeGreaterThan(packed.buzz);
    expect(rough.bite).toBeGreaterThan(0);
    expect(rough.bite).toBeLessThan(packed.bite);
  }
  const stiff = section(397, 405, 12, () => NO_INPUT);
  const soft = section(397, 405, 12, () => ({ ...NO_INPUT, pump: true }));
  expect(Math.abs(soft.r.offset)).toBeLessThan(Math.abs(stiff.r.offset));
  expect(soft.chatter).toBeLessThan(stiff.chatter);
});

it('steers a captured wheel along the rut and pushes it wide on loose marbles', () => {
  const roll = (x: number, end: number, d: number) => section(x, end, 13, () => NO_INPUT, d).r.offset;
  expect(roll(109, 120, 0)).toBeLessThan(-0.2);
  expect(roll(109, 120, 0.5)).toBeCloseTo(0.5);
  expect(roll(45, 49, 0)).toBeLessThan(0);
  expect(roll(45, 49, 0.5)).toBeCloseTo(0.5);
});

function firstJump(controls: (run: Run) => Controls, speed = 14) {
  const run = Run.solo(course, turn.x1, speed);
  const b = run.bike;
  let peak = 0, lay = 0, lift = 0, forward = 0;
  let action: string | null = null;
  while (!b.landings && b.time < 10 && !run.crashes) {
    run.step(controls(run));
    if (b.x >= lip) {
      if (!action) {
        action = run.rush!.takeoff;
        lift = b.vy;
        forward = b.vx;
      }
      peak = Math.max(peak, b.y - course.ground.height(lip));
      lay = Math.max(lay, run.rush!.scrubPose(b, course.features));
    }
  }
  return { run, action, lift, peak, lay, forward };
}

it('pumps for forward speed, pops for height and scrubs by staying compressed', () => {
  const bottom = first.x0 + TROUGH;
  const line = (delay: number, speed = 14) => firstJump(r => r.bike.x < bottom + delay ? load : pedal, speed);
  const early = firstJump(r => r.bike.x < first.x0 ? load : pedal);
  const low = firstJump(() => load);
  const pump = line(0);
  expect(early.action).toBe('ROLL');
  expect(low.action).toBe('SCRUB');
  expect(low.lay).toBeGreaterThan(0.9);
  expect(pump.action).toBe('PUMP');
  expect(pump.forward).toBeGreaterThan(early.forward);
  expect(pump.peak).toBeGreaterThan(low.peak);
  for (const delay of [1, 2, 4]) {
    const pop = line(delay);
    expect(pop.action).toBe('POP');
    expect(pop.peak).toBeGreaterThan(pump.peak + 1);
    expect(pop.forward).toBeLessThan(pump.forward);
    expect(pop.lift).toBeGreaterThan(line(delay, 10).lift);
    expect(pop.lay).toBe(0);
  }
});

it('releases just off the lip for lift, but cannot jump again once in flight', () => {
  const low = firstJump(() => load);
  const late = firstJump(r => r.bike.x < lip + 0.7 ? load : pedal);
  expect(late.peak).toBeGreaterThan(low.peak + 0.8);
  const jump = (again: boolean) => firstJump(r => {
    const b = r.bike;
    return b.x < lip - 4 || (again && b.x > lip && b.airTime < 0.3) ? load : pedal;
  });
  expect(jump(true).peak).toBeCloseTo(jump(false).peak, 1);
});

it('can stand up after a slow scrub lands on the deck without bunny-hopping again', () => {
  const run = Run.solo(course, 128, 12);
  const b = run.bike;
  let scrubbed = false;
  while (b.x < lip + 4 && b.time < 6 && !run.crashes) {
    run.step(load);
    if (run.rush!.takeoff === 'SCRUB' && !b.grounded) scrubbed = true;
  }
  expect(scrubbed && b.grounded).toBe(true);
  for (let i = 0; i < 40; i++) {
    run.step(pedal);
    expect(b.grounded).toBe(true);
  }
  expect(b.ext).toBe(0);
});

it('keeps the crouch until the last key comes up, then hops once with the stored load', () => {
  function ride(key: string, hold: boolean) {
    const run = Run.solo(course, 5, 12), keys = new Keys();
    keys.steering = true;
    const b = run.bike;
    let air = 0, jumps = 0;
    for (let i = 0; i < 190; i++) {
      if (i === (hold ? 24 : 90)) keys.down(key);
      if (hold && i === 55) keys.down('Space');
      if (hold && i === 66 && key !== 'Space') keys.up(key);
      if (i === 90) {
        keys.up(key);
        keys.up('Space');
      }
      const grounded = b.grounded;
      run.step(keys.take());
      if (grounded && !b.grounded) jumps++;
      if (i < 90) {
        expect(jumps).toBe(0);
        if (hold && i >= 55) expect(b.ext).toBe(-b.tuning.pumpDepth);
      } else air = Math.max(air, b.airTime);
    }
    expect(jumps).toBe(1);
    expect(run.crashes).toBe(0);
    return air;
  }
  for (const key of ['Space', 'KeyW', 'ArrowUp']) {
    expect(ride(key, true)).toBeGreaterThan(ride(key, false));
  }
});

it('trades height for reach on the face and still crashes a pop that hits too hard past the landing', () => {
  const jump = (lean: Controls['lean']) => firstJump(r => {
    const x = r.bike.x;
    const c = rider(r);
    return { ...c, pump: x < first.x0 + TROUGH + 1,
      lean: x > lip - 2.5 && x < lip ? lean : c.lean };
  }, 16);
  const back = jump(-1), level = jump(0), forward = jump(1);
  expect(back.peak).toBeGreaterThan(level.peak);
  expect(back.run.bike.last!.clean).toBe(true);
  expect(back.run.bike.last!.x).toBeLessThan(level.run.bike.last!.x);
  expect(level.run.bike.last!.clean).toBe(false);
  expect(level.run.rush!.lastMiss).toBe('LANDED FLAT · SPEED LOST');
  expect(level.run.crashes).toBe(0);
  expect(forward.run.bike.impact).toBeGreaterThanOrEqual(forward.run.bike.tuning.bailImpact);
  expect(forward.run.lastCrash).toBe('overshot');
});

it('rewards matching the landing and pitches a front-wheel dive over the bars', () => {
  const neutral = firstJump(r => ({ ...rider(r), lean: 0 })).run;
  const matched = firstJump(rider).run;
  const dive = firstJump(r => r.bike.airTime > 0.2 ? { ...pedal, lean: 1 } : rider(r)).run;
  expect(matched.bike.last!.clean).toBe(true);
  expect(neutral.bike.last!.clean).toBe(false);
  expect(neutral.bike.speed).toBeLessThan(matched.bike.speed);
  expect(dive.lastCrash).toBe('bars');
});

it('uses more suspension travel on a big landing than a scrub and settles on runout', () => {
  function contact(pop: boolean) {
    const run = Run.solo(course, turn.x1, 14);
    const b = run.bike;
    let peak = 0;
    while (b.time < 8 && !run.crashes && !b.landings) {
      run.step({ ...rider(run), pump: pop ? b.x < first.x0 + TROUGH + 1 : b.x < lip + 1.5 });
      if (b.landingPending) peak = Math.max(peak, run.rush!.compression);
    }
    expect(b.last?.clean).toBe(true);
    expect(run.rush!.compression).toBeLessThan(peak);
    return peak;
  }
  expect(contact(true)).toBeGreaterThan(contact(false));
});

it('needs the rear wheel straightened before contact, in either direction', () => {
  for (const steer of [-1, 1] as const) for (const recover of [false, true]) {
    const { run } = firstJump(r => {
      const c = rider(r);
      if (r.bike.x > lip && !r.bike.grounded && (!recover || r.bike.airTime < 0.28)) return { ...c, steer };
      return c;
    });
    expect(run.bike.last?.clean === true && !run.crashes).toBe(recover);
    expect(run.rush!.chain).toBe(recover ? 1 : 0);
  }
});

it('pays a completed trick, scrubs speed on a late one and crashes on an unreleased hold', () => {
  const plain = firstJump(rider).run;
  const trick = (start: number, hold = false) => firstJump(r => {
    const c = rider(r);
    if (r.bike.airTime < start) return c;
    return { ...c, tricks: { ...c.tricks, whip: !hold, hands: hold } };
  }).run;
  const clean = trick(0.25);
  const late = trick(0.85);
  expect(clean.score).toBeGreaterThan(plain.score);
  expect(clean.bike.speed).toBeGreaterThan(plain.bike.speed);
  expect(late.bike.speed).toBeLessThan(plain.bike.speed);
  expect(late.rush!.chain).toBe(0);
  expect(trick(0.25, true).lastCrash).toBe('trick');
});

it('can rebuild speed after losing a life at any checkpoint', () => {
  for (const [i, x] of course.checkpoints.entries()) {
    const run = Run.solo(course, x, course.respawn![i]);
    const end = course.checkpoints[i + 1] ?? course.ground.length - 5;
    while (run.bike.x < end && run.bike.time < 25 && !run.crashes) run.step(rider(run));
    expect(run.bike.x, `restart at ${x}: ${run.lastCrash}`).toBeGreaterThanOrEqual(end);
  }
});

it('keeps the race moving during a wipeout, then resets handling once and ends on the last life', () => {
  const run = new Run(course);
  while (!run.crashes && run.bike.time < 10) run.step(pedal);
  expect(run.lastCrash).toBe('washout');
  const at = run.bike.x;
  const clock = run.bike.time;
  const rival = run.rivals[0]!.x;
  for (let i = 0; i < 60; i++) run.step({ ...pedal, steer: 1 });
  expect(run.bike.x).toBe(at);
  expect(run.rivals[0]!.x).toBeGreaterThan(rival);
  expect(run.lives).toBe(2);
  while (run.rush!.wipeout && run.bike.time < 15) run.step(pedal);
  expect(run.bike.time - clock).toBeCloseTo(RUSH.wipeout, 1);
  expect(run.bike.x).toBeLessThan(at);
  expect(run.rush!.offset).toBe(0);
  while (!run.over && run.bike.time < 30) run.step(pedal);
  expect(run.dead).toBe(true);
  expect(run.crashes).toBe(3);
});

it('lets a rider beat the field, clear all three transfers and replay the same race', () => {
  const run = new Run(course);
  const aggressive = rushBot(17);
  const rec = new Recorder({ build: 'test', rider: 'test', source: A_LINE_RUSH.name, course: { now: DEMO_NOW, views: [], tune: {}, trail: A_LINE_RUSH.id }, at: 2 });
  const actions = new Set<string>();
  for (let tick = 0; !run.over && tick * STEP < 100; tick++) {
    rec.step(run, aggressive(run));
    const action = run.rush!.takeoff;
    if (action) actions.add(action);
  }
  expect(run.over).toBe(true);
  expect(run.crashes, run.lastCrash ?? '').toBe(0);
  expect(run.rush!.skips).toBe(3);
  expect(actions).toEqual(new Set(['SCRUB', 'POP']));
  expect(run.rank).toBe(1);
  const recording = rec.recording(run);
  expect(differences(replay(recording).outcome, recording)).toEqual([]);
  for (const { run: r, bot } of run.rivals) {
    while (!r.over && r.bike.time < 100) r.step(bot(r));
    expect(r.over && !r.dead).toBe(true);
  }
});

import { expect, it } from 'vitest';
import { FOCUS_SECONDS, PUMP, SLOW, TAP_COST, Sim, type Mode, type PathPoint, type Trick } from './sim.ts';
import { BERM, CHECKPOINTS, GAP, JUMP, LAST_BANK, LENGTH, LINES, STEP_UP } from './world.ts';

const DT = 1 / 120;

/** A thumb, not a bot: at each distance it makes one move and then leaves the bike alone. */
function ride(sim: Sim, moves: readonly (readonly [at: number, d: number])[], until = LENGTH, popAt?: number) {
  let next = 0;
  while (sim.s < until && !sim.finished && !sim.crashes && sim.time < 90) {
    if (next < moves.length && sim.s >= moves[next]![0]) sim.drag(moves[next++]![1] - sim.target);
    sim.step(DT, { brake: false, load: popAt !== undefined && sim.s > popAt - 6 && sim.s < popAt });
  }
  return sim;
}

it('crashes a rider who does nothing', () => {
  expect(ride(new Sim(), []).crashes).toBe(1);
});

// Each move may land 30 cm (about 12 px of thumb) either side of where it was meant to.
it.each([-.3, 0, .3])('gets down the safe line with four swipes, %f m out', error => {
  const sim = ride(new Sim(), [[100, -1.3 + error], [117, -.85 + error], [127, -1.6 + error], [147, 0]]);
  expect(sim.crashes).toBe(0);
  expect(sim.finished).toBe(true);
});

it.each([-.3, 0, .3])('gets down the bold line with two swipes and a pop, %f m out, for more points', error => {
  const bold = ride(new Sim(), [[100, 1.45 + error], [132, 1.1 + error]], LENGTH, STEP_UP.s - 1);
  expect(bold.crashes).toBe(0);
  const safe = ride(new Sim(), [[100, -1.3], [117, -.85], [127, -1.6], [147, 0]]);
  expect(bold.banked).toBeGreaterThan(safe.banked + 200);
});

it('crashes the bold line without the pop', () => {
  expect(ride(new Sim(), [[100, 1.45], [132, 1.1]]).message).toContain('CLIPPED THE STEP');
});

function railed(d: number) {
  const sim = new Sim();
  sim.drag(0);
  let best = 0, held = 0;
  while (sim.s < BERM.s1) {
    if (sim.s > BERM.s0 - 4) sim.drag(d - sim.target);
    sim.step(DT, { brake: false, load: false });
    if (sim.s > BERM.s0 + 8 && sim.s < BERM.s1 - 8) {
      best = Math.max(best, sim.rail);
      held += sim.d;
    }
  }
  return { speed: sim.v, points: sim.risk, best, crashes: sim.crashes };
}

it('rewards holding the middle of the berm over its foot or lip, without ejecting anyone', () => {
  const foot = railed(0), middle = railed(1.5), lip = railed(3.1);
  expect(middle.best).toBeGreaterThan(.8);
  expect(middle.speed).toBeGreaterThan(foot.speed + 1);
  expect(middle.speed).toBeGreaterThan(lip.speed);
  expect(middle.points).toBeGreaterThan(foot.points * 2);
  expect(lip.crashes).toBe(0);
});

/** Ride the berm at `d` in `draw`, tapping the given spots, and on to the rocks. */
function pumped(d: number, taps: readonly number[]) {
  const sim = new Sim('draw');
  sim.draw([{ s: 36, d }, { s: 82, d }, { s: 90, d: 0 }]);
  for (const s of taps) sim.tapPop({ s, d });
  let air = 0, exit = 0;
  while (sim.s < 106) {
    sim.step(DT, { brake: false, load: false });
    air = Math.max(air, sim.air);
    if (sim.s < 80) exit = sim.v;
  }
  return { air, exit, time: sim.time };
}

it.each([44, 55, 65, 72, 79])('pumps, not hops, on a tap at %f m in the berm, and is clearly faster', at => {
  const coast = pumped(1.5, []), pump = pumped(1.5, [at]);
  expect(pump.air).toBe(0);
  expect(pump.time).toBeLessThan(coast.time - .1);
  if (at >= 55) expect((pump.exit - coast.exit) * 3.6).toBeGreaterThan(4);
});

it('pays one pump a berm, and none from the foot of the wall', () => {
  const once = pumped(1.5, [65]), twice = pumped(1.5, [55, 65]);
  expect(twice.exit).toBeLessThan(once.exit + PUMP / 2);
  expect(pumped(0, [65]).exit).toBeCloseTo(pumped(0, []).exit);
});

it.each(LINES)('still gets down the $name line after a pump, at the higher speed', line => {
  const sim = new Sim('draw');
  sim.draw([{ s: 36, d: 1.5 }, { s: 82, d: 1.5 }, ...line.points.map(([s, d]) => ({ s, d }))]);
  sim.tapPop({ s: 65, d: 1.5 });
  if (line.name === 'bold') sim.tapPop({ s: STEP_UP.s - 2.5, d: 1.5 });
  while (!sim.finished && !sim.crashes && sim.time < 90) sim.step(DT, { brake: false, load: false });
  expect(sim.finished, sim.message).toBe(true);
});

it('pumps when the Pop button is let go in the berm', () => {
  const sim = new Sim();
  let air = 0;
  while (sim.s < 75) {
    if (sim.s > 36) sim.drag(1.5 - sim.target);
    sim.step(DT, { brake: false, load: sim.s > 58 && sim.s < 64 });
    air = Math.max(air, sim.air);
  }
  expect(air).toBe(0);
  expect(sim.message).toContain('PUMP +');
});

function atJump(mode: Mode = 'draw') {
  const sim = new Sim(mode);
  sim.s = JUMP.approach;
  sim.focus = 0;
  return sim;
}

it.each<Trick>(['whip-left', 'whip-right', 'tabletop'])('lands one %s for points without spending focus', kind => {
  const sim = atJump();
  sim.flick(kind);
  expect(sim.trick).toBeNull();
  ride(sim, [], JUMP.lip);
  for (let i = 0; i < 156; i++) sim.step(DT, { brake: false, load: false });
  sim.flick(kind);
  sim.flick(kind === 'tabletop' ? 'whip-left' : 'tabletop');
  expect(sim.trick).toBe(kind);
  expect(sim.risk).toBe(0);
  expect(sim.focus).toBe(0);
  for (let i = 0; i < 36; i++) sim.step(DT, { brake: false, load: false });
  expect(sim.trickPose).toBeGreaterThan(.5);
  ride(sim, []);
  expect(sim.finished).toBe(true);
  expect(sim.trick).toBeNull();
  expect(sim.banked).toBe(150);
});

it('does not trick on an ordinary hop, a late flick or in Place', () => {
  const late = atJump();
  ride(late, [], JUMP.lip);
  for (let i = 0; i < 216; i++) late.step(DT, { brake: false, load: false });
  expect(late.air).toBeGreaterThan(0);
  late.flick('tabletop');
  expect(ride(late, []).banked).toBe(0);

  const hop = new Sim('draw');
  hop.tapPop({ s: 15, d: 0 });
  ride(hop, [], 16);
  expect(hop.air).toBeGreaterThan(0);
  hop.flick('tabletop');
  expect(hop.trick).toBeNull();

  const place = atJump('place');
  ride(place, [], JUMP.lip + 2);
  expect(place.air).toBeGreaterThan(0);
  place.flick('tabletop');
  expect(ride(place, []).banked).toBe(0);
});

function stakesRide(roll: boolean) {
  const sim = new Sim('draw', true);
  sim.draw([{ s: 36, d: 1.5 }, { s: 82, d: 1.5 }, { s: 100, d: 1.4 }]);
  sim.tapPop({ s: 65, d: 1.5 });
  ride(sim, [], CHECKPOINTS[0]);
  const archFocus = sim.focus;
  sim.draw([{ s: 106, d: 1.5 }, { s: 127, d: 1.5 }, { s: 138, d: 1.1 },
    { s: 143, d: roll ? -1.1 : 1.5 }, { s: LENGTH, d: roll ? -1.1 : 1.5 }]);
  sim.tapPop({ s: STEP_UP.s - 2.5, d: 1.5 });
  return { sim, archFocus };
}

it('banks the berm, then banks the rock step on a clean left rollout with no jump', () => {
  const { sim } = stakesRide(true), berm = sim.banked;
  expect(berm).toBeGreaterThan(100);
  ride(sim, [], LAST_BANK);
  expect(sim.banked).toBe(berm + 250);
  expect(sim.risk).toBe(0);
  ride(sim, [], JUMP.lip + 5);
  expect(sim.air).toBe(0);
  expect(ride(sim, []).finished).toBe(true);
  expect(sim.banked).toBe(berm + 250);
});

it('can carry the step points over the gap, land a trick and bank the full payout once', () => {
  const { sim } = stakesRide(false), berm = sim.banked;
  ride(sim, [], JUMP.lip);
  expect(sim.banked).toBe(berm);
  expect(sim.risk).toBe(250);
  expect(sim.trickWindow).toBe(true);
  sim.flick('tabletop');
  ride(sim, [], LENGTH - 1);
  expect(sim.risk).toBe(250 + GAP.bonus + 150);
  expect(sim.banked).toBe(berm);
  expect(ride(sim, []).finished).toBe(true);
  expect(sim.banked).toBe(berm + 250 + GAP.bonus + 150);
  const banked = sim.banked;
  sim.step(DT, { brake: false, load: false });
  expect(sim.banked).toBe(banked);
});

it.each([false, true])('a short gap loses only unbanked score and restores the last earned arch (banked left: %s)', roll => {
  const { sim, archFocus } = stakesRide(roll), berm = sim.banked;
  ride(sim, [], LAST_BANK - 6);
  while (sim.s < LAST_BANK) sim.step(DT, { brake: true, load: false });
  const banked = roll ? berm + 250 : berm;
  const checkpointFocus = roll ? sim.focus : archFocus;
  if (roll) sim.draw([{ s: LAST_BANK + 3, d: 1.5 }, { s: LENGTH, d: 1.5 }]);
  sim.slow(3);
  // Scrub speed on the approach, then let the ramp launch as usual.
  while (sim.s < JUMP.lip) sim.step(DT, { brake: true, load: false });
  expect(sim.trickWindow).toBe(true);
  sim.flick('whip-left');
  sim.tapPop({ s: LENGTH - 2, d: 1.5 });
  ride(sim, []);
  expect(sim.message).toMatch(roll ? /^SHORT ON THE GAP$/ : /^SHORT ON THE GAP · lost 250$/);
  expect(sim.risk).toBe(0);
  expect(sim.banked).toBe(banked);
  while (sim.down > 0) sim.step(DT, { brake: false, load: false });
  expect(sim.s).toBe(roll ? LAST_BANK : CHECKPOINTS[0]);
  expect(sim.focus).toBe(checkpointFocus);
  expect(sim.path).toEqual([]);
  expect(sim.pops).toEqual([]);
  expect(sim.trick).toBeNull();
});

it('slows time only while focus lasts, however long the finger stays down', () => {
  const sim = new Sim('draw');
  let game = 0;
  // Ten real seconds of holding, in frames.
  for (let i = 0; i < 600; i++) game += sim.slow(1 / 60);
  expect(game).toBeCloseTo(FOCUS_SECONDS * SLOW + 10 - FOCUS_SECONDS);
  expect(sim.focus).toBeCloseTo(0);
  expect(sim.slow(1 / 60)).toBeCloseTo(1 / 60);
});

it('refills focus from the bold line, and a retry gets what the checkpoint had', () => {
  const sim = new Sim();
  sim.slow(FOCUS_SECONDS);
  ride(sim, [[100, 1.45], [132, 1.1]], 92.5);
  const atCheckpoint = sim.focus;
  expect(atCheckpoint).toBeGreaterThan(0);
  ride(sim, [[100, 1.45], [132, 1.1]], STEP_UP.s + 1, STEP_UP.s - 1);
  expect(sim.focus).toBeGreaterThan(atCheckpoint + .4);

  sim.slow(FOCUS_SECONDS);
  sim.drag(-sim.target);
  while (!sim.crashes && !sim.finished) sim.step(DT, { brake: false, load: false });
  expect(sim.crashes).toBe(1);
  while (sim.down > 0) sim.step(DT, { brake: false, load: false });
  expect(sim.focus).toBe(atCheckpoint);
});

/** Ride the bold line in `draw`, having tapped a pop `before` metres short of the step. */
function tapped(before: number) {
  const sim = new Sim('draw');
  sim.draw(LINES.find(l => l.name === 'bold')!.points.map(([s, d]) => ({ s, d })));
  sim.tapPop({ s: STEP_UP.s - before, d: 1.5 });
  while (!sim.finished && !sim.crashes && sim.time < 90) sim.step(DT, { brake: false, load: false });
  return sim;
}

it.each([1.8, 2.5, 3.5])('clears the step with a tap %f m before it', before => {
  expect(tapped(before).finished).toBe(true);
});

it.each([.3, 7])('clips the step with a tap %f m before it', before => {
  expect(tapped(before).message).toContain('CLIPPED THE STEP');
});

it('loads up before a tapped spot, pops there once, and charges focus', () => {
  const sim = new Sim('draw');
  sim.tapPop({ s: 20, d: 0 });
  expect(sim.focus).toBeCloseTo(1 - TAP_COST);
  let loadedAt = 0, airAt = 0;
  while (sim.s < 40) {
    sim.step(DT, { brake: false, load: false });
    if (sim.loading) loadedAt ||= sim.s;
    if (sim.air > 0) airAt ||= sim.s;
  }
  expect(loadedAt).toBeGreaterThan(12);
  expect(loadedAt).toBeLessThan(15);
  expect(airAt).toBeGreaterThanOrEqual(20);
  expect(airAt).toBeLessThan(20.5);
  expect(sim.pops).toEqual([]);
});

it.each<Mode>(['draw'])('follows a drawn line down both routes (%s)', mode => {
  for (const line of LINES) {
    const sim = new Sim(mode);
    const points: PathPoint[] = line.points.map(([s, d]) => ({ s, d }));
    while (!sim.finished && !sim.crashes && sim.time < 90) {
      // Drawn a stretch at a time, as far as a phone screen shows.
      if (sim.s > 80 && !sim.path.length) sim.draw(points);
      sim.step(DT, { brake: false, load: line.name === 'bold' && sim.s > STEP_UP.s - 7 && sim.s < STEP_UP.s - 1 });
    }
    expect(sim.message, line.name).not.toMatch(/HIT|CLIPPED/);
    expect(sim.finished).toBe(true);
  }
});

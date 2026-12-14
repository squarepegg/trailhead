import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { Ground } from './ground.ts';
import { NO_TRICKS, TRICK, TrickTracker, tricksFromKeys, type TrickId, type Tricks } from './tricks.ts';

const only = (...ids: TrickId[]): Tricks => ({ ...NO_TRICKS, ...Object.fromEntries(ids.map((i) => [i, true])) });

/** Feed the tracker `seconds` of input in the air (airTime counts from `from`). */
function feed(t: TrickTracker, input: Tricks, seconds: number, from = 1): number {
  let air = from;
  for (let i = 0; i < seconds / STEP; i++) {
    t.update(STEP, input, air);
    air += STEP;
  }
  return air;
}

describe('trick tracker', () => {
  it('a tap trick completes after its duration, pays once, and ignores a second tap while running', () => {
    const t = new TrickTracker();
    t.update(STEP, only('whip'), 1);
    t.update(STEP, only('barspin'), 1);
    expect(t.pose?.id).toBe('whip');
    feed(t, NO_TRICKS, TRICK.whipTime + 0.05);
    expect(t.pose).toBeNull();
    const r = t.finish();
    expect(r.names).toEqual(['whip']);
    expect(r.points).toBe(TRICK.whipPoints);
    expect(r.botched).toBeNull();
  });

  it('a tap trick unfinished at touchdown botches the landing and pays nothing for it', () => {
    const t = new TrickTracker();
    t.update(STEP, only('whip'), 1);
    feed(t, NO_TRICKS, TRICK.whipTime / 2);
    const r = t.finish();
    expect(r.botched).toBe('tap');
    expect(r.points).toBe(0);
  });

  it('a hold pays per second held, only past minHold, and must be released recover seconds before touchdown', () => {
    const short = new TrickTracker();
    feed(short, only('superman'), TRICK.minHold - 0.05);
    feed(short, NO_TRICKS, TRICK.recover + 0.05);
    expect(short.finish().points).toBe(0);

    const t = new TrickTracker();
    feed(t, only('superman'), 1);
    feed(t, NO_TRICKS, TRICK.recover + 0.05);
    const r = t.finish();
    expect(r.botched).toBeNull();
    expect(r.points).toBeGreaterThan(0.9 * TRICK.supermanRate);
    expect(r.points).toBeLessThan(1.1 * TRICK.supermanRate);
  });

  it('touching down while holding, or just after letting go, is a botch', () => {
    const holding = new TrickTracker();
    feed(holding, only('table'), 0.6);
    expect(holding.risky).toBe(true);
    expect(holding.finish().botched).toBe('hold');
    const justReleased = new TrickTracker();
    feed(justReleased, only('table'), 0.6);
    feed(justReleased, NO_TRICKS, TRICK.recover / 2);
    expect(justReleased.finish().botched).toBe('hold');
  });

  it('different tricks in one jump multiply the points; repeating one does not', () => {
    const mix = new TrickTracker();
    mix.update(STEP, only('whip'), 1);
    feed(mix, NO_TRICKS, TRICK.whipTime + 0.02);
    mix.update(STEP, only('barspin'), 1);
    feed(mix, NO_TRICKS, TRICK.barspinTime + 0.02);
    const a = mix.finish();
    expect(a.names).toEqual(['whip', 'barspin']);
    expect(a.points).toBe(Math.round((TRICK.whipPoints + TRICK.barspinPoints) * (1 + TRICK.variety)));

    const twice = new TrickTracker();
    for (let i = 0; i < 2; i++) {
      twice.update(STEP, only('whip'), 1);
      feed(twice, NO_TRICKS, TRICK.whipTime + 0.02);
    }
    const b = twice.finish();
    expect(b.names).toEqual(['whip']);
    expect(b.points).toBe(2 * TRICK.whipPoints);
  });

  it('nothing starts in the first moments of a jump', () => {
    const t = new TrickTracker();
    t.update(STEP, only('whip', 'superman'), TRICK.minAir / 2);
    expect(t.pose).toBeNull();
    expect(t.risky).toBe(false);
  });

  it('a hold key already down at takeoff starts nothing until it is let go and pressed again', () => {
    // Pump (Space) is also superman and brake (Down) also tabletop: holding one off the lip is riding, not a trick.
    const t = new TrickTracker();
    t.update(STEP, only('superman'), STEP);
    feed(t, only('superman'), 0.6, STEP * 2);
    expect(t.pose).toBeNull();
    expect(t.finish().botched).toBeNull();
    const u = new TrickTracker();
    u.update(STEP, only('superman'), STEP);
    const air = feed(u, NO_TRICKS, 0.1, STEP * 2);
    feed(u, only('superman'), TRICK.commit + 0.1, air);
    expect(u.pose?.id).toBe('superman');
  });

  it('a hold dabbed for less than commit is not a pose, so touching down just after costs nothing', () => {
    const t = new TrickTracker();
    const air = feed(t, only('table'), TRICK.commit / 2);
    expect(t.risky, 'no LET GO warning for a dab').toBe(false);
    feed(t, NO_TRICKS, 0.05, air);
    expect(t.finish().botched).toBeNull();
  });

  it('one hold pose at a time, by priority', () => {
    const t = new TrickTracker();
    t.update(STEP, only('hands', 'superman'), 1);
    expect(t.pose?.id).toBe('superman');
  });
});

describe('tricks on the bike', () => {
  const slope = new Ground([0, 600], [0, -180]);
  /** A long jump: dropped 7 m above a downhill, flying forward. Returns the bike after 4 s. `script(t)` gives the tricks at air time t. */
  function jump(script: (t: number) => Tricks): Bike {
    const b = new Bike(slope, undefined, 2, 10);
    Object.assign(b, { y: slope.height(2) + 7, vx: 12, vy: 0, angle: Math.atan(-0.3) });
    let air = 0;
    for (let i = 0; i < 120 * 4; i++) {
      const c: Controls = { ...NO_INPUT, tricks: script(air) };
      b.step(c);
      air = b.airTime;
    }
    return b;
  }
  const base = jump(() => NO_TRICKS);
  const T = base.last?.airTime ?? 0;

  it('the plain jump is a clean landing with real air time', () => {
    expect(base.crashed).toBe(false);
    expect(base.last?.clean).toBe(true);
    expect(T).toBeGreaterThan(0.9);
  });

  it('a whip mid-air lands clean and scores more, by exactly its points at multiplier 1', () => {
    const whipped = jump((t) => (t > 0.3 && t < 0.35 ? only('whip') : NO_TRICKS));
    expect(whipped.last?.clean).toBe(true);
    expect(whipped.last?.tricks).toEqual(['whip']);
    expect(whipped.points - base.points).toBe(TRICK.whipPoints);
  });

  it('a superman held then released early enough pays; held into the landing is a crash', () => {
    const good = jump((t) => (t > 0.25 && t < T - 0.5 ? only('superman') : NO_TRICKS));
    expect(good.crashed).toBe(false);
    expect(good.points).toBeGreaterThan(base.points + 50);
    const bad = jump((t) => (t > 0.25 ? only('superman') : NO_TRICKS));
    expect(bad.crashed).toBe(true);
    expect(bad.crashCause).toBe('trick');
  });

  it('a whip started too late to finish makes the landing sketchy and scores nothing', () => {
    const late = jump((t) => (t > T - 0.15 && t < T - 0.1 ? only('whip') : NO_TRICKS));
    expect(late.last?.clean).toBe(false);
    expect(late.points).toBe(0);
    expect(late.sketchy).toBe(1);
  });

  it('tricks pressed on the ground do nothing', () => {
    const flat = new Ground([0, 400], [0, 0]);
    const b = new Bike(flat, undefined, 2, 8);
    for (let i = 0; i < 240; i++) b.step({ ...NO_INPUT, tricks: only('whip', 'superman') });
    expect(b.points).toBe(0);
    expect(b.crashed).toBe(false);
  });

  it('timeToLand matches a drop onto flat ground', () => {
    const flat = new Ground([0, 400], [0, 0]);
    const b = new Bike(flat, undefined, 20, 8);
    for (let i = 0; i < 120; i++) b.step(NO_INPUT);
    b.y += 4;
    b.step(NO_INPUT);
    const predicted = b.timeToLand!;
    let ticks = 1;
    while (!b.grounded && ticks < 600) {
      b.step(NO_INPUT);
      ticks++;
    }
    expect(Math.abs(predicted - ticks * STEP)).toBeLessThan(0.1);
  });
});

describe('trick keys', () => {
  it('map to tricks, and arrows double as pedal and brake keys that do nothing in the air', () => {
    expect(tricksFromKeys(new Set(['KeyZ', 'Space']))).toEqual(only('whip', 'superman'));
    expect(tricksFromKeys(new Set(['ArrowUp']))).toEqual(only('hands'));
    expect(tricksFromKeys(new Set(['KeyS']))).toEqual(only('table'));
    expect(tricksFromKeys(new Set())).toEqual(NO_TRICKS);
  });
});

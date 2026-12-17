import { describe, expect, it } from 'vitest';
import { Bike, NO_INPUT, STEP, TUNING, wrap, type Controls } from './bike.ts';
import { Ground } from './ground.ts';
import { NO_TRICKS } from './tricks.ts';

const flat = new Ground([0, 400], [0, 0]);
const slope = new Ground([0, 400], [0, -40]);
const hill = new Ground([0, 100, 400], [0, 0, -40]);

const run = (b: Bike, c: Controls, s: number) => {
  for (let i = 0; i < s / STEP; i++) b.step(c);
  return b;
};

describe('bike', () => {
  it('rolls downhill faster than on the flat', () => {
    const down = run(new Bike(slope, undefined, 2, 5), NO_INPUT, 3);
    const level = run(new Bike(flat, undefined, 2, 5), NO_INPUT, 3);
    expect(down.speed).toBeGreaterThan(level.speed + 2);
  });

  it('pedalling speeds it up on the flat and braking slows it', () => {
    const base = run(new Bike(flat, undefined, 2, 6), NO_INPUT, 3).speed;
    expect(run(new Bike(flat, undefined, 2, 6), { ...NO_INPUT, pedal: true }, 3).speed).toBeGreaterThan(base + 1);
    expect(run(new Bike(flat, undefined, 2, 10), { ...NO_INPUT, brake: true }, 2).speed).toBeLessThan(6);
  });

  it('wheels never end up below the surface, whatever the input', () => {
    for (const seed of [1, 2, 3]) {
      let n = seed;
      const rnd = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      const b = new Bike(hill, undefined, 2, 12);
      let c: Controls = NO_INPUT;
      for (let i = 0; i < 120 * 20 && !b.crashed; i++) {
        if (rnd() < 0.03) c = { pedal: rnd() < 0.5, brake: rnd() < 0.2, pump: rnd() < 0.2, stroke: rnd() < 0.1 ? 1 : 0, tricks: NO_TRICKS, lean: [-1, 0, 1][Math.floor(rnd() * 3)] as -1 | 0 | 1 };
        b.step(c);
        expect(b.y).toBeGreaterThan(hill.height(b.x));
      }
    }
  });

  it('leaning in the air rotates the bike, back and forward in opposite directions', () => {
    const air = (lean: -1 | 1) => {
      const b = new Bike(flat, undefined, 2, 8);
      Object.assign(b, { y: 50, vy: 0, vx: 8, angle: 0 });
      run(b, { ...NO_INPUT, lean }, 0.4);
      return b.angle;
    };
    expect(air(-1)).toBeGreaterThan(0.3);
    expect(air(1)).toBeLessThan(-0.3);
  });

  it('a held lean makes full flips that count, landed clean on a long slope', () => {
    const g = new Ground([0, 400], [0, -120]);
    const b = new Bike(g, undefined, 2, 10);
    Object.assign(b, { y: g.height(2) + 22, vx: 12, vy: 0, angle: Math.atan(-0.3) });
    let airTicks = 0;
    // Back flip held until a full turn is nearly done, then the landing assist takes over.
    while (!b.grounded && airTicks++ < 120 * 10) b.step({ ...NO_INPUT, lean: b.airRot < 5.5 ? -1 : 0 });
    run(b, NO_INPUT, 1.5);
    expect(b.last?.flips ?? 0).toBeGreaterThanOrEqual(1);
    expect(b.last?.clean).toBe(true);
    expect(b.points).toBeGreaterThan(150);
    expect(b.combo).toBe(1);
  });

  /** Hold pump for `hold` seconds on flat ground, let go, and report how far the chassis rises above where it rolled. */
  const hopRise = (hold: number) => {
    const b = new Bike(flat, undefined, 2, 8);
    run(b, NO_INPUT, 1);
    const rest = b.y;
    let top = 0;
    for (let i = 0; i < hold / STEP; i++) b.step({ ...NO_INPUT, pump: true });
    for (let i = 0; i < 120; i++) {
      b.step(NO_INPUT);
      top = Math.max(top, b.y - rest);
    }
    return top;
  };

  it('holding pump then letting go pops the bike off flat ground, higher for a longer hold', () => {

    expect(hopRise(0)).toBeLessThan(0.05);
    expect(hopRise(0.05)).toBeLessThan(0.05);
    expect(hopRise(0.1)).toBeGreaterThan(0.15);
    expect(hopRise(0.2)).toBeGreaterThan(hopRise(0.05) + 0.1);
    expect(hopRise(0.2)).toBeLessThan(1.2);
  });

  it('a full hop off flat ground rises about half a metre, a real bunny hop', () => {
    expect(hopRise(0.5)).toBeGreaterThan(0.45);
    expect(hopRise(0.5)).toBeLessThan(0.62);
  });

  it('loading the pump on flat ground sinks onto the bike and never lifts the wheels off', () => {
    // The legs used to pull the wheels up at full rate from the first tick, faster than the body could fall, so every press of
    // the pump floated the bike for about 0.18 s.
    const b = new Bike(flat, undefined, 2, 8);
    run(b, NO_INPUT, 1);
    for (let i = 0; i < 0.5 / STEP; i++) {
      b.step({ ...NO_INPUT, pump: true });
      expect(b.grounded).toBe(true);
    }
    expect(b.ext).toBeCloseTo(-TUNING.pumpDepth, 6);
  });

  it('holding pump through a landing does not lift the wheels back off', () => {
    // A load started just before touchdown used to carry the air's full tuck rate onto the ground.
    const b = new Bike(flat, undefined, 2, 8);
    run(b, NO_INPUT, 1);
    for (let i = 0; i < 0.2 / STEP; i++) b.step({ ...NO_INPUT, pump: true });
    b.step(NO_INPUT);
    while (b.grounded) b.step(NO_INPUT);
    while ((b.timeToLand ?? 1) > 0.04) b.step(NO_INPUT);
    while (!b.grounded) b.step({ ...NO_INPUT, pump: true });
    // On the ground the load starts again from rest: the first tick sinks by about g STEP^2, not `pumpIn` STEP.
    const before = b.ext;
    b.step({ ...NO_INPUT, pump: true });
    expect(before).toBeGreaterThan(-TUNING.pumpDepth);
    expect(before - b.ext).toBeLessThan(2 * TUNING.gravity * STEP * STEP);
  });

  it('pumping in the air changes nothing about the flight', () => {
    const fly = (pump: boolean) => {
      const b = new Bike(flat, undefined, 2, 8);
      Object.assign(b, { y: 30 });
      for (let i = 0; i < 60; i++) b.step({ ...NO_INPUT, pump: pump && i < 20 });
      return { vy: b.vy, y: b.y };
    };
    expect(fly(true).vy).toBeCloseTo(fly(false).vy, 6);
    expect(fly(true).y).toBeCloseTo(fly(false).y, 6);
  });

  it('a flat landing from a long way up is a crash, a normal drop is not', () => {
    const land = (h: number) => {
      const b = new Bike(flat, undefined, 20, 8);
      run(b, NO_INPUT, 1);
      b.y += h;
      run(b, NO_INPUT, 2);
      return b;
    };
    expect(land(1.5).crashed).toBe(false);
    const hard = land(9);
    expect(hard.crashed).toBe(true);
    expect(hard.crashCause).toBe('landing');
    expect(hard.impact).toBeGreaterThan(TUNING.bailImpact);
  });

  it('landing on the head is a crash', () => {
    const b = new Bike(flat, undefined, 2, 8);
    Object.assign(b, { y: 3, vx: 8, vy: -4, angle: Math.PI });
    for (let i = 0; i < 120 * 3 && !b.crashed; i++) b.step({ ...NO_INPUT, lean: 0 });
    expect(b.crashed).toBe(true);
  });

  describe('flow', () => {
    /** A clean backflip off a 22 m drop onto a long slope, ridden to the end of the landing's 0.4 s proof. */
    const flipLanding = (before = (_b: Bike) => {}) => {
      const g = new Ground([0, 400], [0, -120]);
      const b = new Bike(g, undefined, 2, 10);
      Object.assign(b, { y: g.height(2) + 22, vx: 12, vy: 0, angle: Math.atan(-0.3) });
      before(b);
      let n = 0;
      while (!b.grounded && n++ < 120 * 10) b.step({ ...NO_INPUT, lean: b.airRot < 5.5 ? -1 : 0 });
      run(b, NO_INPUT, 1.5);
      return b;
    };

    it('riding alone never charges it, a clean flip does and the next landing pays for it', () => {
      expect(run(new Bike(slope, undefined, 2, 12), NO_INPUT, 5).flow).toBe(0);
      const b = flipLanding();
      expect(b.last?.clean).toBe(true);
      expect(b.last!.flips).toBeGreaterThanOrEqual(1);
      expect(b.flow).toBeGreaterThan(0.3);
      expect(b.multiplier).toBeCloseTo((1 + b.combo) * (1 + TUNING.flowBonus * b.flow));
      // The same landing with a charged meter scores more than with an empty one.
      const empty = flipLanding().last!.points;
      const charged = flipLanding((x) => { x.flow = 1; }).last!.points;
      expect(charged).toBeGreaterThan(empty);
    });

    it('drains by itself, faster under the brake, and is emptied by a respawn', () => {
      const t = (brake: boolean) => {
        const b = new Bike(slope, undefined, 2, 12);
        b.flow = 1;
        return run(b, { ...NO_INPUT, brake }, 1).flow;
      };
      expect(t(false)).toBeCloseTo(1 - TUNING.flowDecay, 2);
      expect(t(true)).toBeLessThan(0.4);
      // In the air the brake key is a tabletop, not a brake: only the ordinary decay drains it.
      const air = new Bike(slope, undefined, 2, 12);
      Object.assign(air, { y: slope.height(2) + 30, vx: 12, vy: 0 });
      air.flow = 1;
      for (let i = 0; i < 60 && !air.grounded; i++) air.step({ ...NO_INPUT, brake: true });
      expect(air.grounded).toBe(false);
      expect(air.flow).toBeCloseTo(1 - 0.5 * TUNING.flowDecay, 2);
      const b = new Bike(slope, undefined, 2, 12);
      b.flow = 1;
      b.respawn(100, 9);
      expect(b.flow).toBe(0);
    });

    it('a jump pays for its height, and the height is of the jump just landed (not the last one)', () => {
      const hi = flipLanding().last!.height;
      expect(hi).toBeGreaterThan(15);
      const b = flipLanding();
      expect(b.last!.points).toBeGreaterThanOrEqual(Math.round(b.last!.height * TUNING.heightPts));
    });
  });

  it('respawn puts the bike upright and rolling, and drops the combo', () => {
    const b = new Bike(slope, undefined, 2, 8);
    b.combo = 3;
    b.respawn(100, 9);
    expect(b.x).toBe(100);
    expect(b.combo).toBe(0);
    expect(Math.abs(wrap(b.angle - Math.atan(slope.slope(100))))).toBeLessThan(0.01);
    expect(b.speed).toBeCloseTo(9);
  });
});

describe('tuning', () => {
  it('turning the landing assist off makes a thrown-away landing worse', () => {
    const land = (assist: number) => {
      const g = new Ground([0, 400], [0, -120]);
      const b = new Bike(g, { ...TUNING, landingAssist: assist }, 2, 10);
      Object.assign(b, { y: g.height(2) + 8, vx: 12, vy: 0, angle: 0.6 });
      for (let i = 0; i < 120 * 5; i++) b.step(NO_INPUT);
      return b;
    };
    expect(land(1).sketchy).toBe(0);
    expect(land(1).clean).toBe(1);
    expect(land(0).sketchy + land(0).clean).toBeGreaterThanOrEqual(1);
  });
});

describe('rock', () => {
  /** A flat run with an optional rock stretch under the whole of it; brake from 10 m/s for 2 s and report how far the bike got. */
  const braked = (rock: boolean): number => {
    const xs = [-60, 0, 100];
    const ys = [0, 0, 0];
    const b = new Bike(new Ground(xs, ys, [], [], rock ? [{ x0: -60, x1: 100 }] : []), { ...TUNING }, 0, 10);
    for (let i = 0; i < 240; i++) b.step({ ...NO_INPUT, brake: true });
    return b.x;
  };

  it('has less grip than dirt: the same braking takes longer to stop', () => {
    expect(braked(true)).toBeGreaterThan(braked(false) + 1);
  });

  it('is reported as the surface under the wheels', () => {
    const g = new Ground([-60, 0, 100], [0, 0, 0], [], [], [{ x0: 10, x1: 20 }]);
    expect(g.surfaceAt(15, 1)).toBe('rock');
    expect(g.surfaceAt(25, 1)).toBe('dirt');
  });

  it('holding back on the ground lifts the front into a manual that holds, then loops out about 2 s in', () => {
    for (const ground of [flat, slope]) {
      for (const v of [6, 10, 15]) {
        const b = new Bike(ground, undefined, 10, v);
        let lift = -1;
        while (!b.crashed && b.time < 5) {
          b.step({ ...NO_INPUT, pedal: true, lean: -1 });
          if (lift < 0 && b.manualing) lift = b.time;
          // Once up, it stays up until it loops out: the front never comes back down while held.
          if (lift >= 0 && !b.crashed) expect(b.frontOn, `${v}`).toBe(false);
        }
        expect(lift, `${v}`).toBeLessThan(0.2);
        expect(b.crashCause, `${v}`).toBe('loopout');
        expect(b.time, `${v}`).toBeGreaterThan(1.8);
        expect(b.time, `${v}`).toBeLessThan(2.6);
      }
    }
  });

  it('letting go for a blink every second or so keeps a manual up for good, with no loop-out', () => {
    const b = new Bike(slope, undefined, 10, 10);
    let up = 0;
    let n = 0;
    for (let i = 0; i < 120 * 6; i++) {
      // Hold 1.1 s, let go 0.15 s.
      b.step({ ...NO_INPUT, pedal: true, lean: i % 150 < 132 ? -1 : 0 });
      if (i > 60) {
        n++;
        if (b.manualing) up++;
      }
    }
    expect(b.crashed).toBe(false);
    expect(up / n).toBeGreaterThan(0.95);
  });

  it('only a held manual loops out: landing on the back wheel nose high without holding back is not a loop-out', () => {
    const b = new Bike(flat, undefined, 10, 8);
    Object.assign(b, { angle: 1.1, y: b.y + 0.6 });
    for (let i = 0; i < 120 * 2; i++) b.step({ ...NO_INPUT, pedal: true });
    expect(b.crashCause).not.toBe('loopout');
  });
});


describe('casing', () => {
  /** Drop a level bike 2.5 m onto flat ground at x with no forward speed, with a deck marked cased over [x0, x1]. */
  function drop(x: number, x0: number, x1: number) {
    const g = new Ground([0, 400], [0, 0], [], [], [], [{ x0, x1 }]);
    const b = new Bike(g, TUNING, x, 0);
    b.y += 2.5;
    const n = b.landings;
    for (let i = 0; i < 240 && b.landings === n; i++) b.step(NO_INPUT);
    return b;
  }

  it('judges where the wheels touched down: a front wheel on the deck cases it, even with the rear clear', () => {
    // Front wheel at about 10.8, rear at about 9.7: only the front is on the deck.
    const front = drop(10.25, 10.5, 11);
    expect(front.last?.cased).toBe(true);
    expect(front.last?.clean).toBe(false);
    const clear = drop(10.25, 20, 22);
    expect(clear.last?.cased).toBeUndefined();
    expect(clear.last?.clean).toBe(true);
  });

  it('a landing whose rear wheel follows the front down onto the deck is cased', () => {
    // A level bike dropped onto a 40% rise: the front wheel lands first, clear of the deck, and the rear some ticks later, on it.
    const land = (x0: number, x1: number) => {
      const g = new Ground([0, 400], [0, 160], [], [], [], [{ x0, x1 }]);
      // No landing assist, so the bike stays level in the air instead of turning to match the rise.
      const b = new Bike(g, { ...TUNING, landingAssist: 0 }, 10.25, 0);
      b.y += 2.5;
      b.angle = 0;
      const n = b.landings;
      let frontOnly = false;
      for (let i = 0; i < 240 && b.landings === n; i++) {
        b.step(NO_INPUT);
        if (b.frontOn && !b.rearOn) frontOnly = true;
      }
      return { b, frontFirst: frontOnly };
    };
    const onDeck = land(9.2, 10.0);
    expect(onDeck.frontFirst).toBe(true);
    expect(onDeck.b.last?.cased).toBe(true);
    expect(onDeck.b.last?.clean).toBe(false);
    const clear = land(20, 22);
    expect(clear.b.last?.cased).toBeUndefined();
  });

  it('a fork has its own landing still waiting to count: casing it does not touch the bike it was forked from', () => {
    const rise = (cases: { x0: number; x1: number }[]) => new Ground([0, 400], [0, 160], [], [], [], cases);
    const b = new Bike(rise([]), { ...TUNING, landingAssist: 0 }, 10.25, 0);
    b.y += 2.5;
    b.angle = 0;
    while (!b.frontOn) b.step(NO_INPUT);
    // The front wheel is down and the landing waits; only the fork's ground has a deck under the rear wheel.
    const c = b.fork(rise([{ x0: 9.2, x1: 10.0 }]));
    const n = b.landings;
    for (let i = 0; i < 120 && (b.landings === n || c.landings === n); i++) {
      b.step(NO_INPUT);
      c.step(NO_INPUT);
    }
    expect(c.last?.cased).toBe(true);
    expect(b.last?.cased).toBeUndefined();
    expect(b.last).not.toBe(c.last);
  });
});

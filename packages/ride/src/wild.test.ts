import { describe, expect, it } from 'vitest';
import { NO_INPUT, STEP, type Controls } from './bike.ts';
import { preferences } from './assist.ts';
import { DIFFICULTIES, type Difficulty } from './mountain.ts';
import { buildTrail, trailById, type Trail } from './park.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';
import type { WildObstacle, WildSpan } from './wild.ts';

// A straight test slope isolates line choice from seeded turns. All paths
// run through normal 120 Hz controls, suspension, wipeouts and remounts.
function slope(obstacles: WildObstacle[] = [], roots: { x: number; skew: number }[] = [], bend = false, difficulty?: Difficulty) {
  const trail: Trail = {
    id: 'test-slope', name: 'Test slope', about: '', grade: 'black', hue: 170,
    real: null, downhill: true, brake: true, line: {},
    track: { width: 2.6, shoulder: 6, swing: .63, roots },
    wild: { minutes: '2–3', style: 'Tech', obstacles },
    build(t) {
      t.section('tech', 'Test', () => {
        t.go(-.08, 120);
        if (bend) t.p.features.push({ kind: 'berm', x0: 47, x1: 71 });
      });
    },
  };
  return buildTrail(trail, undefined, difficulty);
}

function ride(run: Run, to: number, input: (r: Run) => Controls = () => NO_INPUT) {
  const timeout = run.bike.time + 20;
  while (run.bike.x < to && run.bike.time < timeout && !run.crashes && !run.over) run.step(input(run));
  expect(run.bike.time).toBeLessThan(timeout);
  return run;
}

const deck: WildSpan = { kind: 'skinny', x0: 38, x1: 68, d: 1.5, half: .42, rise: .87 };
const garden: WildSpan = { kind: 'rock', x0: 40, x1: 42, d: 0, half: .65, rise: .14 };

describe('long ride difficulty', () => {
  it('opens old settings in Sport and remembers every valid choice', () => {
    for (const saved of [null, '{}', '{"difficulty":"auto"}']) expect(preferences(saved).difficulty).toBe('sport');
    for (const difficulty of DIFFICULTIES) {
      expect(preferences(JSON.stringify({ difficulty })).difficulty).toBe(difficulty);
    }
  });

  it('settles a short steering tap on the chosen line instead of pulling back to centre', () => {
    for (const steer of [-1, 1]) {
      const offsets = DIFFICULTIES.map(mode => {
        const run = Run.solo(slope([], [], false, mode));
        ride(run, 5, () => ({ ...NO_INPUT, steer }));
        ride(run, 29);
        const chosen = steer * run.rush!.offset;
        if (mode !== 'simulation') {
          expect(chosen).toBeGreaterThan(.25);
          ride(run, 64);
          expect(steer * run.rush!.offset).toBeCloseTo(chosen, 1);
          expect(run.crashes).toBe(0);
        }
        return chosen;
      });
      expect(offsets[0]!).toBeLessThan(offsets[1]!);
      expect(offsets[1]!).toBeLessThan(offsets[2]! / 2);
    }
  });

  it('helps through a bend without choosing which side to exit on', () => {
    for (const mode of ['casual', 'sport'] as const) {
      const course = slope([], [], true, mode);
      const exits = [-.95, .95].map(d => {
        const run = Run.solo(course, 40, 8);
        run.rush!.offset = d;
        ride(run, 88);
        expect(run.crashes).toBe(0);
        expect(Math.abs(run.rush!.offset)).toBeLessThan(2.6);
        return run.rush!.offset;
      });
      expect(exits[1]! - exits[0]!).toBeGreaterThan(1.4);
    }
  });

  it.each(['sport', 'casual'] as const)('holds both outside walls under steering and drives off the exit in %s', difficulty => {
    const course = buildTrail(trailById('split-cedar')!, undefined, difficulty);
    for (const bend of course.plan.turns.slice(0, 2)) {
      const dir = Math.sign(bend.to - bend.from);
      const length = bend.x1 - bend.x0;
      const pass = (pump: boolean, wide: boolean) => {
        const run = Run.solo(course, bend.x0 - 20);
        let high = Infinity, pressure = 0;
        ride(run, bend.x1 + 6, r => {
          const x = r.bike.x - bend.x0, u = x / length;
          if (u >= .35 && u <= .65) {
            high = Math.min(high, -dir * r.rush!.offset);
            pressure = Math.max(pressure, dir * r.rush!.bankPress);
          }
          const steer = wide && x >= -10 && x < 0 ? -dir : u >= .1 && u < .7 ? dir : 0;
          return { ...NO_INPUT, steer, pump: pump && u >= 0 && u < .7 };
        });
        expect(run.crashes).toBe(0);
        return { high, pressure, speed: run.bike.speed, exit: run.rush!.offset };
      };
      const loaded = pass(true, true), coast = pass(false, true), low = pass(true, false);
      expect(loaded.high).toBeGreaterThan(1.2);
      expect(loaded.pressure).toBeGreaterThan(.3);
      expect(loaded.speed).toBeGreaterThan(coast.speed + .5);
      expect(Math.abs(loaded.exit)).toBeLessThan(course.trail!.track!.width);
      expect(low.high).toBeLessThan(0);
      expect(low.pressure).toBeLessThan(.05);
    }
  });

  it('comes back from a wide exit on either shoulder without a snap', () => {
    for (const mode of ['casual', 'sport'] as const) for (const side of [-1, 1]) {
      const run = Run.solo(slope([], [], false, mode));
      run.rush!.offset = side * 4.3;
      run.rush!.heading = side * .18;
      ride(run, 6);
      expect(side * run.rush!.offset).toBeGreaterThan(3.5);
      ride(run, 46);
      expect(run.crashes).toBe(0);
      expect(side * run.rush!.offset).toBeLessThan(2.6);
      expect(side * run.rush!.offset).toBeGreaterThan(1);
    }
  });

  it('charges once for grazing bars and rock edges without making trunks passable', () => {
    for (const mode of ['casual', 'sport'] as const) for (const side of [-1, 1]) {
      const tree = { kind: 'tree', x: 41, d: 0, radius: .32 } as const;
      const pass = (obstacle: WildObstacle, d: number) => {
        const run = Run.solo(slope([obstacle], [], false, mode), 31, 11);
        run.rush!.offset = d * side;
        return ride(run, 44);
      };
      expect(pass(tree, .2).lastCrash).toBe('tree');
      for (const obstacle of [tree, garden, { ...garden, kind: 'launch', rise: .58, x1: 46 } as const]) {
        const clip = pass(obstacle, .56), clear = pass(obstacle, 1);
        expect(clip.crashes).toBe(0);
        expect(clip.bike.speed / clear.bike.speed).toBeGreaterThan(.67);
        expect(clip.bike.speed / clear.bike.speed).toBeLessThan(.94);
      }
    }
  });

  it('widens the actual rideable edge, with less help down the course and on double black', () => {
    const later = { ...deck, x0: 96, x1: 126 };
    const course = slope([deck, later]).trail!;
    for (const difficulty of ['casual', 'sport'] as const) {
      const easy = buildTrail(course, undefined, difficulty);
      const hard = buildTrail({ ...course, grade: 'double-black' }, undefined, difficulty);
      const width = (c: typeof easy, index: number) => (c.trail!.wild!.obstacles[index] as WildSpan).half;
      expect(width(easy, 0)).toBeGreaterThan(width(easy, 1));
      expect(width(easy, 0)).toBeGreaterThan(width(hard, 0));
      const pass = (c: typeof easy) => {
        const run = Run.solo(c, 28, 9);
        run.rush!.offset = deck.d - deck.half - .13;
        ride(run, 75);
        return run.rush!.skips;
      };
      expect(pass(easy)).toBe(1);
      expect(pass(buildTrail(course, undefined, 'simulation'))).toBe(0);
    }
  });
});

describe('riding outside the racing line', () => {
  it('can steer onto all three Split Cedar lines from centre and ride the following bank', () => {
    const course = buildTrail(trailById('split-cedar')!);
    const split = course.trail!.wild!.obstacles.find((o): o is WildSpan => o.kind === 'skinny')!;
    const turn = course.plan.turns.find(t => t.x0 > split.x1)!;
    const rider = rushBot(11);
    for (const line of ['left', 'centre', 'right']) {
      const run = Run.solo(course, split.x0 - 20, 10);
      const r = run.rush!;
      let wood = false, rock = false, gap = 0;
      ride(run, turn.x1 + 3, state => {
        const b = state.bike;
        if (b.x > split.x1 + 2) return rider(state);
        wood ||= b.surface === 'wood';
        rock ||= b.surface === 'rock';
        gap = Math.max(gap, b.airTime);
        const u = Math.max(0, Math.min(1, (b.x + 6 - split.x0) / (split.x1 - split.x0)));
        const target = line === 'left' ? -1.65 : line === 'centre' ? .1 : 1.34 + .82 * Math.sin(Math.PI * u);
        const aim = (target - r.offset) * .8 - r.heading * 5;
        return { ...NO_INPUT, pedal: true, steer: b.grounded ? Math.max(-1, Math.min(1, aim)) : 0, brake: b.speed > 11 };
      });
      expect(run.crashes, `${line} at ${run.bike.x}: ${run.lastCrash}`).toBe(0);
      expect(wood).toBe(line === 'right');
      expect(rock).toBe(line === 'centre');
      if (line === 'centre') expect(gap).toBeGreaterThan(.12);
      expect(r.skips).toBe(line === 'right' ? 1 : 0);
    }
  });

  it('keeps steering direction after release and lets both shoulders be ridden back onto the trail', () => {
    const course = slope();
    for (const steer of [-1, 1]) {
      const run = Run.solo(course), r = run.rush!;
      ride(run, 5, () => ({ ...NO_INPUT, steer }));
      // On dirt the bar settles without changing the chosen bearing. Once
      // in the loose shoulder, gravel pulls further out until we steer back.
      ride(run, 12);
      const angle = r.heading;
      ride(run, 19);
      expect(Math.abs(r.heading - angle)).toBeLessThan(.005);
      ride(run, 29);
      expect(steer * r.offset).toBeGreaterThan(3);
      expect(steer * (r.heading - angle)).toBeGreaterThan(0);
      ride(run, 75, rushBot(11));
      expect(run.crashes).toBe(0);
      expect(Math.abs(r.offset)).toBeLessThan(.3);
    }
  });

  it('goes straight through a switchback without steering and needs braking to make it at speed', () => {
    const course = slope([], [], true), bot = rushBot(13);
    const missed = ride(Run.solo(course), 90);
    expect(missed.lastCrash).toBe('washout');
    const fast = ride(Run.solo(course, 10, 20), 90, run => ({ ...bot(run), brake: false }));
    const braking = ride(Run.solo(course, 10, 20), 90, bot);
    expect(fast.crashes).toBe(1);
    expect(braking.crashes).toBe(0);
    expect(braking.bike.x).toBeGreaterThanOrEqual(90);
  });

  it('distinguishes a trunk hit, bar strike, recoverable clip and clean pass on either side', () => {
    const course = slope([{ kind: 'tree', x: 36, d: 0, radius: .32 }]);
    for (const side of [-1, 1]) {
      const pass = (distance: number) => {
        const run = Run.solo(course, 27);
        run.rush!.offset = distance * side;
        return ride(run, 39);
      };
      expect(pass(.1).lastCrash).toBe('tree');
      expect(pass(.57).lastCrash).toBe('tree');
      const clipped = pass(.7), clear = pass(.9);
      expect(clipped.crashes + clear.crashes).toBe(0);
      expect(clipped.bike.speed).toBeLessThan(clear.bike.speed * .8);
      expect(side * clipped.rush!.heading).toBeGreaterThan(.08);
      expect(clear.rush!.heading).toBe(0);
    }
  });

  it('loads the front suspension before the rear on both roots and rocks, but not on the bypass', () => {
    for (const course of [slope([garden]), slope([], [{ x: 40, skew: .8 }])]) {
      const run = Run.solo(course, 33, 8), b = run.bike;
      // The gate starts the bike above the dirt. Measure after the initial landing.
      ride(run, 37);
      let front = 0, rear = 0;
      ride(run, 44, () => {
        if (!front && b.frontStroke > .14) front = b.x;
        if (!rear && b.rearStroke > .14) rear = b.x;
        return NO_INPUT;
      });
      expect(front).toBeGreaterThan(38);
      expect(rear - front).toBeGreaterThan(.55);
      const bypass = Run.solo(course, 33, 8);
      bypass.rush!.offset = -3;
      ride(bypass, 37);
      let stroke = 0;
      ride(bypass, 44, r => { stroke = Math.max(stroke, r.bike.stroke); return NO_INPUT; });
      expect(stroke).toBeLessThan(.14);
    }
  });

  it('launches off a rock or drop while the chicken line stays planted', () => {
    for (const kind of ['launch', 'drop'] as const) {
      const course = slope([{ ...garden, kind, x1: 47, rise: .78 }]);
      const flight = (offset: number) => {
        const run = Run.solo(course, 29, 11);
        run.rush!.offset = offset;
        ride(run, 37);
        let air = 0;
        ride(run, 62, r => { air = Math.max(air, r.bike.airTime); return NO_INPUT; });
        expect(run.crashes).toBe(0);
        return air;
      };
      expect(flight(0)).toBeGreaterThan(.15);
      expect(flight(-1.6)).toBe(0);
    }
  });

  it('gives the same approach three physically different exits without snapping onto wood', () => {
    const course = slope([deck, garden]);
    const pass = (offset: number) => {
      const run = Run.solo(course, 26, 9);
      run.rush!.offset = offset;
      return ride(run, 41);
    };
    const left = pass(-1.5), middle = pass(0), right = pass(1.5);
    expect(left.bike.surface).toBe('dirt');
    expect(middle.bike.speed).toBeLessThan(left.bike.speed);
    expect(right.bike.y).toBeGreaterThan(left.bike.y + .22);
    expect(right.rush!.offset).toBe(1.5);
    ride(right, 74);
    expect(right.rush!.skips).toBe(1);
    expect(left.rush!.skips + middle.rush!.skips).toBe(0);
  });

  it('loses the deck when a wheel runs off the side or misses the curve, and remounts on dirt', () => {
    for (const bend of [0, .85]) {
      const run = Run.solo(slope([{ ...deck, bend }]), 28, 8);
      run.rush!.offset = deck.d;
      ride(run, 75, r => ({ ...NO_INPUT, steer: !bend && r.bike.x > 49 ? 1 : 0 }));
      expect(run.lastCrash).toBe('deck');
      expect(run.rush!.skips).toBe(0);
      for (let i = 0; i < 2 / STEP && run.rush!.wipeout; i++) run.step();
      expect(run.rush!.offset).toBe(0);
      expect(run.bike.surface).not.toBe('wood');
    }
  });

  it('tips a loaded seesaw without moving it for a rival or ghost', () => {
    const saw = { ...deck, kind: 'seesaw', x1: 56, rise: .69 } as const;
    const course = slope([saw]);
    const run = Run.solo(course, 28, 7), other = Run.solo(course, 28, 7);
    run.rush!.offset = saw.d;
    ride(run, 54);
    expect(run.crashes).toBe(0);
    expect(run.rush!.wild!.tiltAt(saw)).toBeLessThan(0);
    expect(other.rush!.wild!.tiltAt(saw)).toBeGreaterThan(0);
  });

  it('pulls downhill on opposite cross slopes, but not in the air', () => {
    for (const side of [-1, 1]) {
      const run = Run.solo(slope([{ ...deck, d: 0, half: 6, kind: 'camber', rise: side * .13 }]), 31, 10);
      ride(run, 54);
      expect(side * run.rush!.offset).toBeLessThan(-.55);
      const heading = run.rush!.heading;
      run.bike.y += 3;
      run.bike.rearOn = run.bike.frontOn = false;
      ride(run, 56);
      expect(run.rush!.heading).toBe(heading);
    }
  });
});

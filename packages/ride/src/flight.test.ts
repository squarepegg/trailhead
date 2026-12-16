import { describe, expect, it } from 'vitest';
import { TUNING } from './bike.ts';
import { Ground, flightLength, overLimit, type Feature } from './ground.ts';
import { buildTrail, TRAILS, trailById } from './park.ts';
import { ride } from './park-report.ts';
import { BOTS } from './replay-cli.ts';
import { Run } from './run.ts';

/**
 * Schleyer as it was before its lower garden got a longer, gentler run-in: the third ledge (2.2 m, safe up to 19 m/s) flew a rider about
 * 19 m, to land 9 m short of a garden built for 6 to 9.5 m/s. The bot braked for the garden at constant deceleration over that whole
 * stretch, flight included, so it arrived too fast whenever it did not scrub the speed in the air by luck.
 */
function oldSchleyer() {
  const base = trailById('schleyer')!;
  return buildTrail({
    ...base,
    build: (t) => {
      const real = t.go.bind(t);
      t.go = (m, len, blend) => (m === -0.27 && len === 14 ? real(-0.4, 3, 4) : real(m, len, blend));
      base.build(t);
    },
  });
}

describe('braking across a flight', () => {
  it('an estimated flight is never more than 2 m shorter than the expert actually flies, on any park jump', () => {
    let flights = 0;
    for (const trail of TRAILS) {
      const c = buildTrail(trail);
      const run = new Run(c, TUNING);
      const bot = BOTS.expert!();
      const lips = c.features.filter((f) => f.lip !== undefined);
      let off: { lip: number; x: number; v: number } | null = null;
      for (let i = 0; i < 120 * 300 && !run.over; i++) {
        const b = run.bike;
        const was = { grounded: b.grounded, x: b.x, v: b.speed };
        run.step(bot(run));
        if (was.grounded && !b.grounded) {
          const f = lips.find((l) => Math.abs(l.lip! - was.x) < 2.5);
          off = f ? { lip: f.lip!, x: was.x, v: was.v } : null;
        } else if (!was.grounded && b.grounded && off) {
          const flown = b.x - off.x;
          if (flown > 3) {
            flights++;
            const est = flightLength(c.ground, off.lip, off.v, TUNING.gravity);
            expect(est, `${trail.id} off ${off.lip.toFixed(0)} at ${off.v.toFixed(1)} m/s`).toBeGreaterThanOrEqual(flown - 2);
          }
          off = null;
        }
      }
    }
    expect(flights).toBeGreaterThan(50);
  }, 120_000);

  it('a faster flight is a longer one', () => {
    const c = oldSchleyer();
    const lip = c.features.find((f) => f.kind === 'ledge' && f.lip! > 340 && f.lip! < 346)!.lip!;
    const flights = [6, 8, 10, 12, 14].map((v) => flightLength(c.ground, lip, v, TUNING.gravity));
    expect(flights).toEqual([...flights].sort((a, b) => a - b));
    expect(flights[4]).toBeGreaterThan(flights[0]! + 5);
  });

  it('brakes for a slow feature past a ledge earlier than the flat plan does, once the flight eats the braking ground, and only then', () => {
    const c = oldSchleyer();
    const garden = c.features.filter((f) => f.kind === 'garden').at(-1)!;
    expect(garden.limit).toBe(8.5);
    const lip = c.features.find((f) => f.kind === 'ledge' && f.lip! > 340 && f.lip! < 346)!.lip!;
    const near = lip - 4;
    // Going 13.3 m/s four metres before the lip: the flat plan has 32 m to scrub 5 m/s and sees no hurry; the flight leaves about 13.
    expect(overLimit(c.features, near, 13.3)).toBe(false);
    expect(overLimit(c.features, near, 13.3, c.ground, TUNING.gravity)).toBe(true);
    // Slow enough to land and still scrub down, or far enough back that the plan is still not urgent: no braking either way.
    expect(overLimit(c.features, near, 10, c.ground, TUNING.gravity)).toBe(false);
    expect(overLimit(c.features, lip - 44, 13.3, c.ground, TUNING.gravity)).toBe(false);
  });

  it('every bot rides the old Schleyer layout clean: the bot slows for the flight, not the course', () => {
    const c = oldSchleyer();
    for (const bot of ['expert', 'trickster', 'keyboard-trickster', 'player', 'steady']) {
      const r = ride(c, bot);
      expect(r.crashes, `${bot}: ${r.causes} in ${r.where}`).toBe(0);
      expect(r.finished, `${bot} did not get to the bottom (braked to a stop?)`).toBe(true);
    }
  }, 60_000);

  // A 12 % slope with a 2.5 m cliff at x=40 and another at x=80, and a slow feature at the bottom.
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  const cliffs = () => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let x = 0; x <= 400; x++) {
      xs.push(x);
      ys.push(-0.12 * x - 2.5 * cl((x - 40) / 2) - 2.5 * cl((x - 80) / 2));
    }
    return xs.map((x, i) => [x, ys[i]!] as const);
  };
  const ground = () => {
    const pts = cliffs();
    return new Ground(pts.map((p) => p[0]), pts.map((p) => p[1]), [], [], [], []);
  };
  const jump = (lip: number): Feature => ({ kind: 'ledge', x0: lip - 5, x1: lip + 6, lip });
  const garden = (x0: number): Feature => ({ kind: 'garden', x0, x1: x0 + 40, limit: 5 });

  it('a jump off a plank flies from the plank, not from the dirt under it', () => {
    const flat = new Ground([0, 100], [0, 0], [], [], [], []);
    const plank = new Ground([0, 100], [0, 0], [], [{ xs: [0, 50], ys: [1.5, 1.5] }], [], []);
    const dirt = flightLength(flat, 50, 8, 9.81);
    const off = flightLength(plank, 50, 8, 9.81);
    expect(off).toBeGreaterThan(dirt + 2);
  });

  it('later jumps are reached at the speed braking on the ground alone gives: an earlier flight is not braked in', () => {
    const g = ground();
    // The second ledge's lip is 80, a slow garden at 86 sits where its flight lands. At 20.8 m/s from the start the rider would reach
    // that lip at 0 m/s braking over 80 m, but it flies 11 m of those 80 first, so it gets there faster, flies further and lands in the garden.
    const features = [jump(40), jump(80), garden(86)];
    expect(overLimit(features, 0, 20.8, g, 9.81)).toBe(true);
    // Without the first jump the 80 m are all ground, and the rider arrives slower.
    expect(overLimit([jump(80), garden(86)], 0, 20.8, g, 9.81)).toBe(false);
  });

  it('a jump the rider is already flying over is not taken again', () => {
    const g = ground();
    // The lip at 45 is inside the flight from 40 (it lands near 51): it makes no difference.
    for (let v = 8; v <= 22; v += 0.5) {
      expect(overLimit([jump(40), jump(45), garden(100)], 10, v, g, 9.81), `${v} m/s`).toBe(overLimit([jump(40), garden(100)], 10, v, g, 9.81));
    }
  });
});

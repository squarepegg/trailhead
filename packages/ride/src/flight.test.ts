import { describe, expect, it } from 'vitest';
import { TUNING } from './bike.ts';
import { flightLength, overLimit } from './ground.ts';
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
    }
  }, 60_000);
});

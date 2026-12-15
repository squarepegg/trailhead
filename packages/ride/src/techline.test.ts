import { describe, expect, it } from 'vitest';
import { TUNING } from './bike.ts';
import { MOVES } from './moves.ts';
import { buildTrail, trailById } from './park.ts';
import { BOTS } from './replay-cli.ts';
import { Run } from './run.ts';

/** Duffman is roots, chutes and a rock face: nothing to jump, so skill has to pay in how the tech is ridden. */
const duffman = () => buildTrail(trailById('duffman')!);

function ride(bot: string, on?: (run: Run, landed: boolean, before: { points: number; combo: number }) => void): Run {
  const run = new Run(duffman(), TUNING);
  const b = BOTS[bot]!();
  let landings = 0;
  while (!run.over && run.bike.time < 300) {
    const before = { points: run.bike.points, combo: run.bike.combo };
    run.step(b(run));
    const landed = run.bike.landings !== landings;
    landings = run.bike.landings;
    on?.(run, landed, before);
  }
  return run;
}

describe('clean line', () => {
  it('pays once for each tech feature a rider who scrubs to its limit rolls through, and nothing else on Duffman', () => {
    const run = ride('expert');
    const tech = duffman().features.filter((f) => f.limit !== undefined).length;
    expect(run.moves.count.techline).toBeGreaterThanOrEqual(tech - 2);
    expect(run.moves.count.techline).toBeLessThanOrEqual(tech);
    expect(run.moves.points).toBe(run.moves.count.techline * MOVES.techline);
  });

  it('pays no landing points, and builds no combo, for a bounce off roots', () => {
    const roots = duffman().features.filter((f) => f.kind === 'roots');
    let bounces = 0;
    ride('coast', (run, landed, before) => {
      const l = run.bike.last;
      if (!landed || !l?.clean || !roots.some((f) => l.x >= f.x0 && l.x < f.x1)) return;
      bounces++;
      expect(run.bike.points, `landing at ${l.x.toFixed(0)} m`).toBe(before.points);
      expect(run.bike.combo).toBe(before.combo);
    });
    expect(bounces, 'coasting bounces over the roots').toBeGreaterThan(0);
  });

  it('puts the skilled rider ahead of the coaster', () => {
    expect(ride('expert').score).toBeGreaterThan(ride('coast').score);
  });
});

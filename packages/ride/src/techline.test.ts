import { describe, expect, it } from 'vitest';
import { NO_INPUT, TUNING } from './bike.ts';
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

// Each test rides Duffman (about 1.5 s here, several times that on a loaded runner), as aline.test.ts's slow tests do.
describe('clean line', { timeout: 120_000 }, () => {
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

  it('pays a feature entered on a forward restart from exactly its start, and none for a start beyond it', () => {
    const c = duffman();
    const first = c.features.find((f) => f.limit !== undefined)!;
    const run = new Run(c, TUNING, first.x0, 6);
    const bot = BOTS.expert!();
    while (!run.over && run.bike.x < first.x1 + 1 && run.bike.time < 60) run.step(bot(run));
    expect(run.moves.count.techline, 'a rider who starts on the first feature and rolls it slowly').toBe(1);

    const late = new Run(c, TUNING, first.x1 + 10, 6);
    late.step(bot(late));
    expect(late.moves.count.techline, 'features behind the start line are not ridden').toBe(0);
  });

  it('pays nothing for a feature the rider crashed in: on the tick that crosses its start, inside it, or on the tick that crosses its end; nor on the retry', () => {
    const c = duffman();
    const hit = c.features.find((f) => f.limit !== undefined)!;
    for (const [where, at] of [['crossing the start', hit.x0], ['inside', (hit.x0 + hit.x1) / 2], ['crossing the end', hit.x1]] as const) {
      const run = new Run(c, TUNING, hit.x0 - 0.05, 6);
      // The crash happens inside the bike's step on the first tick that reaches `at`, before Run judges that tick, as a real one does.
      const step = run.bike.step.bind(run.bike);
      run.bike.step = (ctl) => {
        step(ctl);
        if (run.bike.x >= at) run.bike.crashed = true;
      };
      while (!run.crashes && run.bike.time < 60) run.step(NO_INPUT);
      expect(run.crashes, `crashed ${where}`).toBe(1);
      run.bike.step = step;
      run.bike.x = hit.x0 - 0.01;
      run.moves.reset(run.bike);
      const bot = BOTS.expert!();
      while (!run.over && run.bike.x < hit.x1 + 1 && run.bike.time < 60) run.step(bot(run));
      expect(run.moves.count.techline, `retry after a crash ${where}`).toBe(0);
    }
  });

  it('puts the skilled rider ahead of the coaster', () => {
    expect(ride('expert').score).toBeGreaterThan(ride('coast').score);
  });
});

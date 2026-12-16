import { describe, expect, it } from 'vitest';
import { TUNING } from './bike.ts';
import { EXPERT, expertBot, type Tuning } from './bots.ts';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';

const crabapple = () => buildTrail(trailById('crabapple')!);

/** Each tick the bot holds pump within 10 m of a lip: the seconds to that lip at the bike's forward speed. */
function pumpsBeforeLips(pop: boolean): { score: number; held: number[] } {
  const c = crabapple();
  const run = new Run(c, TUNING);
  const bot = expertBot({ pumpTerrain: false, pop });
  const held: number[] = [];
  while (!run.over && run.bike.time < 120) {
    const ctl = bot(run);
    const next = c.features.filter((f) => f.lip !== undefined && f.lip > run.bike.x).map((f) => f.lip! - run.bike.x).sort((a, b) => a - b)[0];
    if (ctl.pump && next !== undefined && next < 10) held.push(next / Math.max(run.bike.vx, 1));
    run.step(ctl);
  }
  return { score: run.score, held };
}

describe('popping a lip', () => {
  it('holds from the pop window and lets go before the lip, so the push is on the dirt', () => {
    const { held } = pumpsBeforeLips(true);
    expect(held.length).toBeGreaterThan(0);
    expect(Math.max(...held)).toBeLessThanOrEqual(EXPERT.popWindow);
    // The push from a full crouch takes about 0.1 s: let go later than that and it comes in the air.
    expect(Math.min(...held)).toBeGreaterThan(0.1);
  });

  it('pays on Crabapple, where letting go at the lip scored less than not popping', () => {
    expect(pumpsBeforeLips(true).score).toBeGreaterThan(pumpsBeforeLips(false).score);
  });

  it('never holds pump on the approach for a rider who does not pop', () => {
    expect(pumpsBeforeLips(false).held).toEqual([]);
  });

  // A jump built for a speed is judged by the speed the rider would reach its lip at, from `speedRange` out. The pop's pump used to cancel
  // that brake from `popWindow` out, so a short `speedRange` with a long `popWindow` left too few metres to shed 3 m/s: the fuzzed experts
  // that crashed (`overshot`) on Crabapple's gap and Joyride's drop.
  it.each([['crabapple'], ['joyride']])('still brakes for a jump built for a speed while holding the pop on %s', (id) => {
    const tuning: Tuning = { ...EXPERT, speedRange: 10.4, popWindow: 0.42 };
    const run = new Run(buildTrail(trailById(id)!), TUNING);
    const bot = expertBot({ pumpTerrain: true, pop: true, tricks: true }, undefined, tuning);
    while (!run.over && run.bike.time < 400) run.step(bot(run));
    expect(run.crashes).toBe(0);
    expect(run.over && !run.dead).toBe(true);
  });
});

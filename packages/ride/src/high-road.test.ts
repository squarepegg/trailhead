import { expect, it } from 'vitest';
import { NO_INPUT } from './bike.ts';
import { buildTrail, HIGH_ROAD } from './park.ts';
import { Run } from './run.ts';

it('each hop independently earns its deck and saves time over the safe low line', () => {
  const course = buildTrail(HIGH_ROAD);
  const forks = course.features.filter(f => f.kind === 'fork');
  const times: number[] = [];
  for (let mask = 0; mask < 8; mask++) {
    const run = new Run(course);
    const b = run.bike;
    while (!run.over && b.time < 45) {
      const pump = forks.some((f, i) => {
        const d = f.zone!.x0 - b.x;
        return (mask & (1 << i)) !== 0 && d > 1 && d < b.speed;
      });
      run.step({ ...NO_INPUT, pedal: true, pump });
    }
    expect(run.over && !run.crashes, `route ${mask}`).toBe(true);
    expect(run.moves.count.highline, `route ${mask}`).toBe(mask.toString(2).replaceAll('0', '').length);
    times.push(b.time);
    for (const bit of [1, 2, 4]) if (mask & bit) expect(b.time).toBeLessThan(times[mask ^ bit]!);
  }
});

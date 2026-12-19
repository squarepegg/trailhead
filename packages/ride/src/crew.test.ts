import { expect, it } from 'vitest';
import { buildTrail, trailById } from './park.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, rushBot } from './rush.ts';
import { ROLLERS } from './tread.ts';

it('races different lines on the same A-Line lap, including a loaded chute and a landed whip', () => {
  const run = new Run(buildTrail(A_LINE_RUSH));
  const rider = (name: string) => run.rivals.find(r => r.name === name)!.run;
  const local = rider('Local'), racer = rider('Racer'), sender = rider('Sender'), stylist = rider('Stylist');
  const lines = new Set<string>();
  const first = run.course.features.find(f => f.kind === 'table')!;
  const player = rushBot(17);
  let drive = 0, popped = false, whipped = false;
  let localBrake = 0, racerBrake = 0;
  while (!run.over && local.bike.x < A_LINE_RUSH.secret!.x1 && run.bike.time < 45) {
    run.step(player(run));
    if (local.rush!.completedLine) lines.add(local.rush!.completedLine);
    if (racer.bike.x < ROLLERS[0] + 12) drive = Math.max(drive, racer.rush!.drive);
    if (!racerBrake && racer.rush!.braking) racerBrake = racer.bike.x;
    if (!localBrake && local.rush!.braking) localBrake = local.bike.x;
    if (sender.bike.x > first.lip! && sender.bike.x < first.x1 && sender.rush!.takeoff === 'POP') popped = true;
    if (stylist.bike.last?.clean && stylist.bike.last.tricks.includes('whip')) whipped = true;
  }
  expect(lines).toContain('High chute');
  expect(lines).toContain('Road transfer');
  expect(local.rush!.secret).toBe(true);
  expect(racer.rush!.completedLine).toBeNull();
  expect(drive).toBeGreaterThan(0);
  expect(localBrake).toBeGreaterThan(0);
  expect(racerBrake).toBeGreaterThan(localBrake);
  expect(popped).toBe(true);
  expect(whipped).toBe(true);
});

it('the Technician absorbs wet roots without crawling through the approach', () => {
  const course = buildTrail(trailById('deadfall')!);
  const wet = { condition: 'rain' } as const;
  const tech = new Run(course, undefined, 2, 12, true, wet).rivals.find(r => r.name === 'Technician')!;
  const control = new Run(course, undefined, tech.x, tech.speed, false, wet);
  const cross = (run: Run, bot: typeof tech.bot) => {
    let peak = 0;
    while (!run.over && run.bike.x < course.ground.rocks[0]!.x0 && run.bike.time < 10) {
      run.step(bot(run));
      if (run.rush!.tread === 'roots') peak = Math.max(peak, run.rush!.chatter);
    }
    return peak;
  };
  expect(cross(tech.run, tech.bot)).toBeLessThan(cross(control, rushBot(15)) * 0.75);
  expect(tech.run.bike.time).toBeLessThan(control.bike.time + 0.5);
});

it('a party waits for a slow rider, accelerates with them and replays the same pack', () => {
  const course = buildTrail(trailById('meadow-run')!);
  const ride = rushBot(15);
  const lap = () => {
    const run = new Run(course, undefined, 2, 12, true, { party: true });
    while (!run.over && run.bike.time < 18) run.step({ ...ride(run), brake: run.bike.speed > 6.5 });
    const before = run.rivals.map(r => r.x);
    expect(before).toHaveLength(5);
    while (!run.over && run.bike.time < 23) run.step(ride(run));
    for (const [i, rival] of run.rivals.entries()) {
      expect(rival.x - before[i]!).toBeGreaterThan(30);
      expect(Math.abs(rival.x - run.bike.x)).toBeLessThan(20);
    }
    return run.digest().hex();
  };
  expect(lap()).toBe(lap());
});

it('regroups at the rider’s checkpoint instead of abandoning a fallen party member', () => {
  const run = new Run(buildTrail(A_LINE_RUSH), undefined, 2, 12, true, { party: true });
  const ride = rushBot(15);
  while (!run.over && !run.crashes && run.bike.time < 20) {
    const c = ride(run);
    if (run.bike.x > 70) c.steer = 1;
    run.step(c);
  }
  const fall = run.bike.x;
  while (run.rush!.wipeout && run.bike.time < 22) run.step();
  expect(run.bike.x).toBeLessThan(fall);
  expect(run.rivals).toHaveLength(5);
  expect(Math.max(...run.rivals.map(r => Math.abs(r.x - run.bike.x)))).toBeLessThan(20);
});

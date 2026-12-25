import { expect, it } from 'vitest';
import { assist } from './assist.ts';
import { NO_INPUT } from './bike.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail } from './park.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH } from './rush.ts';
import { tableCue, tableReading, tableSample, tableTarget, type TableGoal } from './table-practice.ts';

const course = buildTrail(A_LINE_RUSH);
const target = tableTarget(course);

function ride(release: number, { goal, delay = 0, brakeFor = 0, speed = target.speed, landing = true, crashFirst = false }: {
  goal?: TableGoal; delay?: number; brakeFor?: number; speed?: number; landing?: boolean; crashFirst?: boolean;
} = {}) {
  const run = new Run(course, undefined, target.start, speed, false, { practice: true, section: target.section });
  const { bike } = run;
  const cues = new Set<string>();
  for (let i = 0; i < 1500 && !run.over; i++) {
    if (goal) {
      const cue = tableCue(run, target, goal);
      if (cue) cues.add(cue);
    }
    run.step(assist(run, { ...NO_INPUT, pedal: true, pump: bike.time >= delay && bike.x < release,
      brake: bike.time < brakeFor, lean: crashFirst && !run.crashes && bike.x >= target.lip + 2 ? 1 : 0,
    }, { ...DEFAULT_RIDE, landing }));
    tableSample(run, target);
  }
  return { run, cues, reading: tableReading(run, target) };
}

it.each([[0, -3], [.4, -3], [.8, .6]])('measures both moves with a %ss onset and reports what the rider did, not the cue', (delay, release) => {
  expect(course.stretches[0]?.sections[target.section]?.label).toBe('Upper table');
  const low = ride(target.lip + 12, { goal: 'air', delay });
  const pop = ride(target.lip + release, { goal: 'low', delay });
  expect(low.cues).toContain('Release Crouch for air');
  expect(pop.cues).toContain('Hold Crouch through the deck');
  for (const { run, reading } of [low, pop]) {
    expect(run.finishX).toBe(target.x1);
    expect(run.crashes).toBe(0);
    expect(run.bike.last?.takeoff?.lip).toBe(target.lip);
    expect(reading).toMatchObject({ kph: run.bike.speed * 3.6, landing: 'Clean landing', airtime: run.bike.last?.airTime });
  }
  expect(low.reading?.approach).toBe('Stayed low');
  expect(pop.reading?.approach).toBe('Popped off the lip');
  expect(pop.reading!.airtime - low.reading!.airtime).toBeGreaterThan(.4);
});

it('reports a real pop without upgrading a sketchy touchdown to clean', () => {
  const { run, reading } = ride(target.lip - 3, { landing: false });
  expect(run.bike.last).toMatchObject({ clean: false, takeoff: { lip: target.lip, line: 'POP' } });
  expect(reading).toMatchObject({ approach: 'Popped off the lip', landing: 'Sketchy landing · nose high' });
});

it('distinguishes an ungraded hop from keeping the tires on dirt', () => {
  const hop = ride(Infinity, { brakeFor: 1.2 });
  const roll = ride(Infinity, { brakeFor: 1.64 });
  expect(hop.run.bike.last).toBeNull();
  expect(hop.reading?.airtime).toBeGreaterThan(.3);
  expect(hop.reading?.airtime).toBeLessThan(hop.run.bike.tuning.minAir);
  expect(hop.reading?.landing).toBe('Short hop · no graded landing');
  expect(roll.reading).toMatchObject({ airtime: 0, landing: 'No airtime' });
});

it('distinguishes an early pump from a pop even when cued for air', () => {
  const { run, reading } = ride(target.lip - 11, { goal: 'air' });
  expect(run.bike.last?.takeoff).toEqual({ lip: target.lip, line: 'PUMP' });
  expect(reading?.approach).toBe('Pumped the face');
});

it('reports a pending touchdown and an airborne exit without guessing the grade', () => {
  const pending = ride(target.lip - 7);
  expect(pending.run.bike.landingPending).toBe(true);
  expect(pending.reading).toMatchObject({ kph: pending.run.bike.speed * 3.6, landing: 'Touchdown · not yet graded' });
  expect(pending.reading?.airtime).toBeGreaterThan(1);

  const airborne = ride(target.lip - 7, { speed: 19 });
  expect(airborne.run.bike.grounded).toBe(false);
  expect(airborne.reading).toMatchObject({
    kph: airborne.run.bike.speed * 3.6, airtime: airborne.run.bike.airTime, landing: 'Airborne at the exit',
  });
});

it('does not issue a receipt after a crash and a successful remount', () => {
  const { run, reading } = ride(target.lip - 3, { crashFirst: true });
  expect(run.over).toBe(true);
  expect(run.bike.x).toBeGreaterThanOrEqual(target.x1);
  expect(run.crashes).toBe(1);
  expect(reading).toBeUndefined();
});

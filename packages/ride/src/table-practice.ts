import type { Landing } from './bike.ts';
import type { Course } from './course.ts';
import type { Run } from './run.ts';

export type TableGoal = 'low' | 'air';

export interface TableTarget {
  section: number;
  start: number;
  speed: number;
  lip: number;
  x0: number;
  x1: number;
}

/** A short run-in after the berm, with enough speed for both lines on the same table. */
export function tableTarget(course: Course): TableTarget {
  const sections = course.stretches[0]?.sections ?? [];
  const section = sections.findIndex(s => s.label === 'Upper table');
  const bounds = sections[section];
  if (!bounds) throw new Error('Missing Upper table section');
  const { x0, x1 } = bounds;
  const lip = course.features.find(f => f.kind === 'table' && f.lip !== undefined && f.lip >= x0 && f.lip < x1)?.lip;
  if (lip === undefined) throw new Error('Missing Upper table lip');
  return { section, start: x0 - 12, speed: 16, lip, x0, x1 };
}

export function tableCue(run: Run, target: TableTarget, goal: TableGoal): string | undefined {
  if (run.over || run.crashes) return;
  const { x } = run.bike;
  const fromLip = x - target.lip;
  if (goal === 'low') {
    if (x < target.x0) return 'Hold Crouch';
    return fromLip < 12 ? 'Hold Crouch through the deck' : 'Release Crouch';
  }
  if (fromLip < -4) return 'Hold Crouch';
  if (fromLip < 1.5 && run.rush?.takeoff !== 'POP') return 'Release Crouch for air';
}

const APPROACH: Record<NonNullable<Landing['takeoff']>['line'], string> = {
  ROLL: 'Rolled off the lip', SCRUB: 'Stayed low', PUMP: 'Pumped the face', POP: 'Popped off the lip', 'PRE-JUMP': 'Pre-jumped the lip',
};

type Sample = {
  airtime: number;
  flying: boolean;
  settled: boolean;
  pending: boolean;
  landing?: Landing;
  miss?: string | null;
};
const samples = new WeakMap<Run, Sample>();

/** Sample after each physics tick. An ungraded hop's airtime resets at contact, before the receipt. */
export function tableSample(run: Run, target: TableTarget): void {
  if (run.section !== target.section || run.crashes) return;
  const b = run.bike;
  const sample = samples.get(run);
  if (!sample) {
    if (b.x < target.lip) samples.set(run, { airtime: 0, flying: false, settled: false, pending: false });
    return;
  }
  if (b.x < target.lip) return;
  const landing = b.last;
  if (landing?.takeoff?.lip === target.lip && landing.x >= target.lip && landing.x <= target.x1 && landing !== sample.landing) {
    sample.landing = landing;
    sample.miss = run.rush?.lastMiss ?? null;
  }
  if (sample.settled) return;
  // Ignore grazes on the crest before the main flight, and bounces down the run-out after it.
  const takeoff = run.rush?.takeoff;
  if (!b.grounded) {
    if (sample.flying || takeoff) {
      sample.flying = true;
      sample.airtime = Math.max(sample.airtime, b.airTime);
    }
  } else {
    if (b.landingPending || (b.x > target.lip + 2 && (sample.flying || !takeoff))) {
      sample.settled = true;
      sample.pending = b.landingPending;
    }
    sample.flying = false;
  }
}

export function tableReading(run: Run, target: TableTarget): { kph: number; airtime: number; landing: string; approach?: string } | undefined {
  if (run.section !== target.section || !run.over || run.bike.x < target.x1 || run.crashes) return;
  const sample = samples.get(run);
  if (!sample) return;
  const kph = run.bike.speed * 3.6;
  const l = sample.landing;
  if (l?.takeoff) {
    const landing = l.clean ? 'Clean landing' : l.cased || sample.miss === 'CASED IT' ? 'Cased the deck'
      : sample.miss ? `Sketchy landing · ${sample.miss.toLowerCase()}` : 'Sketchy landing';
    return { kph, airtime: l.airTime, landing, approach: APPROACH[l.takeoff.line] };
  }
  const { airtime } = sample;
  const landing = sample.pending ? 'Touchdown · not yet graded'
    : !sample.settled && !run.bike.grounded ? 'Airborne at the exit'
    : airtime > 0 ? 'Short hop · no graded landing' : 'No airtime';
  return { kph, airtime, landing };
}

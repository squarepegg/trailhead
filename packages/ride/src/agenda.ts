import { DAY_MS } from '@viz/core';
import { CONDITIONS, EVENTS, type Condition, type CrewEvent } from './mountain.ts';
import { DOWNHILL, type Trail } from './park.ts';
import type { Course } from './course.ts';
import type { Run } from './run.ts';
import { GATE_COUNT } from './lines.ts';

export type Special = 'daily' | 'event';
export interface Ticket {
  day: string;
  kind: Special;
  trail: Trail;
  condition: Condition;
  event?: CrewEvent;
  title: string;
  goal: string;
  passed(run: Run): boolean;
}

// No local time, random seed, rider history or GitHub activity in the draw.
// Capture the ticket at drop-in: a midnight finish counts for the day you entered.
export function ticket(kind: Special, now: number): Ticket {
  const n = Math.floor(now / DAY_MS);
  const day = new Date(now).toISOString().slice(0, 10);
  const trail = DOWNHILL[(n + (kind === 'event' ? 3 : 0)) % DOWNHILL.length]!;
  const condition = CONDITIONS[n % CONDITIONS.length]!;
  const base = { day, kind, trail, condition };
  if (kind === 'daily') {
    const title = 'Daily trail';
    switch (Math.floor(n / 2) % 3) {
      case 0: return { ...base, title, goal: 'Finish without a crash', passed: r => !r.crashes };
      case 1: return { ...base, title, goal: 'Finish on the podium', passed: r => r.rank <= 3 };
      default: return { ...base, title, goal: 'Find the secret line and finish', passed: r => !!r.rush?.secret };
    }
  }
  const event = EVENTS[n % EVENTS.length]!;
  switch (event) {
    case 'race': return { ...base, event, title: 'Slalom sprint', goal: `Thread all ${GATE_COUNT} gates · first gate left`, passed: r => r.rush!.gates === GATE_COUNT };
    case 'storm': return { ...base, event, title: 'Storm patrol', condition: 'rain', goal: 'No crashes · hop the log at 29 m or dodge right', passed: r => !r.crashes };
    case 'jump': return { ...base, event, title: 'Fresh dirt', goal: 'Hit the kicker on the right at 17 m and finish', passed: r => !!r.rush?.kicker };
  }
}

/** The featured choice is practised through the section that owns its takeoff. */
export function choiceSection(course: Course): number | undefined {
  const choice = course.trail?.choice;
  if (!choice) return;
  const { lip } = choice.line;
  const index = course.stretches[0]!.sections.findIndex(section => section.x0 <= lip && lip < section.x1);
  return index < 0 ? undefined : index;
}

/** Jump sections start at the compression. Roll in from the previous turn exit,
 * not at a standstill on the face. Other sections begin on their own approach. */
export function runIn(course: Course, index: number): number {
  const target = course.stretches[0]!.sections[index]!;
  const choice = course.trail?.choice;
  if (choice && choiceSection(course) === index) return Math.max(2, Math.min(target.x0, choice.approach - 12));
  if (!index) return 2;
  const approach = course.features.find(f => f.lip !== undefined && f.x0 >= target.x0 && f.x0 < target.x0 + 5);
  if (approach) {
    for (let i = course.checkpoints.length - 1; i >= 0; i--) {
      const x = course.checkpoints[i]!;
      if (x <= target.x0 - 10) return Math.max(2, x);
    }
  }
  return target.x0;
}

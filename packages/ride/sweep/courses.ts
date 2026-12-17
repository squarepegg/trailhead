import { Demo } from '@viz/core';
import { buildCourse, DEMO_NOW, type Course } from '../src/course.ts';
import { buildTrail, TRAILS } from '../src/park.ts';

const DAY = 86_400_000;

export interface SweepCourse {
  id: string;
  /** The longest a ride is let run, seconds. A park trail is a couple of minutes; a repo course is a lap of about seven. */
  seconds: number;
  /** Fuzzed players per course: the repo courses are ten times as long, so they get fewer. */
  fuzz: (n: number, demoN: number) => number;
  /** Fuzzed experts per course (`--expert-n`): the repo courses are long, so they get at most 4. */
  expertFuzz: (n: number) => number;
  build(): Course;
}

/** The nine park trails, then the repo course as the simulated repos stand now, 10 days on and 120 days on (three different courses, as `playtest/repo.pw.ts` rides). */
export const COURSES: SweepCourse[] = [
  ...TRAILS.map((t) => ({ id: t.id, seconds: 400, fuzz: (n: number) => n, expertFuzz: (n: number) => n, build: () => buildTrail(t) })),
  ...[0, 10, 120].map((days) => ({
    id: `demo+${days}d`,
    seconds: 900,
    fuzz: (_: number, demoN: number) => demoN,
    expertFuzz: (n: number) => Math.min(n, 4),
    build: () => {
      const now = DEMO_NOW + days * DAY;
      return buildCourse(new Demo(DEMO_NOW).snapshot(now), now);
    },
  })),
];

import type { Condition, Health } from './condition.ts';

/** Where a project is on the mountain. Mutually exclusive. */
export type Stage = 'climb' | 'summit' | 'descent' | 'pub';

/** One unit of attention: a commit, a Claude prompt, ... `ts` is epoch ms. */
export interface Activity {
  ts: number;
  weight: number;
}

export interface ProjectInput {
  path: string;
  name: string;
  firstSeen: number;
  activity: readonly Activity[];
  /** Browsable home of the project (https), or '' when it has none. */
  url?: string;
  /** What is known about its health, for its trail condition. Absent: Open. */
  health?: Health;
}

export interface Config {
  /** Attention halves every this many days. */
  halfLifeDays: number;
  /** Heat needed to earn a summit spot. */
  summitHeat: number;
  /** Max riders admiring the view; the rest ride down. */
  summitCapacity: number;
  /** Projects younger than this are still pedalling up the fire road. */
  newDays: number;
  /** Idle this long and the project is at the pub. */
  pubAfterDays: number;
}

export interface Placement {
  stage: Stage;
  /** 0..1 along the trail; see SEGMENTS. */
  progress: number;
  heat: number;
}

/** What the collector serves and the scene renders. */
export interface ProjectView extends Placement {
  path: string;
  name: string;
  firstSeen: number;
  lastTouched: number;
  /** Where a click should go; '' when the project has no remote. */
  url: string;
  /** 0..359, stable per path. */
  hue: number;
  /** Rider scale, 0.8..1.3. */
  size: number;
  /** Total activity events seen. */
  events: number;
  /** The public event window when available. Database summaries have no individual events. */
  activity?: readonly Activity[];
  /** The trail's condition (`conditionOf`). Absent (an older recording, the collector) is Open. Decoration only: it never changes a course. */
  condition?: Condition;
  /** What the condition was worked out from, for its detail (failed workflows, PR count, release tag). */
  health?: Health;
}

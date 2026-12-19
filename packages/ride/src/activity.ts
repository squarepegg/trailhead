import type { Condition } from './mountain.ts';
import type { Blueprint } from './blueprint.ts';
import type { Setup } from './bikes.ts';

export type Contest = 'best-trick' | 'slopestyle' | 'jam' | 'bike';
export type Season = 'autumn' | 'winter' | 'spring';
/** A complete drop-in request, also carried by recordings. Standard races have no activity. */
export interface Activity {
  kind: 'freeride' | 'hardcore' | 'custom' | 'weekly' | 'season' | 'signature' | 'league' | 'school' | 'living' | 'room' | Contest;
  league?: import('./league.ts').Heat;
  living?: import('./living.ts').LivingTrail;
  lesson?: string;
  trail: string;
  condition?: Condition;
  season?: Season;
  blueprint?: Blueprint;
  week?: string;
  stage?: number;
}
export function isContest(kind: Activity['kind']): kind is Contest {
  return kind === 'best-trick' || kind === 'slopestyle' || kind === 'jam' || kind === 'bike';
}

export interface Desk {
  show(page: string): void;
  ride(activity: Activity): void;
  village(): void;
  explore?(start: 'base' | 'summit'): void;
  watch?(recording: import('./replay.ts').Recording, returnTo: string): void;
  latest?(): import('./replay.ts').Recording | undefined;
  highlight?(): import('./replay.ts').Recording | undefined;
}
export interface SessionMode {
  activity?: Activity;
  setup?: Setup;
  initialRuts?: number[];
}

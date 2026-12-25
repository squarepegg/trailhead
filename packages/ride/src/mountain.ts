import type { Setup } from './bikes.ts';
import type { FeaturedId } from './featured-flow.ts';
import type { Wild } from './wild.ts';

export function raceClock(seconds: number): string {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 6000)}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

export const CONDITIONS = ['bluebird', 'golden', 'overcast', 'rain', 'dusk', 'night'] as const;
export type Condition = typeof CONDITIONS[number];
export const SKY: Record<Condition, string> = { bluebird: 'Bluebird', golden: 'Golden hour', overcast: 'Overcast', rain: 'After rain', dusk: 'Dusk', night: 'Night ride' };
export type Medal = 'bronze' | 'silver' | 'gold';
export type Gear = 'local' | 'night' | 'pine' | 'sunset' | 'glacier';
export { DOWNHILL_PHYSICS as SUPPORTED_PHYSICS } from '@viz/core';

// Only re-cut lines invalidate their own timed runs, not the whole park.
export function routeRevision(id?: string): number | undefined {
  return id === 'fern-gully' || id === 'talus-falls' ? 2 : undefined;
}
export const DIFFICULTIES = ['casual', 'sport', 'simulation'] as const;
export type Difficulty = typeof DIFFICULTIES[number];
export interface RideOptions {
  difficulty?: Difficulty;
  setup?: Setup;
  party?: boolean;
  daily?: boolean;
  friend?: boolean;
  event?: CrewEvent;
  condition: Condition;
  practice: boolean;
  line: boolean;
  brake: boolean;
  landing: boolean;
  ghost: boolean;
}
export const DEFAULT_RIDE: RideOptions = { difficulty: 'sport', condition: 'bluebird', practice: false, line: false, brake: false, landing: false, ghost: true };
export const EVENTS = ['jump', 'storm', 'race'] as const;
export type CrewEvent = typeof EVENTS[number];
export interface TrailCard {
  id: string;
  name: string;
  grade: 'green' | 'blue' | 'black' | 'double-black' | 'pro';
  about: string;
  range: 'long' | 'mountain' | 'short';
  wild?: Pick<Wild, 'minutes' | 'style'>;
  medal?: Medal;
  best?: number;
  crown?: boolean;
  secretHint?: string;
  challenge: string;
  mastered: boolean;
  secret: boolean;
}
export interface Finish {
  career?: string;
  share?: boolean;
  press?: boolean;
  time: number;
  dead: boolean;
  crashes: number;
  clean: number;
  rank: number;
  splits: { name: string; time: number; delta?: number; index?: number; speed?: number; speedDelta?: number; partial?: boolean }[];
  crown?: boolean;
  theoretical?: number;
  coaching?: string;
  lineReport?: string;
  focus?: number;
  session?: string;
  section?: number;
  medal?: Medal;
  personalBest: boolean;
  previous?: number;
  challenge: string;
  mastered: boolean;
  secret: boolean;
  unlocked: Gear[];
  exhibition: boolean;
}
export interface LodgeState {
  mountain: readonly { id: FeaturedId; note: string; best?: number; quiet?: boolean }[];
  trails: TrailCard[];
  selected: string;
  options: RideOptions;
  kits: Gear[];
  gear: Gear;
  finish?: Finish;
  dailyDone: boolean;
  eventDone: boolean;
  date: number;
}
export interface LodgeActions {
  desk(page: string): void;
  featured(id: FeaturedId): void;
  firstRide(): void;
  share(button: HTMLButtonElement): void;
  select(id: string, options: RideOptions): LodgeState;
  wear(gear: Gear): void;
  paint(): void;
  practice(index: number): void;
  /** Replay the full lap from the approach to this zero-based section. */
  review?(index: number): void;
  special(kind: 'daily' | 'event'): void;
  board(): LodgeState;
  start(spaceHeld?: boolean): void;
  replay(): void;
  retry(): void;
  classic(): void;
}

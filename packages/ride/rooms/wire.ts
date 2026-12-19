import type { Blueprint } from '../src/blueprint.ts';
import type { TrickPose } from '../src/tricks.ts';

export type Role = 'ride' | 'watch';
export type Mode = 'party' | 'follow' | 'sync' | 'bike' | 'weekend';
export interface Member { id: string; name: string; role: Role }
export interface Config { mode: Mode; trail: string; weekend: string; date?: string }
export interface Pose {
  x: number; y: number; angle: number; vx: number; vy: number; time: number;
  ext: number; offset: number; heading: number; carve: number; whip: number;
  drift: number; weight: number; bank: number; yaw: number; crashes: number;
  wipeout: number; grounded: boolean; trick?: TrickPose;
}
export interface Trick { move: string; x: number; time: number }
export interface Finish { time: number; dead: boolean; crashes: number; score: number; follow: number }
export interface Heat extends Config {
  id: number; startAt: number; leader: string;
  riders: Member[];
  /** BIKE: incoming letters while live, outgoing letters once archived. */
  letters?: Record<string, string>;
  tricks: (Trick & { id: string; at: number })[];
  results: (Finish & { id: string })[];
}
export interface RoomState {
  host: string; members: Member[]; config: Config;
  revision: number; blueprint?: Blueprint;
  heat?: Heat; history: Heat[];
}

/** POST /rooms/send as JSON {token, action}. 204 accepted, otherwise plain text. */
export type Action =
  | { type: 'role'; role: Role }
  | { type: 'config'; config: Config }
  | { type: 'edit'; revision: number; blueprint: Blueprint }
  | { type: 'start' }
  | { type: 'pose'; heat: number; seq: number; pose: Pose }
  | { type: 'trick'; heat: number; trick: Trick }
  | { type: 'finish'; heat: number; finish: Finish }
  | { type: 'end'; heat: number }
  | { type: 'leave' };

/** POST /rooms/join as JSON {name, room?}. NDJSON stream; cancel it to leave.
 * All timestamps UTC milliseconds except simulation `time` in seconds. */
export type ServerMessage =
  | { type: 'welcome'; room: string; id: string; token: string; now: number; state: RoomState }
  | { type: 'state'; now: number; state: RoomState }
  | { type: 'pose'; id: string; heat: number; pose: Pose }
  | { type: 'ping'; now: number };

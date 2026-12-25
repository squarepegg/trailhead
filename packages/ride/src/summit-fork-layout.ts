import { LIFT_LANDMARKS, LIFT_TRAIL_NAMES, type LiftTrailId } from '@viz/core';

/** World metres; yaw zero looks downhill (+z), and positive yaw steers to rider left (+x). */
export type ForkPose = { x: number; z: number; yaw: number; speed: number; roll: number };

export const FORK_START = { x: 0, z: -25, yaw: 0, speed: 0, roll: 0 } as const satisfies ForkPose;
export const FORK_BOUNDS = { xMin: -15, xMax: 15, zMin: -30, zMax: -.6 } as const;
export const FORK_HUT = { x: 0, z: -11, halfWidth: 1.55, halfDepth: 1.8 } as const;

function gate<Id extends LiftTrailId>(id: Id, x: number) {
  const { name: landmark, color } = LIFT_LANDMARKS[id];
  return { id, x, z: -3, radius: 3.2, name: LIFT_TRAIL_NAMES[id], landmark, color } as const;
}

export const FORK_GATES = [gate('trailhead', 10), gate('a-line-rush', -10)] as const;

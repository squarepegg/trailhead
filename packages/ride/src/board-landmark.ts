import type { Activity } from './activity.ts';

export const BOARD_DIAMOND = '◆';
export interface BoardLandmark { section: number; name: string }

// This is wayfinding, not part of a survey, physics, or a shared ghost.
const followed = new WeakMap<Activity, BoardLandmark>();

export function followBoardLandmark(activity: Activity, landmark: BoardLandmark): void {
  followed.set(activity, landmark);
}

export function boardLandmark(activity?: Activity): BoardLandmark | undefined {
  return activity && followed.get(activity);
}

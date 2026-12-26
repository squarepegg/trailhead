/** Stations relative to the original timing line; positive lateral offsets are rider right. */
export const MEADOW_PLAZA = {
  chair: { x: 22, d: 5.8 },
  village: { x: 22, d: -5.8 },
  stop: 10,
  end: 27,
  width: 8,
} as const;

/** x is an absolute station; yaw is relative to the plan bearing. */
export type MeadowPlazaPose = { x: number; d: number; yaw: number; speed: number };

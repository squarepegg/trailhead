import { TUNING } from './bike.ts';
import { FEEL, type Feel } from './feel.ts';

/** Bike length in metres, rear tyre to front tyre. */
export const bikeLength = (): number => TUNING.wheelbase + 2 * TUNING.wheelRadius;

export interface Focus {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  /** Wheels on the ground; false in the air (the camera then follows the ground more than the rider, see `FEEL.airFollow`). */
  grounded?: boolean;
}

/**
 * Height the camera aims at: the rider (never below the ground under it) and a little of where it is heading. In the air it takes
 * only `1 - airFollow` of the rider's height over the ground, so the rider is seen rising and falling against the screen instead of
 * the world moving to keep it still, which reads as floating.
 */
export function focusY(f: Focus, groundY: number, feel: Feel = FEEL): number {
  const k = f.grounded === false ? 1 - feel.airFollow : 1;
  return groundY + k * (Math.max(0, f.y - groundY) + f.vy * feel.lookAheadY);
}

/** Pixels per metre so the bike is `bikePx` long at cruise speed, a little smaller when faster, bigger when slower; scales with window height. */
export function pixelsPerMetre(speed: number, H: number, feel: Feel = FEEL): number {
  const hs = Math.min(1.6, Math.max(0.6, H / 900));
  const px = feel.bikePx + feel.zoomPerSpeed * (feel.cruiseSpeed - speed);
  const lo = feel.bikePx * (1 - feel.zoomRange);
  const hi = feel.bikePx * (1 + feel.zoomRange);
  return (Math.min(hi, Math.max(lo, px)) * hs) / bikeLength();
}

/** Extra screen roll (rad, clockwise) for a downhill `grade` (positive, rise over run): `tilt` times the true angle. */
export const tiltFor = (grade: number, feel: Feel = FEEL): number => feel.tilt * Math.atan(Math.max(0, grade));

/** Follow camera with look-ahead, speed zoom and trauma-based shake. Pure: no DOM; call `follow` once per frame. */
export class Camera {
  x = 0;
  y = 0;
  scale = 30;
  trauma = 0;
  time = 0;
  /** Screen roll (rad, clockwise): the view tilts downhill so the grade reads (see `FEEL.tilt`). */
  roll = 0;

  snap(f: Focus, groundY: number, H: number, feel: Feel = FEEL, grade = 0): void {
    this.scale = pixelsPerMetre(f.speed, H, feel);
    this.roll = tiltFor(grade, feel);
    this.x = f.x + f.vx * feel.lookAhead;
    this.y = focusY(f, groundY, feel);
    this.trauma = 0;
  }

  follow(dt: number, f: Focus, groundY: number, H: number, feel: Feel = FEEL, grade = 0): void {
    this.time += dt;
    this.roll += (tiltFor(grade, feel) - this.roll) * Math.min(1, dt * feel.tiltRate);
    this.scale += (pixelsPerMetre(f.speed, H, feel) - this.scale) * Math.min(1, dt * feel.zoomRate);
    this.x += (f.x + f.vx * feel.lookAhead - this.x) * Math.min(1, dt * feel.followX);
    this.y += (focusY(f, groundY, feel) - this.y) * Math.min(1, dt * feel.followY);
    this.trauma = Math.max(0, this.trauma - feel.shakeDecay * dt);
  }

  /** Add shake in 0..1; shake is trauma squared so small hits stay small. */
  kick(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Screen offset in px: a constant buzz that grows with speed, plus the decaying trauma. */
  shake(speed: number, feel: Feel = FEEL): { x: number; y: number } {
    const v = Math.min(1, speed / 25);
    const amp = feel.shakeSpeed * v * v + feel.shakeTrauma * this.trauma * this.trauma;
    const t = this.time;
    return { x: amp * 0.5 * (Math.sin(t * 61) + Math.sin(t * 37 + 1.3)), y: amp * 0.5 * (Math.sin(t * 53 + 0.7) + Math.sin(t * 29 + 2.1)) };
  }
}

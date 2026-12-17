import { FEEL, type Feel } from './feel.ts';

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

/** Landing and crash shake: trauma-based, presentation only. Pure: no DOM; call `follow` once per frame. */
export class Camera {
  trauma = 0;
  time = 0;

  snap(): void {
    this.trauma = 0;
  }

  follow(dt: number, feel: Feel = FEEL): void {
    this.time += dt;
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

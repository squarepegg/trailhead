import type { Bike } from './bike.ts';
import type { Rush } from './rush.ts';

/** A/B the presentation on identical inputs; never part of a recording. */
export const enhanced = typeof location === 'undefined' || new URLSearchParams(location.search).get('feel') !== 'classic';
const unit = (n: number) => Math.max(0, Math.min(1, n));

/** Render-clock envelopes. No feedback into steering, timing or the replay digest. */
export class Pressure {
  danger = 0;
  lag = 0;
  tuck = 0;
  #speed?: number;

  reset(): void {
    this.danger = this.lag = this.tuck = 0;
    this.#speed = undefined;
  }

  update(dt: number, b: Pick<Bike, 'grounded' | 'speed' | 'ext'>,
    r: Pick<Rush, 'slip' | 'rough' | 'bank' | 'activeLine' | 'braking' | 'wipeout'>): void {
    if (r.wipeout) return this.reset();
    if (dt <= 0) return;
    const speed = b.speed;
    const pace = unit((speed - 4) / 12);
    // A committed line builds anticipation; losing traction dominates even at lower speed.
    const danger = Math.max(r.activeLine ? .42 * pace : 0, b.grounded ?
      Math.max(unit(r.slip * 1.4) * (.6 + .4 * pace), pace * (.48 * r.rough + .32 * r.bank)) : 0);
    this.danger += (danger - this.danger) * (1 - Math.exp(-dt * (danger > this.danger ? 13 : 5)));

    // Lag is signed metres, not a change in FOV. Ignore ballistic acceleration in the air.
    const accel = (speed - (this.#speed ?? speed)) / dt;
    this.#speed = speed;
    const lag = b.grounded ? pace * Math.max(-.24, Math.min(.5, accel * .044) - .19 * r.braking) : 0;
    const tuck = b.grounded ? unit((-b.ext - .025) / .1) * unit((speed - 11) / 7) * (1 - r.braking) : 0;
    const ease = 1 - Math.exp(-dt * 8);
    this.lag += (lag - this.lag) * ease;
    this.tuck += (tuck - this.tuck) * ease;
  }
}

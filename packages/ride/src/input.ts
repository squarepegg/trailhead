import { STEP, type Controls } from './bike.ts';
import { tricksFromKeys } from './tricks.ts';

/**
 * The keyboard as the sim sees it: keys held now, plus keys pressed since the last tick, so a tap shorter than one tick still reaches
 * the sim. Only `take` (once per sim tick) clears the pressed keys; anything else reads with `peek`, so a frame that runs no tick (a
 * screen faster than the 120 Hz sim) cannot swallow a tap.
 */
export class Keys {
  readonly held = new Set<string>();
  readonly #pressed = new Set<string>();

  down(code: string): void {
    this.held.add(code);
    this.#pressed.add(code);
  }

  up(code: string): void {
    this.held.delete(code);
  }

  clear(): void {
    this.held.clear();
  }

  /** Drop taps not yet used by a tick: a key pressed on the ready or over card must not reach the first tick of the next run. */
  forget(): void {
    this.#pressed.clear();
  }

  /** The controls for the next tick, without using up the taps: for sound and effects. */
  peek(): Controls {
    const left = this.held.has('ArrowLeft') || this.held.has('KeyA');
    const right = this.held.has('ArrowRight') || this.held.has('KeyD');
    return {
      // Pedalling is automatic: it was tiring busywork that competed with pumping.
      pedal: true,
      pump: this.held.has('Space'),
      brake: this.held.has('ArrowDown') || this.held.has('KeyS'),
      lean: left === right ? 0 : left ? -1 : 1,
      stroke: 0,
      tricks: tricksFromKeys(new Set([...this.held, ...this.#pressed])),
    };
  }

  /** The controls for this tick: call once per sim tick. Taps are used up. */
  take(): Controls {
    const c = this.peek();
    this.#pressed.clear();
    return c;
  }
}

/**
 * The fixed-step clock: frames of any length in, whole sim ticks out. The sim only ever sees `STEP`, so how ticks are grouped into
 * frames (the screen's refresh rate, a dropped frame) cannot change a run. A frame longer than `maxFrame` (a tab in the background) is
 * cut to it, so the sim slows down rather than taking a burst of hundreds of ticks.
 */
export class FixedStep {
  readonly step: number;
  readonly maxFrame: number;
  #acc = 0;

  constructor(step = STEP, maxFrame = 0.1) {
    this.step = step;
    this.maxFrame = maxFrame;
  }

  /** How many ticks this frame of `dt` seconds runs. */
  ticks(dt: number): number {
    this.#acc += Math.min(this.maxFrame, Math.max(0, dt));
    let n = 0;
    while (this.#acc >= this.step) {
      this.#acc -= this.step;
      n++;
    }
    return n;
  }

  reset(): void {
    this.#acc = 0;
  }
}

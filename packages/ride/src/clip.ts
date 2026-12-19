import { STEP } from './bike.ts';
import { Fx } from './fx.ts';
import { Playback, type Recording } from './replay.ts';

/** Trim on simulation ticks, independent of the display and encoder frame rates. */
export class Clip {
  readonly recording: Recording;
  #playback: Playback;
  #in = 0;
  #out: number;
  fx: Fx;

  constructor(recording: Recording) {
    if (!recording.ticks) throw new Error('This replay has no riding in it.');
    this.recording = recording;
    this.#out = recording.ticks;
    this.#playback = new Playback(recording);
    this.fx = new Fx(this.run.bike, this.run.rush);
  }

  get run() { return this.#playback.run; }
  get tick() { return this.#playback.tick; }
  get start() { return this.#in; }
  get end() { return this.#out; }
  get seconds() { return (this.end - this.start) * STEP; }

  mark(edge: 'in' | 'out', tick: number): void {
    if (edge === 'in') this.#in = Math.max(0, Math.min(this.end - 1, tick));
    else this.#out = Math.min(this.recording.ticks, Math.max(this.start + 1, tick));
  }

  /** The frame at a wall-clock offset from the in point, including a late last frame. */
  at(seconds: number): number {
    return Math.min(this.end, this.start + Math.round(seconds / STEP));
  }

  /** Backward seeks must replay the lead-in too: controls, mid-run tuning, rivals and crashes. */
  seek(tick: number): void {
    if (tick < this.tick) {
      this.close();
      this.#playback = new Playback(this.recording);
      this.fx = new Fx(this.run.bike, this.run.rush);
    }
    const previous = this.tick;
    while (this.tick < tick) {
      if (!this.#playback.step()) throw new Error('The replay ended before this cut.');
    }
    if (tick !== previous) {
      // Do not emit a whole lap of dust when scrubbing across a jump cut.
      const dt = (tick - previous) * STEP;
      if (dt > 0.1) this.fx.reset(this.run.bike);
      else this.fx.update(dt, this.run.bike, this.#playback.next.brake, undefined, this.run.rivals);
    }
  }

  close(): void {
    this.#playback.close();
  }
}

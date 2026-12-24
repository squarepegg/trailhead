import { STEP } from './bike.ts';
import type { Digest } from './digest.ts';
import type { Run } from './run.ts';
import { RUSH } from './rush.ts';

/** Downhill momentum is earned in Rush. Observe it here, never push the bike a second time. */
export class Flow {
  links = 0;
  last = '';
  get level(): number { return Math.min(1, this.links / 5); }

  readonly #paid = new Set<number>();
  #landings = 0;
  #drive = 0;
  #ext = 0;
  #held = 0;
  #loadedX = -1;
  #loadedAt = 0;

  /** A checkpoint rewinds the bike, not the landing counter or the features already linked. */
  reset(): void {
    this.links = 0;
    this.last = '';
    this.#drive = this.#ext = this.#held = this.#loadedAt = 0;
    this.#loadedX = -1;
  }

  #link(index: number, label: string): void {
    if (this.#paid.has(index)) return;
    this.#paid.add(index);
    this.last = label;
    this.links++;
  }

  /** Once per physics step, after Rush has applied drive and graded any landing. */
  tick(run: Run): void {
    const { bike: b, course } = run;
    const r = run.rush!;
    const landing = b.landings !== this.#landings ? b.last : null;
    this.#landings = b.landings;
    if (b.crashed || r.washedOut || r.wipeout || r.missedLine || (landing && !landing.clean) || (b.vx < 6 && b.speed < 6)) {
      this.reset();
      return;
    }

    if (landing?.takeoff) {
      const { lip, line } = landing.takeoff;
      const i = course.features.findIndex(f => f.lip === lip);
      if (i >= 0) this.#link(i, line === 'SCRUB' || line === 'PUMP' ? line : 'CLEAN');
    }

    // Remember where the legs started extending. A roller press can meet
    // dirt several metres later. Rapid taps while unweighted can accumulate
    // depth, so require one continuous stroke as well as the physical load.
    if (b.ext < 0 && b.ext <= this.#ext) {
      this.#held += STEP;
      this.#loadedX = this.#held >= 0.08 && b.ext <= -RUSH.load ? b.x : -1;
      this.#loadedAt = b.time;
    } else this.#held = 0;
    this.#ext = b.ext;
    const surge = r.drive > 0 && r.drive > this.#drive;
    this.#drive = r.drive;
    if (!surge || this.#loadedX < 0) return;
    const x = this.#loadedX;
    this.#loadedX = -1;
    if (b.time - this.#loadedAt > 0.35) return;
    for (let i = 0; i < course.features.length; i++) {
      const f = course.features[i]!;
      if (x < f.x0 || x >= f.x1) continue;
      // A paired swell is one feature. Braking bumps ('rollers') aren't a pump line.
      if (f.kind === 'swell') return this.#link(i, 'PUMP');
      if (f.kind === 'berm' && x >= (f.x0 + f.x1) / 2) return this.#link(i, 'BERM');
    }
  }

  digest(d: Digest): void {
    d.num(this.links).str(this.last).num(this.#landings);
    d.num(this.#drive).num(this.#ext).num(this.#held).num(this.#loadedX).num(this.#loadedAt).num(this.#paid.size);
    for (const i of this.#paid) d.num(i);
  }
}

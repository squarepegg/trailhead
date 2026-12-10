/** How the rider pedals: automatically, by holding a key, or by alternating two keys (a stroke per press). */
export type PedalMode = 'auto' | 'hold' | 'tap' | 'cadence';

export const PEDAL_MODES: readonly PedalMode[] = ['auto', 'hold', 'tap', 'cadence'];

export const PEDAL_LABEL: Record<PedalMode, string> = {
  auto: 'AUTO: pedalling is automatic, you only pump, brake and lean',
  hold: 'HOLD: hold ↑ to pedal',
  tap: 'TAP: alternate ← → (every alternation is a full stroke)',
  cadence: 'CADENCE: alternate ← → at a steady rhythm (mashing is worth less)',
};

/** Cadence mode: the interval (s) between strokes that is worth full strength, and how fast strength falls off either side. Mutable for `?tune`. */
export const PEDAL = {
  /** Strokes closer than this fall off linearly towards `minStrength`; the sweet spot runs from here to `slowest`. */
  fastest: 0.28,
  slowest: 0.55,
  /** Strokes slower than slowest lose this much strength per second of extra gap. */
  slowFall: 0.8,
  minStrength: 0.2,
};

/** Turns left/right key presses into stroke strength. Pure: you pass the clock. */
export class Pedaler {
  mode: PedalMode = 'hold';
  #last: 'L' | 'R' | null = null;
  #lastAt = -Infinity;

  /** Forget the rhythm (new lap, mode change). */
  reset(): void {
    this.#last = null;
    this.#lastAt = -Infinity;
  }

  /**
   * A press of the left or right key at time `now` (s). Returns the stroke strength 0..1: 0 for hold mode (hold uses the pedal flag),
   * 0 for the same side twice, 1 for an alternation in tap mode, and the cadence curve in cadence mode.
   */
  press(side: 'L' | 'R', now: number, feel = PEDAL): number {
    if (this.mode === 'hold' || this.mode === 'auto') return 0;
    const first = this.#last === null;
    const gap = now - this.#lastAt;
    const alternated = first || this.#last !== side;
    this.#last = side;
    this.#lastAt = now;
    if (!alternated) return 0;
    return this.mode === 'tap' || first ? 1 : cadenceStrength(gap, feel);
  }
}

/** Stroke strength for a gap (s) since the previous stroke: full in the sweet spot, falling off when mashed or when slow. */
export function cadenceStrength(gap: number, feel = PEDAL): number {
  if (gap < feel.fastest) return feel.minStrength + ((1 - feel.minStrength) * Math.max(0, gap)) / feel.fastest;
  if (gap <= feel.slowest) return 1;
  return Math.max(feel.minStrength, 1 - feel.slowFall * (gap - feel.slowest));
}

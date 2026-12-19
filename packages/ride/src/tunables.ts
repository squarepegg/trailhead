import { LINE } from './aline.ts';
import { TUNING } from './bike.ts';
import { ROLL, SHAPE } from './chunks.ts';
import { GRADE } from './course.ts';
import { FEEL } from './feel.ts';
import { WALL } from './ground.ts';
import { MOVES } from './moves.ts';
import { PARK_LINE } from './parkline.ts';
import { TRICK } from './tricks.ts';
import { RUSH } from './rush.ts';

/**
 * Every live, mutable table of numbers the game reads, by name: what `?tune` edits and what a recording stores the changes to. Each is a
 * flat object of numbers. FEEL is presentation only, but it is recorded too so a replay looks the way the run did.
 */
export const TUNABLES: Record<string, Record<string, number>> = { TUNING, FEEL, GRADE, SHAPE, ROLL, LINE, PARK_LINE, WALL, MOVES, TRICK, RUSH } as unknown as Record<string, Record<string, number>>;

/** Values by table and key. */
export type Overrides = Record<string, Record<string, number>>;

/** Every tunable's value right now. */
export function snapshot(): Overrides {
  const out: Overrides = {};
  for (const [g, t] of Object.entries(TUNABLES)) out[g] = { ...t };
  return out;
}

/** The values as the code ships them, taken when this module first loads (before any slider can move). */
export const DEFAULTS: Readonly<Overrides> = snapshot();

/** The tunables that differ from `from` (the shipped defaults unless given), and only those. */
export function changed(from: Readonly<Overrides> = DEFAULTS): Overrides {
  const out: Overrides = {};
  for (const [g, t] of Object.entries(TUNABLES)) {
    for (const [k, v] of Object.entries(t)) {
      if (Object.is(v, from[g]?.[k])) continue;
      (out[g] ??= {})[k] = v;
    }
  }
  return out;
}

/**
 * Set every tunable to `base` (the shipped defaults unless given), then apply `over` on top. Returns what in `over` this build has no
 * tunable for (a renamed or removed knob), so a caller can warn: such a value is skipped.
 */
export function set(over: Overrides = {}, base: Readonly<Overrides> = DEFAULTS): string[] {
  for (const [g, t] of Object.entries(TUNABLES)) Object.assign(t, base[g]);
  const unknown: string[] = [];
  for (const [g, kv] of Object.entries(over)) {
    for (const [k, v] of Object.entries(kv)) {
      // Own names only: a file's `__proto__` or `toString` must not reach Object.prototype.
      const t = Object.hasOwn(TUNABLES, g) ? TUNABLES[g] : undefined;
      if (!t || !Object.hasOwn(t, k)) unknown.push(`${g}.${k}`);
      else t[k] = v;
    }
  }
  return unknown;
}

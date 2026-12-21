import type { Controls } from './bike.ts';
import { decode, type Recording } from './replay.ts';
import { TRICK_KEYS, type TrickId } from './tricks.ts';

/**
 * A recording as key presses. The game reads the keyboard through `Keys`: held keys, plus keys pressed since the last tick (taps). This
 * turns each tick's recorded controls back into the keys that make them, so a browser test can play a run with real keydown and keyup
 * events and get the same controls on every tick. Only runs a keyboard can make have a plan: a bot that pumps without Space reading as
 * a superman does not.
 */

/** Before tick `t` is stepped: release `up`, press and hold `down`, then press and release `tap` (seen by tick `t` only). */
export interface KeyStep {
  t: number;
  up: string[];
  down: string[];
  tap: string[];
}

const PUMP = 'Space';
const BRAKE = 'ArrowDown';
const BACK = 'ArrowLeft';
const FWD = 'ArrowRight';

/** The keys that make each trick: the first of each list (Z, X, C, ArrowUp, ArrowDown, Space). */
const TRICK_KEY = Object.fromEntries((Object.keys(TRICK_KEYS) as TrickId[]).map((id) => [id, TRICK_KEYS[id][0]!])) as Record<TrickId, string>;

/** Keys held for `c`, and the trick keys that must be tapped because holding them would also pump or brake. */
export function keysFor(c: Controls, downhill = false): { held: Set<string>; tap: Set<string> } {
  const held = new Set<string>();
  const tap = new Set<string>();
  if (c.pump) held.add(PUMP);
  if (c.brake) held.add(BRAKE);
  if (c.front) held.add('KeyE');
  if (c.rear) held.add('KeyB');
  if (c.spin) held.add('KeyQ');
  if (c.power) held.add('KeyG');
  if (c.sprint) held.add('ShiftLeft');
  if (c.bodyX) held.add(c.bodyX < 0 ? 'KeyH' : 'KeyJ');
  if (c.bodyY) held.add(c.bodyY < 0 ? 'KeyN' : 'KeyU');
  if (c.lean < 0) held.add(BACK);
  if (c.lean > 0) held.add(FWD);
  if (c.steer) held.add(c.steer < 0 ? 'KeyA' : 'KeyD');
  for (const id of Object.keys(TRICK_KEY) as TrickId[]) {
    if (!c.tricks[id]) continue;
    const k = TRICK_KEY[id];
    // Space is pump and superman, ArrowDown brake and table: the trick alone is a tap, so the key is not held into the tick.
    if (downhill && k === PUMP && !c.pump) held.add('KeyY');
    else if (downhill && k === BRAKE && !c.brake) held.add('KeyT');
    else if ((k === PUMP && !c.pump) || (k === BRAKE && !c.brake)) tap.add(k);
    else held.add(k);
  }
  return { held, tap };
}

/** Why a tick's controls cannot come from a keyboard, or null if they can. */
export function unkeyable(c: Controls): string | null {
  if (!c.pedal) return 'no pedalling (the game always pedals)';
  if (c.stroke) return 'a pedal stroke (the sandbox makes those)';
  if (typeof c.front === 'number' || typeof c.rear === 'number' ||
      [c.steer, c.bodyX, c.bodyY].some(v => v && Math.abs(v) !== 1)) return 'analogue stick or trigger input';
  if (c.pump && !c.tricks.superman) return 'pump without superman (Space is both)';
  if (c.brake && !c.tricks.table) return 'brake without table (ArrowDown is both)';
  return null;
}

/** The key presses that play `rec`, or a reason it cannot be played from a keyboard. */
export function keyPlan(rec: Recording): { steps: KeyStep[] } | { reason: string } {
  if (Object.keys(rec.course.tune).length || Object.keys(rec.run.tune).length || rec.tuneEvents?.length) {
    return { reason: 'it was recorded with tunables changed (a keyboard cannot move sliders)' };
  }
  if (rec.strokes?.length) return { reason: 'it has pedal strokes (the sandbox makes those)' };
  const steps: KeyStep[] = [];
  let held = new Set<string>();
  let t = 0;
  for (const [m, n] of rec.inputs) {
    const c = decode(m);
    const why = unkeyable(c);
    if (why) return { reason: `tick ${t} has ${why}` };
    const want = keysFor(c, rec.run.condition !== undefined);
    const up = [...held].filter((k) => !want.held.has(k));
    const down = [...want.held].filter((k) => !held.has(k));
    const tap = [...want.tap];
    if (up.length || down.length || tap.length) steps.push({ t, up, down, tap });
    // A tap is seen by one tick only: a run of n ticks with a tapped trick needs a tap on each.
    for (let i = 1; i < n && tap.length; i++) steps.push({ t: t + i, up: [], down: [], tap });
    held = want.held;
    t += n;
  }
  return { steps };
}

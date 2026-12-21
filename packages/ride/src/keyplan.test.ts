import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NO_TRICKS } from './tricks.ts';
import { Keys } from './input.ts';
import { keyPlan, keysFor, unkeyable } from './keyplan.ts';
import { SUPPORTED_PHYSICS } from './mountain.ts';
import { check, decode, encode, FORMAT, VERSION, type Recording } from './replay.ts';

/** Press `rec`'s key plan into the game's `Keys`, one tick at a time, and collect the controls each tick sees (as masks). */
function pressed(rec: Recording): number[] {
  const plan = keyPlan(rec);
  if ('reason' in plan) throw new Error(plan.reason);
  const keys = new Keys();
  keys.steering = rec.run.condition !== undefined;
  const out: number[] = [];
  let i = 0;
  for (let t = 0; t < rec.ticks; t++) {
    const s = plan.steps[i];
    if (s && s.t === t) {
      for (const k of s.up) keys.up(k);
      for (const k of s.down) keys.down(k);
      for (const k of s.tap) {
        keys.down(k);
        keys.up(k);
      }
      i++;
    }
    out.push(encode(keys.take()));
  }
  expect(i, 'every step pressed').toBe(plan.steps.length);
  return out;
}

const masks = (rec: Recording) => rec.inputs.flatMap(([m, n]) => Array<number>(n).fill(m));

describe('key plans', () => {
  const dir = join(import.meta.dirname, 'replays');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  const recs = files.map((f) => [f, check(JSON.parse(readFileSync(join(dir, f), 'utf8')))] as const);

  it('at least one recording can be played from a keyboard', () => {
    expect(recs.filter(([, r]) => !('reason' in keyPlan(r))).length).toBeGreaterThan(0);
  });

  for (const [f, rec] of recs) {
    const plan = keyPlan(rec);
    if ('reason' in plan) {
      it(`${f}: not from a keyboard (${plan.reason})`, () => expect(plan.reason).toMatch(/tick \d+ has|tunables|strokes/));
      continue;
    }
    it(`${f}: its key presses give back every tick's controls`, () => {
      expect(pressed(rec)).toEqual(masks(rec));
    });
  }

  it('taps a trick key that would also pump or brake, holds the rest', () => {
    const c = decode(1 | 32 | 512 | 1024 | 16); // pedal, whip, table, superman, lean forward
    expect(unkeyable(c)).toBeNull();
    const k = keysFor(c);
    expect([...k.held].sort()).toEqual(['ArrowRight', 'KeyZ']);
    expect([...k.tap].sort()).toEqual(['ArrowDown', 'Space']);
  });

  it('a tapped trick over several ticks is tapped on each of them', () => {
    const rec = { inputs: [[1, 2], [1 | 1024, 3], [1, 1]], ticks: 6, course: { now: 0, views: [], tune: {} }, run: { at: 2, tune: {} } } as unknown as Recording;
    expect(pressed(rec)).toEqual([1, 1, 1025, 1025, 1025, 1]);
  });

  it('holds sprint only while either Shift is down, and never in classic', () => {
    for (const code of ['ShiftLeft', 'ShiftRight']) {
      const keys = new Keys();
      keys.down(code);
      expect(keys.take().sprint).toBeFalsy();
      keys.steering = true;
      expect(keys.peek().sprint).toBe(true);
      expect(keys.take().sprint).toBe(true);
      keys.down(code === 'ShiftLeft' ? 'ShiftRight' : 'ShiftLeft');
      keys.up(code);
      expect(keys.take().sprint).toBe(true);
      keys.clear();
      expect(keys.take().sprint).toBeFalsy();
    }
  });

  it('replays a sprint through steering, a power stroke and a tuck, then releases it', () => {
    const keys = new Keys();
    keys.steering = true;
    const inputs: Recording['inputs'] = [];
    for (const code of ['KeyA', 'ShiftRight', 'KeyG', 'Space']) {
      keys.down(code);
      inputs.push([encode(keys.take()), 3]);
    }
    keys.up('ShiftRight');
    inputs.push([encode(keys.take()), 2]);
    const rec: Recording = {
      format: FORMAT, version: VERSION, build: 'test', recordedAt: '', rider: 'test', source: 'park', inputs, ticks: 14,
      course: { trail: 'meadow-run', physics: SUPPORTED_PHYSICS, now: 0, views: [], tune: {} },
      run: { at: 2, condition: 'bluebird', tune: {} },
    };
    expect(pressed(rec)).toEqual(masks(rec));
  });

  it('says why a bot run cannot come from a keyboard', () => {
    expect(unkeyable({ pedal: true, pump: true, brake: false, lean: 0, stroke: 0, tricks: { ...NO_TRICKS } })).toMatch(/superman/);
    expect(unkeyable({ pedal: true, pump: false, brake: true, lean: 0, stroke: 0, tricks: { ...NO_TRICKS } })).toMatch(/table/);
  });
});

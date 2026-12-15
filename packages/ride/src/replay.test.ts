import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Demo } from '@viz/core';
import { afterEach, describe, expect, it } from 'vitest';
import { STEP, TUNING, type Controls } from './bike.ts';
import { expertBot } from './bots.ts';
import { Camera } from './camera.ts';
import { buildCourse, DEMO_NOW, gradeAt } from './course.ts';
import { Digest } from './digest.ts';
import { FEEL } from './feel.ts';
import { Fx } from './fx.ts';
import { FixedStep, Keys } from './input.ts';
import { check, decode, differences, encode, Playback, Recorder, replay, type Recording } from './replay.ts';
import { Run } from './run.ts';
import { changed, set } from './tunables.ts';

const views = new Demo(DEMO_NOW).snapshot(DEMO_NOW);
const courseInput = () => ({ now: DEMO_NOW, views, tune: changed() });

/** Record `seconds` of a fresh trickster on the demo course. */
function recordTrickster(seconds: number, during?: (tick: number, rec: Recorder) => void): Recording {
  const run = new Run(buildCourse(views, DEMO_NOW), TUNING, 2);
  const rec = new Recorder({ build: 'test', rider: 'bot:trickster', source: 'simulated repos', course: courseInput(), at: 2 });
  const bot = expertBot({ pumpTerrain: true, pop: true, tricks: true });
  for (let i = 0; i < 120 * seconds && !run.over; i++) {
    during?.(i, rec);
    rec.step(run, bot(run));
  }
  return rec.recording(run);
}

/** The state hash after every tick of a headless replay. */
function hashes(rec: Recording): string[] {
  const out: string[] = [];
  replay(rec, (_, h) => out.push(h));
  return out;
}

afterEach(() => {
  // A failed test must not leave tunables changed for the next one.
  set();
});

// Each of these builds the demo course (about 1 s; a long line of jumps sized by riding them) one or more times.
describe('determinism', { timeout: 30_000 }, () => {
  const rec = recordTrickster(60);
  const plain = hashes(rec);

  it('the controls survive encoding: every combination of buttons, lean and tricks', () => {
    for (let m = 0; m < 2048; m++) {
      if ((m & 8) && (m & 16)) continue; // lean back and forward at once is not a control
      expect(encode(decode(m))).toBe(m);
    }
  });

  it('the demo course does not depend on the wall clock, and building a course twice gives the same ground bit for bit', () => {
    const ground = (now: number) => {
      const c = buildCourse(new Demo(now).snapshot(now), now);
      const d = new Digest();
      for (const x of c.ground.xs) d.num(x);
      for (const y of c.ground.ys) d.num(y);
      return d.hex();
    };
    // Ages and heat are measured from the clock the views are built at, so any one instant builds the same course...
    expect(ground(DEMO_NOW)).toBe(ground(DEMO_NOW));
    expect(ground(DEMO_NOW + 86_400_000 * 3.7)).toBe(ground(DEMO_NOW));
    // ...but the views and the course must share it: a few milliseconds between two clock readings moved the ground before.
    const skewed = buildCourse(new Demo(DEMO_NOW).snapshot(DEMO_NOW + 3), DEMO_NOW + 5);
    expect(skewed.ground.ys).not.toEqual(buildCourse(views, DEMO_NOW).ground.ys);
  }, 60_000);

  it('the same recording replays to the same state on every tick, every time', () => {
    expect(plain.length).toBe(rec.ticks);
    expect(hashes(rec)).toEqual(plain);
    expect(plain[plain.length - 1]).toBe(rec.expect!.hash);
  }, 60_000);

  it('a replay comes out exactly as the run did live', () => {
    const { outcome } = replay(rec);
    expect(outcome).toEqual(rec.expect);
    expect(differences(outcome, rec)).toEqual([]);
  }, 60_000);

  it('the frame rate does not change the run: the same ticks at 30, 60, 144 and 240 Hz and on uneven frames, with the camera and effects between frames', () => {
    const rates: (number | 'jitter')[] = [30, 60, 144, 240, 'jitter'];
    for (const hz of rates) {
      const p = new Playback(rec);
      const clock = new FixedStep();
      const camera = new Camera();
      const fx = new Fx(p.run.bike);
      const seen: string[] = [];
      let seed = 7;
      try {
        camera.snap(p.run.bike, p.course.ground.line(p.run.bike.x), 900, FEEL, gradeAt(p.course, p.run.bike.x));
        for (let frame = 0; !p.done && frame < 100_000; frame++) {
          // Uneven frames: anywhere from 1 to 40 ms, sometimes a long stall (cut to 0.1 s), from a fixed seed.
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
          const dt = hz === 'jitter' ? (seed % 97 === 0 ? 0.25 : 0.001 + (seed % 1000) * 0.000039) : 1 / hz;
          const n = clock.ticks(dt);
          for (let i = 0; i < n && p.step(); i++) seen.push(p.hash);
          const b = p.run.bike;
          fx.update(dt, b, p.next.brake);
          camera.follow(dt, b, p.course.ground.line(b.x), 900, FEEL, gradeAt(p.course, b.x));
          camera.shake(b.speed);
        }
      } finally {
        p.close();
      }
      expect(seen, `${hz} Hz`).toEqual(plain);
    }
  }, 60_000);

  it('one changed input changes the hash from that tick on, and not before', () => {
    const at = 3000;
    const edited = structuredClone(rec);
    // Split the input run that covers tick `at` and flip the pump bit on that one tick.
    const runs: [number, number][] = [];
    let t = 0;
    for (const [m, n] of rec.inputs) {
      if (at >= t && at < t + n) {
        if (at > t) runs.push([m, at - t]);
        runs.push([m ^ 2, 1]);
        if (t + n - at - 1 > 0) runs.push([m, t + n - at - 1]);
      } else runs.push([m, n]);
      t += n;
    }
    edited.inputs = runs;
    const got = hashes(check(edited));
    expect(got.slice(0, at)).toEqual(plain.slice(0, at));
    expect(got[at]).not.toBe(plain[at]);
    expect(differences(replay(edited).outcome, edited)[0]).toMatch(/^hash/);
  }, 60_000);

  it('tunables: changes made before the course was built, before the run and in the middle of it all replay, and are put back afterwards', () => {
    // Shorter steps on the lips and a grippier bike from the start; drag changed by a "slider" 10 s in.
    set({ LINE: { lip: 0.6 } });
    const course = courseInput();
    const built = buildCourse(views, DEMO_NOW);
    set({ LINE: { lip: 0.6 }, TUNING: { grip: 1.3 } });
    const run = new Run(built, TUNING, 2);
    const recorder = new Recorder({ build: 'test', rider: 'bot:trickster', source: 'simulated repos', course, at: 2 });
    const bot = expertBot({ pumpTerrain: true, pop: true, tricks: true });
    const live: string[] = [];
    for (let i = 0; i < 120 * 30 && !run.over; i++) {
      if (i === 1200) {
        TUNING.airDrag = 0.7;
        recorder.tune('TUNING', 'airDrag', 0.7);
      }
      recorder.step(run, bot(run));
      live.push(recorder.hash);
    }
    const rec = recorder.recording(run);
    set();
    expect(rec.course.tune).toEqual({ LINE: { lip: 0.6 } });
    expect(rec.run.tune).toEqual({ LINE: { lip: 0.6 }, TUNING: { grip: 1.3 } });
    expect(rec.tuneEvents).toEqual([{ t: 1200, g: 'TUNING', k: 'airDrag', v: 0.7 }]);
    expect(hashes(rec)).toEqual(live);
    expect(changed()).toEqual({});
    // Leave out the mid-run change and the replay parts from the live run at that tick.
    const without = hashes({ ...rec, tuneEvents: [] });
    expect(without.slice(0, 1200)).toEqual(live.slice(0, 1200));
    expect(without[1200]).not.toBe(live[1200]);
  }, 60_000);

  it('a tap shorter than a tick still reaches the sim on a screen faster than the sim, and a frame with no tick cannot swallow it', () => {
    const keys = new Keys();
    const clock = new FixedStep();
    const ticks: Controls[] = [];
    // 240 Hz: every other frame runs no tick. Whip goes down and up inside one frame that runs none.
    for (let frame = 0; frame < 8; frame++) {
      if (frame === 2) {
        keys.down('KeyZ');
        keys.up('KeyZ');
      }
      const n = clock.ticks(1 / 240);
      if (frame === 2) expect(n).toBe(0);
      for (let i = 0; i < n; i++) ticks.push(keys.take());
      keys.peek(); // what sound and effects read every frame
    }
    expect(ticks.filter((c) => c.tricks.whip)).toHaveLength(1);
  });

  it('the fixed step gives 120 ticks for every second of frames, whatever their length', () => {
    for (const hz of [24, 30, 60, 75, 120, 144, 165, 240, 360]) {
      const clock = new FixedStep();
      let n = 0;
      for (let i = 0; i < hz * 10; i++) n += clock.ticks(1 / hz);
      expect(Math.abs(n - 1200), `${hz} Hz`).toBeLessThanOrEqual(1);
    }
    expect(new FixedStep().ticks(5)).toBe(Math.floor(0.1 / STEP + 1e-9));
  });

  it('a key tapped on the ready or over card does not reach the first tick of the next run, and a key still held does', () => {
    const keys = new Keys();
    keys.down('KeyZ');
    keys.up('KeyZ');
    keys.down('KeyX');
    keys.forget(); // a run starts
    const c = keys.take();
    expect(c.tricks.whip).toBeFalsy();
    expect(keys.take()).toEqual(c);
    keys.up('KeyX');
    expect(keys.take()).not.toEqual(c);
  });

  it('a recording with a run of zero, negative or fractional ticks is turned away, even when the counts add up', () => {
    const good = recordTrickster(1);
    expect(() => check(good)).not.toThrow();
    for (const inputs of [[[0, 0], [1, good.ticks]], [[1, -1], [0, good.ticks + 1]], [[0, 0.5], [1, good.ticks - 0.5]], [[-1, good.ticks]], [[0.5, good.ticks]]]) {
      expect(() => check({ ...good, inputs }), JSON.stringify(inputs)).toThrow(/bad input run/);
    }
    expect(() => check({ ...good, ticks: 1.5, inputs: [[0, 1.5]] })).toThrow();
  });

  it('a recording with a missing run, or bad tunables, strokes or tunable changes, is turned away before anything is set', () => {
    const good = recordTrickster(1);
    const { run: _, ...noRun } = good;
    const bad: unknown[] = [
      noRun,
      { ...good, run: { at: 2 } },
      { ...good, run: { ...good.run, tune: { TUNING: { grip: 'x' } } } },
      { ...good, course: { ...good.course, tune: null } },
      { ...good, strokes: [[5, 1], [3, 1]] },
      { ...good, strokes: [[-1, 1]] },
      { ...good, tuneEvents: [{ t: 3, g: 'TUNING', k: 'grip', v: '1.2' }] },
      { ...good, tuneEvents: [{ t: 9, g: 'TUNING', k: 'grip', v: 1 }, { t: 3, g: 'TUNING', k: 'grip', v: 1 }] },
    ];
    for (const r of bad) expect(() => check(r), JSON.stringify({ ...(r as object), course: undefined, inputs: undefined })).toThrow();
    expect(changed()).toEqual({});
    // Names come from a file: only the tables' own names are set, never Object.prototype's.
    const sneaky = JSON.parse(JSON.stringify(good).replace('"tune":{}', '"tune":{"__proto__":{"toString":1,"constructor":2},"TUNING":{"constructor":3}}')) as Recording;
    const p = new Playback(sneaky);
    expect(p.unknown).toEqual(['__proto__.toString', '__proto__.constructor', 'TUNING.constructor']);
    p.close();
    expect(typeof ({} as { toString: unknown }).toString).toBe('function');
    expect(TUNING.constructor).toBe(Object);
    expect(() => check({ ...good, strokes: [[0, 0.5], [7, 1]], tuneEvents: [{ t: 0, g: 'TUNING', k: 'grip', v: 1.1 }, { t: 0, g: 'TUNING', k: 'airDrag', v: 0.7 }] })).not.toThrow();
  });
});

/**
 * Recorded runs (`src/replays/*.json`): each must replay exactly as it was recorded, and do what its `require` asks. Save one from the
 * game with P and drop it in the folder. After a deliberate physics change, `UPDATE_REPLAYS=1 pnpm --filter @viz/ride test` (or the
 * `replay --update` command) stores the new outcomes; `require` is kept, so a hand-written "must not crash" still guards the fix.
 */
describe('recorded runs', { timeout: 30_000 }, () => {
  const dir = join(import.meta.dirname, 'replays');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

  it('there is at least one recording to replay', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const f of files) {
    it(f, () => {
      const path = join(dir, f);
      const rec = check(JSON.parse(readFileSync(path, 'utf8')));
      const { outcome, unknown } = replay(rec);
      expect(unknown, 'tunables this build no longer has').toEqual([]);
      if (process.env.UPDATE_REPLAYS) {
        writeFileSync(path, `${JSON.stringify({ ...rec, expect: outcome }, null, 1)}\n`);
        return;
      }
      expect(differences(outcome, rec), `${f} (recorded on ${rec.build} by ${rec.rider})`).toEqual([]);
    }, 60_000);
  }
});

/**
 * Replays ride recordings headlessly, and records bots. Run with Node (it strips the types itself):
 *
 *   pnpm --filter @viz/ride replay <file.json>...             replay; print the outcome; exit 1 if it differs from the recording
 *   pnpm --filter @viz/ride replay --update <file.json>...    replay and store this build's outcome as the recording's `expect`
 *   pnpm --filter @viz/ride replay --trace 120 <file.json>    also print the bike every 120 ticks (1 s)
 *   pnpm --filter @viz/ride replay --bot trickster [--seconds 60] [--at 2] <out.json>   record a bot on the demo course
 *   pnpm --filter @viz/ride replay --bot trickster --keys <out.json>   the same bot on a keyboard at 60 Hz: a run a person could press,
 *                                                                       so the browser playtest (pnpm --filter @viz/ride playtest) can play it
 *
 * Paths are relative to where you ran the command.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Demo } from '@viz/core';
import { coastBot, expertBot, pedalBot, type Bot } from './bots.ts';
import { buildCourse, DEMO_NOW } from './course.ts';
import { check, differences, Recorder, replay, type Recording } from './replay.ts';
import { Keys } from './input.ts';
import { keysFor } from './keyplan.ts';
import { Run } from './run.ts';
import { TUNING } from './bike.ts';
import { changed } from './tunables.ts';

export const BOTS: Record<string, () => Bot> = {
  coast: () => coastBot,
  pedal: () => pedalBot,
  steady: () => expertBot({ pumpTerrain: false, pop: false }),
  pump: () => expertBot({ pumpTerrain: true, pop: false }),
  expert: () => expertBot(),
  trickster: () => expertBot({ pumpTerrain: true, pop: true, tricks: true }),
};

/**
 * Record `bot` riding the demo course from `at` for at most `seconds`, as a recording with its outcome as `expect`. With `keyboard`, the
 * bot plays the way a person on a keyboard does: it decides once a frame of that many ticks (2 is a 60 Hz screen) and its controls go
 * through keys, so pump is also superman and brake also table, exactly what the game's keyboard would send.
 */
export function recordBot(name: string, seconds = 600, at = 2, build = 'unknown', keyboard = 0): Recording {
  const make = BOTS[name];
  if (!make) throw new Error(`no bot ${name}; try ${Object.keys(BOTS).join(', ')}`);
  const views = new Demo(DEMO_NOW).snapshot(DEMO_NOW);
  const course = { now: DEMO_NOW, views, tune: changed() };
  const run = new Run(buildCourse(views, DEMO_NOW), TUNING, at);
  const rec = new Recorder({ build, rider: keyboard ? `bot:${name} on keys every ${keyboard} ticks` : `bot:${name}`, source: 'simulated repos', course, at });
  const bot = make();
  const keys = new Keys();
  for (let i = 0; i < 120 * seconds && !run.over; i++) {
    if (!keyboard) {
      rec.step(run, bot(run));
      continue;
    }
    if (i % keyboard === 0) {
      const want = keysFor(bot(run));
      for (const k of [...keys.held]) if (!want.held.has(k)) keys.up(k);
      for (const k of want.held) if (!keys.held.has(k)) keys.down(k);
      for (const k of want.tap) {
        keys.down(k);
        keys.up(k);
      }
    }
    rec.step(run, keys.take());
  }
  return rec.recording(run);
}

function gitBuild(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unknown';
  }
}

function main(argv: string[]): number {
  const base = process.env.INIT_CWD ?? process.cwd();
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    argv.splice(i, 2);
    return v;
  };
  const update = argv.includes('--update');
  argv = argv.filter((a) => a !== '--update');
  const bot = flag('--bot');
  const seconds = Number(flag('--seconds') ?? 600);
  const at = Number(flag('--at') ?? 2);
  const trace = Number(flag('--trace') ?? 0);
  const keyboard = argv.includes('--keys') ? 2 : 0;
  argv = argv.filter((a) => a !== '--keys');
  if (bot) {
    const out = argv[0];
    if (!out) throw new Error('--bot needs a file to write');
    const rec = recordBot(bot, seconds, at, gitBuild(), keyboard);
    writeFileSync(resolve(base, out), `${JSON.stringify(rec, null, 1)}\n`);
    console.log(`${out}: ${bot} ${(rec.ticks / 120).toFixed(1)} s, score ${rec.expect!.score}, ${rec.expect!.crashes} crashes, hash ${rec.expect!.hash}`);
    return 0;
  }
  if (!argv.length) {
    console.error('usage: replay [--update] [--trace <ticks>] <recording.json>... | replay --bot <name> [--seconds s] [--at m] <out.json>');
    return 2;
  }
  let failed = 0;
  for (const file of argv) {
    const path = resolve(base, file);
    const rec = check(JSON.parse(readFileSync(path, 'utf8')));
    const { outcome, unknown } = replay(rec, trace > 0 ? (t, hash, run) => {
      if (t % trace === 0) console.log(`  tick ${t} x ${run.bike.x.toFixed(2)} y ${run.bike.y.toFixed(2)} speed ${run.bike.speed.toFixed(2)} score ${run.score} crashes ${run.crashes} ${hash}`);
    } : undefined);
    if (unknown.length) console.warn(`${file}: this build has no tunable ${unknown.join(', ')}; skipped`);
    const o = outcome;
    console.log(`${file}: ${(o.ticks / 120).toFixed(1)} s, x ${o.x.toFixed(1)} m, score ${o.score}, ${o.crashes} crashes, ${o.finished ? 'finished' : o.dead ? 'out of lives' : 'stopped mid-run'}, hash ${o.hash}`);
    if (update) {
      writeFileSync(path, `${JSON.stringify({ ...rec, expect: o }, null, 1)}\n`);
      console.log('  expect updated');
      continue;
    }
    const diff = differences(o, rec);
    if (diff.length) {
      failed++;
      console.log(`  DIFFERS from the recording (recorded on ${rec.build}):\n    ${diff.join('\n    ')}`);
    } else if (rec.expect) console.log('  matches the recording bit for bit');
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));

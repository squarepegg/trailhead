/**
 * Runs the bot ladder headlessly and writes one JSON line per ride. Run with Node (it strips the types itself):
 *
 *   node sweep/run.ts                       every persona and 60 fuzzed players on every trail -> sweep/out/sweep.jsonl
 *   node sweep/run.ts --n 200 --demo-n 12 --expert-n 40 --trail a-line --trail demo+10d      course ids: the nine park trails, demo+0d, demo+10d, demo+120d
 *   node sweep/run.ts --shard 0/4 --out sweep/out/s0.jsonl      one slice of the jobs, for parallel processes
 *   node sweep/run.ts --resume              keep lines already in the file and run only the rest
 *
 * The file starts empty unless `--resume`: a result from another build must not stand in for this one.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { COURSES } from './courses.ts';
import { ride, type BotResult } from '../src/park-report.ts';
import { expertFuzzBot, expertTuning, fuzzBot, fuzzParams, PERSONAS, SKILLS, skillsBot, type FuzzParams } from './personas.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT = resolve(HERE, 'out/sweep.jsonl');

export interface Row extends Omit<BotResult, 'bot'> {
  key: string;
  kind: 'persona' | 'skills' | 'fuzz' | 'expertfuzz';
  trail: string;
  bot: string;
  seed: number;
  /** A fuzzed player's settings, or a fuzzed expert's factors on `EXPERT`. */
  params?: FuzzParams;
  factors?: Record<string, number>;
}

export interface Job {
  key: string;
  kind: Row['kind'];
  trail: string;
  bot: string;
  seed: number;
  /** A fuzzed player's settings, or a fuzzed expert's factors on `EXPERT`. */
  params?: FuzzParams;
  factors?: Record<string, number>;
}

export function jobs(courses: { id: string; fuzz: number; expertFuzz: number }[]): Job[] {
  const out: Job[] = [];
  for (const { id: trail, fuzz, expertFuzz } of courses) {
    for (const bot of PERSONAS) out.push({ key: `persona:${trail}:${bot}`, kind: 'persona', trail, bot, seed: 0 });
    for (const { bot } of SKILLS) out.push({ key: `skills:${trail}:${bot}`, kind: 'skills', trail, bot, seed: 0 });
    for (let seed = 0; seed < expertFuzz; seed++) out.push({ key: `expertfuzz:${trail}:${seed}`, kind: 'expertfuzz', trail, bot: 'expertfuzz', seed, factors: expertTuning(seed).factors });
    for (let seed = 0; seed < fuzz; seed++) out.push({ key: `fuzz:${trail}:${seed}`, kind: 'fuzz', trail, bot: 'fuzz', seed, params: fuzzParams(seed) });
  }
  return out;
}

export function main(argv: string[]): number {
  const all = (name: string) => argv.flatMap((a, i) => (a === name ? [argv[i + 1]!] : []));
  const one = (name: string, d: string) => all(name)[0] ?? d;
  const out = resolve(process.env.INIT_CWD ?? process.cwd(), one('--out', DEFAULT_OUT));
  const n = Number(one('--n', '60'));
  if (!Number.isInteger(n) || n < 0) throw new Error(`--n must be a whole number, not ${one('--n', '60')}`);
  const [shard, shards] = one('--shard', '0/1').split('/').map(Number) as [number, number];
  if (!Number.isInteger(shard) || !Number.isInteger(shards) || shards < 1 || shard < 0 || shard >= shards) throw new Error(`--shard must be i/n with 0 <= i < n, not ${one('--shard', '0/1')}`);
  const xn = Number(one('--expert-n', '40'));
  if (!Number.isInteger(xn) || xn < 0) throw new Error(`--expert-n must be a whole number, not ${one('--expert-n', '40')}`);
  const demoN = Number(one('--demo-n', '12'));
  if (!Number.isInteger(demoN) || demoN < 0) throw new Error(`--demo-n must be a whole number, not ${one('--demo-n', '12')}`);
  const ids = all('--trail');
  const unknown = ids.filter((id) => !COURSES.some((c) => c.id === id));
  if (unknown.length) throw new Error(`no course ${unknown.join(', ')}; try ${COURSES.map((c) => c.id).join(', ')}`);
  const courses = COURSES.filter((c) => !ids.length || ids.includes(c.id));

  mkdirSync(dirname(out), { recursive: true });
  const done = new Set<string>();
  if (argv.includes('--resume') && existsSync(out)) {
    for (const l of readFileSync(out, 'utf8').split('\n')) if (l) done.add((JSON.parse(l) as Row).key);
  } else writeFileSync(out, '');

  const built = new Map(courses.map((c) => [c.id, { course: c.build(), seconds: c.seconds }]));
  const t0 = Date.now();
  let count = 0;
  for (const [i, job] of jobs(courses.map((c) => ({ id: c.id, fuzz: c.fuzz(n, demoN), expertFuzz: c.expertFuzz(xn) }))).entries()) {
    if (i % shards !== shard || done.has(job.key)) continue;
    const { course, seconds } = built.get(job.trail)!;
    const make = job.params ? fuzzBot(job.params) : job.kind === 'skills' ? skillsBot(job.bot) : job.kind === 'expertfuzz' ? expertFuzzBot(job.seed) : undefined;
    const { bot: _, ...res } = ride(course, job.bot, seconds, make);
    appendFileSync(out, `${JSON.stringify({ ...job, ...res })}\n`);
    count++;
  }
  console.log(`sweep: ${count} rides in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${out}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));

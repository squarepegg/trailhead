/**
 * Runs the bot ladder headlessly and writes one JSON line per ride. Run with Node (it strips the types itself):
 *
 *   node sweep/run.ts                       every persona and 60 fuzzed players on every trail -> sweep/out/sweep.jsonl
 *   node sweep/run.ts --n 200 --trail a-line --trail crabapple
 *   node sweep/run.ts --shard 0/4 --out sweep/out/s0.jsonl      one slice of the jobs, for parallel processes
 *   node sweep/run.ts --resume              keep lines already in the file and run only the rest
 *
 * The file starts empty unless `--resume`: a result from another build must not stand in for this one.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import { buildTrail, TRAILS } from '../src/park.ts';
import { ride, type BotResult } from '../src/park-report.ts';
import { fuzzBot, fuzzParams, PERSONAS, type FuzzParams } from './personas.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_OUT = resolve(HERE, 'out/sweep.jsonl');

export interface Row extends Omit<BotResult, 'bot'> {
  key: string;
  kind: 'persona' | 'fuzz';
  trail: string;
  bot: string;
  seed: number;
  params?: FuzzParams;
}

export interface Job {
  key: string;
  kind: Row['kind'];
  trail: string;
  bot: string;
  seed: number;
  params?: FuzzParams;
}

export function jobs(trails: string[], fuzz: number): Job[] {
  const out: Job[] = [];
  for (const trail of trails) {
    for (const bot of PERSONAS) out.push({ key: `persona:${trail}:${bot}`, kind: 'persona', trail, bot, seed: 0 });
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
  const ids = all('--trail');
  const unknown = ids.filter((id) => !TRAILS.some((t) => t.id === id));
  if (unknown.length) throw new Error(`no trail ${unknown.join(', ')}; try ${TRAILS.map((t) => t.id).join(', ')}`);
  const trails = TRAILS.filter((t) => !ids.length || ids.includes(t.id));

  mkdirSync(dirname(out), { recursive: true });
  const done = new Set<string>();
  if (argv.includes('--resume') && existsSync(out)) {
    for (const l of readFileSync(out, 'utf8').split('\n')) if (l) done.add((JSON.parse(l) as Row).key);
  } else writeFileSync(out, '');

  const courses = new Map(trails.map((t) => [t.id, buildTrail(t)]));
  const t0 = Date.now();
  let count = 0;
  for (const [i, job] of jobs(trails.map((t) => t.id), n).entries()) {
    if (i % shards !== shard || done.has(job.key)) continue;
    const { bot: _, ...res } = ride(courses.get(job.trail)!, job.bot, 400, job.params ? fuzzBot(job.params) : undefined);
    appendFileSync(out, `${JSON.stringify({ ...job, ...res })}\n`);
    count++;
  }
  console.log(`sweep: ${count} rides in ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${out}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));

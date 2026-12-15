/**
 * Aggregates a sweep (sweep/run.ts) and compares it with the committed baseline. Run with Node:
 *
 *   node sweep/report.ts [file.jsonl...]    default sweep/out/sweep.jsonl; prints only what changed from sweep/baseline.json
 *   node sweep/report.ts --update           store this sweep as the new baseline (after a deliberate physics or course change)
 *   node sweep/report.ts --full             also print every table
 *
 * Also asserts the skill ladder (sweep/ladder.ts: expert out-scores coast, trickster out-scores player, on every trail), with or without
 * a baseline; `--update` refuses to store a sweep that breaks it. Exit 1 if anything changed from the baseline or there is none, or a rung breaks; the full tables always go to sweep/out/report.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEFAULT_OUT, type Row } from './run.ts';
import { ladder } from './ladder.ts';
import { diff, markdown, summarize, type Summary } from './stats.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BASELINE = resolve(HERE, 'baseline.json');
const REPORT = resolve(HERE, 'out/report.md');

export function load(files: string[]): Row[] {
  const rows = new Map<string, Row>();
  for (const f of files) for (const l of readFileSync(f, 'utf8').split('\n')) if (l) rows.set((JSON.parse(l) as Row).key, JSON.parse(l) as Row);
  return [...rows.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

export function main(argv: string[]): number {
  const files = argv.filter((a) => !a.startsWith('--')).map((f) => resolve(process.env.INIT_CWD ?? process.cwd(), f));
  const rows = load(files.length ? files : [DEFAULT_OUT]);
  const now = summarize(rows);
  mkdirSync(dirname(REPORT), { recursive: true });
  writeFileSync(REPORT, markdown(now));
  if (argv.includes('--full')) console.log(markdown(now));
  const rungs = ladder(now);
  const ladderLines = [...rungs.broken.map((l) => `LADDER BROKEN ${l}`), ...rungs.stale.map((id) => `LADDER known break ${id} no longer breaks: remove it from KNOWN_BREAKS in sweep/ladder.ts`)];
  if (argv.includes('--update')) {
    if (ladderLines.length) {
      console.log(`not updating the baseline:\n${ladderLines.map((l) => `  ${l}`).join('\n')}`);
      return 1;
    }
    writeFileSync(BASELINE, `${JSON.stringify(now, null, 1)}\n`);
    console.log(`baseline updated: ${Object.keys(now.personas).length} persona rides, ${Object.keys(now.fuzz).length} fuzzed trails`);
    return 0;
  }
  if (!existsSync(BASELINE)) {
    console.log(['no sweep/baseline.json: run with --update to create it', ...ladderLines].join('\n  '));
    return 1;
  }
  const lines = diff(JSON.parse(readFileSync(BASELINE, 'utf8')) as Summary, now);
  if (!lines.length && !ladderLines.length) {
    console.log(`sweep matches the baseline (${rows.length} rides); skill ladder holds (${rungs.known.length} known breaks)`);
    return 0;
  }
  const all = [...lines, ...ladderLines];
  console.log(`sweep has ${all.length} problems (full tables: sweep/out/report.md):\n${all.map((l) => `  ${l}`).join('\n')}`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));

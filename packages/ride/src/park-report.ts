/**
 * Measures every park trail: its profile against the real trail it is modelled on, and how each bot rides it. Run with Node:
 *
 *   node src/park-report.ts [trail-id...]
 *
 * Prints, per trail: length, descent, average and steepest 10 m pitch (game, then real), jumps, the longest flight, and per bot whether it
 * reached the bottom, its crashes and what caused them, its time, top speed and airtime.
 */
import { pathToFileURL } from 'node:url';
import { Run } from './run.ts';
import { TUNING } from './bike.ts';
import type { Bot } from './bots.ts';
import { BOTS } from './replay-cli.ts';
import { buildTrail, maxPitch, TRAILS, type Trail } from './park.ts';
import type { Course } from './course.ts';

export interface BotResult {
  bot: string;
  finished: boolean;
  crashes: number;
  causes: string[];
  /** Where each crash happened: the section's label. */
  where: string[];
  seconds: number;
  top: number;
  air: number;
  longestAir: number;
  /** Clean landings off jumps (airtime >= minAir). */
  clean: number;
  landings: number;
  /** The run's final score (distance, landing points, moves). */
  score: number;
  /** Landing points alone, and the flips in clean landings. */
  points: number;
  flips: number;
  sketchy: number;
  /** The longest run of clean landings in a row. */
  maxCombo: number;
  /** Clean landings with at least one air trick in them, and clean landings per trick id. */
  trickLandings: number;
  tricks: Record<string, number>;
}

export interface TrailNumbers {
  length: number;
  drop: number;
  avg: number;
  max: number;
  jumps: number;
}

export function numbers(c: Course): TrailNumbers {
  const s = c.stretches[0]!;
  const g = c.ground;
  const drop = g.height(s.x0) - g.height(s.x1);
  return { length: s.x1 - s.x0, drop, avg: drop / (s.x1 - s.x0), max: maxPitch(g, c.features, s.x0, s.x1), jumps: c.features.filter((f) => f.lip !== undefined).length };
}

/** One bot from the gate to the bottom (or out of lives), at most `seconds`. `make` builds the bot; by default the one called `bot`. */
export function ride(c: Course, bot: string, seconds = 400, make: () => Bot = BOTS[bot]!): BotResult {
  const run = new Run(c, TUNING, 2, 12, false);
  const b = make();
  const causes: string[] = [];
  const where: string[] = [];
  let top = 0;
  let air = 0;
  let longest = 0;
  let seq = 0;
  let landed = 0;
  let maxCombo = 0;
  let trickLandings = 0;
  const tricks: Record<string, number> = {};
  let i = 0;
  const label = (x: number) => c.stretches[0]!.sections.find((k) => x >= k.x0 && x < k.x1)?.label ?? '?';
  for (; i < 120 * seconds && !run.over; i++) {
    const x = run.bike.x;
    run.step(b(run));
    top = Math.max(top, run.bike.speed);
    if (!run.bike.grounded) air += 1 / 120;
    longest = Math.max(longest, run.bike.airTime);
    maxCombo = Math.max(maxCombo, run.bike.combo);
    if (run.bike.landings !== landed) {
      landed = run.bike.landings;
      const l = run.bike.last!;
      if (l.clean && l.tricks.length) trickLandings++;
      if (l.clean) for (const t of l.tricks) tricks[t] = (tricks[t] ?? 0) + 1;
    }
    if (run.crashSeq !== seq) {
      seq = run.crashSeq;
      causes.push(run.lastCrash ?? '?');
      where.push(label(x));
    }
  }
  return { bot, finished: run.over && !run.dead, crashes: run.crashes, causes, where, seconds: i / 120, top, air, longestAir: longest, clean: run.bike.clean, landings: run.bike.landings, score: run.score, points: run.bike.points, flips: run.bike.flips, sketchy: run.bike.sketchy, maxCombo, trickLandings, tricks };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function report(t: Trail): void {
  const c = buildTrail(t);
  const n = numbers(c);
  const r = t.real;
  console.log(`\n${t.name} (${t.grade})`);
  console.log(`  game: ${Math.round(n.length)} m, ${Math.round(n.drop)} m down, avg ${pct(n.avg)}, steepest ${pct(n.max)}, ${n.jumps} jumps`);
  console.log(`  real: ${r.length} m, ${r.drop} m down, avg ${pct(r.avg)}, steepest ${pct(r.max)}`);
  console.log(`  sections: ${c.stretches[0]!.sections.map((s) => `${s.label} ${Math.round(s.x1 - s.x0)}m ${pct(s.grade)}`).join(' | ')}`);
  for (const bot of Object.keys(BOTS)) {
    const res = ride(c, bot);
    const crashes = res.causes.map((k, i) => `${k}@${res.where[i]}`).join(', ');
    console.log(`  ${bot.padEnd(9)} ${res.finished ? 'bottom' : 'DEAD  '} crashes ${res.crashes}${crashes ? ` (${crashes})` : ''}, ${res.seconds.toFixed(0)} s, top ${res.top.toFixed(1)} m/s, air ${res.air.toFixed(1)} s, longest ${res.longestAir.toFixed(2)} s, clean ${res.clean}/${res.landings}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const ids = process.argv.slice(2);
  for (const t of TRAILS) if (ids.length === 0 || ids.includes(t.id)) report(t);
}

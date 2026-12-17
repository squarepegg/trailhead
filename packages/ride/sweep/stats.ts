import type { Row } from './run.ts';
import type { FuzzParams } from './personas.ts';

/** What the baseline keeps of one persona ride. */
export interface PersonaStat {
  finished: boolean;
  crashes: number;
  causes: string[];
  seconds: number;
  top: number;
  air: number;
  clean: number;
  landings: number;
  score: number;
  /** Landing points alone, and flips in clean landings. */
  points: number;
  flips: number;
  sketchy: number;
  maxCombo: number;
  trickLandings: number;
  /** Clean landings per trick id. */
  tricks: Record<string, number>;
}

/** What the baseline keeps of the fuzzed players on one trail. */
export interface FuzzStat {
  n: number;
  finished: number;
  /** Finished with no crash. */
  clean: number;
  /** Crashes over all the players, finished or not. */
  crashes: number;
  /** Median and best time (s) over the clean finishes, or null if none. */
  medianSeconds: number | null;
  bestSeconds: number | null;
  /** Median and best score over the clean finishes. */
  medianScore: number | null;
  bestScore: number | null;
  /** How many clean fuzzed players out-scored the `player` persona. */
  higherScoreThanPlayer: number;
  /** How many clean fuzzed players beat the `player` persona's time: many means the scripted line is not the fast one. */
  fasterThanPlayer: number;
  /** The fastest clean player's settings. */
  best: FuzzParams | null;
}

/** What the baseline keeps of the fuzzed experts (every `EXPERT` number scaled by a random factor) on one course. */
export interface ExpertFuzzStat {
  n: number;
  finished: number;
  clean: number;
  crashes: number;
  /** Crashes by cause over all the experts, sorted by name. */
  causes: Record<string, number>;
  /** Median and lowest score over the clean finishes, or null if none. */
  medianScore: number | null;
  lowestScore: number | null;
  /** How many clean fuzzed experts scored less than `steady` (the same rider with no skills): a skill should not cost points. */
  belowSteady: number;
  /** The numbers whose factor differs most between the experts that failed and those that rode clean (failed mean - clean mean), at most 3; empty if none failed. */
  blame: { param: string; failed: number; clean: number }[];
}

export interface Summary {
  personas: Record<string, PersonaStat>;
  fuzz: Record<string, FuzzStat>;
  expertFuzz: Record<string, ExpertFuzzStat>;
}

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export function summarize(rows: Row[]): Summary {
  const personas: Summary['personas'] = {};
  const rawPlayer = new Map<string, Row>();
  const byTrail = new Map<string, Row[]>();
  const experts = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.kind === 'expertfuzz') experts.set(r.trail, [...(experts.get(r.trail) ?? []), r]);
    else if (r.kind !== 'fuzz') {
      if (r.bot === 'player') rawPlayer.set(r.trail, r);
      personas[`${r.trail}:${r.bot}`] = { finished: r.finished, crashes: r.crashes, causes: r.causes, seconds: round(r.seconds), top: round(r.top, 1), air: round(r.air, 1), clean: r.clean, landings: r.landings, score: r.score, points: r.points, flips: r.flips, sketchy: r.sketchy, maxCombo: r.maxCombo, trickLandings: r.trickLandings, tricks: Object.fromEntries(Object.entries(r.tricks).sort(([a], [b]) => (a < b ? -1 : 1))) };
    } else byTrail.set(r.trail, [...(byTrail.get(r.trail) ?? []), r]);
  }
  const fuzz: Summary['fuzz'] = {};
  for (const [trail, rs] of byTrail) {
    const clean = rs.filter((r) => r.finished && r.crashes === 0).sort((a, b) => a.seconds - b.seconds || a.seed - b.seed);
    // Compare against the unrounded player time: the stored one is rounded to 0.01 s, a fuzz ride is a whole number of 1/120 s ticks.
    const player = rawPlayer.get(trail);
    const times = clean.map((r) => r.seconds);
    const scores = clean.map((r) => r.score).sort((a, b) => a - b);
    const sm = Math.floor(scores.length / 2);
    const mid = Math.floor(times.length / 2);
    fuzz[trail] = {
      n: rs.length,
      crashes: rs.reduce((a, r) => a + r.crashes, 0),
      finished: rs.filter((r) => r.finished).length,
      clean: clean.length,
      medianSeconds: times.length ? round(times.length % 2 ? times[mid]! : (times[mid - 1]! + times[mid]!) / 2) : null,
      bestSeconds: clean.length ? round(clean[0]!.seconds) : null,
      medianScore: scores.length ? (scores.length % 2 ? scores[sm]! : Math.round((scores[sm - 1]! + scores[sm]!) / 2)) : null,
      bestScore: scores.length ? scores[scores.length - 1]! : null,
      higherScoreThanPlayer: player?.finished && player.crashes === 0 ? clean.filter((r) => r.score > player.score).length : 0,
      fasterThanPlayer: player?.finished && player.crashes === 0 ? clean.filter((r) => r.seconds < player.seconds).length : 0,
      best: clean[0]?.params ?? null,
    };
  }
  const expertFuzz: Summary['expertFuzz'] = {};
  for (const [trail, rs] of experts) {
    const ok = (r: Row) => r.finished && r.crashes === 0;
    const clean = rs.filter(ok);
    const scores = clean.map((r) => r.score).sort((a, b) => a - b);
    const sm = Math.floor(scores.length / 2);
    const steady = personas[`${trail}:steady`];
    const causes: Record<string, number> = {};
    for (const r of rs) for (const c of r.causes) causes[c] = (causes[c] ?? 0) + 1;
    const failed = rs.filter((r) => !ok(r));
    const mean = (xs: Row[], k: string) => (xs.length ? xs.reduce((a, r) => a + (r.factors?.[k] ?? 1), 0) / xs.length : 1);
    const blame = failed.length && clean.length ? Object.keys(rs[0]!.factors ?? {}).map((param) => ({ param, failed: mean(failed, param), clean: mean(clean, param) })).sort((a, b) => Math.abs(b.failed - b.clean) - Math.abs(a.failed - a.clean) || (a.param < b.param ? -1 : 1)).slice(0, 3).map((x) => ({ param: x.param, failed: round(x.failed), clean: round(x.clean) })) : [];
    expertFuzz[trail] = {
      n: rs.length,
      finished: rs.filter((r) => r.finished).length,
      clean: clean.length,
      crashes: rs.reduce((a, r) => a + r.crashes, 0),
      causes: Object.fromEntries(Object.entries(causes).sort(([a], [b]) => (a < b ? -1 : 1))),
      medianScore: scores.length ? (scores.length % 2 ? scores[sm]! : Math.round((scores[sm - 1]! + scores[sm]!) / 2)) : null,
      lowestScore: scores.length ? scores[0]! : null,
      belowSteady: steady ? clean.filter((r) => r.score < steady.score).length : 0,
      blame,
    };
  }
  return { personas, fuzz, expertFuzz };
}

/** Relative change in a measurement above which a diff reports it. Rides are deterministic, so a real physics or course change moves them. */
export const DRIFT = 0.02;
const moved = (a: number, b: number) => Math.abs(a - b) > DRIFT * Math.max(Math.abs(a), 0.5);

/** What changed from `base` to `now`, one line each; empty if nothing did. Only changes are listed, so a clean run prints nothing. */
export function diff(base: Summary, now: Summary): string[] {
  const out: string[] = [];
  for (const k of Object.keys(base.personas)) if (!(k in now.personas)) out.push(`${k}: gone`);
  for (const [k, n] of Object.entries(now.personas)) {
    const b = base.personas[k];
    if (!b) {
      out.push(`${k}: new`);
      continue;
    }
    const d: string[] = [];
    if (b.finished !== n.finished) d.push(`${b.finished ? 'bottom' : 'DEAD'} -> ${n.finished ? 'bottom' : 'DEAD'}`);
    if (b.crashes !== n.crashes || b.causes.join() !== n.causes.join()) d.push(`crashes ${b.crashes} [${b.causes}] -> ${n.crashes} [${n.causes}]`);
    if (b.clean !== n.clean || b.landings !== n.landings) d.push(`clean ${b.clean}/${b.landings} -> ${n.clean}/${n.landings}`);
    if (b.points !== n.points || b.flips !== n.flips) d.push(`landing points ${b.points} -> ${n.points}; flips ${b.flips} -> ${n.flips}`);
    if (b.sketchy !== n.sketchy) d.push(`sketchy ${b.sketchy} -> ${n.sketchy}`);
    if (b.maxCombo !== n.maxCombo) d.push(`best combo ${b.maxCombo} -> ${n.maxCombo}`);
    if (b.trickLandings !== n.trickLandings || JSON.stringify(b.tricks) !== JSON.stringify(n.tricks)) d.push(`trick landings ${b.trickLandings} ${JSON.stringify(b.tricks)} -> ${n.trickLandings} ${JSON.stringify(n.tricks)}`);
    for (const f of ['seconds', 'top', 'air', 'score'] as const) if (moved(b[f], n[f])) d.push(`${f} ${b[f]} -> ${n[f]}`);
    if (d.length) out.push(`${k}: ${d.join('; ')}`);
  }
  for (const k of Object.keys(base.fuzz)) if (!(k in now.fuzz)) out.push(`fuzz ${k}: gone`);
  for (const [k, n] of Object.entries(now.fuzz)) {
    const b = base.fuzz[k];
    if (!b) {
      out.push(`fuzz ${k}: new`);
      continue;
    }
    if (b.n !== n.n) {
      out.push(`fuzz ${k}: ${b.n} players in the baseline, ${n.n} now; not compared (rerun with --n ${b.n})`);
      continue;
    }
    const d: string[] = [];
    if (b.finished !== n.finished) d.push(`finished ${b.finished}/${b.n} -> ${n.finished}/${n.n}`);
    if (b.clean !== n.clean) d.push(`clean ${b.clean}/${b.n} -> ${n.clean}/${n.n}`);
    if (b.crashes !== n.crashes) d.push(`crashes ${b.crashes} -> ${n.crashes}`);
    if (b.fasterThanPlayer !== n.fasterThanPlayer) d.push(`faster than the player persona ${b.fasterThanPlayer} -> ${n.fasterThanPlayer}`);
    if (b.higherScoreThanPlayer !== n.higherScoreThanPlayer) d.push(`out-scoring the player persona ${b.higherScoreThanPlayer} -> ${n.higherScoreThanPlayer}`);
    for (const f of ['medianSeconds', 'bestSeconds', 'medianScore', 'bestScore'] as const) {
      if ((b[f] === null) !== (n[f] === null) || (b[f] !== null && n[f] !== null && moved(b[f], n[f]))) d.push(`${f} ${b[f]} -> ${n[f]}`);
    }
    if (d.length) out.push(`fuzz ${k}: ${d.join('; ')}`);
  }
  for (const k of Object.keys(base.expertFuzz ?? {})) if (!(k in now.expertFuzz)) out.push(`expert fuzz ${k}: gone`);
  for (const [k, n] of Object.entries(now.expertFuzz)) {
    const b = base.expertFuzz?.[k];
    if (!b) {
      out.push(`expert fuzz ${k}: new`);
      continue;
    }
    if (b.n !== n.n) {
      out.push(`expert fuzz ${k}: ${b.n} experts in the baseline, ${n.n} now; not compared (rerun with --expert-n ${b.n})`);
      continue;
    }
    const d: string[] = [];
    if (b.finished !== n.finished) d.push(`finished ${b.finished}/${b.n} -> ${n.finished}/${n.n}`);
    if (b.clean !== n.clean) d.push(`clean ${b.clean}/${b.n} -> ${n.clean}/${n.n}`);
    if (b.crashes !== n.crashes || JSON.stringify(b.causes) !== JSON.stringify(n.causes)) d.push(`crashes ${b.crashes} ${JSON.stringify(b.causes)} -> ${n.crashes} ${JSON.stringify(n.causes)}`);
    if (b.belowSteady !== n.belowSteady) d.push(`below steady ${b.belowSteady} -> ${n.belowSteady}`);
    for (const f of ['medianScore', 'lowestScore'] as const) {
      if ((b[f] === null) !== (n[f] === null) || (b[f] !== null && n[f] !== null && moved(b[f], n[f]))) d.push(`${f} ${b[f]} -> ${n[f]}`);
    }
    if (d.length) out.push(`expert fuzz ${k}: ${d.join('; ')}`);
  }
  return out;
}

/** The whole summary as Markdown tables, for sweep/out/report.md. */
export function markdown(s: Summary): string {
  const lines = ['# Sweep report', '', '## Personas', '', '| trail:bot | result | crashes | s | top m/s | air s | clean | score | combo | trick landings |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const [k, p] of Object.entries(s.personas)) {
    lines.push(`| ${k} | ${p.finished ? 'bottom' : 'DEAD'} | ${p.crashes}${p.causes.length ? ` (${p.causes.join(', ')})` : ''} | ${p.seconds} | ${p.top} | ${p.air} | ${p.clean}/${p.landings} | ${p.score} | ${p.maxCombo} | ${p.trickLandings} ${Object.entries(p.tricks).map(([k, v]) => `${k}:${v}`).join(' ')} |`);
  }
  lines.push('', '## Fuzzed players', '', '| trail | n | finished | clean | crashes | median s | best s | faster than player | median score | best score | higher score than player | best settings |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [k, f] of Object.entries(s.fuzz)) {
    lines.push(`| ${k} | ${f.n} | ${f.finished} | ${f.clean} | ${f.crashes} | ${f.medianSeconds ?? '-'} | ${f.bestSeconds ?? '-'} | ${f.fasterThanPlayer} | ${f.medianScore ?? '-'} | ${f.bestScore ?? '-'} | ${f.higherScoreThanPlayer} | ${f.best ? JSON.stringify(f.best) : '-'} |`);
  }
  lines.push('', '## Fuzzed experts (every EXPERT number scaled by 0.7 to 1.3)', '', '| course | n | finished | clean | crashes | below steady | median score | lowest score | blame (mean factor, failed vs clean) |', '|---|---|---|---|---|---|---|---|---|');
  for (const [k, f] of Object.entries(s.expertFuzz)) {
    lines.push(`| ${k} | ${f.n} | ${f.finished} | ${f.clean} | ${f.crashes}${Object.keys(f.causes).length ? ` ${JSON.stringify(f.causes)}` : ''} | ${f.belowSteady} | ${f.medianScore ?? '-'} | ${f.lowestScore ?? '-'} | ${f.blame.map((x) => `${x.param} ${x.failed} vs ${x.clean}`).join(', ') || '-'} |`);
  }
  return `${lines.join('\n')}\n`;
}

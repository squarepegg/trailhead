import type { Habit } from '../src/thumb.ts';

/** What the model says while riding, and what it decides to do next. */
export interface Beat extends Move { t: number; section: string }
/** What it says after the finish. Scores are 1 to 10. */
export interface Debrief {
  fun: number; wow: number; again: number; frustration: number;
  best: string; dull: string; unfair: string; change: string; friend: string;
}
export interface Facts { time: number; finished: boolean; crashes: string[]; airs: number[]; topKmh: number }
export interface Ride { player: string; trail: string; order: number; chosen: boolean; beats: Beat[]; debrief: Debrief; facts: Facts }
export interface Exit { player: string; left: number; reason: string; ranking: string[] }

export interface Move { aim: number; habit: Habit; trick?: 'whip' | 'table' | 'barspin'; pulse: number; say: string }
const DO: Record<string, Habit> = { cruise: 'steer', jump: 'pop', tuck: 'tuck', brake: 'brake', sprint: 'sprint' };
const TRICKS = ['whip', 'table', 'barspin'] as const;

function clamp(x: unknown, min: number, max: number, otherwise: number): number {
  return typeof x === 'number' && Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : otherwise;
}
const text = (x: unknown) => typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 400) : '';

/** The first JSON object in a reply. Models like to talk around it. */
export function reply(raw: string): Record<string, unknown> {
  const start = raw.indexOf('{'), end = raw.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`No JSON in the reply: ${raw.slice(0, 200)}`);
  const value: unknown = JSON.parse(raw.slice(start, end + 1));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a JSON object');
  return value as Record<string, unknown>;
}

export function readMove(raw: string): Move {
  const r = reply(raw);
  return { aim: clamp(r.aim, -1, 1, 0), habit: typeof r.do === 'string' && Object.hasOwn(DO, r.do) ? DO[r.do]! : 'steer',
    trick: TRICKS.find(t => t === r.trick),
    pulse: Math.round(clamp(r.feel, -3, 3, 0)), say: text(r.say) };
}

export function readDebrief(raw: string): Debrief {
  const r = reply(raw);
  const score = (key: string) => {
    if (typeof r[key] !== 'number') throw new Error(`No ${key} score`);
    return clamp(r[key], 1, 10, 1);
  };
  return { fun: score('fun'), wow: score('wow'), again: score('again'), frustration: score('frustration'),
    best: text(r.best), dull: text(r.dull), unfair: text(r.unfair), change: text(r.change), friend: text(r.friend) };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A player who cannot tell the trail known to be flat from the one known to be fun has nothing to say about the others. */
export function calibrated(rides: readonly Ride[], player: string, good: string, flat: string): boolean {
  const first = (trail: string) => rides.find(r => r.player === player && r.trail === trail && !r.chosen)?.debrief;
  const a = first(good), b = first(flat);
  return !!a && !!b && a.fun > b.fun && a.again > b.again;
}

/** The longest run of beats without a good feeling, in seconds: where a person would look up from the phone. */
export function flatSpell(beats: readonly Pick<Beat, 'pulse' | 't' | 'section'>[]): { from: number; to: number; section: string } | undefined {
  let best: { from: number; to: number; section: string } | undefined, from: typeof beats[number] | undefined;
  for (const b of beats) {
    if (b.pulse > 0) { from = undefined; continue; }
    from ??= b;
    if (!best || b.t - from.t > best.to - best.from) best = { from: from.t, to: b.t, section: from.section };
  }
  return best;
}

export interface Session { model: string; when: string; good: string; flat: string; rides: Ride[]; exits: Exit[] }

export function report({ model, when, good, flat, rides, exits }: Session): string {
  const players = [...new Set(rides.map(r => r.player))], trails = [...new Set(rides.map(r => r.trail))];
  const trusted = players.filter(p => calibrated(rides, p, good, flat));
  const out = [`# Model playtest · ${when}`, '',
    `${model} played ${rides.length} rides across ${players.length} ${players.length === 1 ? 'persona' : 'personas'}. It saw pairs of phone frames every few seconds and chose how simulated thumbs should ride.`,
    '', '**These are simulated feelings. They can point at a dull stretch or an unfair crash. They cannot show that a person has fun.**', '',
    '## Reference check', '',
    ...players.map(p => `- ${p}: ${trusted.includes(p) ? `passed — rated ${good} higher than ${flat} for fun and wanting another go` : `did not pass — inspect these scores and notes as exploratory only`}`)];
  const kept = trusted.length ? rides.filter(r => trusted.includes(r.player)) : rides;
  out.push('', '## Trails', '', '| Trail | Fun | Wow | Wants another go | Frustration | Rode it again by choice | Crashes a ride | Longest air | Longest flat spell |', '|---|---|---|---|---|---|---|---|---|');
  for (const trail of trails) {
    const all = kept.filter(r => r.trail === trail);
    if (!all.length) continue;
    const first = all.filter(r => !r.chosen);
    const score = (key: 'fun' | 'wow' | 'again' | 'frustration') => median((first.length ? first : all).map(r => r.debrief[key]));
    const spell = all.map(r => flatSpell(r.beats)).filter(s => !!s).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
    out.push(`| ${trail} | ${score('fun')} | ${score('wow')} | ${score('again')} | ${score('frustration')} | ${all.filter(r => r.chosen).length} | ${mean(all.map(r => r.facts.crashes.length)).toFixed(1)} | ${Math.max(0, ...all.flatMap(r => r.facts.airs)).toFixed(1)} s | ${spell ? `${(spell.to - spell.from).toFixed(0)} s, ${spell.section}` : 'none'} |`);
  }
  out.push('', 'Scores are medians of first rides, 1 to 10. "By choice" counts rides taken when the player could have stopped.', '', '## How each stretch felt', '');
  for (const trail of trails) {
    const beats = kept.filter(r => r.trail === trail).flatMap(r => r.beats);
    if (!beats.length) continue;
    const sections = [...new Set(beats.map(b => b.section))];
    out.push(`**${trail}** · ${sections.map(s => {
      const m = mean(beats.filter(b => b.section === s).map(b => b.pulse));
      return `${s} ${m >= 0 ? '+' : '−'}${Math.abs(m).toFixed(1)}`;
    }).join(' → ')}`, '');
  }
  out.push('From −3 (hated it) to +3 (yelled).', '', '## In their words', '');
  for (const r of kept) {
    out.push(`### ${r.trail} · ${r.player}${r.chosen ? ' · chose to ride it again' : ''}`, '',
      `${r.facts.finished ? `Finished in ${r.facts.time.toFixed(1)} s` : 'Did not finish'} · ${r.facts.crashes.length ? r.facts.crashes.join(', ') : 'no crashes'} · ${r.facts.topKmh} km/h`, '',
      ...([['Best', r.debrief.best], ['Dull', r.debrief.dull], ['Unfair', r.debrief.unfair], ['Would change', r.debrief.change], ['To a friend', r.debrief.friend]] as const)
        .filter(([, v]) => v).map(([k, v]) => `- **${k}:** ${v}`),
      ...r.beats.filter(b => b.say && Math.abs(b.pulse) >= 2).slice(0, 6).map(b => `- ${b.t.toFixed(0)} s, ${b.section} (${b.pulse > 0 ? '+' : '−'}${Math.abs(b.pulse)}): “${b.say}”`), '');
  }
  out.push('## Why they stopped', '', ...exits.map(e => `- ${e.player}${trusted.includes(e.player) ? '' : ' (reference check failed)'}, after ${e.left} rides: ${e.reason} Ranked: ${e.ranking.join(' > ')}.`), '');
  return out.join('\n');
}

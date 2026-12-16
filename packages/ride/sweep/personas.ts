import { EXPERT, expertBot, PLAYER, playerBot, type Bot, type Skills, type Tuning } from '../src/bots.ts';
import { BOTS } from '../src/replay-cli.ts';

/** The scripted riders, one run each per trail: they are deterministic, so repeating one adds nothing. */
export const PERSONAS: string[] = Object.keys(BOTS);

/**
 * Every combination of `expertBot`'s skills (pump terrain, pop lips and logs, tricks): all eight, since that is the whole space, and a
 * rider with more skills should not score less. Named `skills/pump+pop+tricks`, `skills/none`.
 */
export const SKILLS: { bot: string; skills: Skills }[] = [0, 1, 2, 3, 4, 5, 6, 7].map((m) => {
  const skills = { pumpTerrain: !!(m & 1), pop: !!(m & 2), tricks: !!(m & 4) };
  const on = [skills.pumpTerrain && 'pump', skills.pop && 'pop', skills.tricks && 'tricks'].filter(Boolean);
  return { bot: `skills/${on.join('+') || 'none'}`, skills };
});

export const skillsBot = (bot: string): (() => Bot) => () => expertBot(SKILLS.find((s) => s.bot === bot)!.skills);

export type FuzzParams = { brakeRange: number; over: number; pumpFrom: number; pumpTo: number };

/** Small seeded generator (mulberry32): the same seed gives the same riders on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A random `playerBot`: how far out it starts braking, how much speed over a lip's design it tolerates, and when it holds and lets go
 * of pump before the lip. The ranges bracket `PLAYER` and the sloppy variants (`late-pump`, `early-pump`, `no-brake`), so the fuzz
 * covers the people who play it a little wrong as well as the ones who play it right.
 */
export function fuzzParams(seed: number): FuzzParams {
  const r = rng(seed * 7919 + 1);
  const q = (lo: number, hi: number) => Math.round((lo + r() * (hi - lo)) * 10) / 10;
  const pumpFrom = q(0, 20);
  return { brakeRange: q(0, 2 * PLAYER.brakeRange), over: q(-1, 5), pumpFrom, pumpTo: q(-2, pumpFrom) };
}

/** How far a fuzzed expert's numbers stray from `EXPERT`: each is scaled by a factor in 1 +- this. */
export const EXPERT_SPREAD = 0.3;

/**
 * A random `expertBot`: every number in `EXPERT` scaled by its own factor in 1 +- `EXPERT_SPREAD` (so a tuned value that only works in a
 * narrow band shows up as a failing player), `popRelease` kept inside `popWindow`. Returns the tuning and the factors (for the blame table).
 */
export function expertTuning(seed: number): { tuning: Tuning; factors: Record<string, number> } {
  const r = rng(seed * 104729 + 3);
  const tuning = { ...EXPERT } as Tuning;
  const factors: Record<string, number> = {};
  for (const key of Object.keys(EXPERT) as (keyof Tuning)[]) {
    const f = Math.round((1 - EXPERT_SPREAD + 2 * EXPERT_SPREAD * r()) * 100) / 100;
    factors[key] = f;
    tuning[key] = Math.round(EXPERT[key] * f * 1000) / 1000;
  }
  if (tuning.popRelease > tuning.popWindow - 0.05) {
    tuning.popRelease = Math.round((tuning.popWindow - 0.05) * 1000) / 1000;
    // The factor is what was ridden, so the blame table reads the setting the bot used.
    factors.popRelease = Math.round((tuning.popRelease / EXPERT.popRelease) * 100) / 100;
  }
  return { tuning, factors };
}

/** With every skill on, so that every number in `EXPERT` (the manual's too) can change what it does. */
export const expertFuzzBot = (seed: number): (() => Bot) => () => expertBot({ pumpTerrain: true, pop: true, tricks: true }, undefined, expertTuning(seed).tuning);

export const fuzzBot = (p: FuzzParams): (() => Bot) => () => playerBot(p);

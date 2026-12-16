import { expertBot, type Bot, type Skills } from './bots.ts';
import type { Course } from './course.ts';
import { exp } from './fmath.ts';
import type { Run } from './run.ts';

/** A repo's rider: a bot on its own bike through the real sim, so it brakes, pumps, crashes and respawns as a player would. */
export interface Rival {
  name: string;
  hue: number;
  heat: number;
  /** Position and speed of its bike, kept in step with `run.bike` for the views and the ranking. */
  x: number;
  speed: number;
  /** Its own run on the same course (no rivals of its own). */
  run: Run;
  bot: Bot;
}

export const RIVAL = {
  /** A repo's skill is 1 - exp(-heat / heatScale), 0 (cold) to 1 (hot). */
  heatScale: 6,
  /** Nerve (`Skills.nerve`, m/s over a lip's design speed it lets through before braking) runs from `nerveMin` at skill 0 to `nerveMax` at skill 1. Bots at -4 finish 16% slower than at 0; at 6 they crash. */
  nerveMin: -4,
  nerveMax: 3,
  /** Skill from which a rival also pumps terrain and pops lips and logs. */
  proFrom: 0.4,
  /** Head start of the weakest rival, and the gap between rivals, in metres. */
  firstGap: 10,
  spacing: 5,
  /** Rivals take any number of crashes: a fall costs them the time it takes to get back to speed. */
  lives: 999,
} as const;

export function skillOf(heat: number): number {
  return 1 - exp(-Math.max(0, heat) / RIVAL.heatScale);
}

/** What a repo's rider can do, from its heat. */
export function skillsFor(heat: number): Skills {
  const s = skillOf(heat);
  const pro = s >= RIVAL.proFrom;
  return { pumpTerrain: pro, pop: pro, nerve: RIVAL.nerveMin + (RIVAL.nerveMax - RIVAL.nerveMin) * s };
}

/** Where each stretch's rider starts: ahead of the player, the most skilled furthest, so there is something to chase from the first second. */
export function rivalStarts(course: Course): number[] {
  const skill = course.stretches.map((s) => skillOf(s.view.heat));
  const order = [...skill.keys()].sort((a, b) => skill[a]! - skill[b]! || a - b);
  return skill.map((_, i) => RIVAL.firstGap + RIVAL.spacing * order.indexOf(i));
}

export function makeRival(course: Course, i: number, run: Run): Rival {
  const v = course.stretches[i]!.view;
  return { name: v.name, hue: v.hue, heat: v.heat, x: run.bike.x, speed: run.bike.speed, run, bot: expertBot(skillsFor(v.heat)) };
}

/** Ride every rival one tick. */
export function stepRivals(rivals: readonly Rival[], dt: number): void {
  for (const r of rivals) {
    r.run.step(r.bot(r.run), dt);
    r.x = r.run.bike.x;
    r.speed = r.run.bike.speed;
  }
}

/**
 * Rivals the player is now ahead of that they were behind: score for passing. A rival that fell back to its checkpoint did not get
 * passed: only one that kept moving forward counts.
 */
export function passed(prevX: number, x: number, rivals: readonly Rival[], rivalsPrevX: readonly number[]): number {
  let n = 0;
  rivals.forEach((r, i) => {
    if (rivalsPrevX[i]! > prevX && r.x <= x && r.x >= rivalsPrevX[i]!) n++;
  });
  return n;
}

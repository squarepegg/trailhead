import { expertBot, type Bot, type Skills } from './bots.ts';
import type { Course } from './course.ts';
import type { ProjectView } from '@viz/core';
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
  /** Nerve (`Skills.nerve`, m/s over a lip's design speed it lets through before braking) runs from `nerveMin` at skill 0 to `nerveMax` at skill 1. On the steep one-line course, bots below -1 stall at a lip and crash back to a checkpoint for ever; at 6 they crash. */
  nerveMin: -1,
  nerveMax: 3,
  /** Skill from which a rival also pumps terrain and pops lips and logs. */
  proFrom: 0.25,
  /** Skill from which a rival also does tricks, on every fourth landing at first and every second at skill 1: a rider who does them off every jump beats the whole field. */
  trickFrom: 0.5,
  /** Rivals start beside the player (so the ranking is a score at the same distance), the most skilled furthest back, this many metres apart. */
  spacing: 1.5,
  /** Rivals take any number of crashes: a fall costs them the time it takes to get back to speed. */
  lives: 999,
} as const;

/**
 * A repo's skill among the repos on this course, 0 (the coldest) to 1 (the hottest), from heat. It is relative so the field is spread
 * from a rider who rolls it safe to one who does tricks off every jump, however warm the repos are.
 */
export function skillOf(heat: number, heats: readonly number[]): number {
  const lo = Math.min(...heats);
  const hi = Math.max(...heats);
  return hi > lo ? (heat - lo) / (hi - lo) : 0.5;
}

/** What a rider of skill `s` (0 to 1) can do: bolder with it, pumps and pops from `proFrom`, and tricks from `trickFrom` on 1 landing in 4 up to 1 in 2. */
export function skillsFor(s: number): Skills {
  const pro = s >= RIVAL.proFrom;
  const trick = s >= RIVAL.trickFrom;
  return {
    pumpTerrain: pro,
    pop: pro,
    nerve: RIVAL.nerveMin + (RIVAL.nerveMax - RIVAL.nerveMin) * s,
    ...(trick ? { tricks: true, trickEvery: Math.round(4 - 2 * ((s - RIVAL.trickFrom) / (1 - RIVAL.trickFrom))) } : {}),
  };
}

/** Where each stretch's rider starts, as metres ahead of the player: level with it, the least skilled furthest forward. */
export function rivalStarts(course: Course): number[] {
  const heats = riders(course).map((v) => v.heat);
  const skill = heats.map((h) => skillOf(h, heats));
  const order = [...skill.keys()].sort((a, b) => skill[a]! - skill[b]! || a - b);
  return skill.map((_, i) => RIVAL.spacing * (skill.length - 1 - order.indexOf(i)));
}

/** The repos that race the player: the course's field if it has one, else one per stretch. */
export function riders(course: Course): ProjectView[] {
  return course.field ?? course.stretches.map((s) => s.view);
}

export function makeRival(course: Course, i: number, run: Run): Rival {
  const all = riders(course);
  const v = all[i]!;
  return { name: v.name, hue: v.hue, heat: v.heat, x: run.bike.x, speed: run.bike.speed, run, bot: expertBot(skillsFor(skillOf(v.heat, all.map((q) => q.heat)))) };
}

/** Ride every rival one tick. */
export function stepRivals(rivals: readonly Rival[], dt: number): void {
  for (const r of rivals) {
    r.run.step(r.bot(r.run), dt);
    r.x = r.run.bike.x;
    r.speed = r.run.bike.speed;
  }
}

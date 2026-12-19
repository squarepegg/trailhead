import { expertBot, type Skills } from './bots.ts';
import type { Controls } from './bike.ts';
import type { Course } from './course.ts';
import { linesFor } from './lines.ts';
import type { ProjectView } from '@viz/core';
import type { Run } from './run.ts';
import { rivalPace, rushBot } from './rush.ts';
import { wildControls } from './wild.ts';

/** Downhill grid, quickest chaser nearest the player. Classic rides use repo heat instead. */
export const CREW = [
  { name: 'Racer', hue: 4, skill: 1, bio: 'Brakes late, cuts inside and pumps the rollers.' },
  { name: 'Local', hue: 146, skill: 0.8, bio: 'Finds the shortcuts. Follow the green jersey at a fork.' },
  { name: 'Sender', hue: 32, skill: 0.6, bio: 'Pops the tables and risks the big transfers.' },
  { name: 'Technician', hue: 201, skill: 0.4, bio: 'Light over roots, steady on wet rock.' },
  { name: 'Stylist', hue: 292, skill: 0, bio: 'Trades seconds for whips and barspins.' },
] as const;

const spacing = 2.5;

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
  bot: (run: Run, player?: Run) => Controls;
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
  if (course.activity?.kind === 'league') return riders(course).map(() => 0);
  if (course.trail?.downhill) return riders(course).map((_, i) => spacing * (i + 1));
  const heats = riders(course).map((v) => v.heat);
  const skill = heats.map((h) => skillOf(h, heats));
  const order = [...skill.keys()].sort((a, b) => skill[a]! - skill[b]! || a - b);
  return skill.map((_, i) => RIVAL.spacing * (skill.length - 1 - order.indexOf(i)));
}

/** The repos that race the player: the course's field if it has one, else one per stretch. */
export function riders(course: Course): ProjectView[] {
  return course.field ?? course.stretches.map((s) => s.view);
}

/** Regroup using the same controls as the player. Keep the run-in and
 * landing intact: checking speed on a jump face can strand a rider in a pit. */
function crewBot(i: number, run: Run, party: boolean, tactic = 0): Rival['bot'] {
  const rider = CREW[i]!;
  const trail = run.rush!.trail;
  const technical = rider.name === 'Technician' && trail.track?.roots;
  const pace = technical ? 14.75 : rivalPace(trail, rider.skill);
  // On a group lap, still take the side jumps but scrub the tables.
  // Changing from pop to scrub halfway up the face can miss the catch.
  const style = party && rider.name === 'Sender' ? undefined : rider.name;
  // Stagger the field across the start instead of hiding the approach
  // behind a single-file train. Riders steer back together at hazards.
  const line = (i % 2 ? 1 : -1) * (i < 2 ? 1.05 : .55) * (trail.track?.natural ? .32 : 1);
  if (trail.wild && !run.crashes) run.rush!.offset = line;
  const ride = trail.wild ? (lap: Run) => wildControls(lap, pace, line, style === 'Local') :
    rushBot(pace + tactic * 1.5, tactic > 0 ? 'Racer' : tactic < 0 ? 'Technician' : style);
  const lines = !tactic && (rider.name === 'Local' || rider.name === 'Sender')
    ? linesFor(trail, run.course.plan, run.event).filter(l => rider.name === 'Local'
      ? l.kind === 'chute' || l.kind === 'transfer' || l.kind === 'log'
      : l.kind === 'transfer' || l.kind === 'drop' || l.kind === 'triple' || l.kind === 'rock' || l.kind === 'kicker')
    : [];
  const retry = rushBot(15);
  const chase = party ? rushBot(17) : null;
  const gap = spacing * (i + 1);
  return (lap, player) => {
    // A failed gamble costs a respawn. Take the regular line on the retry
    // rather than repeating the same mistake from the same checkpoint.
    const b = lap.bike;
    const lead = player ? b.x - player.bike.x - gap : 0;
    const bot = chase && lead < -3 ? chase : lap.crashes ? retry : ride;
    const c = bot(lap);
    if (bot === ride && b.grounded) {
      for (const line of lines) {
        if (b.x < line.x0 - 16 || b.x >= line.x1) continue;
        const r = lap.rush!;
        const steer = line.d - r.offset - r.heading * 4;
        c.steer = steer < -0.06 ? -1 : steer > 0.06 ? 1 : 0;
        // Load the wall, then extend while the bank still pushes back.
        if (line.kind === 'chute') c.pump = b.x < line.x0;
        // Pop a bike length or two before the log rather than striking it.
        if (line.kind === 'log' && b.x >= line.x0 - 2) c.pump = b.x < line.lip - 3;
        break;
      }
    }
    if (player && lead > 2 && b.grounded && !lap.rush!.takeoff) {
      const jump = lap.course.features.find(f => f.lip !== undefined && b.x < f.x1);
      const approach = jump ? jump.x0 - b.x : Infinity;
      if (approach > 22) {
        c.pedal = false;
        const pace = player.rush!.wipeout ? 0 : player.bike.speed;
        const reserve = approach < 65 ? 12 : 3;
        if (b.speed > Math.max(reserve, pace - lead * 0.5)) c.brake = true;
      }
    }
    return c;
  };
}

export function makeRival(course: Course, i: number, run: Run, party = false): Rival {
  const all = riders(course);
  const v = all[i]!;
  const heat = course.activity?.kind === 'league' ? course.activity.league : undefined;
  // Tournament seeds change the order; a returning local keeps their own skills.
  const role = heat ? heat.grid[i < heat.grid.indexOf(0) ? i : i + 1]! - 1 : i;
  const bot = run.rush ? crewBot(heat ? role % CREW.length : role, run, party, heat?.tactics[role])
    : expertBot(skillsFor(skillOf(v.heat, all.map(q => q.heat))));
  return { name: v.name, hue: v.hue, heat: v.heat, x: run.bike.x, speed: run.bike.speed, run, bot };
}

/** Ride every rival one tick. */
export function stepRivals(rivals: readonly Rival[], dt: number, player?: Run): void {
  for (const r of rivals) {
    if (r.run.over) continue;
    r.run.step(r.bot(r.run, player), dt);
    r.x = r.run.bike.x;
    r.speed = r.run.bike.speed;
  }
}

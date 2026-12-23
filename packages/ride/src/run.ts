import { Bike, NO_INPUT, STEP, TUNING, type Controls, type Tuning } from './bike.ts';
import type { Course } from './course.ts';
import { Digest } from './digest.ts';
import { FORKS } from './forks.ts';
import type { Feature } from './ground.ts';
import { MoveTracker } from './moves.ts';
import { exposure, RUSH, Rush } from './rush.ts';
import { cliffSide } from './tread.ts';
import type { Condition, CrewEvent } from './mountain.ts';
import { Flow } from './flow.ts';
import { Freestyle } from './freestyle.ts';
import { schoolTick } from './school-tick.ts';
import { leagueHold, leagueRank, leagueStart, leagueStep } from './league.ts';
import { bikeHandling, bikeTuning, type Setup } from './bikes.ts';
import { isContest, type Activity, type SessionMode } from './activity.ts';
import { makeRival, RIVAL, rivalStarts, riders, stepRivals, type Rival } from './rivals.ts';

export const RUN = {
  distScore: 0.1,
  /** Speed after a respawn. */
  respawnSpeed: 9,
  /** Falling this far below the surface is a crash (pits). */
  fallDepth: 12,
  /** Sinking this far below the line across a pit (a gap you did not clear) is a crash. */
  pitDepth: 3.5,
  /** Rolling slower than this (m/s) for this long (s) is a stall: you ran out of speed in a hole or on a face. */
  stallSpeed: 1,
  stallTime: 1.5,
  /** Crashes you can take: each costs a life and a respawn, the last one ends the run. */
  lives: 3,
} as const;

/** One ride over a course: the bike, the rivals, checkpoints and the score. Pure: no DOM, no clock. */
export class Run {
  readonly course: Course;
  #merge = 0;
  get line(): Course { return this.#merge ? this.course.detour! : this.course; }

  #switchLine(merge: number): void {
    this.#merge = merge;
    const line = this.line;
    this.bike.ground = line.ground;
    this.rush!.trail = line.trail!;
  }
  readonly bike: Bike;
  readonly rush: Rush | null;
  readonly condition: Condition;
  readonly practice: boolean;
  readonly party: boolean;
  readonly event?: CrewEvent;
  readonly flow = new Flow();
  readonly freestyle = new Freestyle();
  readonly activity?: Activity;
  readonly setup?: Setup;
  readonly startSpeed: number;
  readonly initialRuts?: number[];
  readonly #base: Tuning;
  readonly section?: number;
  readonly finishX: number;
  readonly rivals: Rival[];
  /** The natural moves done on the stage (c) features (`moves.ts`). */
  readonly moves = new MoveTracker();
  crashes = 0;
  over = false;
  /** Lives left. At 0 the run is over (game over) and the score is lost to the high score. */
  lives: number = RUN.lives;
  /** Increments on every crash, so a renderer can react. */
  crashSeq = 0;
  /**
   * What caused the latest crash. A landing too hard to ride away from is told apart by where it came down (`landingCrash`): short of
   * the knuckle (`cased`), past the end of the landing (`overshot`), or on it (`landing`).
   */
  lastCrash: CrashCause | null = null;
  #stall = 0;
  #checkpoint = 0;
  readonly #practiceStart: number;

  /** Player-only measurements. Gameplay and recordings need the full field for rank and replay hashes. */
  static solo(course: Course, startX?: number, startSpeed?: number): Run {
    return new Run(course, TUNING, startX, startSpeed, false);
  }

  constructor(course: Course, tuning: Tuning = TUNING, startX = 2, startSpeed = 12, rivals = true,
    mode: SessionMode & { condition?: Condition; practice?: boolean; party?: boolean; event?: CrewEvent; section?: number } = {}) {
    this.course = course;
    this.#base = tuning;
    this.startSpeed = startSpeed;
    this.activity = mode.activity ?? course.activity;
    const kind = this.activity?.kind;
    this.setup = course.trail?.downhill ? mode.setup : undefined;
    this.initialRuts = mode.initialRuts;
    this.condition = course.trail?.downhill ? mode.condition ?? 'bluebird' : 'bluebird';
    this.practice = kind && kind !== 'living' ? kind === 'custom' || kind === 'freeride' || kind === 'jam' : !!(course.trail?.downhill && mode.practice);
    this.party = !!(course.trail?.downhill && !kind && !this.practice && mode.party);
    const showJump = kind === 'room' && this.activity?.trail === 'bike';
    if (kind === 'hardcore' || kind === 'school' || showJump || (kind && isContest(kind) && !this.practice)) this.lives = 1;
    this.event = course.trail?.downhill ? mode.event ?? course.event : undefined;
    this.section = this.practice ? mode.section : undefined;
    this.#practiceStart = this.section !== undefined || kind === 'custom' ? startX : 0;
    this.finishX = course.ground.length - 5;
    if (this.section !== undefined) {
      const target = course.stretches[0]!.sections[this.section];
      if (!target || startX > target.x0) throw new Error('Invalid section run-in');
      this.finishX = Math.min(this.finishX, target.x1);
    }
    this.rush = course.trail?.downhill ? new Rush(course.trail, this.condition, this.event) : null;
    if (this.rush) {
      this.rush.season = this.activity?.season;
      if (this.initialRuts) this.rush.handling.ruts.restore(this.initialRuts);
    }
    // On the big-air line retain normal gravity in flight instead of the
    // extra downward pull used to keep short park jumps compact.
    const handling = course.trail?.track?.natural?.bigAir ? { ...RUSH, airGravity: tuning.gravity } : RUSH;
    this.bike = new Bike(course.ground, bikeTuning(tuning, this.setup), startX, startSpeed, this.rush ? bikeHandling(handling, this.setup) : undefined);
    const rough = course.features.filter((f) => f.kind === 'roots' || f.kind === 'garden');
    this.bike.pays = (x) => !rough.some((f) => x >= f.x0 && x < f.x1);
    if (this.rush) this.bike.cleanAt = this.rush.cleanAt;
    this.moves.reset(this.bike);
    this.rivals = [];
    if (rivals && !this.practice && (!kind || kind === 'season' || kind === 'weekly' || kind === 'league' || kind === 'living')) {
      this.#lineup(startX, startSpeed);
      if (kind === 'league') leagueStart(this);
    }
  }

  #lineup(startX: number, startSpeed: number): void {
    const course = this.course;
    const starts = rivalStarts(course);
    this.rivals.length = 0;
    riders(course).forEach((_, i) => {
      const run = new Run(course, this.#base, starts[i]! + startX, startSpeed, false, { condition: this.condition, event: this.event });
      run.lives = RIVAL.lives;
      this.rivals.push(makeRival(course, i, run, this.party));
    });
  }

  cleanMerges?: Set<number>;

  /** Attribute a settled landing to its own jump, not to a roller elsewhere on the course. */
  #creditMerge(x: number) {
    const descent = this.activity?.living?.descent;
    const jump = this.course.features.find(f => descent
      ? f.lip !== undefined && x >= (f.zone?.x0 ?? f.lip) && x <= (f.zone?.x1 ?? f.x1)
      : f.kind === 'table' && f.zone && x >= f.zone.x0 && x <= f.zone.x1);
    if (!jump) return;
    const station = descent ? jump.lip! : x;
    const section = this.course.stretches[0]!.sections.find(s => s.kind === 'send' && station >= s.x0 && station <= s.x1);
    if (section?.pullRequest) (this.cleanMerges ??= new Set()).add(section.pullRequest);
  }

  /** The run ended by running out of lives, not by reaching the finish. */
  get dead(): boolean {
    return this.over && this.lives <= 0;
  }

  get score(): number {
    return Math.round(this.bike.x * RUN.distScore + this.bike.points + this.moves.points);
  }

  /** A finisher stays ahead; an eliminated rider's last position no longer counts. */
  rivalAhead(rival: Rival): boolean {
    return rival.run.lives > 0 && (rival.run.over || rival.x > this.bike.x);
  }

  /** Rush ranks by distance (a rival already over the line stays ahead); other rides by score. */
  get rank(): number {
    if (this.activity?.kind === 'league') return leagueRank(this);
    if (this.party) return 0;
    if (this.rush) {
      let place = 1;
      for (const rival of this.rivals) if (this.rivalAhead(rival)) place++;
      return place;
    }
    return 1 + this.rivals.filter((r) => r.run.score > this.score).length;
  }

  /** Every value of the run's state (bike, rivals, moves, lives, checkpoint) into `d`: two runs hash the same only if bit-identical. */
  digest(d: Digest = new Digest()): Digest {
    d.num(this.crashes).bool(this.over).num(this.lives).num(this.crashSeq).str(this.lastCrash).num(this.#stall).num(this.#checkpoint);
    this.bike.digest(d);
    if (this.course.detour) d.num(this.#merge);
    if (this.rush) {
      this.rush.digest(d.bool(this.practice).bool(this.party).str(this.event ?? null).num(this.finishX));
      this.flow.digest(d);
      this.freestyle.digest(d);
    }
    for (const r of this.rivals) r.run.digest(d);
    return this.moves.digest(d);
  }

  #respawn(): void {
    if (this.#merge) this.#switchLine(0);
    this.rush?.remount();
    const checkpoint = this.course.checkpoints[this.#checkpoint]!;
    const start = Math.max(checkpoint, this.#practiceStart);
    this.freestyle.reset();
    const speed = this.course.respawn?.[this.#checkpoint] ?? RUN.respawnSpeed;
    this.bike.respawn(start, speed);
    if (this.party) this.#lineup(start, speed);
    this.moves.reset(this.bike);
  }

  step(c: Controls = NO_INPUT, dt = STEP): void {
    if (this.over) return;
    if (this.activity?.kind === 'league') {
      if (leagueHold(this)) return;
      this.#advance(c, dt);
      leagueStep(this);
    } else this.#advance(c, dt);
  }

  #advance(c: Controls, dt: number): void {
    const b = this.bike;
    if (this.rush?.wipeout) {
      b.time += STEP;
      stepRivals(this.rivals, dt, this.party ? this : undefined);
      this.rush.wipeout = Math.max(0, this.rush.wipeout - STEP);
      if (!this.rush.wipeout) {
        if (this.lives <= 0) this.over = true;
        else this.#respawn();
      }
      return;
    }
    if (this.rush) {
      const landing = b.last;
      const start = b.x, line = this.line;
      this.rush.step(b, c, line.features, line.plan);
      if (this.course.detour) {
        if (this.#merge) {
          if (b.x >= this.#merge) this.#switchLine(0);
        } else if (this.rush.offset >= .62) {
          for (const fork of FORKS) if (start < fork.x0 && b.x >= fork.x0) this.#switchLine(fork.x1);
        }
      }
      if (b.last !== landing && b.last?.clean && this.activity?.living?.prs?.length) this.#creditMerge(b.last.x);
      this.freestyle.tick(this, c);
      const links = this.flow.links;
      this.flow.tick(this);
      // Flow already de-duplicates features across remounts.
      if (this.flow.links > links) this.rush.stamina = Math.min(1, this.rush.stamina + .12);
      if (this.activity?.kind === 'school') schoolTick(this, c);
    } else b.step(c);
    stepRivals(this.rivals, dt, this.party ? this : undefined);
    const cps = this.course.checkpoints;
    while (this.#checkpoint + 1 < cps.length && b.x >= cps[this.#checkpoint + 1]!) this.#checkpoint++;
    const g = b.ground;
    this.#stall = b.speed < RUN.stallSpeed ? this.#stall + dt : 0;
    const fell = b.y < g.height(b.x) - RUN.fallDepth || (b.y < g.line(b.x) - RUN.pitDepth && g.pits.some((p) => b.x > p.x0 && b.x < p.x1));
    if (this.rush?.washedOut || b.crashed || fell || this.#stall >= RUN.stallTime) {
      if (this.rush?.spunOut) this.lastCrash = 'spinout';
      else if (this.rush?.washedOut) {
        const trail = this.line.trail;
        const cliff = trail?.track?.natural ? cliffSide(b.x, trail) * this.rush.offset > 0 : this.rush.offset > 0 && exposure(b.x, trail) > .5;
        this.lastCrash = cliff ? 'cliff' : 'washout';
      } else if (b.crashCause === 'landing') this.lastCrash = landingCrash(this.course, b.x, b.touchdown);
      else this.lastCrash = b.crashCause ?? (b.crashed ? 'head' : fell ? 'fell' : 'stalled');
      this.#stall = 0;
      this.crashes++;
      this.crashSeq++;
      if (!this.practice && !this.party) this.lives--;
      this.flow.reset();
      b.flow = 0;
      this.rush?.crash();
      this.moves.crash(this.course.features, b.x);
      if (this.practice) {
        this.rush!.wipeout = 0;
        this.#respawn();
        return;
      }
      if (this.rush) return;
      if (this.lives <= 0) {
        this.over = true;
        this.moves.reset(b);
      } else this.#respawn();
      return;
    }
    // Moves are judged only on ticks the rider survives, so a crash on the tick you finish a feature does not pay it.
    this.moves.update(this.course.features, b, c);
    if (b.x >= this.finishX) this.over = true;
  }
}

export type CrashCause = NonNullable<Bike['crashCause']> | 'cased' | 'fell' | 'stalled' | 'washout' | 'cliff' | 'spinout';

/** What the game says on screen for each cause of a crash. */
export const CRASH_TEXT: Record<CrashCause, string> = { head: 'WIPEOUT', landing: 'HARD LANDING', cased: 'CASED IT', overshot: 'TOO FAST: OVERSHOT THE LANDING',
  trick: 'BOTCHED A TRICK', loopout: 'LOOPED OUT', fell: 'SHORT: INTO THE GAP', stalled: 'STALLED', washout: 'WASHED OUT',
  bars: 'OVER THE BARS', cliff: 'OVER THE EDGE', tree: 'HIT A TREE', boulder: 'HIT A BOULDER', deck: 'OFF THE PLANK', spinout: 'SPUN OUT' };

/**
 * A crash on landing at `x` (the bike's middle; `wheels`, where its wheels touched), by where it came down on the jump it flew off (the last one whose lip is behind `x`): on a table's deck
 * or short of a landing's knuckle is `cased`; past the end of the landing is `overshot`; anywhere
 * else, or off a jump with no measured landing, it was just too hard (`landing`).
 */
export function landingCrash(c: Course, x: number, wheels: readonly number[] = []): 'landing' | 'cased' | 'overshot' {
  // Any wheel that came down on a deck cased it, as the bike judges a landing, even with the bike's middle past the knuckle.
  if (c.ground.casedAt(x) || wheels.some((w) => c.ground.casedAt(w))) return 'cased';
  let f: Feature | undefined;
  for (const g of c.features) if (g.lip !== undefined && g.lip < x && (!f || g.lip > f.lip!)) f = g;
  // Only a park jump's zone is its landing, measured from the flight off it (it has a `speed`); elsewhere a zone is a move's sweet spot.
  if (!f?.zone || f.speed === undefined || f.kind === 'rockroll') return 'landing';
  if (x < f.zone.x0) return 'cased';
  return x > f.zone.x1 ? 'overshot' : 'landing';
}

import { STEP, TUNING, type Controls } from './bike.ts';
import { isGhostStart } from './challenge.ts';
import type { Course, SectionKind } from './course.ts';
import { hypot } from './fmath.ts';
import { RIDES } from './park.ts';
import { decode, type Recording } from './replay.ts';
import { CREW } from './rivals.ts';
import { setupKey, type Setup } from './bikes.ts';
import { Run, type CrashCause } from './run.ts';
import { raceClock, routeRevision, SUPPORTED_PHYSICS, type Difficulty, type Finish, type Gear, type Medal, type RideOptions, type TrailCard } from './mountain.ts';

// Gold requires a clean run plus a time in seconds on long descents, or a skill on short laps.
const GOALS: Record<string, string | number> = {
  'fern-gully': 150,
  airtime: 245,
  'split-cedar': 330,
  'high-wire': 245,
  'talus-falls': 430,
  skyline: 780,
  switchback: 240,
  ridgeline: 390,
  'the-descent': 900,
  'knife-edge': 110,
  'rock-lab': 42,
  afterburn: 'Land two clean tricks on different jumps · crash-free',
  sawtooth: 'Clear a bridge and ride a timber wall high for 10 m · crash-free',
  riot: 'Clear the creek and land a clean trick over the ravine · crash-free',
  'meadow-run': 'Pump twice · release Space on a downslope',
  'crank-it-up-rush': 'Land 2 clean · aim both wheels down the landing',
  'b-line-rush': 'Stay planted · under 1 s sliding through the berms',
  'a-line-rush': 'Two high lines · pop over the doubles',
  'dirt-merchant-rush': 'Clear 3 high lines · release Space up the ramp',
  deadfall: 'Light hands · under 1 s of sliding on the descent',
  'the-gauntlet': 'Link 5 clean landings without a sketchy one',
};

function challenge(id: string): string {
  const goal = GOALS[id]!;
  if (typeof goal === 'string') return goal;
  const skill = id === 'high-wire' ? 'Clear a wooden deck · crash-free' : 'Crash-free';
  return `${skill} in ${raceClock(goal).slice(0, -3)} or less`;
}

type Split = Finish['splits'][number] & { index: number };
interface Trouble { crash: CrashCause | null; misses: number; sliding: number }

const TECHNIQUE: Record<SectionKind, string> = {
  'drop-in': 'Build speed out of the gate, then brake before the turn.',
  flow: 'Brake before the berm and let the bike run through the exit.',
  tech: 'Brake on firm dirt, then soften your arms over the rough.',
  send: 'Release Space up the ramp and match both wheels to the landing.',
  pump: 'Hold Space into the dip and release low to drive out.',
  finish: 'Straighten up early and carry speed through the line.',
};

function advice(kind: SectionKind, trouble: Trouble, mountain: boolean): string {
  if (mountain) {
    if (trouble.crash === 'tree') return 'Look for the gap early. Brake with S before weaving between the trees.';
    if (trouble.crash === 'washout' || trouble.crash === 'cliff') return 'Use S early on firm dirt. Ease off and steer through the hairpin on the slow line.';
    if (!trouble.crash && !trouble.misses) {
      if (trouble.sliding * STEP > 0.2) return 'Release B after the flick. If the rear keeps sliding, tap the opposite direction to catch it.';
      if (kind === 'flow') return 'Brake before the bend and let the bike run as the trail opens up.';
    }
  }
  switch (trouble.crash) {
    case 'tree': return 'Brake before the trees and steer through a gap, even if it takes you off the dirt.';
    case 'deck': return 'Line up before the ramp. Steer gently along the boards or take the dirt bypass.';
    case 'boulder': return 'Brake to a crawl before the rocks and line up for the gap before you reach it.';
    case 'spinout': return 'Use a shorter tap of B. Let go and steer briefly into the slide to straighten the bike.';
    case 'washout': case 'cliff': return 'Brake earlier and ease off before steering into the bank.';
    case 'cased': case 'fell': return 'Carry more speed into the lip and release Space up the ramp.';
    case 'overshot': return 'Hold Space over the crest to scrub the jump and land shorter.';
    case 'bars': case 'loopout': return 'Keep your weight centred and finish braking before the drop.';
    case 'stalled': return 'Pedal on the approach and release Space low in the dip.';
    case 'trick': return 'Finish the trick earlier so both wheels are lined up before touchdown.';
    case 'head': case 'landing': return 'Level the bike in the air, then tip the nose down to match the landing.';
  }
  if (trouble.misses) return 'Sketchy landing: match the slope and straighten the bars before touchdown.';
  if (trouble.sliding * STEP > 0.2) return 'Sliding: brake on the approach and ease off as you turn.';
  return TECHNIQUE[kind];
}

/** Section clocks run continuously, including crash penalties. A second visit
 * to the same checkpoint cannot reset a split or pay for another section. */
export class Lap {
  readonly splits: Split[] = [];
  readonly #trouble: Trouble[] = [];
  #last = 0;
  #section = 0;
  #partial: boolean;
  #crashes = 0;
  #x: number;
  #vx = 0;
  #vy = 0;
  #time = 0;

  constructor(course: Course, at = 2) {
    const sections = course.stretches[0]!.sections;
    while (this.#section < sections.length && sections[this.#section]!.x1 <= at) this.#section++;
    this.#x = at;
    this.#partial = at > (this.#section ? sections[this.#section]?.x0 ?? at : 2);
  }
  #drive = 0;
  #pumps = 0;
  #sliding = 0;
  #landings = 0;
  #streak = 0;
  #longest = 0;
  #trickJumps?: Set<number>;

  tick(run: Run): void {
    const b = run.bike, rush = run.rush!;
    const index = this.#section, s = run.course.stretches[0]!.sections[index];
    if (!s) return;
    const trouble = this.#trouble[index] ??= { crash: null, misses: 0, sliding: 0 };
    const remount = run.crashes !== this.#crashes;
    if (remount) trouble.crash = run.lastCrash;
    if (rush.wipeout || run.dead) return;
    this.#crashes = run.crashes;
    if (rush.drive > 0.35 && rush.drive > this.#drive) this.#pumps++;
    this.#drive = rush.drive;
    if (rush.slip > 0.2 && b.grounded) {
      this.#sliding++;
      trouble.sliding++;
    }
    if (this.#landings !== b.landings) {
      this.#landings = b.landings;
      if (!b.last?.clean) trouble.misses++;
      else if ((rush.trail.id === 'afterburn' || rush.trail.id === 'riot') && (b.last.tricks.length || b.last.flips)) {
        const landing = b.last.x;
        const jump = run.line.features.find(f => f.zone && landing >= f.zone.x0 && landing <= f.zone.x1 &&
          (rush.trail.id !== 'riot' || f.kind === 'gap'));
        if (jump) (this.#trickJumps ??= new Set()).add(jump.x0);
      }
      this.#streak = b.last?.clean ? this.#streak + 1 : 0;
      this.#longest = Math.max(this.#longest, this.#streak);
    }

    const gate = Math.min(s.x1, run.finishX);
    if (b.x >= gate) {
      // Interpolate the gate crossing between fixed ticks, never across a
      // teleport. Keep the official finish clock identical to the recording.
      const past = !remount && this.#time && this.#x < gate ? (b.x - gate) / (b.x - this.#x) : 0;
      const end = run.over ? b.time : b.time - past * (b.time - this.#time);
      if (run.section === undefined || run.section === index) {
        const split: Split = { index, name: s.label ?? s.kind, time: end - this.#last };
        if (this.#partial) split.partial = true;
        if (!remount) split.speed = hypot(b.vx + past * (this.#vx - b.vx), b.vy + past * (this.#vy - b.vy));
        this.splits.push(split);
      }
      this.#last = end;
      this.#section++;
      this.#partial = false;
    }
    this.#x = b.x;
    this.#vx = b.vx;
    this.#vy = b.vy;
    this.#time = b.time;
  }

  #lineReport(run: Run): string {
    const r = run.rush!;
    const stats = [];
    if (r.completedLine) stats.push(`Cleared ${r.completedLine}`);
    if (r.failedLine && r.failedLine !== r.completedLine) stats.push(`Missed ${r.failedLine}`);
    if (run.section === undefined) {
      switch (r.trail.id) {
        case 'meadow-run': stats.push(`${this.#pumps}/2 pumps`); break;
        case 'a-line-rush': case 'dirt-merchant-rush':
          stats.push(`${r.skips} high ${r.skips === 1 ? 'line' : 'lines'} · target ${r.trail.id === 'a-line-rush' ? 2 : 3}`); break;
        case 'b-line-rush': case 'deadfall': stats.push(`${(this.#sliding * STEP).toFixed(2)} s sliding`); break;
        case 'the-gauntlet': stats.push(`${this.#longest}/5 clean in a row`); break;
        case 'high-wire': stats.push(`${r.wild!.crossings} deck crossings`); break;
        case 'sawtooth': stats.push(`${r.wild!.crossings} bridges · ${r.wild!.walls} walls`); break;
        case 'afterburn': stats.push(`${this.#trickJumps?.size ?? 0} trick landings`); break;
        case 'riot': stats.push(this.#trickJumps?.size ? 'Ravine trick landed' : 'No ravine trick'); break;
      }
    }
    return stats.join(' · ');
  }

  report(run: Run, before: Best | null): Pick<Finish, 'splits' | 'coaching' | 'focus' | 'lineReport'> {
    const lineReport = this.#lineReport(run);
    const sections = run.course.stretches[0]!.sections;
    const splits = this.splits.map(s => {
      const pb = !s.partial && before?.splits[s.index];
      if (!pb) return s;
      const speedDelta = s.speed !== undefined && pb.speed !== undefined ? s.speed - pb.speed : undefined;
      return { ...s, delta: s.time - pb.time, speedDelta };
    });
    const index = this.#section, current = sections[index];
    if (current && (!run.over || run.dead) && run.bike.time > this.#last && (run.section === undefined || run.section === index)) {
      // An interruption can fall on the same tick as the previous gate.
      this.#trouble[index] ??= { crash: null, misses: 0, sliding: 0 };
      splits.push({ index, name: current.label ?? current.kind, time: run.bike.time - this.#last, partial: true });
    }

    // Prefer a measured loss. Without one, use actual riding mistakes,
    // breaking ties by pace rather than the length of the section.
    let target: Split | undefined, loss = 0, severity = -1, pace = 0;
    for (const split of splits) {
      const s = sections[split.index]!, issue = this.#trouble[split.index]!;
      const delta = Math.max(0, split.delta ?? 0);
      const trouble = issue.crash ? 3 : issue.misses ? 2 : issue.sliding * STEP > 0.2 ? 1 : 0;
      // The flat run-out is normally slowest. Coach an actual feature unless
      // the clock or a mistake points specifically to the finish.
      if (target && s.kind === 'finish' && !delta && !trouble) continue;
      const secondsPerMetre = split.time / (Math.min(s.x1, run.finishX) - (split.index ? s.x0 : 2));
      if (delta > loss || (delta === loss && (trouble > severity || (trouble === severity && secondsPerMetre > pace)))) {
        target = split;
        loss = delta;
        severity = trouble;
        pace = secondsPerMetre;
      }
    }
    if (!target) return { splits, lineReport };
    const focus = target.index;
    const gap = loss > 0 ? ` +${loss.toFixed(3)} s vs PB` : '';
    const coaching = `${target.name}${gap} · ${advice(sections[focus]!.kind, this.#trouble[focus]!, !!run.course.trail?.track?.natural && !run.activity?.living?.descent)}`;
    return { splits, coaching, focus, lineReport };
  }

  mastered(run: Run): boolean {
    if (!run.over || run.crashes) return false;
    const id = run.course.trail!.id;
    const goal = GOALS[id];
    if (typeof goal === 'number') {
      if (id === 'high-wire' && !run.rush!.wild!.crossings) return false;
      return Math.round(run.bike.time * 100) <= goal * 100;
    }
    switch (id) {
      case 'afterburn': return (this.#trickJumps?.size ?? 0) >= 2;
      case 'riot': return !!run.rush!.wild!.crossings && !!this.#trickJumps?.size;
      case 'sawtooth': return !!run.rush!.wild!.crossings && !!run.rush!.wild!.walls;
      case 'meadow-run': return this.#pumps >= 2;
      case 'crank-it-up-rush': return run.bike.clean >= 2;
      case 'b-line-rush': case 'deadfall': return this.#sliding * STEP < 1;
      case 'a-line-rush': return run.rush!.skips >= 2;
      case 'dirt-merchant-rush': return run.rush!.skips >= 3;
      case 'the-gauntlet': return this.#longest >= 5;
      default: return false;
    }
  }
}

interface Best {
  setup?: Setup;
  time: number;
  splits: { time: number; speed?: number; fastest: number }[];
  inputs: Recording['inputs'];
}
interface Stamp { medal?: Medal; secret?: boolean; crown?: boolean }
const MEDALS: Medal[] = ['bronze', 'silver', 'gold'];
const PROFILE = 'trailhead.downhill.v1';

/** Keep times against the same conditions and help, but let any completed
 * ride count toward trail mastery. Practice can chase a ghost, not earn one. */
function category(id: string, o: RideOptions, difficulty: Difficulty | undefined): string {
  const mode = difficulty && difficulty !== 'simulation' ? `.${difficulty}` : '';
  const revision = routeRevision(id);
  return `${PROFILE}.physics${SUPPORTED_PHYSICS}.${id}${revision ? `.r${revision}` : ''}${mode}.${o.condition}.${+o.line}${+o.brake}${+o.landing}${o.setup ? '.' + setupKey(o.setup) : ''}`;
}

/** A recorded rider, never a member of the field. It shares the terrain,
 * not the player, global Playback tunables, or a second copy of the rivals. */
export class Ghost {
  readonly run: Run;
  readonly inputs: Best['inputs'];
  #segment = 0;
  #remaining = 0;
  #buttons!: Controls;

  constructor(course: Course, best: Pick<Best, 'inputs' | 'setup'>, options: RideOptions) {
    this.run = new Run(course, TUNING, 2, 12, false, { condition: options.condition, setup: best.setup });
    this.inputs = best.inputs;
  }

  step(): void {
    if (this.run.over) return;
    if (!this.#remaining) {
      const pair = this.inputs[this.#segment++];
      if (!pair) return;
      this.#buttons = decode(pair[0]);
      this.#remaining = pair[1];
    }
    this.run.step(this.#buttons);
    this.#remaining--;
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
export class Passport {
  readonly #store: Store;
  readonly #stamps: Record<string, Stamp>;
  readonly #times = new Map<string, Best | null>();

  constructor(storage: Store) {
    this.#store = storage;
    this.#stamps = this.#read(PROFILE) ?? {};
  }

  #read<T>(key: string): T | null {
    try {
      const value = this.#store.getItem(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      if (error instanceof SyntaxError || (error instanceof DOMException && error.name === 'SecurityError')) return null;
      throw error;
    }
  }

  #save(key: string, data: unknown): void {
    try { this.#store.setItem(key, JSON.stringify(data)); }
    catch (error) {
      if (!(error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'SecurityError'))) throw error;
      console.warn('Local storage unavailable. This ride will only be saved for this session.');
    }
  }

  #best(key: string, o: RideOptions, refresh = false): Best | null {
    if (o.party || o.event || o.daily || o.friend) return null;
    const cached = this.#times.get(key);
    if (cached !== undefined && !refresh) return cached;
    // Board data can be stale by the start or finish. Keep a faster session
    // ghost (quota failure) and the sector minima from both tabs.
    const saved = this.#read<Best>(key);
    const best = saved && (!cached || saved.time < cached.time) ? saved : cached ?? saved;
    if (cached && saved) {
      const other = best === saved ? cached : saved;
      best!.splits.forEach((s, i) => { s.fastest = Math.min(s.fastest, other.splits[i]!.fastest); });
    }
    this.#times.set(key, best);
    return best;
  }

  kits(): Gear[] {
    const kits: Gear[] = ['local', 'night'];
    const medals = Object.values(this.#stamps).map(s => s.medal);
    if (medals.length) kits.push('pine');
    if (medals.filter(m => m === 'silver' || m === 'gold').length >= 2) kits.push('sunset');
    if (medals.filter(m => m === 'gold').length >= 3) kits.push('glacier');
    return kits;
  }

  bestTime(id: string, o: RideOptions, difficulty?: Difficulty): number | undefined {
    return this.#best(category(id, o, difficulty), o)?.time;
  }

  cards(o: RideOptions): TrailCard[] {
    return RIDES.map(({ id, name, grade, about, wild, track, secret }) => {
      const range = track?.natural ? 'mountain' : wild ? 'long' : 'short';
      const stamp = this.#stamps[id];
      const hint = secret && `${secret.side < 0 ? 'Left' : 'Right'} at ${Math.round(secret.x0)} m`;
      const best = this.bestTime(id, o, wild ? o.difficulty : undefined);
      return { id, name, grade, about, range, wild, medal: stamp?.medal, best,
        challenge: challenge(id), mastered: stamp?.medal === 'gold', crown: !!stamp?.crown, secret: !!stamp?.secret,
        secretHint: stamp?.secret && secret ? `${secret.name} · ${hint}` : hint };
    });
  }

  ghost(course: Course, o: RideOptions): Ghost | undefined {
    const trail = course.trail!;
    const best = o.ghost && !course.event && this.#best(category(trail.id, o, trail.wild?.difficulty), o, true);
    return best ? new Ghost(course, best, o) : undefined;
  }

  finish(run: Run, lap: Lap, rec: Recording, options: RideOptions): Finish {
    const { id, wild } = run.course.trail!;
    const exhibition = !!run.activity || run.practice || run.party || !!run.event || options.practice || !!options.party || !!options.event || !!options.daily || !!options.friend ||
      !isGhostStart(rec.run) || !!rec.tuneEvents?.length || !!Object.keys(rec.course.tune).length || !!Object.keys(rec.run.tune).length;
    const key = category(id, options, wild?.difficulty);
    // A section can borrow its race split as a target, never set a record.
    const drill = run.section !== undefined && run.practice && !run.activity && !run.event && !run.party;
    const before = exhibition && !drill ? null : this.#best(key, options, true);
    const report = lap.report(run, before);
    const time = run.section === undefined ? run.bike.time : report.splits[0]?.time ?? 0;
    const completed = run.over && !run.dead && !exhibition && lap.splits.length === run.course.stretches[0]!.sections.length;
    const personalBest = completed && (!before || time < before.time);
    const mastered = lap.mastered(run);
    const medal = !completed ? undefined : mastered ? 'gold' : !run.crashes ? 'silver' : 'bronze';
    const rank = run.rank, secret = run.rush!.secret;
    if (medal) {
      // Another open trail may have finished since this tab loaded.
      const stored = this.#read<Record<string, Stamp>>(PROFILE);
      if (stored) for (const { id } of RIDES) {
        const saved = stored[id];
        if (!saved) continue;
        const stamp = this.#stamps[id] ??= {};
        if (saved.medal && (!stamp.medal || MEDALS.indexOf(saved.medal) > MEDALS.indexOf(stamp.medal))) stamp.medal = saved.medal;
        if (saved.crown) stamp.crown = true;
        if (saved.secret) stamp.secret = true;
      }
    }
    const crown = completed && rank === 1 && run.rivals.length === CREW.length && !this.#stamps[id]?.crown &&
      !options.line && !options.brake && !options.landing;
    const kits = this.kits();
    if (medal) {
      const stamp = this.#stamps[id] ??= {};
      if (!stamp.medal || MEDALS.indexOf(medal) > MEDALS.indexOf(stamp.medal)) stamp.medal = medal;
      if (secret) stamp.secret = true;
      if (crown) stamp.crown = true;
      this.#save(PROFILE, this.#stamps);
    }

    let theoretical: number | undefined;
    if (completed) {
      // Keep the ghost and its comparison splits together. A slower or tied
      // finish can still lower a sector minimum, never replace the ghost.
      const best = personalBest ? { time, setup: run.setup, inputs: rec.inputs, splits: lap.splits.map(s => ({
        time: s.time, speed: s.speed, fastest: Math.min(s.time, before?.splits[s.index]?.fastest ?? s.time),
      })) } : before!;
      let changed = personalBest;
      theoretical = 0;
      for (const s of lap.splits) {
        const saved = best.splits[s.index]!;
        if (s.time < saved.fastest) {
          saved.fastest = s.time;
          changed = true;
        }
        theoretical += saved.fastest;
      }
      if (changed) {
        this.#times.set(key, best);
        this.#save(key, best);
      }
    }
    return { time, clean: run.bike.clean, dead: run.dead, crashes: run.crashes, rank, ...report, medal, crown, personalBest,
      theoretical, section: run.section, previous: run.section === undefined ? before?.time : before?.splits[run.section]?.time,
      challenge: challenge(id), mastered, secret,
      unlocked: this.kits().filter(k => !kits.includes(k)), exhibition };
  }
}

import { NO_INPUT, type Controls } from './bike.ts';
import { NO_TRICKS, TRICK } from './tricks.ts';
import type { Run } from './run.ts';
import { gradeAt } from './course.ts';
import { overLimit, type Feature } from './ground.ts';

/** A scripted rider: reads the run, returns the controls for this tick. Used by tests to measure what skill is worth. */
export type Bot = (run: Run) => Controls;

/** Does nothing at all. */
export const coastBot: Bot = () => NO_INPUT;

/** Holds pedal, nothing else. */
export const pedalBot: Bot = () => ({ ...NO_INPUT, pedal: true });

export const EXPERT = {
  /**
   * Pop a lip: hold from `popWindow` seconds before it and let go `popRelease` seconds before it (at the forward speed), so the push (about
   * 0.1 s) is finished on the dirt. Let go at the lip, the push comes in the air and is lost, and the crouch has cost the kick-up its speed: on Crabapple
   * that scored less than not popping. In time and not metres because a lip is built for a speed: a fixed 2 m is 0.14 s at Crabapple's
   * 14 m/s but 0.2 s at a table's 10, and popping that early launched the rider past the landing. (0.35 s and 0.16 s are 5 m and 2.3 m at
   * 14.3 m/s.) Some neighbouring values drop Dirt Merchant's slow gap into its pit; these sit in a band where all nine park trails and the
   * three repo courses ride clean.
   * A fork's lip is its deck's end, popped to the end (release 0).
   */
  popWindow: 0.35,
  popRelease: 0.16,
  /** Within this many metres of a lip the rider no longer brakes for it (what the pop window used to say, so a rider who does not pop rides as before). */
  lipSettle: 3,
  /** Brake when faster than this and a lip is within `brakeRange` metres. */
  maxLipSpeed: 17,
  brakeRange: 30,
  /** On a jump built for a speed (the A-Line), brake when the speed you would reach its lip at (losing height and air drag) is over that by this... */
  overSpeed: 0.5,
  /** ...from this far out (m): the kick-up and its compression. */
  speedRange: 14,
  /** Metres before a bridge or logs where the rider stops pumping and sheds speed over `maxLipSpeed`. */
  settle: 18,
  /** Hop a log: hold while its crest is between `logRelease` and `logRelease + logHold` metres ahead, so the push comes about 2 m before the crest. */
  logRelease: 2,
  logHold: 2.4,
  /** Pump a roller: start loading once the face is steeper than baseline by this (slope) and flattening; push once it is steepening again within this of baseline. */
  loadFrom: 0.05,
  pushWithin: 0.12,
  /** Hop onto a fork's deck: hold while its start is between `forkRelease` and `forkRelease + forkHold` metres ahead. */
  forkRelease: 1,
  forkHold: 2.2,
  /** Manual a pad: lean back from this far before its top to this far before its end, letting go for `manualRest` s every `manualHold` s. */
  manualFrom: 1.5,
  manualTo: 0.3,
  manualHold: 1.4,
  manualRest: 0.15,
} as const;

/** The numbers `expertBot` rides by: `EXPERT`, or a perturbed copy of it (`sweep/personas.ts` fuzzes them). */
export type Tuning = { -readonly [K in keyof typeof EXPERT]: number };

/** Which skills a scripted rider has. */
export interface Skills {
  /** Pump rollers and swells: load over the crest, push into the trough. */
  pumpTerrain: boolean;
  /** Pop every lip and hop every log. */
  pop: boolean;
  /** Whip and barspin in the air whenever there is time to finish before touchdown, and manual every pad. */
  tricks?: boolean;
  /** Extra m/s over the speed a lip was built for that this rider lets through before braking: faster, and crashes when it is too much. */
  nerve?: number;
  /** With `tricks`, do them on one landing in this many (1 = every jump). Default 1. */
  trickEvery?: number;
}

/**
 * A rider who pedals, sheds speed before a jump that would overshoot, and (by `skills`) pumps rollers, pops lips and logs, hops onto
 * forks' high lines, and manuals pads.
 * Uses only the course and the bike state. `baseSlope` overrides the run's own baseline. `k` is its tuning; `skills.nerve` is added to its
 * lip-speed limits (m/s), so a bold rider brakes later.
 */
export function expertBot(skills: Skills = { pumpTerrain: true, pop: true }, baseSlope?: number, k: Tuning = EXPERT): Bot {
  const nerve = skills.nerve ?? 0;
  let loading = false;
  let nextTrick: 'whip' | 'barspin' = 'whip';
  /** Log crests (local maxima of the ground inside a logs feature), found once. */
  let crests: number[] | null = null;
  /** When the current manual was last pressed (sim time), or null when not manualing. */
  let manualAt: number | null = null;
  return (run) => {
    const b = run.bike;
    const g = run.course.ground;
    let pump = false;
    let brake = false;
    let special = false;
    /** A jump built for a speed is being taken too fast: that brake wins over a pop's pump (see the return). */
    let overSpeed = false;
    let onRollers = false;
    let lean: -1 | 0 = 0;
    for (const f of run.course.features) {
      if (f.x1 < b.x - 1 || f.x0 > b.x + k.brakeRange) continue;
      if (f.lip !== undefined && f.lip > b.x) {
        const d = f.lip - b.x;
        // Time to the lip at the bike's forward speed (`d` is along x, and `speed` also counts the climb or the drop).
        const t = d / Math.max(b.vx, 1);
        if (t < k.popWindow) {
          const release = f.kind === 'fork' ? 0 : k.popRelease;
          // A skinny's deck end is rolled, not popped: a pop off it on a steep section noses the bike into the landing. A bridge's end is a
          // drop off planks, with no kick-up to push out of: popping it from this far out landed Duffman's head first.
          // A fork's lip is its deck's end: popped only from the deck (a pop on the low line under it could come up through it).
          pump = skills.pop && t > release && f.kind !== 'skinny' && f.kind !== 'bridge' && (f.kind !== 'fork' || b.surface === 'wood');
        }
        special = true;
        if (d >= k.lipSettle) {
          // Settle before a jump: no pumping on the approach, shed speed if it would overshoot. A jump built for a speed is judged by
          // the speed you would reach its lip at, since the approach can be a steep roll-in.
          if (f.speed !== undefined) {
            if (d < k.speedRange && reach(run, f.lip) > f.speed + k.overSpeed + nerve) brake = overSpeed = true;
          } else if (b.speed > k.maxLipSpeed + nerve) brake = true;
        }
      }
      if (f.kind === 'logs' && b.x > f.x0 - 3 && b.x < f.x1) {
        special = true;
        // Hold, then release as a log crest arrives.
        crests ??= logCrests(run);
        pump = skills.pop && crests.some((x) => x - b.x > k.logRelease && x - b.x < k.logRelease + k.logHold);
      }
      if (f.kind === 'whoops' && b.x > f.x0 - 1 && b.x < f.x1) special = true;
      if (f.kind === 'fork' && b.x < f.zone!.x0) {
        special = true;
        const d = f.zone!.x0 - b.x;
        pump = skills.pop && d > k.forkRelease && d < k.forkRelease + k.forkHold;
      }
      if (f.kind === 'manual' && skills.tricks && b.x > f.zone!.x0 - k.manualFrom && b.x < f.zone!.x1 - k.manualTo) {
        special = true;
        manualAt ??= b.time;
        // Let go for a moment now and then, so the balance point does not drift up into a loop-out.
        lean = (b.time - manualAt) % (k.manualHold + k.manualRest) < k.manualHold ? -1 : 0;
      }
      // Settle before planks over holes and before logs: stop pumping (a push hops you, and a hop can land in a hole) and shed speed
      // over what a jump takes.
      if ((f.kind === 'bridge' || f.kind === 'logs') && b.x > f.x0 - k.settle && b.x < f.x0) {
        special = true;
        if (b.speed > k.maxLipSpeed + nerve) brake = true;
      }
      if ((f.kind === 'rollers' || f.kind === 'swell') && b.x >= f.x0 && b.x < f.x1) onRollers = true;
    }
    // Tech (park trails): scrub down to each feature's measured limit before it and hold it through, as the trail was built for.
    if (overLimit(run.course.features, b.x, b.speed, g, b.tuning.gravity)) brake = true;
    if (!special && onRollers && b.grounded && skills.pumpTerrain) {
      // Pump the terrain: hold from over the crest, let go as the dip comes.
      const r = g.slope(b.x) - (baseSlope ?? -gradeAt(run.course, b.x));
      const flattening = g.slope(b.x + 1) < g.slope(b.x);
      if (!loading && r > k.loadFrom && flattening) loading = true;
      else if (loading && r < -0.01 && r > -k.pushWithin && !flattening) loading = false;
      pump = loading;
    } else loading = false;
    if (lean === 0 && !run.course.features.some((f) => f.kind === 'manual' && b.x > f.zone!.x0 - k.manualFrom && b.x < f.zone!.x1)) manualAt = null;
    let tricks = NO_TRICKS;
    // No tricks on the hop onto a fork's deck: the landing guess reads the dirt under the deck, so a trick would still be running when the
    // wheels hit the wood.
    const forkEntry = run.course.features.some((f) => f.kind === 'fork' && b.x >= f.x0 && b.x < f.zone!.x1);
    if (skills.tricks && b.landings % (skills.trickEvery ?? 1) === 0 && !forkEntry && !b.grounded && b.airTime > 0.2 && !b.jumpTricks.pose) {
      const ttl = b.timeToLand;
      const need = nextTrick === 'whip' ? TRICK.whipTime : TRICK.barspinTime;
      // A tap is a rising edge: press only while no trick is running, then the pose shows and the press is dropped.
      if (ttl !== null && ttl > need + 0.25) {
        tricks = { ...NO_TRICKS, [nextTrick]: true };
        nextTrick = nextTrick === 'whip' ? 'barspin' : 'whip';
      }
    }
    // A pump cancels a brake, except for a jump built for a speed that is being taken too fast: the pop holds from `popWindow` out, which on
    // a 14 m/s approach is 5 m of the braking zone, and a rider with a short `speedRange` or a long `popWindow` reached the lip 3 m/s over.
    return { pedal: true, brake: brake && (!pump || overSpeed) && lean === 0, pump, lean, stroke: 0, tricks };
  };
}

/** The speed the bike would reach `lip` at from where it is, rolling: losing (or gaining) the height between, and air drag on the way. */
function reach(run: Run, lip: number): number {
  const b = run.bike;
  const t = b.tuning;
  const g = run.course.ground;
  const v2 = b.speed ** 2 - 2 * t.gravity * (g.top(lip - 0.05) - g.top(b.x)) - 2 * (t.airDrag / t.mass) * b.speed ** 2 * (lip - b.x);
  return Math.sqrt(Math.max(0, v2));
}

function logCrests(run: Run): number[] {
  const g = run.course.ground;
  const out: number[] = [];
  for (const f of run.course.features) {
    if (f.kind !== 'logs') continue;
    for (let i = 1; i < g.xs.length - 1; i++) {
      const x = g.xs[i]!;
      if (x > f.x0 && x < f.x1 && g.ys[i]! > g.ys[i - 1]! && g.ys[i + 1]! < g.ys[i]!) out.push(x);
    }
  }
  return out;
}

/**
 * How `playerBot` rides into a jump: brakes on the ground from `brakeRange` metres out while it would reach the lip more than `over` m/s
 * faster than the jump was built for, then holds pump from `pumpFrom` metres before the lip to `pumpTo`, so it is let go on the kick-up.
 */
export const PLAYER = { brakeRange: EXPERT.speedRange, over: EXPERT.overSpeed, pumpFrom: 10, pumpTo: 3 } as const;

/**
 * A player on the keyboard, riding the way most people do: pedals, brakes before the lips (on the ground, never in the air), takes the
 * tech as `expertBot` does, and pumps into every jump, holding pump (Space) through the compression and letting go on the kick-up,
 * before the lip, to go further. It does not pump a plank (skinny) or a fork's deck. Through `keysFor` its pump is also a superman and
 * its brake a tabletop, as the keyboard sends them.
 */
export function playerBot(o: { brakeRange: number; over: number; pumpFrom: number; pumpTo: number } = PLAYER): Bot {
  const steady = expertBot({ pumpTerrain: false, pop: false });
  return (run) => {
    const c = steady(run);
    const b = run.bike;
    if (!b.grounded) return { ...c, brake: false, pump: false };
    let next: Feature | null = null;
    for (const f of run.course.features) {
      if (f.lip !== undefined && f.lip > b.x && (!next || f.lip < next.lip!) && f.kind !== 'skinny' && f.kind !== 'fork') next = f;
    }
    if (!next) return c;
    const d = next.lip! - b.x;
    const fast = next.speed !== undefined && d < o.brakeRange && reach(run, next.lip!) > next.speed + o.over;
    if (fast) return { ...c, brake: true, pump: false };
    return d <= o.pumpFrom && d >= o.pumpTo ? { ...c, pump: true, brake: false } : c;
  };
}

/**
 * `bot` played the way a person plays it on a keyboard, where Space is pump and superman and ArrowDown brake and table: in the air it
 * lets go of both unless it means the trick, as a person does. Without this an expert that brakes or pumps in the air does a table or
 * a superman it never chose, and botches the landing.
 */
export function inTheAirLikeAPerson(bot: Bot): Bot {
  return (run) => {
    const c = bot(run);
    return run.bike.grounded ? c : { ...c, pump: c.tricks.superman, brake: c.tricks.table };
  };
}

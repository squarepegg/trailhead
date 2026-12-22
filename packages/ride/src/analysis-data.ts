import { TUNING, wrap, type Controls } from './bike.ts';
import type { Setup } from './bikes.ts';
import type { Course } from './course.ts';
import { check, courseOf, decode, type Recording } from './replay.ts';
import { CRASH_TEXT, Run, type CrashCause } from './run.ts';
import { set, snapshot } from './tunables.ts';

export interface GhostTape {
  inputs: Recording['inputs'];
  setup?: Setup;
  condition: Run['condition'];
}

export interface Sample {
  tick: number;
  leg: number;
  time: number;
  x: number;
  y: number;
  angle: number;
  facing: number;
  offset: number;
  speed: number;
  ext: number;
  braking: boolean;
  compressing: boolean;
  surface: string;
  impact?: number;
}

export interface Marker {
  at: Sample;
  action: 'Brake' | 'Compress' | 'Release';
}

export interface Incident {
  at: Sample;
  title: string;
  advice: string;
}

export interface Trace {
  frames: Sample[];
  // Strictly increasing distances. Re-riding a checkpoint costs time but cannot rewrite a split.
  crossings: Sample[];
  markers: Marker[];
  incidents: Incident[];
  finished: boolean;
}

const tips: Record<CrashCause, string> = {
  tree: 'Look for daylight between the trunks and leave room for both bar ends.',
  deck: 'Line up before the wood. Keep both wheels on the boards with small corrections.',
  boulder: 'Brake to a crawl before the rocks and line up for the gap before you reach it.',
  washout: 'Brake before turning, then ease off to keep both tyres gripping.',
  spinout: 'Release B earlier. Tap the opposite direction to catch the rear wheel.',
  cliff: 'Give the exposed edge more room. Slow down before the chute.',
  cased: 'You came up short. Carry more speed and release on the rising face.',
  fell: 'Build speed into the lip and release up the ramp to clear the gap.',
  overshot: 'Hold compression over the crest to scrub height and land sooner.',
  bars: 'Keep your weight back and lift the nose before contact.',
  loopout: 'Ease off the rearward lean before the front wheel rises too far.',
  stalled: 'Pedal into the climb and release low in the dip.',
  trick: 'Finish the trick sooner so the wheels are straight before contact.',
  head: 'Bring the wheels under you earlier. Match the slope before landing.',
  landing: 'Aim for the downslope to reduce the force of the impact.',
};

function sample(run: Run, tick: number, leg: number, braking: boolean, compressing: boolean): Sample {
  const b = run.bike, r = run.rush!;
  return {
    tick, leg, time: b.time, x: b.x, y: b.y, angle: b.angle, facing: b.facing, offset: r.offset,
    speed: b.speed, ext: b.ext, braking, compressing, surface: tick === 0 ? 'gate' : r.wipeout || run.dead ? 'down' : b.grounded ? r.tread : 'air',
  };
}

function recordLine(run: Run, inputs: Recording['inputs'], rec?: Recording): Trace {
  const bike = run.bike, rush = run.rush!;
  let leg = 0, event = 0, stroke = 0;
  let previous = sample(run, 0, leg, false, false);
  const frames = [previous], crossings = [previous];
  const markers: Marker[] = [], incidents: Incident[] = [];

  function step(c: Controls) {
    const tick = frames.length - 1;
    while (rec?.tuneEvents?.[event]?.t === tick) {
      const { g, k, v } = rec.tuneEvents[event++]!;
      set({ [g]: { [k]: v } }, snapshot());
    }
    if (rec?.strokes) c.stroke = rec.strokes[stroke]?.[0] === tick ? rec.strokes[stroke++]![1] : 0;
    const down = !!rush.wipeout, braking = !down && !!(c.brake || c.front || c.rear), compressing = !down && c.pump;
    if (!down) {
      if (braking && !previous.braking) markers.push({ at: previous, action: 'Brake' });
      if (compressing !== previous.compressing) markers.push({ at: previous, action: compressing ? 'Compress' : 'Release' });
    }
    const crashes = run.crashes, impacts = bike.impactSeq, landings = bike.landings;
    run.step(c);
    const crash = run.crashes !== crashes, instant = crash && run.practice;
    if (instant || (down && !rush.wipeout && !run.dead)) leg++;
    const at = sample(run, tick + 1, leg, braking && !instant, compressing && !instant);
    if (!instant && bike.impactSeq !== impacts) at.impact = bike.impact;
    const finished = run.over && !run.dead;
    if (finished) at.x = run.finishX;
    frames.push(at);
    // Sliding over the finish during a crash doesn't stop the official clock.
    if (at.x > crossings[crossings.length - 1]!.x && (at.x < run.finishX || finished)) crossings.push(at);
    if (crash) {
      const cause = run.lastCrash!;
      incidents.push({ at: instant ? previous : at, title: CRASH_TEXT[cause], advice: tips[cause] });
    } else if (bike.landings !== landings && !bike.last!.clean) {
      // A short bounce can register another impact inside the 400 ms ride-away.
      // Use the graded landing's exact x to find the original wheel strike.
      const contact = frames.findLast(f => f.leg === leg && f.impact !== undefined && f.x === bike.last!.x)!;
      const title = rush.lastMiss ?? 'SKETCHY LANDING';
      const advice = bike.last!.cased ? tips.cased : title.startsWith('LANDED LONG') ? tips.overshot :
        title === 'NOSE HIGH' ? 'Lean forward sooner to bring the nose down.' :
        title === 'NOSE LOW' ? 'Lean back a little earlier to raise the nose.' :
        'Straighten the bars and line both wheels up with the landing.';
      incidents.push({ at: contact, title, advice });
    }
    previous = at;
  }
  for (const [mask, count] of inputs) {
    const controls = decode(mask);
    for (let i = 0; i < count && !run.over; i++) step(controls);
    if (run.over) break;
  }
  return { frames, crossings, markers, incidents, finished: run.over && !run.dead };
}

/** Synchronous: no renderer, animation callback or live Run shares these riders.
 * Only party collisions and league rules need the field. Restore tuning before returning any data. */
export function analyse(rec: Recording, ghost?: GhostTape) {
  const course = courseOf(check(rec));
  if (!course.trail?.downhill) throw new Error('Choose a downhill race to compare lines.');
  const before = snapshot();
  try {
    set(rec.run.tune);
    const field = !!rec.run.party || rec.run.activity?.kind === 'league';
    const run = new Run(course, TUNING, rec.run.at, rec.run.speed, field, rec.run);
    const ride = recordLine(run, rec.inputs, rec);
    if (rec.expect && (run.bike.time !== rec.expect.time || run.bike.x !== rec.expect.x || run.crashes !== rec.expect.crashes)) {
      throw new Error('The recorded ride no longer matches this simulation.');
    }
    if (!ghost) return { course, ride };
    set();
    const other = new Run(course, TUNING, 2, 12, false, { condition: ghost.condition, setup: ghost.setup });
    return { course, ride, ghost: recordLine(other, ghost.inputs) };
  } finally {
    set({}, before);
  }
}

/** Time and pose at first passage. Bracket the crossing on the actual approach,
 * never across a remount or between a crash and the retry that passes it. */
export function atDistance(trace: Trace, x: number): Sample | undefined {
  const { crossings, frames } = trace;
  if (x < crossings[0]!.x) return;
  let low = 0, high = crossings.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (crossings[mid]!.x < x) low = mid + 1;
    else high = mid;
  }
  const b = crossings[low];
  if (!b || b.x === x) return b;
  const a = frames[b.tick - 1]!;
  if (a.leg !== b.leg) return;
  const f = (x - a.x) / (b.x - a.x);
  const mix = (v: number, w: number) => v + f * (w - v);
  return { ...b, x, y: mix(a.y, b.y), angle: mix(a.angle, b.angle), offset: mix(a.offset, b.offset),
    time: mix(a.time, b.time), speed: mix(a.speed, b.speed), ext: mix(a.ext, b.ext) };
}

export function splits(ride: Trace, ghost: Trace) {
  const end = Math.min(ride.crossings.at(-1)!.x, ghost.crossings.at(-1)!.x);
  let start = Math.max(ride.crossings[0]!.x, ghost.crossings[0]!.x);
  const parts = [];
  let previous = 0;
  for (let x = start; x <= end; x = Math.min(x + 10, end)) {
    const a = atDistance(ride, x), b = atDistance(ghost, x);
    if (a && b) {
      const delta = a.time - b.time;
      if (x > start) parts.push({ start, end: x, change: delta - previous, tick: a.tick });
      previous = delta;
      start = x;
    }
    if (x === end) break;
  }
  return parts;
}

export function diagnosis(course: Course, incident: Incident): string {
  const { at, title, advice } = incident, { impact } = at;
  const pitch = wrap(at.angle - Math.atan(course.ground.slope(at.x))) * 180 / Math.PI;
  const detail = impact === undefined ? '' : ` · ${impact.toFixed(1)} m/s impact · ${Math.abs(pitch).toFixed(1)}° ${pitch > 0 ? 'above' : 'below'} slope`;
  return `${title} at ${at.x.toFixed(1)} m${detail}. ${advice}`;
}

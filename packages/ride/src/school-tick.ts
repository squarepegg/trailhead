import type { Controls } from './bike.ts';
import type { Run } from './run.ts';

/** Evidence which isn't in the end-of-run counters. Observation only: a school
 * replay and a live attempt use exactly the same physics and timing. */
class Evidence {
  braked = false;
  entry = 0;
  exit = 0;
  steered = 0;
  manual = 0;
  best = 0;
  across = false;
  bonk = 0;
  landing = 0;
  offset = 0;
  airtime = 0;
  previousX: number;
  start = 0;
  line = '';

  constructor(x: number) { this.previousX = x; }
}

const attempts = new WeakMap<Run, Evidence>();
export function evidence(run: Run): Evidence {
  let e = attempts.get(run);
  if (!e) attempts.set(run, e = new Evidence(run.bike.x));
  return e;
}

export function schoolTick(run: Run, c: Controls): void {
  const e = evidence(run);
  const { bike: b, rush } = run;
  const f = run.course.features[0];
  const x = b.x;
  if (c.brake || c.front || c.rear) e.braked = true;
  if (f?.kind === 'berm') {
    if (x >= f.x0 && !e.entry) e.entry = b.speed;
    if (x >= f.x1 && !e.exit) e.exit = b.speed;
    if (x >= f.x0 && x <= f.x1 && (c.steer ?? 0) * run.course.plan.turn(x) > 0) e.steered += x - e.previousX;
  } else if (f?.lip !== undefined) {
    if (x >= f.lip && !e.entry) e.entry = b.speed;
    if (b.last && b.last.x > f.lip && !e.exit) e.exit = b.speed;
  }
  if (b.manualing) {
    if (!e.manual) e.start = e.previousX;
    e.manual = x - e.start;
    e.best = Math.max(e.best, e.manual);
    if (f?.kind === 'swell' && e.start <= f.x0 && x >= f.x1) e.across = true;
  } else e.manual = 0;
  if (rush?.takeoff && !b.grounded && !b.landingPending) e.line = rush.takeoff;
  // Bonks redirect a short flight, below the normal trick-landing threshold.
  // Judge the first touchdown after bouncing, not the contact that caused it.
  if (rush?.handling.bonk && !e.bonk) e.bonk = x;
  else if (e.bonk && !e.landing && b.grounded && e.airtime >= 0.05) {
    e.landing = x;
    e.offset = Math.abs(rush!.offset);
  }
  e.airtime = b.airTime;
  e.previousX = x;
}

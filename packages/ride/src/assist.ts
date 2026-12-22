import type { Controls } from './bike.ts';
import { CONDITIONS, DEFAULT_RIDE, DIFFICULTIES, type RideOptions } from './mountain.ts';
import type { Run } from './run.ts';
import { wildControls } from './wild.ts';

export function preferences(value: string | null): RideOptions {
  const o = { ...DEFAULT_RIDE };
  if (!value) return o;
  let saved: Partial<RideOptions>;
  try { saved = JSON.parse(value); } catch { return o; }
  if (!saved) return o;
  if (saved.condition && CONDITIONS.includes(saved.condition)) o.condition = saved.condition;
  if (saved.difficulty && DIFFICULTIES.includes(saved.difficulty)) o.difficulty = saved.difficulty;
  for (const key of ['line', 'brake', 'landing', 'ghost', 'practice'] as const) {
    if (typeof saved[key] === 'boolean') o[key] = saved[key];
  }
  if (saved.party === true && !o.practice) o.party = true;
  return o;
}

/** Only fill neutral inputs. The recorder takes these same button presses,
 * so playback, timing and contact physics need no knowledge of assists. */
export function assist(run: Run, c: Controls, options: RideOptions): Controls {
  const r = run.rush;
  // Lines you have to pick are no test if an aid picks them.
  if (!r || r.wipeout || r.trail.track?.natural?.relief) return c;
  const b = run.bike;
  if (b.grounded) {
    // A deliberate G stroke overrides the aid. Holding sprint never does.
    const manualStroke = c.power || (r.pedalDrive && !r.sprint);
    if (r.wild) {
      // Don't steer the bars back to the scouted line or brake both wheels
      // as the rider feathers the rear and lets it roll free again.
      if ((!options.line && !options.brake) || c.rear || r.brakeTurn) return c;
      const aid = wildControls(run, run.condition === 'rain' ? 11 : 13);
      if (options.line && !c.steer && !c.bodyX && !run.freestyle.on) c.steer = aid.steer! * b.facing;
      if (options.brake && !c.front && !c.rear && !manualStroke && aid.brake) c.brake = true;
      return c;
    }
    if (options.line && !c.steer && !c.bodyX && !run.freestyle.on) {
      // Lead the bike round the bend but leave room to ride off-centre.
      const aim = run.course.plan.turn(b.x + 2) * 18 - r.offset * 1.25 - r.heading * 5;
      if (Math.abs(aim) > 0.23) c.steer = aim * b.facing > 0 ? 1 : -1;
    }
    if (options.brake && !c.brake && !c.front && !c.rear && !manualStroke && b.speed > (run.condition === 'rain' ? 12 : 14)) {
      for (const bend of run.course.plan.turns) {
        if (bend.x0 > b.x + b.speed * 1.3) break;
        if (b.x < bend.x1 - 10) {
          c.brake = true;
          break;
        }
      }
    }
  } else if (options.landing && !c.lean && !b.landingPending && b.vy < 0 && b.airTime > 0.15 && Math.abs(b.w) < 3.2) {
    const eta = b.timeToLand;
    if (eta !== null && eta <= 0.45) {
      const pitch = b.angle + b.w * 0.09 - Math.atan(b.ground.slope(b.x + eta * b.vx));
      if (Math.abs(pitch) > 0.12) c.lean = pitch > 0 ? 1 : -1;
    }
  }
  return c;
}

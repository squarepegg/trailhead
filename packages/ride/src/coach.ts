import type { Run } from './run.ts';
import { rollersFor } from './tread.ts';

/** Read the same stations as the tyres. No timer or state to rewind on a retry. */
export function rideCue(run: Run, ghost: Run | undefined): string | undefined {
  const r = run.rush, b = run.bike;
  if (!r || run.over || r.wipeout || b.crashed) return;
  if (!b.grounded) {
    if (b.airTime > .18 && b.vy < 0 && !b.landingPending) return 'Match the slope · straighten the bars';
    return;
  }
  if (r.brakeTurn) return r.brakeTurn;
  if (r.slip > .35) return 'Ease off the brakes · recover grip';
  if (r.activeLine) return 'Hold your line · small steering taps';
  const x = b.x, speed = b.speed;
  if (run.finishX - x < 12) return 'Straighten up · sprint to the line';
  const turns = run.course.plan.turns;
  // Long descents can have hundreds of bends. Find the first unpassed exit.
  let lo = 0, hi = turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (turns[mid]!.x1 <= x) lo = mid + 1;
    else hi = mid;
  }
  const bend = turns[lo];
  if (bend && x >= bend.x0 - speed * 1.3 && Math.abs(bend.to - bend.from) > .35) {
    if (x < bend.x0 && speed > (run.condition === 'rain' ? 12 : 14)) return 'Brake before the bend · release to steer';
    if (x >= bend.x0) return bend.to > bend.from ? 'Carve right · ease off the brakes' : 'Carve left · ease off the brakes';
  }
  const branch = r.trail.secret;
  if (branch && !r.secret && x < branch.x0 && x >= branch.x0 - 22) {
    return branch.side < 0 ? 'Secret left · centre for safety' : 'Secret right · centre for safety';
  }
  if (r.drive > .35) return 'Good drive · carry that speed';
  for (const start of rollersFor(r.trail)) {
    const d = x - start;
    if (d < -12) break;
    if (d >= 12) continue;
    if (d < 0 || d % 6 < 2.75) return 'Hold crouch · pump the downslope';
    if (d % 6 < 5.85) return 'Release on the downslope for speed';
  }
  if (r.takeoff) return 'Release to jump · hold to stay low';
  if (ghost && !ghost.over && ghost.bike.x > x + 3) return 'Chase the ghost · pedal on clear dirt';
  if (x < 16 && r.trail.id === 'meadow-run') return 'Tap to steer · stay on the wide dirt';
}

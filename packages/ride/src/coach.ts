import type { Run } from './run.ts';
import { FORKS } from './forks.ts';
import { choiceHint } from './descent.ts';
import { onReliefRock } from './relief.ts';
import { rollersFor } from './tread.ts';

/** Read the same stations as the tyres. No timer or state to rewind on a retry. */
export function rideCue(run: Run, ghost: Run | undefined): string | undefined {
  const r = run.rush, b = run.bike;
  if (!r || run.over || r.wipeout || b.crashed) return;
  if (!b.grounded) {
    if (r.trail.track?.natural?.bigAir && b.airTime > .12 && b.vy > 1 && !b.jumpTricks.pose) return 'X barspin · hold T tabletop · release before landing';
    if (b.airTime > .18 && b.vy < 0 && !b.landingPending) return 'Match the slope · straighten the bars';
    return;
  }
  if (run.course.detour) {
    for (const fork of FORKS) {
      if (b.x >= fork.x0 - 36 && b.x < fork.x0) return `${fork.direct} straight · turquoise right for ${fork.name}`;
      if (run.line !== run.course && b.x >= fork.x0 && b.x < fork.x0 + 15) return `${fork.name} · brake before the bend`;
    }
    if (b.x > 410 && b.x < 434) return 'Fallen cedar · hop or pass right';
    if (b.x > 592 && b.x < 622) return 'Creek · aim just left of centre';
  }
  const x = b.x, speed = b.speed, natural = r.trail.track?.natural, relief = natural?.relief;
  if (relief) {
    if (onReliefRock(relief, x)) return 'Feather the brake · steer for the gap';
    for (const f of relief) {
      if (f.kind === 'berm' && x >= f.x0 - 20 && x <= f.x1) return 'Let the bank carry you · let go of Pop at the exit';
      if (f.kind === 'rock' && x >= f.x0 - 24 && x < f.x0) return 'Brake to a crawl · first gap is left';
    }
  }
  if (r.brakeTurn) return r.brakeTurn;
  if (r.slip > .35) return 'Ease off the brakes · recover grip';
  if (r.activeLine && !run.course.trail?.choice) return 'Hold your line · small steering taps';
  if (run.finishX - x < 12) return 'Straighten up · sprint to the line';
  if (run.activity?.living?.descent && !natural?.bigAir && speed > 25) {
    const jump = run.line.features.find(f => f.lip !== undefined && x >= f.x0 - 42 && x < f.lip);
    if (jump) return x < jump.x0 ? 'Jump ahead · ease off Sprint' : 'Hold Crouch over the lip · stay low';
  }
  const line = choiceHint(run);
  if (line) return line;
  if (r.activeLine) return 'Hold your line · small steering taps';
  if (natural?.bigAir) {
    const jump = run.line.features.find(f => f.lip !== undefined && x >= f.x0 - 75 && x < f.lip);
    if (jump) {
      const descent = run.activity?.living?.descent;
      if (descent && jump.kind === 'gap') return x < jump.x0 + 7 ? 'No brakes · hold Crouch down the face' : 'Let go of Crouch at the lip';
      if (jump.kind === 'gap' && x < jump.x0 - 8) return 'Ravine · aim for 92 km/h before the ramp';
      if (!descent && x < jump.x0 - 8 && speed > 24) return 'Brake to 80 km/h · avoid overshooting';
      if (x >= jump.x0 - 22) return x < jump.x0 + 7 ? 'Crouch · load the ramp' : 'Release to pop · hold to scrub';
    }
  }
  if (natural?.walls) for (const wall of natural.walls) {
    if (x < wall.x0 - 19 || x > wall.x1) continue;
    if (x > wall.x1 - 16) return 'Carve down to the dirt';
    return wall.side < 0 ? 'Wall left · go wide then carve right' : 'Wall right · go wide then carve left';
  }
  const turns = run.line.plan.turns;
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
  if (!relief) for (const start of rollersFor(r.trail)) {
    const d = x - start;
    if (d < -12) break;
    if (d >= 12) continue;
    if (d < 0 || d % 6 < 2.75) return r.trail.id === 'meadow-run' ? 'Hold Crouch' : 'Hold crouch · pump the downslope';
    if (d % 6 < 5.85) return r.trail.id === 'meadow-run' ? 'Release Crouch into the downslope' : 'Release on the downslope for speed';
  }
  if (r.takeoff && !relief) return 'Release to jump · hold to stay low';
  if (ghost && !ghost.over && ghost.bike.x > x + 3) return 'Chase the ghost · pedal on clear dirt';
  if (x < 16 && r.trail.id === 'meadow-run') return 'Steer gently';
}

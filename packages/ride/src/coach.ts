import type { Course } from './course.ts';
import type { Feature } from './ground.ts';
import type { Run } from './run.ts';
import { FORKS } from './forks.ts';
import { choiceHint } from './descent.ts';
import { onReliefRock } from './relief.ts';
import { ridingWidth, TROUGH } from './rush.ts';
import { rollersFor, treadAt } from './tread.ts';

const RUN_IN = 8, RUN_OUT = 10, HALF_WIDTH = 1.5, JUMP_WARN_SPEED = 25;
const popCues = new WeakMap<Course, readonly { start: number; release: number; lip: number }[]>();

function popRelease(course: Course, jump: Feature, lip: number): number | undefined {
  const { ground, trail } = course;
  const start = jump.x0 - RUN_IN, end = jump.x1 + RUN_OUT;
  if (!trail?.track || start < ground.xs[0]! || end > ground.length - 5) return;
  const overlaps = (x0: number, x1: number) => x0 < end && x1 > start;
  const alternate = trail.choice?.line;
  if (alternate && overlaps(alternate.x0, alternate.x1)) return;
  for (const other of course.features) {
    if (other !== jump && other.lip !== undefined && overlaps(other.x0, other.x1)) return;
  }
  for (const pit of ground.pits) if (overlaps(pit.x0, pit.x1)) return;
  for (const deck of ground.decks) if (overlaps(deck.xs[0]!, deck.xs[deck.xs.length - 1]!)) return;
  for (const rock of ground.rocks) if (overlaps(rock.x0, rock.x1)) return;
  for (let x = start; ; x = Math.min(end, x + 1)) {
    if (ridingWidth(0, 0, x, trail) < HALF_WIDTH || treadAt(x, 0, 0, trail) !== 'hardpack') return;
    if (x === end) break;
  }

  // The case span is the solid top; the catch and run-out must extend beyond it.
  const deck = ground.cases.find(c => c.x0 >= lip && c.x0 <= lip + 1.5);
  if (!deck || deck.x1 - lip < 4 || jump.x1 - deck.x1 < 9) return;
  const top = ground.height(lip), catchHeight = ground.height(deck.x1);
  if (catchHeight - ground.height(deck.x1 + 4) < .4 || catchHeight - ground.height(jump.x1) < 1) return;

  // Find the last continuous rise into the lip. Rush treats a release at
  // the bottom as a pump, so start the cue beyond that part of the trough.
  const { xs, ys } = ground;
  let i = ground.seg(lip);
  if (xs[i] === lip) i--;
  let release = lip;
  for (; i >= 0 && xs[i]! >= jump.x0; i--) {
    if (ys[i + 1]! - ys[i]! < .08 * (xs[i + 1]! - xs[i]!)) break;
    release = xs[i]!;
  }
  release = Math.max(release, jump.x0 + TROUGH + 1);
  if (lip - release < 4 || top - ground.height(release) < 1) return;
  const entry = ground.height(jump.x0);
  let bottom = entry;
  for (let j = ground.seg(jump.x0) + 1; xs[j]! < release; j++) bottom = Math.min(bottom, ys[j]!);
  if (entry - bottom < .35) return;

  for (let j = ground.seg(start); j + 1 < xs.length && xs[j]! < end; j++) {
    const grade = (ys[j + 1]! - ys[j]!) / (xs[j + 1]! - xs[j]!);
    if (grade < -1.25 || (xs[j]! >= lip + 2 && grade > .6)) return;
    if (xs[j]! >= lip && xs[j]! <= deck.x1 && (ys[j]! < top - 1.5 || ys[j]! > top + .6)) return;
  }
  return release;
}

function repoPopCue(course: Course, x: number): string | undefined {
  let cues = popCues.get(course);
  if (!cues) {
    const built = [];
    for (const f of course.features) {
      if ((f.kind !== 'table' && f.kind !== 'stepdown') || f.lip === undefined) continue;
      const release = popRelease(course, f, f.lip);
      if (release !== undefined) built.push({ start: f.x0 - RUN_IN, release, lip: f.lip });
    }
    popCues.set(course, cues = built);
  }
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i]!;
    if (x < cue.start) break;
    if (x < cue.lip) return x < cue.release ? 'Hold Crouch down the approach' : 'Release Crouch up the face · hold to stay low';
  }
}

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
  if (run.activity?.living?.descent && !natural?.bigAir && speed > JUMP_WARN_SPEED) {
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
  if (run.activity?.living && !natural && speed <= JUMP_WARN_SPEED && Math.abs(r.offset) < HALF_WIDTH) {
    const cue = repoPopCue(run.line, x);
    if (cue) return cue;
  }
  if (r.takeoff && !relief) return 'Release to jump · hold to stay low';
  if (ghost && !ghost.over && ghost.bike.x > x + 3) return 'Chase the ghost · pedal on clear dirt';
  if (x < 16 && r.trail.id === 'meadow-run') return 'Steer gently';
}

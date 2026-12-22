import { NO_INPUT, STEP, type Bike, type Controls } from './bike.ts';
import type { Run } from './run.ts';
import type { Digest } from './digest.ts';
import { cos, sin } from './fmath.ts';
import { Ground } from './ground.ts';
import { FORKS } from './forks.ts';
import { onReliefRock, reliefHeight, type ReliefEdge } from './relief.ts';
import { wallAt, wallHeight, type Track } from './tread.ts';
import type { Difficulty } from './mountain.ts';
import type { TrailGrade } from './park.ts';

export interface WildSpan {
  kind: 'rock' | 'log' | 'launch' | 'drop' | 'skinny' | 'bridge' | 'seesaw' | 'camber';
  /** A suspended span has no rideable dirt beside it. */
  suspended?: boolean;
  x0: number;
  x1: number;
  d: number;
  half: number;
  rise: number;
  bend?: number;
  /** Fraction of the rock's half-width rounded off at each edge. */
  bevel?: number;
}
export type WildObstacle = WildSpan | { kind: 'tree'; x: number; d: number; radius: number };
export interface Wild {
  difficulty?: Difficulty;
  minutes: string;
  style: string;
  obstacles: WildObstacle[];
  /** Reconnaissance notes for rivals and the optional riding aid, never a constraint on the tyres. */
  path?: { x0: number; x1: number; d: number; wood?: number }[];
}

// Damping acts on the angle to the trail, not distance from its centre.
// The same support applies to riders, ghosts, the optional line aid and rivals.
const SUPPORT = {
  casual: { damping: 4, bend: .95, loose: .32, clip: .86, clearance: .03, bevel: .46, extra: .37 },
  sport: { damping: 3.1, bend: .78, loose: .54, clip: .76, clearance: .11, bevel: .32, extra: .24 },
  simulation: undefined,
} as const;

/** Geometry belongs to the course: never widen the recipe shared by other runs. */
export function wildCourse(map: Wild, difficulty: Exclude<Difficulty, 'simulation'>, grade: TrailGrade, length: number): Wild {
  const aid = SUPPORT[difficulty];
  const extra = aid.extra * (grade === 'double-black' ? .55 : 1);
  const obstacles = map.obstacles.map(o => {
    if (o.kind === 'rock' || o.kind === 'launch') return { ...o, bevel: aid.bevel };
    if (o.kind !== 'skinny') return o;
    const half = o.half + extra * (1 - .65 * o.x0 / length);
    // Don't sweep up a rider going straight past a curved board on dirt.
    const limit = Math.abs(o.d) - .05;
    return { ...o, half: o.bend && limit > o.half ? Math.min(half, limit) : half };
  });
  return { ...map, difficulty, obstacles };
}

function smooth(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

export function wildCenter(o: WildSpan, x: number): number {
  return o.bend ? o.d + o.bend * sin(Math.PI * (x - o.x0) / (o.x1 - o.x0)) : o.d;
}

function ramp(u: number): number { return smooth(Math.min(u, 1 - u) / .22); }

/** Taper the footprint away from the crown so that a glancing wheel
 * can miss the narrow toe of a stone but still hit its broad middle. */
export function rockWidth(o: WildSpan, u: number): number {
  return o.half * (.26 + .74 * Math.sqrt(4 * u * (1 - u)));
}

/** Survey shared with the mesh. Positive d goes right; positive lift is uphill. */
export function wildLift(o: WildSpan, x: number, d: number, tilt = 0): number {
  const side = d - wildCenter(o, x);
  if (x < o.x0 || x > o.x1 || Math.abs(side) > o.half + 1e-6) return 0;
  const u = (x - o.x0) / (o.x1 - o.x0);
  switch (o.kind) {
    case 'camber': return side * o.rise * smooth(Math.min(u, 1 - u) * 5);
    case 'rock':
    case 'launch': {
      const rock = o.kind === 'rock';
      const edge = Math.abs(side) / (rock ? rockWidth(o, u) : o.half);
      const lift = rock ? o.rise * sin(Math.PI * u) * Math.sqrt(Math.max(0, 1 - edge ** 2))
        : o.rise * (u < .75 ? (u / .75) ** 2 : 4 * (1 - u));
      return o.bevel ? lift * smooth((1 - edge) / o.bevel) : lift;
    }
    case 'log': return o.rise * Math.sqrt(4 * u * (1 - u));
    case 'drop': return o.rise * smooth(u);
    case 'seesaw': return ramp(u) * (o.rise + tilt * (x - (o.x0 + o.x1) / 2));
    default: return o.rise * ramp(u);
  }
}

const start = (o: WildObstacle) => o.kind === 'tree' ? o.x : o.x0;
const end = (o: WildObstacle) => o.kind === 'tree' ? o.x : o.x1;
const isWood = (o: WildSpan) => o.kind === 'skinny' || o.kind === 'bridge' || o.kind === 'seesaw' || o.kind === 'drop';

/** A short slice along this bike's actual bearing, never a change to the shared course.
 * Both contact patches, the frame and the head query the same slice at each substep.
 * Keep the regular ground solver on unmodified dirt, including tables and slabs. */
export class WildRide {
  readonly support: typeof SUPPORT[Difficulty];
  readonly bend: number;
  readonly #map: Wild;
  readonly #track: Track;
  readonly #slice = new Ground(Array.from({ length: 41 }, (_, i) => i / 10), Array(41).fill(0));
  #first = 0;
  #root = 0;
  #deck?: WildSpan;
  #entered = false;
  readonly #cleared = new Set<number>();
  #walls?: Set<number>;
  #wallStart: number | undefined;
  get walls(): number { return this.#walls?.size ?? 0; }
  completed: string | null = null;
  get crossings(): number { return this.#cleared.size; }
  get active(): string | null { return this.#deck && this.#entered ? this.#deck.kind : null; }
  #pivot?: WildSpan;
  #tilt = .1;
  #tipSpeed = 0;
  #clipped?: WildObstacle;
  surface?: 'rock' | 'wood';
  camber = 0;
  ground?: Ground;

  constructor(map: Wild, track: Track) {
    this.support = SUPPORT[map.difficulty ?? 'simulation'];
    // The mountain has no bank to steer for you. Casual still gives a tow.
    // A bank you can climb turns the bike itself; steering for the rider would hide it.
    this.bend = track.natural?.relief ? 0 : track.natural && map.difficulty === 'sport' ? .45 : this.support?.bend ?? 0;
    this.#map = map;
    this.#track = track;
  }

  tiltAt(o: WildSpan): number { return o === this.#pivot ? this.#tilt : .1; }

  digest(d: Digest): void {
    d.num(this.#tilt).num(this.#tipSpeed).num(this.#deck?.x0 ?? -1).num(this.#pivot?.x0 ?? -1).num(this.#clipped ? start(this.#clipped) : -1);
    d.bool(this.#entered).str(this.completed).num(this.#cleared.size);
    for (const x of this.#cleared) d.num(x);
    if (this.#track.natural?.walls) {
      d.num(this.#wallStart ?? -1).num(this.walls);
      if (this.#walls) for (const x of this.#walls) d.num(x);
    }
  }

  remount(): void {
    this.#deck = this.#pivot = this.#clipped = undefined;
    this.#wallStart = undefined;
    this.#entered = false;
    this.#tilt = .1;
    this.#tipSpeed = this.camber = this.#first = this.#root = 0;
    this.ground = this.surface = undefined;
  }

  #balance(o: WildSpan, b: Bike, weight: number): void {
    if (this.#pivot !== o) {
      this.#pivot = o;
      this.#tilt = .1;
      this.#tipSpeed = 0;
    }
    const arm = b.x - (o.x0 + o.x1) / 2 + weight * .55;
    const load = b.grounded ? Math.max(-1, Math.min(1, arm)) : 0;
    this.#tipSpeed += STEP * (-load * 3.6 - 5 * this.#tipSpeed);
    this.#tilt += this.#tipSpeed * STEP;
    if (Math.abs(this.#tilt) > .1) {
      this.#tilt = Math.sign(this.#tilt) * .1;
      this.#tipSpeed = 0;
    }
  }

  /** Pay only a crossing from the foot to the far ramp, not a sideways
   * entry or a second pass over the same boards after a checkpoint. */
  rideOut(b: Bike, offset: number, track: Track = this.#track): void {
    if (track.natural?.walls) {
      const wall = wallAt(b.x, track.natural);
      if (!wall || b.crashed || !b.grounded || b.speed < 10 || wallHeight(wall, b.x, offset) < .65) {
        this.#wallStart = undefined;
      } else {
        this.#wallStart ??= b.x;
        if (b.x - this.#wallStart >= 10 && !this.#walls?.has(wall.x0)) {
          (this.#walls ??= new Set()).add(wall.x0);
          this.completed = `Wall ride · ${this.walls}`;
        }
      }
    }
    const o = this.#deck;
    if (!o || o.kind === 'drop' || b.crashed) return;
    if (Math.abs(offset - wildCenter(o, b.x)) > o.half) this.#entered = false;
    else if (b.grounded && b.x >= o.x0 && b.x < o.x0 + 1) this.#entered = true;
    if (!this.#entered || b.x < o.x1 || !b.grounded) return;
    this.#entered = false;
    if (this.#cleared.has(o.x0)) return;
    this.#cleared.add(o.x0);
    this.completed = `${o.kind} cleared · ${this.crossings}`;
    const drive = 1 + 1.4 / Math.max(4, b.speed);
    b.vx *= drive;
    b.vy *= drive;
  }

  #clip(b: Bike, obstacle: WildObstacle): void {
    this.#clipped = obstacle;
    const retain = this.support?.clip ?? .68;
    b.vx *= retain;
    b.vy *= retain;
    b.combo = b.flow = 0;
  }

  /** The hole or ledge whose far edge the front tyre crossed between two stations. */
  edgeHit(from: number, to: number, d: number): ReliefEdge | undefined {
    for (const f of this.#track.natural?.relief ?? []) {
      if (f.x0 > to) break;
      if ((f.kind === 'hole' || f.kind === 'ledge') && from < f.x1 && to >= f.x1 && Math.abs(d - f.d) < f.half - .12) return f;
    }
  }

  prepare(b: Bike, offset: number, heading: number, weight: number): number {
    const { obstacles } = this.#map;
    const x = b.x, yaw = sin(heading), along = cos(heading);
    const roots = this.#track.roots;
    this.camber = 0;
    this.ground = this.surface = undefined;
    let glance = 0;
    while (this.#first < obstacles.length && end(obstacles[this.#first]!) < x - 2) this.#first++;
    if (roots) while (this.#root < roots.length && roots[this.#root]!.x < x - 12) this.#root++;
    const activeRoot = roots?.[this.#root];
    let raised = false;
    for (let i = this.#first; i < obstacles.length; i++) {
      const o = obstacles[i]!;
      if (start(o) > x + 2) break;
      if (o.kind === 'tree') {
        // Project onto the handlebar perpendicular to the frame, not a point at the saddle.
        const dx = o.x - x, dy = o.d - offset;
        const fore = dx * along + dy * yaw, side = dy * along - dx * yaw;
        const reach = Math.abs(side) - o.radius;
        if (fore < -.55 - o.radius || fore > .62 + o.radius) continue;
        const atBars = Math.abs(fore - .42) < o.radius + .09;
        if (reach < (this.support?.clearance ?? .17) || (!this.support && atBars && reach < .34)) {
          b.crashed = true;
          b.crashCause = 'tree';
        } else if (reach < .44 && atBars && this.#clipped !== o) {
          this.#clip(b, o);
          glance = -Math.sign(side) * (this.support ? .045 : .13);
        }
        continue;
      }
      if (o.x1 < x - 2) continue;
      const side = offset - wildCenter(o, x);
      if (o.kind === 'camber') {
        const u = (x - o.x0) / (o.x1 - o.x0);
        if (Math.abs(side) <= o.half) this.camber = o.rise * smooth(Math.min(u, 1 - u) * 5);
      } else if (o.bevel && this.#clipped !== o && b.frontOn && this.#deck === undefined) {
        // Only a wheel skimming the outer band loses speed. A square hit
        // still loads the suspension or launches, and a hop clears the rock.
        const axle = .5 * b.tuning.wheelbase * b.facing;
        const u = (x + axle * along - o.x0) / (o.x1 - o.x0);
        const distance = Math.abs(side + axle * yaw);
        if (u >= 0 && u <= 1 && distance > o.half * (1 - o.bevel) &&
            distance <= (o.kind === 'rock' ? rockWidth(o, u) : o.half)) this.#clip(b, o);
      } else if (isWood(o)) {
        // Enter from the foot or land from above. Riding beside a raised plank cannot pull a bike up onto it.
        if (!this.#deck && x >= o.x0 - 1 && x <= o.x1 && Math.abs(side) <= o.half &&
            b.y - b.ground.height(x) - b.ext >= wildLift(o, x, offset, this.tiltAt(o)) + .32) this.#deck = o;
        if (o.suspended && x > o.x0 + 5 && x < o.x1 - 5 && b.grounded && (this.#deck !== o || Math.abs(side) > o.half)) {
          b.crashed = true;
          b.crashCause = 'deck';
        }
        if (this.#deck !== o) continue;
        if (o.kind === 'seesaw') this.#balance(o, b, weight);
        const axle = b.tuning.wheelbase * .5;
        for (let sign = -1; sign <= 1; sign += 2) {
          const station = x + sign * axle * along;
          if (station < o.x0 || station > o.x1) continue;
          const d = offset + sign * axle * yaw;
          if (Math.abs(d - wildCenter(o, station)) <= o.half) continue;
          if (b.grounded && wildLift(o, station, wildCenter(o, station), this.tiltAt(o)) > .24) {
            b.crashed = true;
            b.crashCause = 'deck';
          }
        }
      }
      if (Math.abs(side) < o.half + 2) raised = true;
      if (o.kind !== 'camber' && x >= o.x0 && x <= o.x1) {
        const width = o.kind === 'rock' ? rockWidth(o, (x - o.x0) / (o.x1 - o.x0)) : o.half;
        if (Math.abs(side) <= width) this.surface = isWood(o) ? 'wood' : 'rock';
      }
    }
    if (this.#deck && (x > this.#deck.x1 + 1 || Math.abs(offset - wildCenter(this.#deck, x)) > this.#deck.half + .4)) {
      this.#deck = undefined;
      this.#entered = false;
    }
    const relief = this.#track.natural?.relief;
    let cut = false;
    if (relief) for (const f of relief) {
      if (f.x0 > x + 3) break;
      if (f.x1 > x - 3) cut = true;
    }
    // A bank carries the bike round. The side of a hole or ledge only tugs at it.
    if (cut) this.camber += (reliefHeight(relief!, x, offset + .2) - reliefHeight(relief!, x, offset - .2)) / .4 * (onReliefRock(relief, x) ? .22 : 1);
    if (!raised && !cut && (!activeRoot || activeRoot.x > x + 12)) return glance;
    const { xs, ys } = this.#slice;
    for (let j = 0; j < xs.length; j++) {
      const delta = (j - 20) * .1, station = x + delta, d = offset + yaw * delta;
      let lift = 0;
      if (roots && Math.abs(d) <= (this.#track.natural?.widthAt?.(station) ?? this.#track.width)) {
        for (let i = this.#root; i < roots.length; i++) {
          const root = roots[i]!;
          if (root.x > station + 10) break;
          const distance = Math.abs(station - root.x - root.skew * d);
          if (distance < .27) lift = Math.max(lift, .046 * (1 - (distance / .27) ** 2));
        }
      }
      if (raised) for (let i = this.#first; i < obstacles.length; i++) {
        const o = obstacles[i]!;
        if (start(o) > station) break;
        if (o.kind === 'tree' || o.x1 < station || isWood(o) && this.#deck !== o) continue;
        lift += wildLift(o, station, d, this.tiltAt(o));
      }
      if (cut) lift += reliefHeight(relief!, station, d);
      xs[j] = station;
      ys[j] = b.ground.height(station) + lift;
    }
    this.ground = this.#slice;
    return glance;
  }
}

/** Follow a scouted line with ordinary steering and braking. Look ahead for
 * the next corner's peak curvature; braking in the turn consumes tyre grip. */
export function wildControls(run: Run, pace: number, lane = 0, rideWood = false): Controls {
  const r = run.rush!, b = run.bike, plan = run.line.plan;
  const x = b.x, v = Math.max(4, b.vx);
  const wet = run.condition === 'rain';
  let target = lane, limit = pace;
  const natural = r.trail.track?.natural;
  // Plan from the run-in, not the lip: braking to corner pace on a big
  // table leaves even the fastest rider stranded on the deck.
  const jump = natural?.bigAir && run.line.features.find(f => f.lip !== undefined && x >= f.x0 - 110 && x < f.lip);
  if (jump) limit = jump.kind === 'gap' ? 26 : Math.min(22, pace + 8);
  if (run.course.detour && rideWood) for (const fork of FORKS) {
    const approach = fork.x0 - x;
    if (approach > 27 || approach < 0) continue;
    target += (1 - lane) * smooth((27 - approach) / 10);
    limit = Math.min(limit, 10);
  }
  for (const line of r.trail.wild!.path ?? []) {
    if (line.x1 < x - 12) continue;
    if (line.x0 > x + 22) break;
    const approach = smooth(Math.min((x + 22 - line.x0) / 16, (line.x1 + 12 - x) / 12));
    target += (line.d - lane) * approach;
    limit = Math.min(limit, wet ? 9 : 11);
    if (rideWood && line.wood !== undefined) target = lane + (line.wood - lane) * approach;
    break;
  }
  for (const bend of plan.turns) {
    if (x > bend.x1 - 3) continue;
    if (bend.x0 > x + 48) break;
    const radius = (bend.x1 - bend.x0) / (1.5 * Math.abs(bend.to - bend.from));
    const corner = Math.sqrt(radius * (wet ? 4.5 : 6.4));
    limit = Math.min(limit, Math.sqrt(corner * corner + 6 * Math.max(0, bend.x0 - x - 6)));
    break;
  }
  const turn = plan.turn(x + v * .11) / plan.scale(x);
  const error = target - r.offset;
  const aid = r.wild!.support;
  const arc = v * v * turn / (natural ? Math.max(.5, 1 - turn * r.offset) : 1);
  const force = arc * (1 - r.wild!.bend) + 7 * error -
    (4.7 - (aid?.damping ?? 0)) * v * r.heading + r.wild!.camber * b.tuning.gravity;
  const steer = Math.round(Math.max(-1, Math.min(1, force / (natural && aid ? 6 : 9))) * 100) / 100;
  const face = natural?.bigAir ? jump : run.course.features.find(f => f.kind === 'table' && x >= f.x0 - 5 && x <= f.x1);
  const brake = (!face || x < face.x0 - 5) && b.speed > limit;
  const pump = !!face && (natural?.bigAir ? x >= face.x0 - 9 && x < face.x0 + 10 : x < face.lip! + 2);
  return { ...NO_INPUT, steer: b.grounded ? steer : 0, brake, pedal: !brake, pump };
}

import { NO_INPUT, STEP, type Bike, type Controls, type Touchdown } from './bike.ts';
import type { Bot } from './bots.ts';
import type { Digest } from './digest.ts';
import type { Feature, Knot, PathBuilder } from './ground.ts';
import type { Trail, TrailBuilder } from './park.ts';
import { A_LINE_SECRET, banked, cliffSide, cutDistance, ROLLERS, rollersFor, rootSkew, rutLine, secretBlend, treadAt, wallAt, wallHeight, type Tread } from './tread.ts';
import type { Condition, CrewEvent } from './mountain.ts';
import { CHUTE_LINE, LineRide } from './lines.ts';
import type { Plan } from './plan.ts';
import { onBoulder, onReliefRock } from './relief.ts';
import type { Season } from './activity.ts';
import { Handling } from './handling.ts';
import { cos, sin } from './fmath.ts';
import { WildRide, wildControls } from './wild.ts';

export const RUSH = {
  load: 0.1, pump: 1.05, maxDrive: 21, landing: 1.4, trick: 0.75,
  travel: 0.20, airGravity: 22, airAssist: 0.21, airSpin: 5.8, cleanAngle: 0.36,
  grip: 9, shoulder: 0.75, wipeout: 1.15,
};

const unit = (v: number) => Math.max(0, Math.min(1, v));

// Slabs also use the bike's low longitudinal rock grip. A rut guides the
// front tyre instead of simply slowing the rider like a loose shoulder.
const SOIL: Record<Tread, { hold: number; bite: number; buzz: number; drag: number }> = {
  hardpack: { hold: 1, bite: 1, buzz: 0, drag: 0 },
  bumps: { hold: 0.83, bite: 0.57, buzz: 1, drag: 0.8 },
  marbles: { hold: 0.54, bite: 0.62, buzz: 0.34, drag: 1.1 },
  roots: { hold: 0.48, bite: 0.52, buzz: 0.96, drag: 1.8 },
  rut: { hold: 0.94, bite: 0.86, buzz: 0.33, drag: 0.24 },
  slab: { hold: 0.79, bite: 0.74, buzz: 0.75, drag: 0.32 },
  blown: { hold: 0.64, bite: 0.6, buzz: 0.83, drag: 1.6 },
  granite: { hold: 1, bite: 1.05, buzz: 0.06, drag: 0 },
};

/** Trails with real side-to-side ground: the rider sits low by default, and
 * the ground, not the button, does the compressing. */
const STANCE = { rest: .35, load: .6, hop: 3.1, hopLoad: 3.1, carry: .42, exit: 2.6, clear: 12, ledge: .19 };

/** Taper the bench on the exposed chutes, opening it up again before the lip. */
export function exposure(x: number, trail?: Trail): number {
  if (trail?.track?.natural) return Math.abs(cliffSide(x, trail));
  const t = unit((15 - cutDistance(x, trail)) / 7);
  return t * t * (3 - 2 * t);
}

/** The outside of a turn climbs into the bank. Shared by tyre contact and terrain. */
export function ridingWidth(turn: number, side: number, x: number, trail: Trail = A_LINE_RUSH): number {
  if (trail.track?.natural) {
    const cut = trail.track.natural;
    const width = cut.widthAt?.(x) ?? trail.track.width;
    const outside = -Math.sign(side) * turn;
    const wall = wallAt(x, cut);
    if (wall && wall.side * side > 0) return width + (3.6 - width) * unit(Math.min(x - wall.x0, wall.x1 - x) / 10);
    return width + (banked(x, cut) ? 1.12 * unit(outside / .04) : .22 * unit(outside / .08));
  }
  let width = (trail.track?.width ?? 1.1) - 0.38 * exposure(x, trail) + 1.25 * unit(-Math.sign(side) * turn / 0.03);
  if (trail.id === A_LINE_RUSH.id && side > 0 && x > CHUTE_LINE.x0 && x < CHUTE_LINE.x1 + 13) {
    // The high bench runs off the outside wall and narrows into the first transfer.
    const blend = unit(Math.min((x - CHUTE_LINE.x0) / 5, (CHUTE_LINE.x1 + 13 - x) / 13));
    width += Math.max(0, CHUTE_LINE.d + CHUTE_LINE.half - width) * blend;
  }
  const s = trail.secret;
  if (!s || side * s.side <= 0) return width;
  return width + Math.max(0, s.offset + 1 - width) * secretBlend(x, trail);
}

export function shoulderWidth(x: number, side: number, trail?: Trail): number {
  if (trail?.track?.natural) {
    const cliff = cliffSide(x, trail);
    return cliff ? (side * cliff > 0 ? .42 : .55) : trail.track.shoulder;
  }
  return (trail?.track?.shoulder ?? RUSH.shoulder) * (1 - (side > 0 ? 0.82 : 0.4) * exposure(x, trail));
}

/** Distance from the start of each compression to its lowest point. */
export const TROUGH = 7;
export const TUNNEL = 392.8;
const CHUTE = -1;
const DEEP = 19;
const CLEAR = 12;
// Wheel contact flickers over bumps and ends just before a rider sees the lip.
const POP_GRACE = 0.12;
const ABSORB = { ROLL: 0, SCRUB: 0.33, PUMP: 0.23, POP: 0, 'PRE-JUMP': 0.43 };
const CARRY = 0.42;
const LANDING = {
  hardImpact: 10, fullImpactLossAt: 12.5, reboundImpact: 8, crossLimit: .4, barsPitch: -.78, barsImpact: 3,
  roughLoss: .04, caseLoss: .28, lateTrickLoss: .15, impactLoss: .34, pitchLoss: .18, crossLoss: .19,
};

/** A tight trough, rising wall, short top and steep backside. */
export function hit(p: PathBuilder, face: number, split: boolean, rise = 7, gap = 0): void {
  const x0 = p.x;
  const bottom = x0 + TROUGH;
  const low = p.y + p.slope * TROUGH / 2;
  const lip = bottom + rise + 2;
  const y = low + rise;
  const knots: Knot[] = [
    [x0, p.y, p.slope], [bottom, low, 0], [lip, y, face],
    [lip + 1.5, y + 0.45, 0],
  ];
  if (split) {
    if (gap) {
      p.pits.push({ x0: lip + 2, x1: lip + gap });
      knots.push([lip + 2, y + 0.4, 0], [lip + 2.5, y - 5, 0], [lip + gap - 0.5, y - 5, 0], [lip + gap, y - 0.1, 0]);
    }
    if (gap >= 9) knots.push([lip + (gap + CLEAR) / 2, y + 0.12, 0]);
    else for (let u = gap ? 9 : 3; u < CLEAR; u += 3) {
      knots.push([lip + u, y - 0.25, 0], [lip + u + 1.5, y + 0.12, 0]);
    }
    knots.push([lip + CLEAR, y - 0.25, -0.5]);
  } else knots.push([lip + 8, y, -0.25]);
  const edge = split ? CLEAR : 8;
  knots.push([lip + edge + 4, y - 3, -1], [lip + edge + 13, y - 12, p.slope]);
  p.spline(knots);
  p.cases.push({ x0: lip + 1, x1: lip + edge });
  p.features.push({ kind: split ? 'stepdown' : 'table', x0, lip, x1: p.x });
  if (split) p.features.push({ kind: 'whoops', x0: lip + (gap || 3), x1: lip + CLEAR });
}

/** Blend the grade as in TrailBuilder.go, superimposing two rounded crests.
 * The whole profile, including the dip, goes through the wheel solver. */
function rhythm(t: TrailBuilder, start: number, grade: number, blend: number, straight: number): void {
  const p = t.p;
  const x0 = p.x, y = p.y;
  const knots: Knot[] = [[x0, y, t.m]];
  const add = (x: number, lift = 0) => {
    const dx = x - x0;
    const u = Math.min(1, dx / blend);
    const m = t.m + (grade - t.m) * u;
    knots.push([x, y + (t.m + m) * u * blend / 2 + Math.max(0, dx - blend) * grade + lift, m]);
  };
  add(start);
  add(start + 3, 0.23);
  add(start + 6);
  add(start + 9, 0.18);
  add(start + 12);
  add(x0 + blend + straight);
  p.spline(knots, 0.15);
  p.features.push({ kind: 'swell', x0: start, x1: start + 12 });
  t.m = grade;
}

export const A_LINE_RUSH: Trail = {
  id: 'a-line-rush', name: 'A-Line Rush', grade: 'black', real: null, hue: 24,
  downhill: true, secret: A_LINE_SECRET,
  about: 'Brake before the berms. Hold your line. Clear the gap.', line: {}, brake: true,
  build(t) {
    const turn = (length: number, rock = false, rollers?: number) => {
      const p = t.p;
      const approach = p.x;
      t.go(-0.12, 2, 12);
      if (rock) p.rocks.push({ x0: approach, x1: p.x });
      // Shallow transverse ridges under both tyres, not artificial camera noise.
      const start = p.x;
      for (let i = 0; i < 6; i++) {
        const x = p.x, y = p.y, m = t.m;
        p.spline([[x, y, m], [x + 0.7, y + 0.7 * m + 0.055, m], [x + 1.6, y + 1.6 * m, m]], 0.15);
      }
      p.features.push({ kind: 'rollers', x0: start, x1: p.x });
      const x0 = p.x;
      t.go(-0.12, length);
      p.features.push({ kind: 'berm', x0, x1: p.x });
      if (rollers !== undefined) rhythm(t, rollers, CHUTE, 26, 4);
      else t.go(CHUTE, 4, 26);
    };
    t.section('drop-in', 'Braking bumps', () => {
      rhythm(t, ROLLERS[0], CHUTE, 16, 10);
      turn(32);
    });
    t.section('send', 'Upper table', () => t.chunk(p => hit(p, 1.35, false, 6)));
    t.section('flow', 'Rock roll', () => turn(36, true, ROLLERS[1]));
    t.section('send', 'Gap', () => {
      t.chunk(p => hit(p, 1.45, true, 7, 8));
      t.chunk(p => hit(p, 1.4, false));
    });
    t.section('send', 'Middle', () => {
      turn(34);
      t.chunk(p => hit(p, 1.5, false, 8));
      t.chunk(p => hit(p, 1.4, true));
    });
    t.section('send', 'Lower tables', () => {
      turn(32, false, ROLLERS[2]);
      t.chunk(p => hit(p, 1.45, false, 6));
      t.chunk(p => hit(p, 1.35, false, 6));
      t.chunk(p => hit(p, 1.5, true));
      rhythm(t, ROLLERS[3], -0.2, 18, 16);
    });
  },
};

/** One stroke per face. The release point chooses drive or lift.
 * Only a confirmed clean landing from that lip banks another link. */
export class Rush {
  trail: Trail;
  readonly condition: Condition;
  readonly handling = new Handling();
  readonly wild?: WildRide;
  season?: Season;
  secret = false;
  #onBranch = false;

  readonly event?: CrewEvent;
  readonly #routes = new LineRide();
  get gates(): number { return this.#routes.gates; }
  get kicker(): boolean { return this.#routes.kicker; }
  get activeLine(): string | null { return this.wild?.active ?? this.#routes.active?.name ?? null; }
  get completedLine(): string | null {
    if (this.trail.choice && this.#routes.completed) return this.#routes.completed;
    return this.wild?.completed ?? this.#routes.completed;
  }
  get failedLine(): string | null { return this.#routes.failed; }
  get missedLine(): boolean { return this.#routes.missed; }
  get checkGap() { return this.#routes.nearGap ? this.#routes.checkGap : undefined; }
  get gradeShort(): boolean { return !!this.#routes.active?.rise; }

  constructor(trail: Trail = A_LINE_RUSH, condition: Condition = 'bluebird', event?: CrewEvent) {
    this.trail = trail;
    if (trail.wild) this.wild = new WildRide(trail.wild, trail.track!);
    this.condition = condition;
    this.event = event;
  }

  /** Metres and radians relative to the trail. Positive is rider's right. */
  offset = 0;
  /** Standalone Draw ride only: target in physical lateral metres, not a bar input. */
  drawOffset?: number;
  heading = 0;
  carve = 0;
  whip = 0;
  slip = 0;
  /** Rear wheel yaw relative to the travel line. Rightward skid is positive. */
  drift = 0;
  #brakeSlide = false;
  get spunOut(): boolean { return this.#brakeSlide && Math.abs(this.drift) > 1.08; }
  get brakeTurn(): string | null {
    if (!this.#brakeSlide || this.wipeout) return null;
    if (Math.abs(this.drift) > .77) return this.drift > 0 ? 'RELEASE B · COUNTER RIGHT' : 'RELEASE B · COUNTER LEFT';
    return this.handling.rear > .25 ? 'BRAKE TURN · RELEASE B' : 'GRIPPING';
  }
  compression = 0;
  braking = 0;
  rough = 0;
  tread: Tread = 'hardpack';
  chatter = 0;
  /** Rider over the axles: back (-1) to forward (+1). */
  weight = 0;
  bank = 0;
  /** Signed pressure into the outside bank, positive for a right turn. */
  bankPress = 0;
  coasting = false;
  /** Remaining legs and actual effort at the rear wheel, both normalised. */
  stamina = 1;
  sprint = 0;
  #lowTime = 0;
  tuck = 0;
  drive = 0;
  #wallLoad = 0;
  #press = 0;

  get #traction(): number {
    const slick = this.tread === 'slab' || this.tread === 'roots';
    const weather = this.condition === 'rain' ? (slick ? 0.58 : 0.89) : this.condition === 'overcast' && !slick ? 1.1 : 1;
    if (this.season === 'winter') return weather * (slick ? 0.7 : 0.82);
    if (this.season === 'autumn' && Math.abs(this.offset) > (this.trail.track?.width ?? 1.1) * 0.72) return weather * 0.74;
    return weather;
  }

  get brakeBite(): number { return SOIL[this.tread].bite * this.#traction; }
  get bodyY(): number { return this.handling.bodyY; }
  /** How low the rider sits without holding Pop, 0 to 1 of full travel. */
  stance: number | undefined;

  /** Low by default, lower as the ground pushes back: up a bank or through the bottom of a dip. */
  #settle(b: Bike): void {
    const bend = (b.ground.slope(b.x + 1) - b.ground.slope(b.x - 1)) / 2;
    const push = b.grounded ? unit(Math.max(this.bank, bend * b.vx * b.vx / 20)) : 0;
    const target = STANCE.rest + STANCE.load * push;
    this.stance = (this.stance ?? STANCE.rest) + (target - (this.stance ?? STANCE.rest)) * STEP * 9;
  }

  /** The far lip of a hole stops a slow, heavy front wheel. Speed skims it;
   * a light front or a pop goes over. Rolling off a ledge costs a hit. */
  #snag(b: Bike, from: number, c: Controls): void {
    const axle = .5 * b.tuning.wheelbase * b.facing;
    // The front has already dropped off a ledge by its edge: only a real hop misses it.
    const edge = b.airTime < .15 && this.wild!.edgeHit(from + axle, b.x + axle, this.offset);
    if (!edge || edge.kind === 'hole' && !b.frontOn) return;
    if (edge.kind === 'ledge') {
      b.vx *= 1 - STANCE.ledge;
      b.vy *= 1 - STANCE.ledge;
      return;
    }
    const heavy = c.lean === -1 ? .3 : 1 + .3 * Math.max(0, this.weight);
    const bite = unit((STANCE.clear - b.vx) / 5) * heavy;
    if (bite < .1) return;
    const retain = 1 - .55 * Math.min(1, bite);
    b.vx *= retain;
    b.vy *= retain;
    b.combo = b.flow = 0;
    this.handling.snag = .9;
  }
  get pedalDrive(): number { return this.handling.pedalDrive; }
  // Extend against the dirt until the lip supplies lift. Extending past
  // neutral halfway up the face unloads the tyres early and kills the jump.
  get planted(): boolean { return this.drive >= 0; }
  wipeout = 0;
  washedOut = false;
  chain = 0;
  // A checkpoint retry cannot bank the same high line twice.
  readonly #cleared = new Set<number>();
  get skips(): number { return this.#cleared.size + (this.wild?.crossings ?? 0); }
  lastSkip = false;
  lastBigSend = false;
  /** Most useful correction for the last unclean landing, for the race HUD. */
  lastMiss: string | null = null;
  #armed: number | null = null;
  #preload = 0;
  #bias = 0;
  #flight: Feature | null = null;
  #line: keyof typeof ABSORB = 'ROLL';
  #contact: (Touchdown & {
    face: Feature | null;
    line: keyof typeof ABSORB;
    window: 'short' | 'normal' | 'long';
  }) | null = null;
  #upHeld: 'compress' | 'trick' | null = null;
  #hopping = false;

  get takeoff() {
    if (this.#hopping) return this.handling.preJump ? 'PRE-JUMP' : 'POP';
    return this.#armed !== null || this.#flight ? this.#line : null;
  }

  #window(f: Feature | null, x: number): 'short' | 'normal' | 'long' {
    if (!f) return 'normal';
    if (f.kind === 'stepdown' ? x - f.lip! <= CLEAR : x < (f.zone?.x0 ?? f.lip! + 8)) return 'short';
    return x > (f.zone?.x1 ?? f.lip! + DEEP) ? 'long' : 'normal';
  }

  // The renderer can only predict the intended window. Scoring freezes the
  // launch and the real contact here, before a bounce or the next lip.
  readonly cleanAt = (x: number, touch?: Touchdown): boolean => {
    const window = this.#window(this.#flight, x);
    if (!touch) return window === 'normal';
    const cross = Math.abs(touch.cross) > Math.abs(this.whip) ? touch.cross : this.whip;
    this.#contact = { ...touch, cross, face: this.#flight, line: this.#line, window };
    // The authored transition already accounts for the designed load.
    // A long touchdown has no such catch; judge it by the load on contact.
    return window !== 'short' && (window !== 'long' || touch.impact < LANDING.hardImpact) && Math.abs(cross) <= LANDING.crossLimit;
  };
  #stroke: 'loaded' | 'scrubbed' | null = null;

  /** Start carving at the top of the face. Lay flat just past the crest,
   * then bring the wheels in line before the shortest clean landing. */
  scrubPose(b: Bike, features: readonly Feature[]): number {
    if (b.crashed || this.#armed !== null) return 0;
    let d: number;
    if (this.#line === 'SCRUB' && this.#flight) {
      if (b.landingPending) return 0;
      d = b.x - this.#flight.lip!;
    } else {
      if (!this.#stroke || !b.grounded || b.ext > -RUSH.load) return 0;
      const lip = features.find(f => f.lip !== undefined && b.x < f.lip && f.lip - b.x < 1)?.lip;
      if (lip === undefined) return 0;
      d = b.x - lip;
    }
    const t = Math.max(0, Math.min(1, (d + 1) / 3, (8 - d) / 4));
    return t * t * (3 - 2 * t);
  }

  digest(d: Digest): void {
    d.str(this.trail.id).str(this.condition).bool(this.secret).bool(this.#onBranch);
    this.handling.digest(d.str(this.season));
    this.wild?.digest(d);
    if (this.#brakeSlide) d.str('brake turn');
    this.#routes.digest(d.str(this.event ?? ''));
    d.num(this.chain).num(this.skips).bool(this.lastSkip).bool(this.lastBigSend).str(this.lastMiss);
    d.num(this.#armed ?? -1).num(this.#flight?.lip ?? -1).str(this.#stroke ?? '').str(this.#line);
    d.str(this.#upHeld ?? '').bool(this.#hopping);
    d.num(this.offset).num(this.heading).num(this.carve).num(this.whip).bool(!!this.#contact);
    const l = this.#contact;
    if (l) d.num(l.face?.lip ?? -1).str(l.line).str(l.window).num(l.impact).num(l.pitch).num(l.cross).bool(l.lateTrick);
    d.num(this.slip).num(this.braking).num(this.rough).num(this.wipeout).bool(this.washedOut);
    d.num(this.drift).num(this.compression).num(this.#preload).num(this.#bias);
    d.num(this.weight).num(this.bank).num(this.#wallLoad).num(this.#press).num(this.drive).str(this.tread).num(this.chatter).bool(this.coasting);
    d.num(this.stamina).num(this.sprint).num(this.#lowTime);
    if (this.stance !== undefined) d.str('stance').num(this.stance);
    for (const x of this.#cleared) d.num(x);
  }

  crash(): void {
    this.sprint = 0;
    this.#routes.crash();
    this.#onBranch = false;
    this.#armed = this.#flight = null;
    this.#preload = this.#bias = 0;
    this.wipeout = RUSH.wipeout;
    this.#contact = null;
    this.#stroke = null;
    this.#hopping = this.lastSkip = this.lastBigSend = false;
    this.lastMiss = null;
    this.#upHeld = null;
    this.#line = 'ROLL';
    this.chain = 0;
  }

  remount(): void {
    this.handling.remount();
    this.sprint = this.tuck = this.#lowTime = 0;
    this.wild?.remount();
    this.#brakeSlide = false;
    this.#onBranch = false;
    this.offset = this.heading = this.carve = this.whip = 0;
    this.slip = this.braking = this.rough = this.drift = this.compression = 0;
    this.weight = this.bank = this.bankPress = this.#wallLoad = this.#press = this.drive = this.chatter = 0;
    this.tread = 'hardpack';
    this.coasting = false;
    this.washedOut = false;
  }

  /** A locked rear pivots about the rolling front. Drift is the angle between
   * the frame and its travel, not a teleport to a different line. Releasing
   * the lever lets the tyre hook up; opposite lock unwinds it more quickly. */
  #rotateRear(b: Bike, c: Controls, steer: number, grip: number): void {
    const rear = !c.brake && !c.front && b.frontOn && b.rearOn && !b.jumpTricks.fakie ? Number(c.rear ?? 0) : 0;
    const lock = rear * unit(this.handling.skid * 2 + 1 - grip);
    if (lock > .15 && b.vx > 4 && Math.abs(steer) > .1) this.#brakeSlide = true;
    if (!this.#brakeSlide) return;
    const counter = this.drift * steer > 0;
    if (lock && !counter && b.vx > 3 && steer) {
      this.drift -= STEP * steer * lock * (.65 + .4 * unit(b.vx / 10)) * (2 - grip);
    } else {
      const rate = counter ? 10 : rear ? 1.5 : 2.5 + 2 * grip;
      this.drift *= 1 - STEP * rate;
      if (Math.abs(this.drift) < .018) {
        this.drift = 0;
        this.#brakeSlide = false;
      }
    }
  }

  /** Singletrack is unbanked. Help and manual steering share a contact
   * budget. A planted front can pivot through the bend while the rear
   * slides, but holding the lever past that still rotates the frame. */
  #singletrackForce(turn: number, demand: number, bars: number, front: number, frontLock: number, pivot: number): number {
    const help = this.wild!.bend;
    const arc = demand / Math.max(.5, 1 - this.offset * turn);
    let input = bars * (help ? 6 : RUSH.grip);
    if (help && input * arc > 0) {
      const limit = Math.abs(arc) * (1 - help) + .55;
      input -= Math.sign(input) * unit(Math.abs(turn) / .025) * Math.max(0, Math.abs(input) - limit);
    }
    const rotation = Math.min(.72, Math.abs(pivot)) * 12 * (1 - frontLock);
    // Once both tyres start scrubbing wide, the front also loses bite.
    // A rolling front in a deliberate rear slide still steers.
    const bite = this.#brakeSlide ? front + rotation : front * (1 - .27 * this.slip);
    let target = arc * help + input + Math.sign(pivot) * rotation;
    if (pivot * arc > 0) target = Math.sign(arc) * Math.min(Math.abs(arc) + 1.4, target * Math.sign(arc));
    return Math.max(-bite, Math.min(bite, target));
  }

  /** Small-angle bicycle model in trail coordinates. Stability damps heading, never
   * displacement. In the air the wheels cannot change the rider's line. */
  #steer(b: Bike, c: Controls, turn: number): void {
    const v = Math.max(0, b.vx);
    const outside = Math.abs(this.offset) - ridingWidth(turn, this.offset, b.x, this.trail);
    const shoulder = shoulderWidth(b.x, this.offset, this.trail);
    const pressure = c.brake ? 1 : unit(0.8 * Number(c.front ?? 0) + 0.35 * Number(c.rear ?? 0));
    this.braking += ((b.grounded ? pressure : 0) - this.braking) * STEP * 10;
    const slope = b.grounded ? b.ground.slope(b.x) : 0;
    const posture = 0.82 * c.lean - 0.46 * unit(-slope) + 0.25 * this.braking + 0.12 * Math.abs(this.carve) + 0.72 * (c.bodyY ?? 0);
    this.weight += (Math.max(-1, Math.min(1, posture)) - this.weight) * STEP * 8;
    this.drive = Math.abs(this.drive) < 0.01 ? 0 : this.drive * (1 - 3.2 * STEP);
    const previous = this.tread;
    const tail = this.#brakeSlide ? this.drift : 0;
    if (this.wild) this.heading += this.wild.prepare(b, this.offset, this.heading - tail, this.weight);
    const axle = this.wild ? .5 * b.tuning.wheelbase * b.facing : 0;
    const frontX = b.x + axle, frontD = axle ? this.offset + axle * sin(this.heading - tail) : this.offset;
    if (this.wild && this.trail.track?.timber && b.x >= this.trail.track.timber.x0 && b.x <= this.trail.track.timber.x1) {
      this.wild.surface = 'wood';
    }
    this.tread = this.wild?.surface === 'wood' ? 'hardpack' : this.wild && outside > 0 ? 'marbles' :
      treadAt(frontX, frontD, turn, this.trail, this.event);
    const h = this.handling;
    h.contact(b, c, this.offset, this.tread, this.condition === 'rain', this.season);
    const soil = SOIL[this.tread];
    const relief = this.trail.track?.natural?.relief;
    const soft = c.pump || b.manualing || !!relief;
    const buzz = b.grounded ? soil.buzz * unit(v / 12) * (soft ? 0.52 : 1) : 0;
    this.chatter += (buzz - this.chatter) * STEP * (buzz > this.chatter ? 42 : 12);
    const demand = v * v * turn;
    const wall = unit(-turn * this.offset / 0.05);
    // Higher up a real bank the bike is pressed harder into it.
    const high = relief ? .55 + .45 * unit(Math.abs(this.offset) / 2.4) : 1;
    const load = b.grounded ? unit(Math.abs(demand) / 12) * (0.26 + wall * 0.74) * high : 0;
    this.bank += (load - this.bank) * STEP * 14;
    const support = this.wild?.support;
    const natural = this.trail.track?.natural;
    this.bankPress = b.grounded ? Math.sign(turn) * wall * this.bank * unit(-b.ext / b.tuning.pumpDepth) : 0;
    // Hold the compression earned up the wall through the flattening exit.
    const decay = support && c.pump && turn * this.offset < 0 ? .65 : 2.2;
    this.#wallLoad = Math.max(this.#wallLoad * (1 - STEP * decay), (c.pump ? 1 : relief ? STANCE.carry : 0) * this.bank * (1 - this.slip));
    const steer = c.steer ?? 0;
    const catching = b.grounded && this.drift * steer > 0.035;
    if (h.counter(b, c, this.drift, outside)) {
      // Catching the tail arrests yaw; displacement still needs riding out.
      this.drift *= 0.35;
      this.slip *= 0.55;
      if (this.heading * steer > 0) this.heading *= 0.65;
    }
    // While crossed up the bars first straighten the rear wheel. Only
    // sustained countersteer after the catch tips the bike the other way.
    if (!catching) this.carve += ((b.grounded ? steer : 0) - this.carve) * STEP * 9;
    if (b.grounded) {
      const loose = unit(outside / shoulder) * (support?.loose ?? 1);
      this.rough = Math.max(loose, this.chatter);
      // Banking supports the outside line. Moving forward plants the front
      // but unloads the rear; in a manual the front has no bite at all.
      // Push into the bank with the actual leg stroke. The wall supports
      // both tyres and lets the rider steer harder before either breaks loose.
      const press = Math.abs(this.bankPress);
      const hips = h.bodyX * b.facing;
      const traction = this.#traction;
      if (natural || support) this.#rotateRear(b, c, steer, soil.hold * traction);
      const pivot = this.#brakeSlide ? -this.drift : 0;
      const help = this.trail.wild?.difficulty === 'casual' ? 1 + .18 * unit((v - 12) / 5) : 1;
      const timber = wallAt(b.x, natural);
      const wallGrip = timber || relief || (natural && banked(b.x, natural)) ? 5 : natural ? .65 : 5;
      const grip = (RUSH.grip + wall * wallGrip + 3 * press) * soil.hold * traction * help * (1 - 0.46 * loose) * (1 - 0.48 * this.braking)
        * (b.tuning.grip / 1.1) * (b.jumpTricks.fakie ? 0.72 : 1) * (1 + 0.19 * hips * this.carve);
      const frontLock = c.front && !c.brake && !(c.front === true && c.rear === true) ?
        unit(1 - Math.abs(b.spinFront) * b.tuning.wheelRadius / Math.max(1, v)) : 0;
      const front = b.manualing ? 0 : grip * (1 + 0.42 * this.weight) * (1 - 0.74 * frontLock) * (1 - 0.42 * h.rutDepth);
      const rear = grip * (1 - 0.32 * Math.max(0, this.weight)) * (1 - h.skid);
      // Leaning on a bank, the tyres only have to hold what the slope doesn't.
      const held = relief ? demand + this.wild!.camber * b.tuning.gravity : demand;
      const skid = Math.max(loose, h.skid * 0.85, unit((Math.abs(held) - rear) / 6));
      if (b.frontOn) this.heading += STEP * h.ruts.pull * 5;
      if (this.tread === 'roots' && previous !== 'roots' && b.frontOn) {
        h.rootSeq++;
        // A diagonal hit tugs sideways; unweighting or squaring up limits it.
        const skew = rootSkew(frontX, frontD, this.trail);
        const angle = (skew + this.heading) / this.#traction;
        this.heading += angle * 0.044 * (soft ? 0.4 : 1) * (1 + 0.55 * this.weight);
        b.vy += 0.42 * (soft ? 0.4 : 1);
      } else if (this.tread === 'rut' && b.frontOn) {
        this.heading += STEP * (rutLine(b.x + 1, this.trail) - this.offset) * 1.65 * (1 + 0.45 * this.weight);
      } else if (this.tread === 'marbles' && b.frontOn && !support && !natural) {
        this.heading += STEP * (this.carve * -0.22 + (this.offset > 0 ? 0.11 : -0.11)) * (1 + this.weight * 0.5);
      }
      // Rear steps towards the outside when the turn uses up the grip left
      // after braking. Steering into that slide straightens the rear faster.
      const yaw = Math.abs(demand) > 0.1 || !h.skid ? Math.sign(demand) : this.carve;
      const breakaway = -yaw * skid * (0.35 + 0.2 * this.braking);
      if (catching && this.heading * this.drift > 0) {
        this.heading -= steer * Math.min(Math.abs(this.heading), grip * STEP / Math.max(4, v));
      }
      if (!this.#brakeSlide) this.drift += ((catching ? 0 : breakaway) - this.drift) * STEP * (catching ? 8 : skid > 0 ? 6 : 2.4);
      const sideways = unit(Math.abs(this.drift) * 2.2);
      const slip = Math.max(skid, sideways);
      this.slip += (slip - this.slip) * STEP * (slip > this.slip ? 9 : catching ? 10 : 3);
      const authority = this.wild ? 1.65 * v : 3 + 0.035 * v * v + 3 * press;
      const bars = this.carve + .21 * hips;
      let steering = natural ? this.#singletrackForce(turn, demand, bars, front, frontLock, b.frontOn ? pivot : 0)
        : pivot ? bars * Math.min(front, authority) + pivot * 6
        : bars * Math.min(front * (1 - 0.55 * this.slip), authority);
      if (!natural && !pivot && support && wall && outside < 0) {
        // A held turn on the bank leans into the arc. The bend assist already
        // supplies most of that turn; don't add a full second turn on top.
        // Let go of compression to cut a tighter line. Keep full slide saves.
        const banked = unit(wall * 3) * (1 - this.slip);
        if (steering * turn > 0) {
          const arc = Math.abs(demand) * (1 - support.bend) / (1 - this.offset * turn);
          const tighten = c.pump ? .75 : 2.2;
          const excess = Math.max(0, Math.abs(steering) - arc - tighten);
          steering -= Math.sign(steering) * banked * excess;
        } else {
          // Climb freely from below; the lip resists steering over the top.
          steering *= 1 - banked * unit(1 + outside / 1.5);
        }
      }
      if (timber) {
        // Below riding speed gravity pulls the bike down the sloping boards.
        // With speed the wall supports the arc, leaving the rider free to
        // carve higher or drop back to the low line.
        const height = wallHeight(timber, b.x, this.offset);
        if (height > 0) {
          const load = unit(height / .85);
          const hold = unit((v - 6) / 6);
          steering += load * (hold * (demand - steering) * .62 - timber.side * (1 - hold) * b.tuning.gravity);
        }
      }
      if (this.wild) {
        // Simulation keeps the world bearing on release. In the easier modes
        // settle parallel to the trail, keeping the rider's chosen offset.
        const wash = this.#brakeSlide ? 0 : this.drift * .72;
        this.heading += STEP * ((steering - this.wild.camber * b.tuning.gravity) / Math.max(4, v) + wash);
        if (support) {
          // Only the loose verge nudges back, and deliberate outward input
          // wins. On the dirt there's no spring towards a racing line.
          const edge = Math.sign(this.offset);
          const recovery = edge * unit(natural ? outside : outside + .25) * (1 - unit(edge * steer));
          this.heading -= STEP * support.damping * (this.heading + recovery * .21);
        }
      } else this.heading += STEP * (steering / Math.max(4, v) - this.heading * (5.2 - 3 * this.slip) + this.drift * 0.72);
      const mud = this.season === 'spring' && this.tread !== 'slab' ? 0.52 : 0;
      // A deliberate skid already dissipates energy at the locked rear
      // contact. Don't also charge the uncontrolled washout drag twice.
      const scrub = this.#brakeSlide ? loose * 6.8 + pivot * pivot * 1.5 : loose * 6.8 + this.slip * 2 + sideways * 2.5;
      const loss = (scrub + soil.drag * (soft ? 0.52 : 1) + 1.1 * h.rutDepth + mud) * STEP;
      const retain = 1 - loss / Math.max(4, b.speed);
      b.vx *= retain;
      b.vy *= retain;
    } else this.rough = 0;
    // The same wheel travel covers more course on the inside radius.
    if (this.wild) {
      const travel = cos(this.heading) * v * STEP / Math.max(.5, 1 - this.offset * turn);
      this.offset += sin(this.heading) * v * STEP;
      // Supply part of the bend, never extra grip for an over-speed entry.
      const follow = support && !natural && b.grounded ? support.bend * (1 - this.slip) : 0;
      this.heading -= turn * travel * (1 - follow);
      b.x += travel - v * STEP;
      this.washedOut = Math.abs(this.heading) > 1.35 || outside > shoulder || this.spunOut;
      return;
    }
    const travel = v * STEP / (1 - this.offset * turn);
    b.x += travel - v * STEP;
    this.heading -= turn * travel;
    if (this.drawOffset === undefined) this.offset += this.heading * v * STEP;
    else if (b.grounded) {
      const change = (this.drawOffset - this.offset) * (1 - Math.exp(-STEP * 11));
      const max = Math.min(5.5, .9 * v) * STEP;
      const lateral = Math.max(-max, Math.min(max, change));
      this.offset += lateral;
      this.heading = Math.atan2(lateral, Math.max(.01, v * STEP));
    } else {
      // Follow the launch line through the air; Draw does not steer the rider there.
      this.heading = 0;
    }
    // The outer shelf is a commitment: once the two lines split, riding
    // back over the dividing spine before they merge costs the front wheel.
    const cutAcross = this.#routes.active === CHUTE_LINE && b.x >= CHUTE_LINE.lip && b.x < CHUTE_LINE.x1 - 2 &&
      this.offset < CHUTE_LINE.d - CHUTE_LINE.half;
    const side = Math.sign(this.offset);
    if (!cutAcross && h.recover(b, c, side, outside, shoulder, this.heading, side > 0 && exposure(b.x, this.trail) > 0.5)) {
      this.offset = side * (Math.abs(this.offset) - outside + 0.45 * shoulder);
      this.heading = -side * 0.12;
      this.drift = this.slip = this.chain = 0;
      this.carve = -side * 0.65;
      this.washedOut = false;
    } else this.washedOut = b.grounded && (outside > shoulder || cutAcross);
  }

  #hop(b: Bike, load: number): void {
    this.#hopping = true;
    this.#wallLoad = this.drive = 0;
    b.vy += this.stance === undefined ? 4.8 + 1.4 * load : STANCE.hop + STANCE.hopLoad * load;
  }

  /** The rising half of a roller gives lift; the backside gives drive. */
  #pumpTerrain(b: Bike, plan: Plan, turn: number, load: number, forward: boolean): void {
    const x = b.x;
    const rollers = rollersFor(this.trail);
    const roll = rollers.find(start => x >= start && x < start + 12);
    let kick = 0;
    this.drive = 0;
    if (this.#routes.logAhead(x, this.offset) && b.airTime <= POP_GRACE) return this.#hop(b, load);
    if (forward && b.grounded && load >= 0.5 && rollers.some(start => x >= start - 2 && x < start + 0.65)) {
      // Unweight before the roller rather than taking its rising face.
      this.#hopping = true;
      this.#wallLoad = 0;
      this.handling.preJump = 0.65;
      b.vy += 2.8 + load;
      return;
    }
    if (roll !== undefined) {
      const u = (x - roll) % 6;
      if (u >= 0.65 && u < 2.75 && b.airTime <= POP_GRACE) return this.#hop(b, load);
      if (!b.grounded && (b.airTime >= 0.2 || u < 2.75 || u >= 5.85)) return;
      if (u >= 2.75 && u < 5.85) {
        this.drive = load * (1.65 - Math.abs(u - 4.3) * 0.55);
      } else kick = load;
    } else if (this.#wallLoad > 0.06) {
      if (!b.grounded) return;
      if (Math.abs(turn) > Math.abs(plan.turn(x + 1.5)) || Math.abs(turn) < 0.002) {
        this.drive = load * Math.min(2.8, 4.2 * this.#wallLoad) * (1 - this.slip);
      } else kick = load * 0.85;
    } else {
      // Natural folds and braking bumps have no marked lip or timer.
      const grade = b.ground.slope(x);
      const compression = b.ground.slope(x + 1) - b.ground.slope(x - 1);
      if (grade < 0 && compression > 0.035 && b.grounded) this.drive = load * unit(compression * 5);
      else if ((this.wild || grade > -0.18) && b.airTime <= POP_GRACE) return this.#hop(b, load);
      else return;
    }
    this.#wallLoad = 0;
    if (!b.grounded) {
      // Extend into the downslope across a short unweighting. No mid-air
      // acceleration: the press must still meet dirt to generate drive.
      this.#press = this.drive;
      this.drive = 0;
      return;
    }
    if (kick) {
      this.drive = -kick;
      b.w -= kick * 2.4;
      b.vy += kick * 1.8;
    }
    this.#push(b);
  }

  #push(b: Bike): void {
    const scale = 1 + Math.min(this.drive, Math.max(0, RUSH.maxDrive - b.speed)) / Math.max(4, b.speed);
    b.vx *= scale;
    b.vy *= scale;
  }

  #launch(b: Bike, load: number): void {
    this.#line = 'POP';
    b.vx += 0.7 * load;
    b.vy += RUSH.pump * load;
  }

  step(b: Bike, c: Controls, features: readonly Feature[], plan: Plan): void {
    // Space, W and Up move the same body. A hold begun in flight is still
    // a no-hander; crossing a crest with Up down never starts a trick.
    if (!c.tricks.hands) this.#upHeld = null;
    else if (!this.#upHeld) this.#upHeld = b.airTime <= POP_GRACE ? 'compress' : 'trick';
    if (this.#upHeld === 'compress' && !c.pump) c = { ...c, pump: true };
    const flight = this.#flight;
    const flying = flight && !b.grounded && !b.landingPending;
    const target = flying && !c.spin && !c.tricks.whip && !b.jumpTricks.spinning && !b.jumpTricks.pose ? c.steer ?? 0 : 0;
    this.whip += (target - this.whip) * STEP * (target ? 6 : 9);
    this.#routes.prepare(this.trail, plan, this.event);
    const start = b.x;
    const scale = plan.scale(start);
    const turn = plan.turn(start) / scale;
    const braking = c.brake || !!c.front || !!c.rear;
    if (b.grounded && b.jumpTricks.fakie && c.steer) c = { ...c, steer: -c.steer };
    this.#steer(b, c, turn);
    if (this.washedOut || b.crashed) {
      b.time += STEP;
      return;
    }
    if (this.#press) {
      if (braking || c.pump || b.airTime > 0.32) this.#press = 0;
      else if (b.grounded) {
        this.drive = this.#press;
        this.#press = 0;
        this.#push(b);
      }
    }
    const release = !c.pump && !braking && !this.#hopping;
    if (release && this.#stroke === 'scrubbed' && flight && !b.landingPending &&
        b.airTime <= POP_GRACE && b.x - flight.lip! < 1.5) {
      // Still at the lip: reclaim the lift just absorbed by the scrub.
      const absorbed = ABSORB[this.#line];
      const lift = Math.max(0, b.vy) * absorbed / (1 - absorbed);
      b.vx -= lift * CARRY;
      b.vy += lift;
      this.#launch(b, unit(-b.ext / b.tuning.pumpDepth));
    } else if (release && this.#stroke === 'loaded' && !flight && this.#armed === null) {
      const face = features.find(f => f.lip !== undefined && b.x >= f.x0 && b.x < f.lip);
      const load = unit(-b.ext / b.tuning.pumpDepth);
      if (!face) this.#pumpTerrain(b, plan, turn, load, c.lean === 1);
      else {
        const offset = b.x - (face.x0 + TROUGH);
        // The gold stripes span the bottom. Stay compressed past them to
        // extend into the rising face instead of racing low across the deck.
        if (offset > -4 && b.airTime <= POP_GRACE && b.ext <= -RUSH.load) {
          this.#armed = face.lip!;
          const beforeLip = face.lip! - b.x;
          const early = c.lean === 1 && b.grounded && beforeLip >= 1.5 && beforeLip <= 4.5;
          this.#line = early ? 'PRE-JUMP' : offset > 0.75 ? 'POP' : 'PUMP';
          this.#preload = load;
          if (early) {
            this.handling.preJump = 0.65;
            // Spend the preload before reaching the lip. Steeper faces
            // need a stronger push to unweight the tyres over the crest.
            const t = beforeLip / Math.max(4, b.vx);
            const rise = b.ground.height(face.lip!) + b.tuning.wheelDrop + b.tuning.wheelRadius - b.y;
            const lift = rise / t + 0.5 * (b.handling?.airGravity ?? RUSH.airGravity) * t - b.vy;
            b.vy += Math.max(2.8, Math.min(5.8, lift)) * load;
          } else if (b.grounded) {
            // The first part of the rise still supports the full push.
            const push = RUSH.pump * load * (1 - unit((Math.abs(offset) - 1.25) / 2.75));
            b.vx += push;
            b.vy += push * b.ground.slope(b.x);
          }
        }
      }
    }
    if (!c.pump) this.#stroke = null;
    else this.#stroke ??= 'loaded';
    if (this.trail.track?.natural?.relief) {
      this.#settle(b);
      // The bank gives some of its squash back by itself; a timed Pop gets the rest.
      if (!c.pump && !braking && b.grounded && this.#wallLoad > .06 && Math.abs(turn) > Math.abs(plan.turn(b.x + 1.5)) && b.speed < RUSH.maxDrive) {
        const push = 1 + STANCE.exit * this.#wallLoad * STEP / Math.max(4, b.speed);
        b.vx *= push;
        b.vy *= push;
      }
      // In the rocks the bike only goes as fast as you let it. Sprint still pedals.
      if (c.pedal && !c.sprint && onReliefRock(this.trail.track.natural.relief, b.x)) c = { ...c, pedal: false };
    }
    // Rider weight takes time to cross the bike. A one-tick tap at the
    // crest must not be equivalent to driving through the entire face.
    if (!this.#flight) this.#bias += (c.lean - this.#bias) * STEP * 8;
    const landings = b.landings;
    const impact = b.impactSeq;
    const before = b.x;
    const loaded = c.pump && !braking && b.ext <= -RUSH.load;
    // Don't drive against the brakes. Preloading or braking before contact
    // must not start a superman or tabletop on the way down.
    const freewheel = braking || c.pump || !b.grounded || b.jumpTricks.fakie;
    // Stay in the climbing gear through slow corners. A quick pump or
    // jump preload is not an aero tuck: settle low on an open straight.
    const straight = unit(1 - 3 * Math.abs(this.carve) - 5 * this.slip);
    b.pedalSpeed = b.tuning.pedalSpeed * (1 + .25 * straight * unit((b.vx - 11) / 2));
    this.#lowTime = c.pump && !braking ? Math.min(3, this.#lowTime + STEP) : 0;
    this.tuck = b.grounded ? unit((this.#lowTime - 1.5) / 1.5) * straight : 0;
    this.coasting = freewheel || !c.pedal || b.spinRear * b.tuning.wheelRadius >= b.pedalSpeed;
    // Fade over the final fifth of the tank. Above sprint cadence gravity
    // takes over: tuck instead. Holding an empty sprint cannot pulse drive.
    const rest = !c.sprint || freewheel || !b.rearOn || !!this.handling.strike;
    this.sprint = rest ? 0 : unit(this.stamina * 5) * unit((20 - b.speed) / 4);
    const kick = this.handling.pedal(b, c, freewheel, this.coasting, this.tread, this.carve, this.sprint);
    if (kick) {
      this.sprint = 0;
      this.heading += kick;
      this.drift -= kick * 1.35;
      this.slip = Math.max(this.slip, Math.abs(kick) * 3);
    } else if (this.sprint) this.stamina = Math.max(0, this.stamina - STEP / 6);
    else if (rest && this.stamina < 1 && !this.pedalDrive) {
      const recovery = this.trail.wild?.difficulty === 'casual' ? 1.5 : 1;
      this.stamina = Math.min(1, this.stamina + STEP * recovery / (c.pump || !b.grounded ? 5 : 9));
    }
    if (this.pedalDrive) this.coasting = false;
    if (this.handling.strike) this.coasting = true;
    if ((freewheel || this.handling.strike) && c.pedal) c = { ...c, pedal: false };
    if (!b.grounded && ((c.tricks.superman && c.pump) || (c.brake && c.tricks.table) || this.#upHeld === 'compress')) {
      c = { ...c, tricks: { ...c.tricks, superman: c.tricks.superman && !c.pump, table: c.tricks.table && !c.brake, hands: this.#upHeld === 'trick' } };
    }
    const airborne = !b.grounded;
    const airTime = b.airTime;
    this.#routes.beforeStep(b, this.offset);
    b.step(c, this, scale, start);
    if (scale !== 1) {
      // Convert travelled metres back to shared route stations. Keep the
      // suspension's clearance continuous as the station spacing changes.
      const station = start + (b.x - start) / scale;
      b.y += b.ground.height(station) - b.ground.height(b.x);
      b.x = station;
    }
    this.wild?.rideOut(b, this.offset, this.trail.track!);
    const touched = impact !== b.impactSeq;
    if (this.stance !== undefined) {
      this.#snag(b, start, c);
      if (!b.crashed && onBoulder(this.trail.track?.natural?.relief, b.x + .5 * b.tuning.wheelbase * b.facing, this.offset)) {
        b.crashed = true;
        b.crashCause = 'boulder';
      }
    }
    const obstacle = touched && (this.tread === 'bumps' || this.tread === 'roots' || this.tread === 'slab' ||
      b.surface === 'wood' || features.some(f => b.x + 0.5 >= f.x0 && b.x <= f.x1 &&
        (f.kind === 'swell' || f.kind === 'garden' || f.kind === 'logs' || f.kind === 'whoops' || f.kind === 'ledge')));
    this.handling.afterStep(b, c, touched ? airTime : 0, obstacle);
    if (!b.crashed) {
      b.confirmLanding();
      this.#routes.step(b, start, this.offset, this.drive, this.wild?.surface === 'wood');
    }
    // It can take more than a tick to unload the tyres after the impulse.
    if (this.#hopping && b.grounded && (airborne || b.vy <= b.vx * b.ground.slope(b.x))) this.#hopping = false;
    // Fast compression, slow extension. Use real contact travel, not the
    // rider's crouch: a held tuck in flight cannot load the suspension.
    const stroke = unit(b.stroke + 0.33 * this.bank);
    this.compression += (stroke - this.compression) * STEP * (stroke > this.compression ? 48 : 10);
    const contact = this.#contact;
    if (flying && touched && contact?.face === flight && b.landingPending) {
      if (b.crashCause === 'landing' && contact.impact >= b.tuning.bailImpact && contact.window === 'long' &&
          !b.ground.casedAt(b.x) && !b.touchdown.some(x => b.ground.casedAt(x))) {
        b.crashCause = 'overshot';
      }
      if (!b.crashed) {
        if (contact.pitch < LANDING.barsPitch && contact.impact > LANDING.barsImpact) {
          b.crashed = true;
          b.crashCause = 'bars';
        } else {
          const kick = contact.impact - LANDING.reboundImpact + Math.max(0, Math.abs(contact.pitch) - RUSH.cleanAngle) * 5;
          if (kick > 0) {
            b.vy += kick * 0.58;
            b.w -= kick * 0.82;
          }
        }
      }
    }
    if (b.crashed) return;
    // The rear tyre bites at contact, not 400 ms later when points are banked.
    if (touched && (flying || b.jumpTricks.crossed)) {
      const cross = Math.abs(b.jumpTricks.crossed) > Math.abs(this.whip) ? b.jumpTricks.crossed : this.whip;
      if (Math.abs(cross) > LANDING.crossLimit) {
        this.drift = cross * 0.5;
        this.heading -= cross * 0.32;
        this.slip = Math.abs(cross);
      }
    }
    // Ride the whole branch, not just its exit. Like a cleared transfer,
    // a completed discovery survives a later crash; partial attempts don't.
    const s = this.trail.secret;
    if (s && !this.secret && b.x >= s.x0 && start < s.x1) {
      this.#onBranch = (start <= s.x0 || this.#onBranch) && this.offset * s.side >= s.offset;
      if (b.x >= s.x1) {
        this.secret = this.#onBranch;
        this.#onBranch = false;
      }
    }
    if (b.landings !== landings) this.#landed(b, features);
    const crest = features.find(f => f.lip !== undefined && before < f.lip && b.x >= f.lip);
    if (crest && !(flying && !touched)) {
      if (this.#armed !== crest.lip) this.#line = loaded ? 'SCRUB' : 'ROLL';
      else if (loaded && this.#line === 'PUMP') this.#line = 'SCRUB';
      this.#armed = null;
      if (this.#line === 'ROLL') this.chain = 0;
      // The same crouch can last past a short touchdown on the deck.
      // Standing back up after the scrub must not start another hop.
      if (this.#line === 'SCRUB') this.#stroke = 'scrubbed';
      this.#flight = crest;
      // Preserve the velocity earned on the face. Staying low absorbs lift,
      // directing a fraction down-trail; a released suspension extends instead.
      if (this.#line === 'SCRUB' || this.#line === 'PUMP' || this.#line === 'PRE-JUMP') {
        const absorbed = Math.max(0, b.vy) * ABSORB[this.#line];
        b.vx += absorbed * (this.#line === 'PRE-JUMP' ? 0.58 : CARRY);
        b.vy -= absorbed;
      } else if (this.#line === 'POP') this.#launch(b, this.#preload);
      // Push through the bars for a flatter exit, or pull back to trade
      // reach for height. Rotate the actual takeoff vector, not a canned arc.
      if (this.#bias) {
        const sin = 0.2 * this.#bias;
        const cos = Math.sqrt(1 - sin * sin);
        const vx = b.vx;
        b.vx = cos * vx + sin * b.vy;
        b.vy = cos * b.vy - sin * vx;
      }
      this.#bias = this.#preload = 0;
    }
    // A short hop that never qualified for a graded landing can't pay on a later jump.
    if (b.landings === landings && this.#flight && b.grounded && b.x > this.#flight.lip! + 2 && !b.landingPending) this.#flight = null;
  }

  #landed(b: Bike, features: readonly Feature[]): void {
    const l = b.last!;
    const contact = this.#contact;
    const line = contact?.line ?? 'ROLL';
    const face = line === 'ROLL' ? null : contact?.face;
    const lip = contact?.face?.lip;
    if (lip !== undefined) l.takeoff = { lip, line };
    const pitch = contact?.pitch ?? b.touchdownPitch;
    const cross = Math.abs(contact?.cross ?? 0);
    const load = contact?.impact ?? 0;
    const cased = l.cased || contact?.window === 'short';
    this.lastBigSend = l.clean && contact?.window === 'long';
    this.lastMiss = null;
    if (!l.clean) {
      if (cased) this.lastMiss = 'CASED IT';
      else if (cross > LANDING.crossLimit) this.lastMiss = 'SIDEWAYS · STRAIGHTEN UP';
      else if (l.misalign >= RUSH.cleanAngle) this.lastMiss = pitch > 0 ? 'NOSE HIGH' : 'NOSE LOW';
      else if (contact?.window === 'long' && load >= LANDING.hardImpact) this.lastMiss = 'LANDED FLAT · SPEED LOST';
    }
    const rolledNext = this.#flight && this.#flight !== contact?.face && this.#line === 'ROLL';
    if (this.#flight === contact?.face) this.#flight = null;
    this.#contact = null;
    const skip = l.clean && face?.kind === 'stepdown' && features.find(f => f.kind === 'whoops' && f.x0 > face.lip! && f.x1 < l.x);
    this.lastSkip = !!skip;
    if (skip) this.#cleared.add(skip.x0);
    if (!l.clean) {
      this.chain = 0;
      const impactLoss = LANDING.impactLoss * unit((load - LANDING.hardImpact) / (LANDING.fullImpactLossAt - LANDING.hardImpact));
      const pitchLoss = LANDING.pitchLoss * unit((Math.abs(pitch) - RUSH.cleanAngle) / (-LANDING.barsPitch - RUSH.cleanAngle));
      const crossLoss = LANDING.crossLoss * unit((cross - LANDING.crossLimit) / (1 - LANDING.crossLimit));
      // A case or missed trick puts a floor on the scrub; don't charge twice
      // for the same hard contact. Crooked pitch and yaw add their own losses.
      const floor = cased ? LANDING.caseLoss : contact?.lateTrick ? LANDING.lateTrickLoss : 0;
      const contactLoss = Math.max(impactLoss, floor);
      const loss = LANDING.roughLoss + contactLoss + pitchLoss + crossLoss;
      const retain = 1 - loss;
      b.vx *= retain;
      b.vy *= retain;
    } else if (face) {
      if (!rolledNext) this.chain = Math.min(3, this.chain + 1);
      const target = this.trail.track?.natural?.bigAir && face.zone ? (face.zone.x0 + face.zone.x1) / 2 - face.lip!
        : face.kind === 'stepdown' ? 14 : line === 'SCRUB' ? 10 : 13;
      const perfect = Math.abs(l.x - face.lip! - target) <= 1.5 && l.misalign < 0.1;
      const gain = RUSH.landing * (perfect ? 1.6 : 1) + (l.tricks.length || l.flips ? RUSH.trick : 0);
      // Push along the downside. A horizontal impulse alone kicks the
      // wheels off the steepening trail and starts a second, spurious jump.
      const scale = 1 + Math.max(0, Math.min(RUSH.maxDrive - b.speed, gain)) / Math.max(1, b.speed);
      b.vx *= scale;
      b.vy *= scale;
    }
  }
}

/** Braking targets in m/s. Leave a learner room to catch the starting
 * grid; a jump-line rider needs enough speed to clear the next gap. */
export function rivalPace(trail: Trail, skill: number): number {
  switch (trail.grade) {
    case 'green': return 9 + 3.5 * skill;
    case 'blue': return 10 + 4 * skill;
    case 'black': return 12 + 2 * skill;
    case 'double-black': return 12 + 2.5 * skill;
    case 'pro': return 13.5 + skill;
  }
}

type Style = 'Racer' | 'Local' | 'Sender' | 'Technician' | 'Stylist';

/** Without a style this is also the reference rider used to measure the trails. */
export function rushBot(cornerSpeed: number, style?: Style): Bot {
  const pedal = { ...NO_INPUT, pedal: true };
  const race = style === 'Racer', send = style === 'Sender', tech = style === 'Technician';
  // More aggressive lines release sooner, while there's still pressure
  // against the bank. Cautious riders hold low until the exit is straight.
  const release = 0.95 - 0.3 * unit((cornerSpeed - 12) / 6);
  return run => {
    const b = run.bike;
    const r = run.rush!;
    if (r.wild) return wildControls(run, cornerSpeed);
    const plan = run.course.plan;
    const turn = plan.turn(b.x + 2);
    const approach = race ? (r.trail.grade === 'pro' ? 20 : 15) : 23;
    const bank = run.course.features.find(f => f.kind === 'berm' && b.x > f.x0 - approach && b.x < f.x1);
    // Wet unbanked switchbacks need an earlier speed check: there's no
    // outside wall to catch the rear wheel as the trail changes direction.
    const wetBend = r.condition === 'rain' && !bank && plan.turns.some(t =>
      Math.abs(t.to - t.from) > 0.35 && t.x1 - t.x0 < 25 && b.x > t.x0 - 16 && b.x < t.x0);
    let brake = (!!bank && b.x < bank.x1 - 10 || wetBend) && b.speed > cornerSpeed;
    const compress = !!bank && b.x >= bank.x0 + 4 && b.x < bank.x0 + release * (bank.x1 - bank.x0);
    // Cut toward the apex before the tyres load up. Understeer will push
    // the bike toward the outside of the turn as it accelerates.
    let aim = turn * 18 - r.offset * 1.4 - r.heading * 5;
    if (race && bank) aim += 15 * plan.turn(b.x + 13) * unit(1 - r.slip * 2);
    const face = run.course.features.find(f => f.lip !== undefined && b.x < f.lip + 1.5);
    const scrub = !send && face?.kind === 'table' && face.lip! - face.x0 < TROUGH + 10;
    // Pumping is a learned skill, not a minimum-speed requirement. On
    // mellow trails even a rider with a low braking target can drive out.
    const drive = (race || cornerSpeed >= 16) && rollersFor(r.trail).some(x => b.x >= x - 4 && b.x < x + 4.2);
    let pump = compress || drive || !!face && b.x >= face.x0 - 6 && (scrub || b.x < face.x0 + TROUGH + 1);

    if (tech) {
      // Shed speed on dirt, not on slick granite. Unweight the front as
      // each diagonal root crosses it; check the rebound to avoid hopping.
      if (r.condition === 'rain' && b.grounded && !r.takeoff && b.speed > 14.5 &&
          b.ground.rocks.some(s => b.x > s.x0 - 12 && b.x < s.x0)) brake = true;
      if (rootSkew(b.x, r.offset, r.trail)) pump = true;
      else if (r.tread === 'roots' && !pump) brake = true;
    }

    const s = r.trail.secret;
    if (style === 'Local' && s && b.x > s.x0 - 28 && b.x < s.x1 + 23) {
      const edge = ridingWidth(0, s.side, b.x + 3, r.trail);
      const target = b.x < s.x1 - 1 ? s.side * Math.min(s.offset + 0.38, edge) : 0;
      aim = (target - r.offset - r.heading * 3) * 1.7;
      if (b.x < s.x0 && b.speed > 12) brake = true;
    }
    const steer = aim < -0.12 ? -1 : aim > 0.12 ? 1 : 0;
    if (style === 'Stylist' && r.takeoff && !b.grounded && !b.landingPending) {
      // Throw the rear wheel out first, then tap one trick on a flight
      // long enough to get the hands back on the bars before touchdown.
      if (b.airTime < 0.16) return { ...pedal, pump, steer: b.landings % 2 ? 1 : -1 };
      if (b.airTime < 0.16 + STEP) {
        const flight = b.timeToLand ?? 0;
        if (flight > 0.48) {
          const whip = b.landings % 2 === 0 && flight > 0.6;
          return { ...pedal, tricks: { ...pedal.tricks, whip, barspin: !whip } };
        }
      }
    }
    if (b.airTime > 0.18 && b.vy < 0 && r.takeoff) {
      const remaining = b.timeToLand;
      if (remaining !== null && remaining < 0.45) {
        const pitch = b.angle + b.w * 0.09;
        const lean = pitch > -0.48 ? 1 : pitch < -0.88 ? -1 : 0;
        return { ...pedal, lean };
      }
    }
    // Draw the bike back over a fast transfer instead of sailing past the catch.
    const pull = face?.kind === 'stepdown' && b.x < face.lip! && face.lip! - b.x < 1.35 && b.speed > 18.5;
    return { ...pedal, steer: b.grounded ? steer : 0, pump, brake, lean: pull ? -1 : 0 };
  };
}

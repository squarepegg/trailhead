import { STEP, type Bike, type Controls } from './bike.ts';
import { Digest } from './digest.ts';
import { cos, sin } from './fmath.ts';
import type { Season } from './activity.ts';
import type { Tread } from './tread.ts';

const unit = (n: number) => Math.max(0, Math.min(1, n));
const LANES = 128, CENTRE = LANES / 2, MAX_DEPTH = 8, MAX_MARKS = 16384;

/** Packed metre, signed quarter-metre lane, wear triples. Bound imported
 * recordings before allocating any terrain. A cell has only one depth. */
export function validRuts(snapshot: unknown): snapshot is number[] {
  if (!Array.isArray(snapshot) || snapshot.length % 3 || snapshot.length > 3 * MAX_MARKS) return false;
  const seen = new Set<number>();
  for (let i = 0; i < snapshot.length; i += 3) {
    const x = snapshot[i], lane = snapshot[i + 1], depth = snapshot[i + 2];
    if (!Number.isInteger(x) || x < 0 || x > 65535 || !Number.isInteger(lane) || lane < -CENTRE || lane >= CENTRE ||
        !Number.isInteger(depth) || depth < 1 || depth > MAX_DEPTH) return false;
    const key = x * LANES + CENTRE + lane;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Private to a ride, not the course shared by bots, replays and ghosts. */
export class Ruts {
  readonly #marks = new Map<number, number>();
  #written = -1;
  #hash = '';
  depth = 0;
  pull = 0;

  resetContact(): void {
    this.#written = -1;
    this.depth = this.pull = 0;
  }

  /** A slow slide must not dig more than one pass through a metre. Write
   * behind the front wheel, so the rider cannot ride today's fresh mark. */
  cut(x: number, d: number, wear: number): void {
    const row = Math.floor(x);
    if (row < 0 || row > 65535 || this.#written === row) return;
    const lane = Math.round(d * 4) + CENTRE;
    if (lane < 0 || lane >= LANES) return;
    this.#written = row;
    const key = row * LANES + lane;
    const previous = this.#marks.get(key) ?? 0;
    if (previous === MAX_DEPTH || (!previous && this.#marks.size >= MAX_MARKS)) return;
    this.#marks.set(key, Math.min(MAX_DEPTH, previous + wear));
    this.#hash = '';
  }

  /** Within a tyre width the front falls into the deepest groove. Leaving
   * the groove takes steering effort; another line rides untouched dirt. */
  sample(x: number, d: number): void {
    this.depth = this.pull = 0;
    if (!this.#marks.size) return;
    const row = Math.floor(x) * LANES + CENTRE;
    const lane = Math.round(d * 4);
    for (let i = Math.max(-CENTRE, lane - 1); i <= Math.min(CENTRE - 1, lane + 1); i++) {
      const depth = this.#marks.get(row + i);
      if (!depth) continue;
      const delta = i / 4 - d;
      const grip = depth / MAX_DEPTH * unit(1.5 - Math.abs(delta) * 5);
      if (grip > this.depth) {
        this.depth = grip;
        this.pull = delta * grip;
      }
    }
  }

  visit(fromX: number, toX: number, draw: (x: number, offset: number, depth: number) => void): void {
    for (const [key, depth] of this.#marks) {
      const x = Math.floor(key / LANES) + 0.5;
      if (x >= fromX && x <= toX) draw(x, (key % LANES - CENTRE) / 4, depth / MAX_DEPTH);
    }
  }

  snapshot(): number[] {
    const state: number[] = [];
    for (const [key, depth] of this.#marks) state.push(Math.floor(key / LANES), key % LANES - CENTRE, depth);
    return state;
  }

  restore(state: readonly number[]): void {
    if (!validRuts(state)) throw new Error('Invalid rut snapshot');
    this.resetContact();
    this.#marks.clear();
    this.#hash = '';
    for (let i = 0; i < state.length; i += 3) this.#marks.set(state[i]! * LANES + CENTRE + state[i + 1]!, state[i + 2]!);
  }

  digest(d: Digest): void {
    if (!this.#hash && this.#marks.size) {
      const h = new Digest();
      for (const [key, depth] of this.#marks) h.num(key).num(depth);
      this.#hash = h.hex();
    }
    d.str(this.#hash).num(this.#written);
  }
}

/** Secondary contact state. Every timer is in simulation seconds. */
export class Handling {
  readonly ruts = new Ruts();
  front = 0;
  rear = 0;
  skid = 0;
  balance = 0;
  stoppie = false;
  airPitch = 0;
  mud = 0;
  bottomOut = 0;
  dab = 0;
  saveSeq = 0;
  bonk = 0;
  preJump = 0;
  /** Front wheel just stopped by the far lip of a hole. */
  snag = 0;
  bodyX = 0;
  bodyY = 0;
  /** Clockwise from level. The right foot is down at π/2. */
  crank = 0;
  pedalDrive = 0;
  strike = 0;
  strikeSeq = 0;
  rootSeq = 0;
  #powerLeft = 0;
  #powerHeld = false;
  #slideSide = 0;
  #window = 0;
  #correction = 0;
  #caught = false;
  #danger = false;
  #save = 0;
  #cooldown = 0;
  #onStop = false;

  get rutDepth(): number { return this.ruts.depth; }

  get label(): string | null {
    if (this.dab) return 'FOOT DAB';
    if (this.strike) return 'PEDAL STRIKE';
    if (this.#save) return this.#caught ? 'TRACTION SAVE' : 'SAVED IT';
    if (this.#window) return this.#slideSide > 0 ? 'COUNTER RIGHT' : 'COUNTER LEFT';
    if (this.bottomOut) return 'BOTTOM OUT';
    if (this.snag) return 'IN A HOLE';
    if (this.bonk) return 'NOSE BONK';
    if (this.preJump) return 'PRE-JUMP';
    if (this.stoppie) return this.balance < -0.8 ? 'RELEASE FRONT' : 'STOPPIE';
    if (this.balance > 0.8) return 'TAP REAR';
    if (this.skid > 0.35) return 'SKID';
    if (this.rutDepth > 0.2) return 'BRAKING RUT';
    return null;
  }

  remount(): void {
    this.front = this.rear = this.skid = this.balance = this.airPitch = 0;
    this.dab = this.bottomOut = this.bonk = this.preJump = this.snag = 0;
    this.#save = this.#cooldown = 0;
    this.bodyX = this.bodyY = this.crank = this.pedalDrive = this.strike = 0;
    this.#powerLeft = this.#slideSide = this.#window = this.#correction = 0;
    this.#powerHeld = this.#caught = false;
    this.stoppie = this.#danger = this.#onStop = false;
    this.ruts.resetContact();
  }

  digest(d: Digest): void {
    this.ruts.digest(d);
    d.num(this.front).num(this.rear).num(this.skid).num(this.balance).bool(this.stoppie).num(this.airPitch);
    d.num(this.mud).num(this.bottomOut).num(this.dab).num(this.saveSeq).num(this.bonk).num(this.preJump);
    d.bool(this.#danger).num(this.#save).num(this.#cooldown).bool(this.#onStop);
    if (this.bodyX || this.bodyY) d.str('body').num(this.bodyX).num(this.bodyY);
    if (this.snag) d.str('snag').num(this.snag);
    if (this.crank || this.#powerLeft || this.#powerHeld || this.strikeSeq) {
      d.str('crank').num(this.crank).num(this.#powerLeft).bool(this.#powerHeld).num(this.strike).num(this.strikeSeq);
    }
    if (this.#slideSide || this.#correction || this.#caught) {
      d.str('slide').num(this.#slideSide).num(this.#window).num(this.#correction).bool(this.#caught);
    }
  }

  contact(b: Bike, c: Controls, offset: number, tread: Tread, rain: boolean, season?: Season): void {
    this.#cooldown = Math.max(0, this.#cooldown - STEP);
    this.#save = Math.max(0, this.#save - STEP);
    if (!this.#save) this.#caught = false;
    this.bonk = Math.max(0, this.bonk - STEP);
    this.preJump = Math.max(0, this.preJump - STEP);
    this.snag = Math.max(0, this.snag - STEP);
    this.dab = Math.sign(this.dab) * Math.max(0, Math.abs(this.dab) - STEP * 2.8);
    this.bottomOut = Math.max(0, this.bottomOut - STEP * 2.2);
    this.bodyX += ((c.bodyX ?? 0) - this.bodyX) * STEP * 10;
    this.bodyY += ((c.bodyY ?? 0) - this.bodyY) * STEP * 10;
    if (Math.abs(this.bodyX) < 0.0001) this.bodyX = 0;
    if (Math.abs(this.bodyY) < 0.0001) this.bodyY = 0;
    const front = c.brake ? 1 : Number(c.front ?? 0), rear = c.brake ? 1 : Number(c.rear ?? 0);
    this.front += (front - this.front) * STEP * 15;
    this.rear += (rear - this.rear) * STEP * 15;
    const separate = !c.brake && !(c.front === true && c.rear === true);
    const lock = rear && separate && b.rearOn && b.speed > 2 ? unit(1 - Math.abs(b.spinRear) * b.tuning.wheelRadius / b.speed) : 0;
    this.skid += (lock - this.skid) * STEP * (lock > this.skid ? 19 : 10);
    if (this.skid < 0.001) this.skid = 0;
    this.ruts.sample(b.x + 0.5, offset);
    if (!b.grounded || b.vx < 2 || tread === 'slab' || tread === 'granite') return;
    const wet = rain || season === 'spring';
    if ((!front && !rear && !wet) || b.surface !== 'dirt') return;
    if (wet) this.mud = unit(this.mud + b.vx * STEP * (0.003 + 0.006 * this.skid + 0.004 * this.rutDepth));
    if ((front && b.frontOn) || (rear && b.rearOn)) {
      this.ruts.cut(b.x - 0.5, offset, 1 + Number(this.skid > 0.5) + Number(wet));
    }
  }

  /** Returns the lateral kick (radians) from striking the low pedal. The
   * crank freewheels towards level when tucked, in the air or on the brakes.
   * A deliberate extra half-turn can still drive above auto-pedal speed. */
  pedal(b: Bike, c: Controls, freewheel: boolean, coasting: boolean, tread: Tread, carve: number, sprint: number): number {
    this.strike = Math.max(0, this.strike - STEP * 2.6);
    this.pedalDrive = 0;
    const duration = b.tuning.strokeTime;
    if (freewheel || this.strike || sprint) this.#powerLeft = 0;
    else if (!this.#powerLeft && !this.#powerHeld && c.power) this.#powerLeft = duration;
    this.#powerHeld = !!c.power;
    if (sprint) {
      // Continuous strokes replace, never stack with, a deliberate half-turn.
      this.crank += (10 + 4 * sprint) * STEP;
      this.pedalDrive = sprint * (2.6 + 1.3 * Math.abs(sin(this.crank)));
    } else if (this.#powerLeft > 0) {
      this.crank += Math.PI * Math.min(STEP, this.#powerLeft) / duration;
      this.pedalDrive = 0.25 + 0.9 * Math.abs(sin(this.crank));
      this.#powerLeft = Math.max(0, this.#powerLeft - STEP);
    } else if (!coasting && !this.strike) {
      this.crank += unit(b.spinRear * b.tuning.wheelRadius / b.pedalSpeed) * 10 * STEP;
    } else {
      const level = Math.round(this.crank / Math.PI) * Math.PI;
      this.crank += Math.max(-15 * STEP, Math.min(15 * STEP, level - this.crank));
    }
    if (this.crank >= Math.PI * 2) this.crank -= Math.PI * 2;
    if (freewheel || this.strike || b.vx < 2) return 0;
    const obstacle = tread === 'roots' ? 0.13 : tread === 'bumps' ? 0.11 :
      tread === 'slab' || b.ground.onRock(b.x) ? 0.15 : 0;
    if (!obstacle) return 0;

    // Project the crank and pedal onto the trail profile. A dropped inside
    // foot has less clearance in a turn; shifting the hips in lets the frame
    // stand up. Suspension compression lowers the actual bottom bracket.
    const drop = sin(this.crank), side = Math.sign(drop);
    if (Math.abs(drop) < 0.45) return 0;
    const along = side * 0.175 * cos(this.crank);
    const below = b.tuning.wheelDrop + b.ext + 0.035 + 0.175 * Math.abs(drop) + 0.065 * side * (carve - 0.5 * this.bodyX);
    const s = sin(b.angle), k = cos(b.angle);
    const x = b.x + along * k + below * s;
    const y = b.y + along * s - below * k;
    const depth = b.ground.height(x) + obstacle - y;
    if (depth <= 0) return 0;
    this.strike = 1;
    this.strikeSeq++;
    this.#powerLeft = this.pedalDrive = 0;
    const force = (0.42 + 0.58 * unit(depth * 12)) * unit(b.vx / 9);
    b.vx *= 1 - 0.14 * force;
    b.vy += 0.95 * force;
    b.w -= 1.2 * force;
    return -side * force * 0.19;
  }

  /** A fresh input into the direction the rear stepped, not simply holding
   * the bars over. The window opens once per slide, only on the ground. */
  counter(b: Bike, c: Controls, drift: number, outside: number): boolean {
    const steer = c.steer ?? 0;
    const direction = Math.abs(steer) >= 0.45 ? Math.sign(steer) : 0;
    const fresh = direction !== this.#correction;
    this.#correction = direction;
    if (!b.grounded || Math.abs(drift) < 0.045 || this.#cooldown) {
      this.#window = this.#slideSide = 0;
      return false;
    }
    if (this.#slideSide !== Math.sign(drift)) {
      if (Math.abs(drift) < 0.13) {
        this.#window = this.#slideSide = 0;
        return false;
      }
      this.#slideSide = Math.sign(drift);
      this.#window = 0.26;
    }
    if (!this.#window) return false;
    this.#window = Math.max(0, this.#window - STEP);
    if (!fresh || direction !== this.#slideSide || c.brake || c.rear || c.front || outside > 0) return false;
    this.#window = 0;
    this.#saved(true);
    return true;
  }

  /** Only an outward foot and an inward correction together catch a tyre
   * over the edge. No invisible rail: miss the window or keep pushing and fall. */
  recover(b: Bike, c: Controls, side: number, outside: number, shoulder: number, heading: number, cliff: boolean): boolean {
    if (!b.grounded || this.#cooldown > 0) return false;
    if (outside > shoulder) {
      if (cliff || outside > shoulder + 0.16 || heading * side > 0.22 || !c.pump || (c.steer ?? 0) * side > -0.7) return false;
      this.dab = side;
      b.vx *= 0.72;
      b.vy *= 0.72;
      b.combo = b.flow = 0;
      this.#saved();
      return true;
    }
    if (outside > shoulder * 0.8 || Math.abs(this.balance) > 0.85) this.#danger = true;
    else if (this.#danger && outside < shoulder * 0.35 && Math.abs(this.balance) < 0.55) this.#saved();
    return false;
  }

  #saved(caught = false): void {
    this.saveSeq++;
    this.#caught = caught;
    this.#danger = false;
    this.#save = 0.75;
    this.#cooldown = 1.25;
  }

  afterStep(b: Bike, c: Controls, landedFrom: number, obstacle: boolean): void {
    this.airPitch = b.airPitch;
    this.stoppie = Number(c.front ?? 0) > Number(c.rear ?? 0) && !c.brake && b.frontOn && !b.rearOn && b.frontPitch < -0.08;
    this.balance = this.stoppie ? -unit(-b.frontPitch / b.tuning.loopOut) : b.manualing ? unit(b.pitch / b.tuning.loopOut) : 0;
    if (b.crashed) return;
    // Tap the obstacle with just the front tyre and pull up. Too steep,
    // too hard or with the back wheel already down is a normal landing.
    if (obstacle && landedFrom >= 0.1 && !this.bonk && c.lean === -1 && b.frontOn && !b.rearOn &&
        b.frontPitch < -0.08 && b.frontPitch > -0.68 && b.impact > 0.8 && b.impact < 7 && !b.landingPending) {
      const slope = b.ground.slope(b.x);
      const impulse = (b.vx * slope - b.vy + Math.min(3, 1.2 + b.impact * 0.3)) / (1 + slope * slope);
      if (impulse > 0) {
        b.vx -= impulse * slope;
        b.vy += impulse;
        b.w = b.facing * Math.max(b.w * b.facing, 1.6);
        this.bonk = 0.55;
      }
    }
    if (b.stroke < 0.5) this.#onStop = false;
    if (b.stroke < 1 || this.#onStop) return;
    // One end-stop hit per compression. Flat landings drive through both
    // bumpers; legs or a matching steep transition can soak up more of it.
    this.#onStop = true;
    this.bottomOut = 1;
    const flat = unit(1 - Math.abs(b.ground.slope(b.x)) * 1.8);
    const loss = flat * (c.pump ? 0.045 : 0.11);
    b.vx *= 1 - loss;
    b.vy *= 1 - loss;
    b.w += (b.frontOn && !b.rearOn ? -1 : 1) * loss * 6;
  }
}

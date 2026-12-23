import { assist } from './assist.ts';
import { NO_INPUT, STEP } from './bike.ts';
import { linesFor } from './lines.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { buildTrail } from './park.ts';
import { CRASH_TEXT, Run } from './run.ts';
import { A_LINE_RUSH, ridingWidth } from './rush.ts';
import { NO_TRICKS, TRICK } from './tricks.ts';

export interface Mark { x: number; d: number }
const FOCUS_SECONDS = 3;
export const FOCUS_PACE = .2;
const TRANSFER_BONUS = 300;
const LANDING_ASSIST = { ...DEFAULT_RIDE, landing: true };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** No effect on a normal lap: this owns the drawn path, focus, checkpoints and scoring. */
export class Stakes {
  readonly course;
  readonly transfer;
  readonly chute;
  readonly berm;
  readonly choice;
  readonly gates;
  run: Run;
  path: readonly Mark[] = [];
  pop: Mark | null = null;
  focus = 1;
  score = 0;
  banked = 0;
  crashes = 0;
  time = 0;
  message = '';
  serial = 0;
  #next = 0;
  #checkpoint: { x: number; speed: number; focus: number; next: number };
  #target = 0;
  #trick: { side: -1 | 0 | 1; time: number } | null = null;
  #usedTrick = false;
  #transferEntry = false;
  #railTime = 0;
  #onChute = false;
  #bankedChallenges = 0;
  #pendingChallenges = 0;

  constructor(course = buildTrail(A_LINE_RUSH)) {
    this.course = course;
    const lines = linesFor(A_LINE_RUSH, course.plan);
    this.transfer = lines.find(l => l.name === 'Upper transfer')!;
    this.chute = lines.find(l => l.kind === 'chute')!;
    this.berm = course.features.find(f => f.kind === 'berm')!;
    this.choice = this.transfer.x0 - 5;
    this.gates = [...course.stretches[0]!.sections.map(s => s.x0)
      .filter(x => x > 20 && Math.abs(x - this.choice) > 12), this.choice].sort((a, b) => a - b);
    this.run = Run.solo(course);
    this.#checkpoint = { x: this.run.bike.x, speed: this.run.startSpeed, focus: 1, next: 0 };
  }

  get challenges(): number {
    const flags = this.#bankedChallenges | this.#pendingChallenges;
    return Number(!!(flags & 1)) + Number(!!(flags & 2)) + Number(!!(flags & 4));
  }

  get wipingOut(): boolean { return !!this.run.rush!.wipeout; }
  get finished(): boolean { return this.run.over && !this.run.dead; }
  get airborne(): boolean { return !this.run.bike.grounded && this.run.bike.airTime >= TRICK.minAir && !this.wipingOut && !this.finished; }

  width(x: number, side: number): number {
    const plan = this.course.plan;
    return ridingWidth(plan.turn(x) / plan.scale(x), side, x, A_LINE_RUSH);
  }

  slow(real: number): number {
    if (this.wipingOut || this.finished) return real;
    const used = Math.min(real, this.focus * FOCUS_SECONDS);
    this.focus = Math.max(0, this.focus - used / FOCUS_SECONDS);
    return real - used * (1 - FOCUS_PACE);
  }

  draw(points: readonly Mark[]): void {
    if (this.wipingOut || this.finished) return;
    const stroke: Mark[] = [];
    for (const p of points) if (p.x > this.run.bike.x + .5 && p.x > (stroke.at(-1)?.x ?? -Infinity) + .2) stroke.push(p);
    if (stroke.length) {
      const firstAhead = this.path.findIndex(p => p.x >= this.run.bike.x);
      // Keep the last passed point as the interpolation anchor.
      const from = Math.max(0, (firstAhead < 0 ? this.path.length : firstAhead) - 1);
      const to = stroke[0]!.x - 1;
      const path: Mark[] = [];
      for (let i = from; i < this.path.length && this.path[i]!.x < to; i++) path.push(this.path[i]!);
      this.path = path.concat(stroke);
    }
  }

  tap(mark: Mark): void {
    if (this.wipingOut || this.finished || mark.x < this.run.bike.x + .5) return;
    this.pop = mark;
    this.focus = Math.max(0, this.focus - .1);
  }

  swipe(side: -1 | 0 | 1): void {
    if (!this.airborne || this.#usedTrick) return;
    const eta = this.run.bike.timeToLand;
    if (eta !== null && eta < (side ? .49 : .61)) return;
    this.#usedTrick = true;
    this.#trick = { side, time: side ? .18 : .27 };
    this.#say(side ? 'WHIP' : 'TABLETOP');
  }

  #say(message: string): void { this.message = message; this.serial++; }

  #earn(points: number): void {
    this.score += points;
    this.focus = Math.min(1, this.focus + points / 500);
  }

  #challenge(bit: number, label: string, points: number): boolean {
    if ((this.#bankedChallenges | this.#pendingChallenges) & bit) return false;
    this.#pendingChallenges |= bit;
    this.#earn(points);
    this.#say(`${label} +${points}`);
    return true;
  }

  #bank(): void {
    const points = Math.round(this.score);
    this.banked += points;
    this.#bankedChallenges |= this.#pendingChallenges;
    this.#pendingChallenges = 0;
    this.score = 0;
    this.#say(points ? `BANKED +${points}` : 'CHECKPOINT');
  }

  #follow(x: number): number {
    const look = x + .8;
    const i = this.path.findIndex(p => p.x >= look);
    if (i < 0) this.#target = this.path.at(-1)?.d ?? this.#target;
    else {
      const b = this.path[i]!, a = this.path[i - 1];
      // Begin moving on touch, rather than waiting until the first point is under the tyre.
      this.#target = a ? a.d + (b.d - a.d) * clamp((look - a.x) / (b.x - a.x), 0, 1) : b.d;
    }
    return clamp(this.#target, -this.width(x, -1) + .08, this.width(x, 1) - .08);
  }

  step(brake: boolean): void {
    if (this.finished) return;
    this.time += STEP;
    const run = this.run, b = run.bike, rush = run.rush!;
    if (this.wipingOut) {
      run.step();
      if (run.dead) {
        const cp = this.#checkpoint;
        this.run = Run.solo(this.course, cp.x, cp.speed);
        this.focus = cp.focus;
        this.#next = cp.next;
        this.#target = 0;
        this.#transferEntry = false;
      }
      return;
    }
    const x = b.x, before = b.points;
    const c = { ...NO_INPUT, brake, pedal: true };
    rush.drawOffset = this.#follow(x);
    if (b.grounded) {
      this.#usedTrick = false;
      this.#trick = null;
    } else if (this.#trick) {
      const trick = this.#trick;
      c.tricks = { ...NO_TRICKS, whip: !!trick.side, table: !trick.side };
      if (trick.side) Object.assign(c, { steer: trick.side });
      trick.time -= STEP;
      if (trick.time <= 0) this.#trick = null;
    }
    if (this.pop) {
      const until = this.pop.x - x;
      if (until <= 0) this.pop = null;
      else c.pump = until < Math.max(5, b.speed * .6);
    }
    run.step(assist(run, c, LANDING_ASSIST));
    if (rush.wipeout) {
      const lost = Math.round(this.score);
      this.crashes++;
      run.lives = 0; // Let the native wipeout animation finish; this mode owns the remount.
      this.path = [];
      this.pop = this.#trick = null;
      this.score = 0;
      this.#pendingChallenges = this.#railTime = 0;
      this.#onChute = false;
      this.#say(`${CRASH_TEXT[run.lastCrash!]}${lost ? ` · lost ${lost}` : ''}`);
      return;
    }
    if (b.points > before) this.#earn(b.points - before);
    const turn = this.course.plan.turn(b.x);
    if (b.grounded && Math.abs(turn) > .02 && turn * rush.offset < -.014) {
      this.#earn(40 * STEP * Math.min(1, Math.abs(rush.offset)) * (1 - rush.slip));
    }
    if (b.x >= this.berm.x0 && b.x <= this.berm.x1) {
      this.#railTime = b.grounded && turn * rush.offset < -.012 && Math.abs(rush.offset) >= .55 && rush.slip < .45
        ? this.#railTime + STEP : 0;
      if (this.#railTime >= .55) this.#challenge(1, 'BERM RAIL', 125);
    }
    if (b.x >= this.chute.lip && x < this.chute.x1) {
      const onShelf = Math.abs(rush.offset - this.chute.d) <= this.chute.half;
      this.#onChute = onShelf && (x < this.chute.lip || this.#onChute);
      if (b.x >= this.chute.x1 && this.#onChute) this.#challenge(2, 'HIGH CHUTE', 200);
    }
    if (this.#transferEntry && rush.completedLine === this.transfer.name) {
      this.#transferEntry = false;
      this.#challenge(4, 'UPPER TRANSFER', TRANSFER_BONUS);
    }
    while (this.#next < this.gates.length && b.x >= this.gates[this.#next]!) {
      const at = this.gates[this.#next++]!;
      if (at === this.choice && rush.offset > 0) {
        this.#transferEntry = true;
        this.#say('POINTS AT RISK · UPPER TRANSFER');
        continue;
      }
      this.#bank();
      this.#checkpoint = { x: at, speed: clamp(b.speed, 10, 17), focus: this.focus, next: this.#next };
    }
    if (this.finished) this.#bank();
  }
}

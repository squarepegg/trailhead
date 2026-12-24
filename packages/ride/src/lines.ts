import type { Bike } from './bike.ts';
import type { Digest } from './digest.ts';
import { atan } from './fmath.ts';
import type { CrewEvent } from './mountain.ts';
import type { Trail } from './park.ts';
import type { Plan } from './plan.ts';

/** Stations in the same profile metres and signed, physical offsets as the tyres.
 * A ramp runs from x0 to lip. x1 is the end of its catch, not the end of the deck. */
export interface TrailLine {
  kind: 'chute' | 'transfer' | 'log' | 'wall' | 'drop' | 'triple' | 'rock' | 'kicker' | 'storm';
  name: string;
  x0: number;
  lip: number;
  x1: number;
  d: number;
  half: number;
  rise: number;
  /** The lift comes from surveyed timber, not a second ramp on top of the deck. */
  wood?: true;
  /** Speed kept by a clean landing, in m/s. */
  carry?: number;
  /** Last station at which a rider may start the line. */
  commit?: number;
}

export const CHUTE_LINE: TrailLine = { kind: 'chute', name: 'High chute', x0: 96, lip: 103, x1: 126, d: 1.28, half: .56, rise: 0 };
export const LOG_HEIGHT = .36;
export const GATE_COUNT = 6;

// Keep the poles out of the open gaps and leave a straight run at each face.
const SLALOM: Record<string, readonly number[]> = {
  'meadow-run': [39, 75, 138, 201, 259, 337],
  'crank-it-up-rush': [35, 76, 136, 185, 271, 430],
  'b-line-rush': [35, 61, 121, 150, 270, 330],
  'a-line-rush': [35, 60, 129, 184, 248, 350],
  'dirt-merchant-rush': [35, 59, 120, 188, 220, 284],
  deadfall: [35, 98, 173, 216, 320, 432],
  'the-gauntlet': [35, 98, 165, 271, 310, 377],
};

interface Gate { x: number; d: number; half: number }
export function gatesFor(trail: Trail): readonly Gate[] {
  const width = trail.track?.width ?? 1.1;
  return SLALOM[trail.id]!.map((x, i) => ({ x, d: (i % 2 ? 1 : -1) * .47 * width, half: .42 * width }));
}

export function linesFor(trail: Trail, plan: Plan, event?: CrewEvent): readonly TrailLine[] {
  const lines: TrailLine[] = [];
  const width = trail.track?.width ?? 1.1;
  if (event === 'jump') lines.push({ kind: 'kicker', name: 'Crew kicker', x0: 17, lip: 23, x1: 38, d: .55 * width, half: .42 * width, rise: .86 });
  if (event === 'storm') lines.push({ kind: 'storm', name: 'Windthrow', x0: 21, lip: 29, x1: 34, d: -.4 * width, half: .6 * width, rise: 0 });
  if (trail.choice) lines.push(trail.choice.line);
  switch (trail.id) {
    case 'alpine-ridgeline': {
      // The granite lip feeds the unsigned lane. Leave the last 22 m for the catch.
      const split = plan.length - 5;
      lines.push({ kind: 'rock', name: 'Granite pass', x0: split - 29, lip: split - 22, x1: split - 3, d: -1.5, half: .54, rise: .74 });
      break;
    }
    case 'a-line-rush':
      // The steep chute runs out of the loaded bank. Both side gaps land on
      // the inside of the first bend in the following S, in opposite directions.
      lines.push(CHUTE_LINE,
        { kind: 'transfer', name: 'Upper transfer', x0: 135, lip: 146.6, x1: 165.6, d: .78, half: .46, rise: 0 },
        { kind: 'transfer', name: 'Road transfer', x0: 304, lip: 314.2, x1: 333.2, d: -.78, half: .46, rise: 0 });
      break;
    case 'b-line-rush':
      lines.push({ kind: 'log', name: 'Cedar cut', x0: 189, lip: 198, x1: 212, d: Math.sign(plan.turn(214)) * 1.04, half: .54, rise: 0 });
      break;
    case 'crank-it-up-rush':
      lines.push({ kind: 'wall', name: 'High wall', x0: 103, lip: 121, x1: 139, d: -Math.sign(plan.turn(104)) * 2, half: .6, rise: 1.25 },
        { kind: 'triple', name: 'Clover double', x0: 239, lip: 246, x1: 262, d: -1.08, half: .6, rise: .85 });
      break;
    case 'meadow-run':
      lines.push({ kind: 'drop', name: 'Timber drop', x0: 52, lip: 63, x1: 76, d: 1.55, half: .44, rise: 1.28 });
      break;
    case 'deadfall':
      lines.push({ kind: 'rock', name: 'Granite fin', x0: 146, lip: 153, x1: 168, d: .61, half: .34, rise: .72 });
      break;
    case 'dirt-merchant-rush':
      lines.push({ kind: 'rock', name: 'Quarry pop', x0: 210, lip: 216, x1: 231, d: .68, half: .36, rise: .7 });
      break;
    case 'the-gauntlet':
      lines.push({ kind: 'rock', name: 'Raven’s beak', x0: 664, lip: 671, x1: 686, d: -.53, half: .3, rise: .72 });
      break;
  }
  return lines;
}

export function onLine(line: TrailLine, offset: number): boolean {
  return offset >= line.d - line.half && offset <= line.d + line.half;
}

/** Fractional elevation over the surveyed dirt. The wall rises as the bank
 * rolls away; the wood drop stays nearly level while the dirt descends. */
export function lineRise(line: TrailLine, x: number): number {
  const u = Math.min(1, Math.max(0, (x - line.x0) / (line.lip - line.x0)));
  return line.rise * (line.kind === 'drop' ? u : u * u);
}

export function transferSlot(line: TrailLine, x: number, d: number): boolean {
  return line.kind === 'transfer' && x >= line.lip + 2 && x < line.lip + 8 && onLine(line, d);
}

/** Existing rollers at +6 and +12. The fronts, saddle and run-out are not landings. */
export function rhythmLanding(reach: number): 'double' | 'triple' | null {
  if (reach >= 5 && reach < 9) return 'double';
  if (reach >= 11 && reach <= 16) return 'triple';
  return null;
}

function carry(b: Bike, gain: number): void {
  const scale = 1 + gain / Math.max(4, b.speed);
  b.vx *= scale;
  b.vy *= scale;
}

/** Per-rider contact, never a mutation of the shared course. A rider has to
 * ride onto a raised deck from its foot; crossing under its lip cannot launch. */
export class LineRide {
  active: TrailLine | null = null;
  completed: string | null = null;
  failed: string | null = null;
  missed = false;
  #slot?: TrailLine;
  #offset = 0;
  readonly checkGap = (x: number): boolean => {
    if (!this.#slot || !transferSlot(this.#slot, x, this.#offset)) return false;
    this.failed = this.#slot.name;
    return true;
  };
  get nearGap(): boolean { return !!this.#slot; }
  #gateMask = 0;
  gates = 0;
  #lines: readonly TrailLine[] = [];
  kicker = false;
  #poles: readonly Gate[] = [];
  #plan?: Plan;
  #lift = 0;
  #pitch = 0;
  #air = false;
  #touch = 0;
  #loaded = false;

  prepare(trail: Trail, plan: Plan, event?: CrewEvent): void {
    if (this.#plan === plan) return;
    this.#plan = plan;
    this.#lines = linesFor(trail, plan, event);
    if (event === 'race') this.#poles = gatesFor(trail);
  }

  digest(d: Digest): void {
    d.str(this.active?.name ?? '').str(this.completed ?? '').str(this.failed ?? '').num(this.#gateMask);
    d.num(this.#lift).num(this.#pitch).bool(this.#air).num(this.#touch).bool(this.#loaded).bool(this.kicker);
  }

  #end(success: boolean, name = this.active!.name): void {
    if (success) this.completed = name;
    else {
      this.failed = name;
      this.missed = true;
    }
    this.active = null;
    this.#air = this.#loaded = false;
    this.#lift = this.#pitch = this.#touch = 0;
  }

  crash(): void {
    if (this.active) this.#end(false);
  }

  logAhead(x: number, d: number): boolean {
    for (const line of this.#lines) {
      if (x < line.x0) break;
      if ((line.kind === 'log' || line.kind === 'storm') && x < line.lip && onLine(line, d)) return true;
    }
    return false;
  }

  /** Resolve suspension in the local deck frame; put the height and pitch
   * back in world space after contact so camera, riders and ghosts agree. */
  beforeStep(b: Bike, offset: number): void {
    this.missed = false;
    this.#slot = undefined;
    this.#offset = offset;
    for (const line of this.#lines) {
      if (line.x0 > b.x) break;
      if (line.kind === 'transfer' && b.x >= line.lip && b.x <= line.lip + 10) this.#slot = line;
    }
    if (this.#lift) {
      b.y -= this.#lift;
      b.angle -= this.#pitch;
    }
  }

  step(b: Bike, start: number, offset: number, drive: number, wood = false): void {
    for (let i = 0; i < this.#poles.length; i++) {
      const gate = this.#poles[i]!;
      if (gate.x > b.x) break;
      if (start < gate.x && !(this.#gateMask & (1 << i)) && Math.abs(offset - gate.d) <= gate.half) {
        this.#gateMask |= 1 << i;
        this.gates++;
      }
    }
    for (const line of this.#lines) {
      if (b.x < line.x0) break;
      if (this.active || start >= line.lip || (line.commit !== undefined && start >= line.commit) || !onLine(line, offset)) continue;
      if (line.kind === 'log' || line.kind === 'storm') {
        if (b.x < line.lip) continue;
        const clearance = b.y - b.ground.height(b.x) - b.tuning.wheelRadius - b.tuning.wheelDrop - b.ext;
        if (b.grounded || clearance < LOG_HEIGHT) {
          this.failed = line.name;
          this.missed = true;
          b.vx *= .48;
          b.vy = b.vy * .48 + 1.8;
          b.w -= 1.6;
          return;
        }
      } else if (line.wood ? !wood || !b.grounded || start > line.x0 + 2 : line.rise && (start > line.x0 || !b.grounded)) continue;
      this.active = line;
    }
    const line = this.active;
    if (!line) return;
    if (line.kind === 'chute') {
      if (!onLine(line, offset)) return this.#end(false);
      if (b.x <= line.lip && drive > .12) this.#loaded = true;
      if (start < line.lip && b.x >= line.lip && this.#loaded) carry(b, 1.8);
      if (b.x >= line.x1) this.#end(this.#loaded);
      return;
    }
    if (line.kind === 'log' || line.kind === 'storm') {
      if (line.kind === 'log' && !onLine(line, offset)) return this.#end(false);
      if (b.x >= line.x1) {
        if (line.kind === 'log') carry(b, 2.4);
        this.#end(true);
      }
      return;
    }
    if (start < line.lip) {
      if (!onLine(line, offset) || line.wood && !wood || (line.rise && b.airTime > .04)) {
        b.y += this.#lift;
        b.angle += this.#pitch;
        if (line.rise && b.grounded) carry(b, -1.2);
        return this.#end(false);
      }
      if (line.rise) {
        this.#lift = lineRise(line, b.x);
        const grade = b.ground.slope(b.x);
        const slope = (lineRise(line, b.x + .5) - lineRise(line, b.x - .5));
        this.#pitch = atan(grade + slope) - atan(grade);
        b.y += this.#lift;
        b.angle += this.#pitch;
        if (b.x >= line.lip) {
          // Release into the real air solver. The radius of a scooped lip
          // redirects more speed than a flat drop or the rounded granite.
          const lift = line.kind === 'drop' ? .1 : line.kind === 'wall' ? .26 : line.kind === 'triple' ? .47 : .39;
          b.vy += lift * b.vx;
          if (line.kind === 'kicker') this.kicker = true;
          this.#lift = this.#pitch = 0;
        }
      }
    }
    if (b.x < line.lip) return;
    if (!b.grounded) this.#air = true;
    if (!this.#touch && this.#air && b.grounded) {
      if (line.kind === 'transfer' && (!onLine(line, offset) || b.x < line.lip + 8)) return this.#end(false);
      this.#touch = b.x;
    }
    if (!this.#touch) {
      if (b.x > line.x1) this.#end(false);
      return;
    }
    if (b.landingPending) return;
    const reach = this.#touch - line.lip;
    const rhythm = rhythmLanding(reach);
    const clean = b.last?.x === this.#touch && b.last.clean;
    const made = clean && this.#touch <= line.x1 && (line.kind !== 'triple' || rhythm !== null);
    if (made) carry(b, line.carry ?? (line.kind === 'transfer' || line.kind === 'triple' && rhythm === 'triple' ? 2 : .9));
    else carry(b, -2);
    this.#end(made, line.kind === 'triple' && rhythm === 'triple' ? 'Clover triple' : line.name);
  }
}

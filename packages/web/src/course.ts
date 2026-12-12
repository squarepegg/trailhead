import * as THREE from 'three';
import { COURSE, groundTop, old, smooth, type XZ } from './terrain.ts';

/** Ways round the hill: up by pedalling the fire road or by one of two gondolas, down the gentle flow trail or the jump line. */
export type RouteName = 'pedal' | 'gondola' | 'express' | 'flow' | 'jump';
/** What is under the wheels, for speed and pose. */
export type Leg = 'return' | 'climb' | 'lift' | 'flow' | 'jump';

export const UP_ROUTES = ['pedal', 'gondola', 'express'] as const;
export const DOWN_ROUTES = ['flow', 'jump'] as const;

export interface TrailPoint {
  pos: THREE.Vector3;
  /** Unit tangent in the direction of travel. */
  dir: THREE.Vector3;
}

/**
 * A dirt jump, in distances along its route. Take-off ramp up to the lip, a gap, then a landing mound
 * whose downslope the rider lands on. Rider and scenery both read the shape from `jumpLift`.
 */
export const JUMP = {
  ramp: { len: 5, height: 1.25, width: 3.6, curve: 1.8 },
  gap: 7,
  land: { rise: 2.6, height: 1.5, fall: 6, apexBefore: 1.2, width: 4.2 },
} as const;

/** Height above the ground of the ramp and landing mound, `ell` along the route from the lip (negative before it). */
export function jumpLift(ell: number): number {
  const { ramp, gap, land } = JUMP;
  if (ell >= -ramp.len && ell <= 0) return ramp.height * ((ell + ramp.len) / ramp.len) ** ramp.curve;
  const apex = gap - land.apexBefore;
  if (ell >= apex - land.rise && ell < apex) {
    const f = (ell - (apex - land.rise)) / land.rise;
    return land.height * f * f * (3 - 2 * f);
  }
  if (ell >= apex && ell <= apex + land.fall) return land.height * Math.max(0, 1 - (ell - apex) / land.fall) ** 1.4;
  return 0;
}

/** Where the rider comes down: the mound's surface at the end of the gap. */
export const LANDING_HEIGHT = jumpLift(JUMP.gap);
/** How far a gondola cabin's floor hangs below its cable. */
export const LIFT_HANG = 3.2;
/** Cabin paint for each lift, so a rider's cabin matches its line. */
export const LIFT_COLORS = { gondola: 0x2f7d57, express: 0xc8472f } as const;
/** Past the lip, this far on from it the jump has no more effect on the ground. */
export const JUMP_REACH = JUMP.gap - JUMP.land.apexBefore + JUMP.land.fall;

export interface Tower {
  /** Distance along the route. */
  s: number;
  /** Where the cable passes the tower top. */
  top: THREE.Vector3;
}

interface Leg3 {
  kind: Leg;
  pts: THREE.Vector3[];
}

/** One way from one end of the hill to the other: a path with a kind of ground under each stretch, jumps, and (for lifts) a cable. */
export class Route {
  readonly name: RouteName;
  readonly up: boolean;
  readonly length: number;
  /** Lip of each jump, in order of travel. */
  readonly jumps: readonly number[];
  readonly towers: readonly Tower[];
  readonly #pts: THREE.Vector3[] = [];
  readonly #cum: number[] = [];
  readonly #legs: Leg[] = [];
  readonly #cable: number[] | null;

  constructor(name: RouteName, up: boolean, legs: Leg3[], jumpFractions: readonly number[] = [], cable?: { spacing: number; clearance: number; endHeight: number }, avoid: readonly THREE.Vector3[] = []) {
    this.name = name;
    this.up = up;
    let total = 0;
    for (const [i, leg] of legs.entries()) {
      // The first point of each leg repeats the last of the previous one.
      for (const p of i === 0 ? leg.pts : leg.pts.slice(1)) {
        const prev = this.#pts[this.#pts.length - 1];
        if (prev) total += Math.hypot(p.x - prev.x, p.z - prev.z);
        this.#pts.push(p);
        this.#cum.push(total);
        this.#legs.push(leg.kind);
      }
    }
    this.length = total;
    this.jumps = jumpFractions.map((f) => f * total);
    this.towers = [];
    this.#cable = null;
    if (cable) {
      // Towers at an even spacing, as high as the ground and the clearance below the cable need, with the cable strung between them.
      const n = Math.max(3, Math.round(total / cable.spacing) + 1);
      const tops: Tower[] = [];
      for (let i = 0; i < n; i++) {
        const s = (total * i) / (n - 1);
        const { pos } = this.at(s);
        const end = i === 0 || i === n - 1;
        tops.push({ s, top: new THREE.Vector3(pos.x, pos.y + (end ? cable.endHeight : 8), pos.z) });
      }
      // A tower on a trail is in a rider's way: slide it along the line to the nearest spot at least 5 units from every trail point in `avoid`.
      const onTrail = (p: THREE.Vector3): boolean => avoid.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < 5);
      for (let i = 1; i < n - 1; i++) {
        const t = tops[i]!;
        if (!onTrail(this.at(t.s).pos)) continue;
        const lo = tops[i - 1]!.s + 8;
        const hi = tops[i + 1]!.s - 8;
        for (let d = 1; d <= 14; d++) {
          const found = [t.s + d, t.s - d].find((s) => s > lo && s < hi && !onTrail(this.at(s).pos));
          if (found === undefined) continue;
          const { pos } = this.at(found);
          t.s = found;
          t.top.set(pos.x, pos.y + 8, pos.z);
          break;
        }
      }
      const heightAt = (s: number): number => {
        const k = Math.min(n - 2, Math.max(0, tops.findLastIndex((t) => t.s <= s)));
        const a = tops[k]!;
        const b = tops[k + 1]!;
        const f = (s - a.s) / Math.max(1e-6, b.s - a.s);
        return a.top.y + (b.top.y - a.top.y) * f;
      };
      // Lift towers until the cable clears the hill everywhere.
      for (let pass = 0; pass < 12; pass++) {
        let worst = 0;
        for (let s = 0; s <= total; s += 1.5) {
          const { pos } = this.at(s);
          const edge = Math.min(s, total - s);
          const need = cable.clearance * smooth(0, 14, edge) + 3.5 * (1 - smooth(0, 14, edge));
          worst = Math.max(worst, pos.y + need - heightAt(s));
        }
        if (worst <= 0) break;
        for (const t of tops.slice(1, -1)) t.top.y += worst + 0.5;
      }
      this.towers = tops;
      const samples = Math.ceil(total) + 1;
      this.#cable = Array.from({ length: samples }, (_, i) => heightAt(Math.min(total, i)));
    }
  }

  points(): readonly THREE.Vector3[] {
    return this.#pts;
  }

  #index(s: number): number {
    let lo = 0;
    let hi = this.#cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.#cum[mid]! <= s) lo = mid;
      else hi = mid - 1;
    }
    return Math.min(lo, this.#cum.length - 2);
  }

  /** Position and heading at distance `s`, clamped to the route's ends. Allocates. */
  at(s: number): TrailPoint {
    const t = Math.min(this.length, Math.max(0, s));
    const i = this.#index(t);
    const a = this.#pts[i]!;
    const b = this.#pts[i + 1]!;
    const f = (t - this.#cum[i]!) / Math.max(1e-6, this.#cum[i + 1]! - this.#cum[i]!);
    return { pos: a.clone().lerp(b, f), dir: b.clone().sub(a).setY(0).normalize() };
  }

  legAt(s: number): Leg {
    const t = Math.min(this.length, Math.max(0, s));
    return this.#legs[this.#index(t) + 1]!;
  }

  /** Distances where a kind of ground starts and ends along this route, or null if it has none. */
  legRange(kind: Leg): [number, number] | null {
    const first = this.#legs.indexOf(kind);
    if (first < 0) return null;
    const last = this.#legs.lastIndexOf(kind);
    return [this.#cum[first === 0 ? 0 : first - 1]!, this.#cum[last]!];
  }

  /** Cable height above the world at distance `s` (lifts only). */
  cableHeight(s: number): number {
    const c = this.#cable;
    if (!c) return 0;
    const t = Math.min(this.length, Math.max(0, s));
    const i = Math.min(c.length - 2, Math.floor(t));
    return c[i]! + (c[i + 1]! - c[i]!) * (t - i);
  }

  /**
   * How far above the ground a rider is carried at `s` when not in the air: up the ramp, over the landing mound,
   * or hanging from the cable.
   */
  lift(s: number): number {
    if (this.#cable) return this.cableHeight(s) - LIFT_HANG - this.at(s).pos.y;
    for (const lip of this.jumps) {
      const ell = s - lip;
      if (ell >= -JUMP.ramp.len && ell <= JUMP_REACH) {
        const h = jumpLift(ell);
        if (h > 0) return h;
      }
    }
    return 0;
  }

  /** Is `s` over the part of a jump where the rider is meant to be airborne (so the mound there is not a floor)? */
  inGap(s: number): boolean {
    return this.jumps.some((lip) => s > lip && s < lip + JUMP.gap);
  }
}

function sampleCurve(ctrl: XZ[], spacing = 1.2): THREE.Vector3[] {
  const curve = new THREE.CatmullRomCurve3(ctrl.map((p) => new THREE.Vector3(p.x, 0, p.z)), false, 'centripetal');
  return curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / spacing))).map((p) => new THREE.Vector3(p.x, groundTop(p.x, p.z), p.z));
}

const P = old;

// Control points, in the first layout's coordinates (the village is at 24.5, 9).
/** Back along the valley floor from the village to the foot of the fire road. */
const RETURN = [P(24.5, 9), P(21.5, 12.5), P(17, 17.5), P(5, 20), P(-11, 19), P(-23, 16.5), P(-29, 11.5)];
const CLIMB = [P(-29, 11.5), P(-22, 10.8), P(-16, 6.5), P(-22, 3.6), P(-16, -0.7), P(-9.4, 2.2), P(-6.5, -2.2), P(-4.3, 0), P(-0.7, -2.9)];
/** The viewpoint where every way up ends and every way down begins. */
export const SUMMIT_STOP = P(-0.7, -2.9);
const FLOW = [P(-0.7, -2.9), P(1.5, 1.5), P(-3, 5.5), P(1.5, 9), P(-1, 12.5), P(7, 12.2), P(13.5, 14.5), P(20, 12.8), P(24.5, 9)];
/** Fewest units between two jump lips on the spiral, and the sharpest turn over 8 units a jump may sit on (below the berm threshold). */
const JUMP_SPACING = 40;
const MAX_TURN_8 = 0.42;
const WOBBLE = 0.35;
/**
 * The jump line is a long spiral down the hill: out from the summit, round it once with the radius growing and wobbling, and into the
 * village. Tight inner turns get berms; the straighter outer stretches get the jumps (`straightLips`).
 */
const JUMP_LINE = ((): XZ[] => {
  const [cx, cz, rx, rz] = [-0.7, -1.9, 15, 13];
  const end = P(24.5, 9);
  const ex = (end.x / COURSE - cx) / rx;
  const ez = (end.z / COURSE - cz) / rz;
  const rEnd = Math.hypot(ex, ez);
  const thetaEnd = Math.atan2(ez, ex);
  const turns = 0.55;
  const r0 = 0.75;
  const n = Math.round(turns * 72);
  const pts: XZ[] = [P(-0.7, -2.9)];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    // The radius wanders in and out so the line swings between sweepers and berms rather than going round in a circle.
    const r = (r0 + (rEnd - r0) * t) * (1 + WOBBLE * Math.sin(t * Math.PI * 2 * 5) * Math.sin(t * Math.PI));
    const a = thetaEnd - turns * Math.PI * 2 * (1 - t);
    pts.push(P(cx + rx * r * Math.cos(a), cz + rz * r * Math.sin(a)));
  }
  pts[pts.length - 1] = end;
  return pts;
})();

/** Lips of the jumps along a route: wherever the path is straight enough over the whole jump, one every `JUMP_SPACING` units at the least. */
function straightLips(route: Route): number[] {
  const reach = JUMP.ramp.len + 2 + JUMP_REACH;
  const turn = (a: number, b: number): number => {
    const ha = route.at(a).dir;
    const hb = route.at(b).dir;
    return Math.atan2(ha.x * hb.z - ha.z * hb.x, ha.x * hb.x + ha.z * hb.z);
  };
  const lips: number[] = [];
  for (let s = 20; s < route.length - reach; s += 1) {
    if (lips.length > 0 && s - lips.at(-1)! < JUMP_SPACING) continue;
    let straight = true;
    for (let k = s - JUMP.ramp.len - 2; k + 8 <= s + JUMP_REACH && straight; k += 2) straight = Math.abs(turn(k, k + 8)) < MAX_TURN_8;
    if (straight) lips.push(s);
  }
  return lips;
}


export interface Course {
  routes: Record<RouteName, Route>;
  /** Where the up routes end, the down routes begin. */
  summit: THREE.Vector3;
}

export function buildCourse(): Course {
  const flat = (xz: XZ[], kind: Leg): Leg3 => ({ kind, pts: sampleCurve(xz) });
  const gondola = [P(28.5, 2.5), P(4, -2)];
  const express = [P(34, -3), P(2, -9)];
  const cable = { spacing: 34, clearance: 7, endHeight: 4.5 };
  const jumpLegs = [flat(JUMP_LINE, 'jump')];
  const bare = new Route('jump', false, jumpLegs);
  const jump = new Route('jump', false, jumpLegs, straightLips(bare).map((lip) => lip / bare.length));
  const flow = new Route('flow', false, [flat(FLOW, 'flow')]);
  const avoid = [...jump.points(), ...flow.points()];
  const routes: Record<RouteName, Route> = {
    pedal: new Route('pedal', true, [flat(RETURN, 'return'), flat(CLIMB, 'climb')]),
    gondola: new Route('gondola', true, [flat(gondola, 'lift')], [], cable, avoid),
    express: new Route('express', true, [flat(express, 'lift')], [], cable, avoid),
    flow,
    jump,
  };
  const mark = routes.pedal.at(routes.pedal.length).pos;
  return { routes, summit: mark };
}


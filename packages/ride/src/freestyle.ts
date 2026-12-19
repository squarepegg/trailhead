import { STEP, type Bike, type Controls, type Landing } from './bike.ts';
import type { Course } from './course.ts';
import { Digest } from './digest.ts';
import type { Run } from './run.ts';
import { TRICK_LABEL, type AirStyle } from './tricks.ts';

/** In trail metres. The last metre of either end is a ramp back onto the dirt. */
export interface Furniture {
  kind: 'rail' | 'skinny';
  x0: number;
  x1: number;
  d: number;
}

const empty: readonly Furniture[] = [];
export function furniture(course: Course): readonly Furniture[] { return course.furniture ?? empty; }

export interface Bank {
  readonly names: readonly string[];
  /** Directional variants, in completion order. BIKE calls use the unqualified names above. */
  readonly variants: readonly string[];
  readonly points: number;
  readonly originality: number;
  /** Independent 0–1 marks: absorption/control and accuracy at contact. */
  readonly smoothness: number;
  readonly precision: number;
  /** Index of the preceding jump, connected by an unbroken rear-wheel ride. */
  readonly linked?: number;
  readonly height: number;
  readonly airTime: number;
  readonly takeoffX: number;
  readonly x: number;
}

interface Contact {
  takeoffX: number;
  impact: number;
  time: number;
  rearTap: boolean;
  released: boolean;
  link?: { bank?: number; distance: number };
}

/** Style is judged separately from race speed, flow and the bike's arcade score. */
export class Freestyle {
  readonly #banks: Bank[] = [];
  get banks(): readonly Bank[] { return this.#banks; }
  total = 0;
  get seq(): number { return this.banks.length; }
  get last(): Bank | null { return this.banks.at(-1) ?? null; }

  on: Furniture | null = null;
  balance = 0;
  lift = 0;
  #entry = 0;
  #peak = 0;
  #attempt: Furniture | null = null;
  #seen = 0;
  #bike?: Bike;
  #bankTime = -Infinity;
  #missTime = -Infinity;
  #ledger?: Digest;
  #bankHash = '';
  #jam?: Course;
  #bestByStation?: Map<number, number>;
  #launch?: number;
  #contact?: Contact;
  #manual?: { x: number; confirmed: boolean; bank?: number };
  #nose?: { x: number; time: number; peak: number; swing: number };

  /** A checkpoint doesn't erase banked moves or make them original again. */
  reset(): void {
    this.#leave();
    this.#attempt = null;
    this.#manual = this.#contact = this.#nose = this.#launch = undefined;
    if (this.#bike) this.#bike.jumpTricks.pivot = 0;
    this.#missTime = this.#bankTime = -Infinity;
  }

  digest(d: Digest): Digest {
    if (this.#seen || this.seq) {
      d.num(this.#seen).num(this.total).num(this.#bankTime).str(this.#bankHash);
    }
    if (this.#attempt) d.json(this.#attempt).bool(!!this.on).num(this.#entry).num(this.#peak).num(this.balance).num(this.lift).num(this.#missTime);
    if (this.#manual || this.#contact || this.#nose || this.#launch !== undefined) {
      d.str('balance').num(this.#launch ?? NaN).json(this.#contact ?? null).json(this.#manual ?? null).json(this.#nose ?? null);
    }
    return d;
  }

  get hud(): string {
    const b = this.#bike;
    if (!b || b.crashed) return '';
    if (this.on) {
      const direction = this.balance > 0 ? 'A' : 'D';
      const help = Math.abs(this.balance) < 0.2 ? 'BALANCED' : `TAP ${direction} · ${Math.round(100 * Math.abs(this.balance))}%`;
      return `${this.on.kind === 'rail' ? 'GRIND' : 'SKINNY'} · ${help}`;
    }
    const t = b.jumpTricks;
    if (this.#nose) return this.#nose.swing
      ? `NOSE PIVOT ${Math.round(Math.abs(t.pivot) * 180 / Math.PI)}° · CENTRE, RELEASE E`
      : 'ENDO · A/D TO PIVOT';
    if (this.#manual && b.grounded) return `MANUAL ${Math.round(b.x - this.#manual.x)} m · HOP TO LINK`;
    if (this.#contact?.rearTap && !this.#contact.released) return 'REAR TAP · RELEASE B';
    const axis = Math.abs(t.cork) > 0.5 ? t.spinning ? 'CORK · ' : 'OFF AXIS · ' : '';
    const pose = t.pose;
    if (pose) {
      const name = pose.foot === 'one' ? 'ONE FOOT' : pose.foot === 'none' ? 'NO FOOT' : TRICK_LABEL[pose.id];
      const side = pose.dir === -1 ? 'LEFT' : 'RIGHT';
      if (pose.whip) return `${side} ${pose.scrub ? 'SCRUB ' : ''}WHIP ${Math.round(100 * Math.abs(pose.whip))}% · ${pose.dir === -1 ? 'D' : 'A'} TO CATCH`;
      const tweak = pose.tweak ? ` · TWEAK ${Math.round(pose.tweak * 100)}%` : '';
      const directional = pose.id === 'barspin' || pose.foot === 'one' || pose.tweak;
      const from = pose.from ? `${TRICK_LABEL[pose.from.id]} → ` : '';
      return axis + from + (directional ? `${side} ${name}` : name) + tweak;
    }
    if (t.spinning) return `${axis}${t.hopping ? 'BUNNY HOP' : 'SPIN'} · ${Math.round(Math.abs(t.yaw - (t.fakie ? Math.PI : 0)) * 180 / Math.PI)}°`;
    if (axis) return 'OFF AXIS · LEVEL FOR LANDING';
    if (b.time - this.#missTime < 1.2) return 'SLIPPED OFF · TAP A/D TO BALANCE';
    const last = this.last;
    const stance = t.fakie ? 'FAKIE · REVERSE STEER' : '';
    if (!last || b.time - this.#bankTime > 2.2) return stance;
    return `${stance ? 'FAKIE · ' : ''}${last.variants.join(' + ')} · ${last.points} PT · ${Math.round(last.originality * 100)}% FRESH`;
  }

  tick(run: Run, c: Controls): void {
    const b = run.bike;
    const rush = run.rush;
    if (!rush) return;
    this.#bike = b;
    if (run.activity?.kind === 'jam') this.#jam = run.course;
    const confirmed = this.#seen !== b.landings;
    this.#seen = b.landings;
    if (rush.washedOut || b.crashed) return;
    if (!b.grounded) {
      b.jumpTricks.airborne(b, c, STEP, rush.takeoff === 'POP', this.#manual?.confirmed);
      if (b.airTime === STEP) this.#launch = b.x;
    } else {
      if (this.#launch !== undefined) {
        if (b.landingPending && !this.#contact) {
          const manual = this.#manual;
          const distance = manual ? this.#launch - manual.x : 0;
          this.#contact = {
            takeoffX: this.#launch, time: b.time, impact: b.impact, released: false,
            rearTap: !!c.rear && !c.front && !c.brake && b.manualing && b.impact > 0.8,
            link: manual?.confirmed && distance >= 2 ? { bank: manual.bank, distance } : undefined,
          };
          this.#manual = b.manualing && c.lean < 0 && b.cleanTouchdown ? { x: b.x, confirmed: false } : undefined;
        }
        this.#launch = undefined;
      }
      // The tyre must stay up for the entire bridge, including the ride-away window.
      if (b.frontOn || this.on) this.#manual = undefined;
      // On a rear-first catch, pulling back absorbs the fork's downward
      // rotation as the shock compresses. It cannot lift a planted front tyre.
      if (this.#manual && this.#contact && c.lean < 0 && b.facing * b.w < 0 && b.time - this.#contact.time < 0.18) {
        b.w *= 1 - 0.85 * b.stroke;
      }
      if (this.#contact?.rearTap && !this.#contact.released) {
        if (b.time - this.#contact.time > 0.2) this.#contact.rearTap = false;
        else if (!c.rear) this.#contact.released = true;
      }
    }
    if (confirmed && b.last) {
      const start = this.seq;
      if (b.last.clean && b.last.points) this.#jump(b, b.last);
      if (this.#manual) {
        if (b.last.clean && b.last.points) {
          this.#manual.confirmed = true;
          if (this.seq > start) this.#manual.bank = start;
        } else this.#manual = undefined;
      }
      this.#contact = undefined;
    }
    if (run.course.furniture?.length) this.#ride(run, c);
    if (this.#nose || rush.handling.stoppie) this.#endo(run, c);
  }

  #endo(run: Run, c: Controls): void {
    const b = run.bike;
    const r = run.rush!;
    const t = b.jumpTricks;
    if (!this.on && !b.landingPending && r.handling.stoppie) {
      const nose = this.#nose ??= { x: b.x, time: b.time, peak: 0, swing: 0 };
      nose.peak = Math.max(nose.peak, -b.frontPitch);
    }
    const nose = this.#nose;
    if (!nose) return;
    // Swing around the weighted fork while braking. Straighten before dropping
    // the rear; landing broadside kicks it into a skid instead of scoring.
    const target = r.handling.stoppie ? (c.steer ?? 0) * 1.25 : 0;
    t.pivot += Math.max(-6 * STEP, Math.min(6 * STEP, target - t.pivot));
    if (Math.abs(t.pivot) > Math.abs(nose.swing)) nose.swing = t.pivot;
    if (b.frontOn && !b.rearOn && !this.on) return;
    if (b.frontOn && b.rearOn && !this.on && b.time - nose.time >= 0.2) {
      if (Math.abs(t.pivot) > 0.36) {
        r.drift += 0.38 * t.pivot;
        r.slip = Math.max(r.slip, Math.abs(t.pivot) * 0.7);
      } else {
        const pivot = Math.abs(nose.swing) >= 0.55;
        const move = { name: pivot ? 'NOSE PIVOT' : 'ENDO', dir: pivot ? Math.sign(nose.swing) : 0,
          points: 55 + nose.peak * 100 + (pivot ? Math.abs(nose.swing) * 100 : 0) };
        this.#bank(b, [move], t.fakie, 1, nose.x, b.x, 0, 0,
          Math.max(0, 1 - Math.abs(b.w) / 5), 1 - Math.abs(t.pivot) / 0.4);
      }
    }
    t.pivot = 0;
    this.#nose = undefined;
  }

  #jump(b: Bike, landing: Landing): void {
    const { flips, airTime, height, x, style } = landing;
    const contact = this.#contact;
    const link = contact?.link;
    const tap = contact?.rearTap && contact.released;
    if (!style && !tap && !link) return;
    const moves: AirStyle['moves'] = [];
    if (link) moves.push({ name: 'MANUAL LINK', dir: 0, points: 95 + Math.min(180, link.distance * 6) });
    if (style) moves.push(...style.moves);
    if (flips && style?.flip) {
      const cork = style.cork;
      const name = (style.extended ? 'EXTENDED ' : '') + (cork ? 'CORK ' : style.axis ? 'OFF-AXIS ' : '') + style.flip;
      const points = 180 * flips + (cork ? 210 : style.axis ? 135 : 0) + (style.extended ? 100 : 0);
      moves.push({ name, dir: style.axis ?? 0, points });
    }
    if (tap) moves.push({ name: 'REAR TAP', dir: 0, points: 90 });
    if (!moves.length) return;
    const quality = 1 + Math.min(0.35, height * 0.04) + Math.max(0, 0.12 - landing.misalign);
    const precision = Math.max(0, 1 - landing.misalign / (b.handling?.cleanAngle ?? b.tuning.cleanAngle));
    const smoothness = Math.max(0, 1 - Math.max(0, (contact?.impact ?? b.impact) - 2) / (b.tuning.bailImpact - 2));
    this.#bank(b, moves, style?.fakie ?? b.jumpTricks.fakie, quality, style?.takeoffX ?? contact!.takeoffX, x, height, airTime,
      smoothness, precision, link?.bank);
  }

  #bank(b: Bike, moves: AirStyle['moves'], fakie: boolean, quality: number, takeoffX: number, x: number, height: number, airTime: number,
    smoothness: number, precision: number, linked?: number): void {
    let fresh = 0;
    let raw = 0;
    const names: string[] = [];
    const variants: string[] = [];
    const uses = new Map<string, number>();
    for (const move of moves) {
      const side = move.dir === 0 ? '' : move.dir < 0 ? 'L ' : 'R ';
      // Natural rotation is to the right; a foot choice alone isn't a rotation.
      const opposite = move.dir < 0 && move.name !== 'ONE FOOT';
      const variant = (move.transition ? '→ ' : '') + (fakie ? 'SWITCH ' : '') + (opposite ? 'OPPO ' : '') + side + move.name;
      let repeats = uses.get(variant) ?? 0;
      uses.set(variant, repeats + 1);
      // A move comes back into style after five other landings. Repeating in a single
      // jump also decays, and never increments the combo multiplier.
      for (let i = Math.max(0, this.seq - 5); i < this.seq; i++) {
        if (this.banks[i]!.variants.includes(variant)) repeats++;
      }
      const value = move.points * (opposite ? 1.25 : 1);
      fresh += value / (1 + 0.8 * repeats);
      raw += value;
      names.push(move.name);
      variants.push(variant);
    }
    const combo = 1 + 0.4 * (uses.size - 1);
    const points = Math.round(fresh * combo * quality * (fakie ? 1.2 : 1));
    if (points <= 0) return;
    const bank = { names, variants, points, originality: fresh / raw, height, airTime, takeoffX, x, smoothness, precision, linked };
    this.#banks.push(bank);
    // Banked moves never change. Hash each once, not once per tick of a long jam.
    this.#bankHash = (this.#ledger ??= new Digest()).json(bank).hex();
    if (this.#jam) {
      // Remounts let a rider improve a line, not collect the same line
      // indefinitely. Off-ramp hops compete for a single flat-ground slot.
      const station = airTime === 0 ? (names[0] === 'GRIND' || names[0] === 'SKINNY' ? x : -1) : this.#jam.features.find(f =>
        f.lip !== undefined && takeoffX >= f.x0 && takeoffX <= f.lip + 2)?.lip ?? -1;
      const best = this.#bestByStation ??= new Map();
      const previous = best.get(station) ?? 0;
      if (points > previous) {
        best.set(station, points);
        this.total += points - previous;
      }
    } else this.total += points;
    this.#bankTime = b.time;
  }

  #leave(): void {
    this.on = null;
    this.balance = this.lift = this.#entry = this.#peak = 0;
  }

  #ride(run: Run, c: Controls): void {
    const b = run.bike;
    const r = run.rush!;
    if (!this.on) {
      if (!b.grounded || b.vx < 4 || Math.abs(r.heading) > 0.17) return;
      for (const f of furniture(run.course)) {
        if (this.#attempt === f || b.x < f.x0 || b.x > f.x0 + 1) continue;
        const radius = f.kind === 'rail' ? 0.26 : 0.36;
        if (Math.abs(r.offset - f.d) > radius) continue;
        this.on = this.#attempt = f;
        this.#entry = b.x;
        this.balance = (r.offset - f.d) * 0.55 / radius + r.heading * 1.2;
        break;
      }
    }
    const f = this.on;
    if (!f) return;
    const rail = f.kind === 'rail';
    // The beam constrains the wheels. Steering now shifts the rider's centre of mass;
    // gravity amplifies lean, with a small off-centre load on the grinding pedal.
    const bias = (f.d < 0 ? -1 : 1) * (rail ? 0.34 : 0.18);
    this.balance += STEP * (this.balance * (rail ? 1.95 : 1.55) + bias + (c.steer ?? 0) * 3.2);
    this.#peak = Math.max(this.#peak, Math.abs(this.balance));
    if (this.#peak >= 1 || b.vx < 3 || b.airTime > 0.06 || (b.x >= f.x1 && !b.grounded)) {
      const side = Math.sign(this.balance);
      r.drift = side * 0.35;
      r.heading = side * 0.14;
      r.slip = 0.55;
      b.vx *= 0.82;
      this.#missTime = b.time;
      this.#leave();
      return;
    }
    const ramp = Math.min(1, b.x - f.x0, Math.max(0, f.x1 - b.x));
    this.lift = 0.18 * ramp;
    r.heading = r.drift = r.carve = 0;
    r.offset = f.d + this.balance * (rail ? 0.045 : 0.2);
    if (b.x < f.x1) return;
    const points = (f.x1 - this.#entry) * (rail ? 13 : 10);
    this.#bank(b, [{ name: rail ? 'GRIND' : 'SKINNY', dir: 0, points }], b.jumpTricks.fakie,
      1.3 - 0.3 * this.#peak, this.#entry, f.x1, 0, 0, 1 - this.#peak, 1 - Math.abs(this.balance));
    this.#leave();
  }
}

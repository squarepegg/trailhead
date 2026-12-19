import type { Heat, Pose } from '../rooms/wire.ts';
import { wrap } from './bike.ts';
import type { Course } from './course.ts';
import { Run } from './run.ts';

export function snapshot({ bike: b, rush, crashes, freestyle }: Run): Pose {
  const { x, y, angle, vx, vy, time, ext, jumpTricks, grounded } = b;
  const { offset, heading, carve, whip, drift, weight, bank, wipeout } = rush!;
  return { x, y: y + freestyle.lift, angle, vx, vy, time, ext, offset, heading, carve, whip, drift,
    weight, bank, wipeout, crashes, grounded, yaw: jumpTricks.yaw, trick: jumpTricks.pose ?? undefined };
}

/** A render-only Run. No physics or recording ticks are ever run on a replica.
 * Its trick tracker presents the network pose instead of an input history. */
class Replica {
  readonly id: string;
  readonly name: string;
  readonly run: Run;
  #from: Pose;
  #to: Pose;
  #received: number;
  #interval = 0;
  #yaw = 0;
  #trick?: Pose['trick'];

  constructor(id: string, name: string, course: Course, pose: Pose, now: number) {
    this.id = id;
    this.name = name;
    this.run = Run.solo(course);
    Object.defineProperties(this.run.bike.jumpTricks, {
      pose: { get: () => this.#trick ?? null },
      yaw: { get: () => this.#yaw },
    });
    this.#from = this.#to = pose;
    this.#received = now;
    this.update(now);
  }

  receive(pose: Pose, now: number) {
    if (pose.time < this.#to.time) return;
    const snap = pose.x < this.#to.x - 2 || now - this.#received > 500 || pose.crashes !== this.#to.crashes;
    this.#interval = snap ? 0 : Math.min(160, now - this.#received);
    this.#from = this.#to;
    this.#to = pose;
    this.#received = now;
  }

  update(now: number): boolean {
    const age = now - this.#received;
    if (age > 2000) return false;
    const t = this.#interval ? Math.min(1, age / this.#interval) : 1;
    const a = this.#from, b = this.#to;
    const state = t < 0.5 ? a : b;
    const bike = this.run.bike, rush = this.run.rush!;
    bike.x = Math.max(0, Math.min(this.run.course.ground.length, a.x + t * (b.x - a.x)));
    bike.y = a.y + t * (b.y - a.y);
    bike.angle = a.angle + t * wrap(b.angle - a.angle);
    bike.vx = a.vx + t * (b.vx - a.vx);
    bike.vy = a.vy + t * (b.vy - a.vy);
    bike.ext = a.ext + t * (b.ext - a.ext);
    bike.time = a.time + t * (b.time - a.time);
    bike.frontOn = bike.rearOn = state.grounded;
    bike.airTime = state.grounded ? 0 : 0.25;
    this.#yaw = a.yaw + t * wrap(b.yaw - a.yaw);
    this.#trick = state.trick;
    bike.jumpTricks.fakie = Math.cos(this.#yaw) < 0;
    rush.offset = a.offset + t * (b.offset - a.offset);
    rush.heading = a.heading + t * (b.heading - a.heading);
    rush.carve = a.carve + t * (b.carve - a.carve);
    rush.whip = a.whip + t * (b.whip - a.whip);
    rush.drift = a.drift + t * (b.drift - a.drift);
    rush.weight = a.weight + t * (b.weight - a.weight);
    rush.bank = a.bank + t * (b.bank - a.bank);
    rush.wipeout = state.wipeout;
    this.run.crashes = state.crashes;
    return true;
  }
}

export class Field {
  readonly visible: Replica[] = [];
  readonly #peers = new Map<string, Replica>();
  #focus?: string;

  receive(heat: Heat, course: Course, id: string, pose: Pose, now: number) {
    const previous = this.#peers.get(id);
    if (previous) previous.receive(pose, now);
    else {
      const member = heat.riders.find(r => r.id === id);
      if (member) this.#peers.set(id, new Replica(id, member.name, course, pose, now));
    }
  }

  cycle(by: number) {
    const n = this.visible.length;
    if (!n) return;
    const current = this.visible.findIndex(r => r.id === this.#focus);
    this.#focus = this.visible[(Math.max(current, 0) + by + n) % n]!.id;
  }

  update(now: number, camera?: Run) {
    this.visible.length = 0;
    for (const peer of this.#peers.values()) if (peer.update(now)) this.visible.push(peer);
    if (!camera || !this.visible.length) return;
    const index = this.visible.findIndex(p => p.id === this.#focus);
    // Rotate instead of moving just the target to the front. Cycling right
    // from the second of three riders must reach the third, not the first.
    for (let i = 0; i < index; i++) this.visible.push(this.visible.shift()!);
    const focus = this.visible[0]!;
    this.#focus = focus.id;
    const { bike, rush } = focus.run;
    // The scene draws the selected replica, not this camera anchor.
    camera.bike.x = bike.x;
    camera.bike.y = bike.y;
    camera.bike.time = bike.time;
    camera.bike.vx = bike.vx;
    camera.bike.vy = bike.vy;
    camera.bike.angle = bike.angle;
    camera.bike.frontOn = camera.bike.rearOn = bike.grounded;
    camera.rush!.heading = rush!.heading;
    camera.rush!.offset = rush!.offset;
    camera.crashes = focus.run.crashes;
  }
}

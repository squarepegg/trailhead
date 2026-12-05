import * as THREE from 'three';
import { JUMP, type Route } from './course.ts';
import { groundTop } from './terrain.ts';
import type { Rider } from './rider.ts';

/** How the ride cam is framing the rider right now. */
export type Shot = 'chase' | 'pov' | 'kicker' | 'orbit';

export interface CamPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  near: number;
  /** Banking about the view axis, radians; positive tilts like leaning left. */
  roll: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const BASE_FOV = { chase: 50, pov: 72, kicker: 46, orbit: 42 } as const satisfies Record<Shot, number>;
const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const shortest = (from: number, to: number): number => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

/**
 * A director for one rider: a helmet cam down the descent, a chase cam behind them elsewhere,
 * a wide shot from beside the kicker when they throw a trick, and a slow orbit when they park.
 * Shots fly into each other over 0.8 s (a cut when the rider changes or the shots are far apart); within a shot the camera is damped so speed reads as lag.
 */
export class RideCam {
  readonly pose: CamPose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 50, near: 0.5, roll: 0 };
  shot: Shot = 'chase';
  /** Hold the helmet or chase cam instead of cutting between them; tricks and parking still get their own shot. */
  lock: 'chase' | 'pov' | null = null;

  readonly #pos = new THREE.Vector3();
  readonly #look = new THREE.Vector3();
  readonly #fixed = new THREE.Vector3();
  readonly #want = new THREE.Vector3();
  readonly #wantLook = new THREE.Vector3();
  readonly #head = new THREE.Vector3();
  #fov = 50;
  #roll = 0;
  #yaw = 0;
  #t = 0;
  #clock = 0;
  #kickerUntil = -1;
  #side = 1;
  #orbit = 0;
  #impact = 0;
  #wasAir = false;
  #fresh = true;
  /** The pose a transition starts from, and how far through it we are (1 = done). A cut skips it. */
  readonly #from: CamPose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 50, near: 0.5, roll: 0 };
  #mix = 1;
  #hard = true;


  /** Forget the smoothed state, so the next frame starts cleanly on the (possibly new) rider. */
  cut(): void {
    this.#fresh = true;
    this.#hard = true;
    this.#mix = 1;
    this.#t = 0;
    this.#kickerUntil = -1;
    this.shot = 'chase';
  }

  update(dt: number, rider: Rider): CamPose {
    this.#clock += dt;
    this.#t += dt;
    const next = this.#choose(rider);
    if (next !== this.shot || this.#fresh) this.#start(next, rider);
    if (this.#wasAir && !rider.airborne) this.#impact = 1; // landing thump
    this.#wasAir = rider.airborne;
    this.#impact *= Math.exp(-dt * 5);
    this.#frame(dt, rider);
    this.#fresh = false;
    return this.pose;
  }

  #choose(r: Rider): Shot {
    if (!r.riding) return 'orbit';
    if (r.airborne && r.trick !== null && r.trick !== 'hop') this.#kickerUntil = this.#clock + 0.9;
    if (this.#clock < this.#kickerUntil) return 'kicker';
    if (this.lock) return this.lock;
    const here = this.shot;
    const wanted = this.lock ?? (r.leg === 'jump' || r.leg === 'flow' ? 'pov' : 'chase');
    if (here !== 'chase' && here !== 'pov') return wanted; // coming back from a trick or a park
    if (this.#t < 4) return here;
    if (here !== wanted) return wanted;
    // Hold the preferred shot for a stretch, then give a few seconds of the other angle.
    return this.#t > 9 ? (here === 'pov' ? 'chase' : 'pov') : here;
  }

  #start(next: Shot, r: Rider): void {
    this.shot = next;
    this.#t = 0;
    this.#fresh = true;
    // A new shot flies over from the old one rather than cutting, unless the rider changed or the two are far apart.
    if (!this.#hard) {
      this.#from.position.copy(this.pose.position);
      this.#from.target.copy(this.pose.target);
      this.#from.fov = this.pose.fov;
      this.#from.roll = this.pose.roll;
      this.#mix = 0;
    }
    const fwd = r.forward;
    if (next === 'kicker') {
      const lips = r.route.jumps;
      this.#kickerSpot(r.route, lips.reduce((a, b) => (Math.abs(b - r.distance) < Math.abs(a - r.distance) ? b : a), lips[0] ?? 0));
    } else if (next === 'orbit') {
      this.#orbit = Math.atan2(fwd.z, fwd.x) + 2.5;
    }
  }

  /** A spot above the treetops, downhill of the kicker and looking back at the jump: the forest closes in on the trail at head height, but not up here. Takes whichever side the hill leaves open. */
  #kickerSpot(route: Route, lip: number): void {
    const { pos, dir } = route.at(lip);
    const normal = new THREE.Vector3(-dir.z, 0, dir.x);
    const focus = pos.clone().addScaledVector(dir, 3);
    focus.y += JUMP.ramp.height + 1.8; // mid-arc
    const spot = new THREE.Vector3();
    const ray = new THREE.Vector3();
    let best = -Infinity;
    for (const side of [1, -1]) {
      for (const ahead of [20, 25]) {
        spot.copy(pos).addScaledVector(dir, ahead).addScaledVector(normal, side * 2.6);
        spot.y = groundTop(spot.x, spot.z) + 11;
        // How far the line of sight clears the ground: its tightest gap.
        let clear = Infinity;
        for (let i = 1; i < 10; i++) {
          ray.lerpVectors(spot, focus, i / 10);
          clear = Math.min(clear, ray.y - groundTop(ray.x, ray.z));
        }
        if (clear > best) {
          best = clear;
          this.#fixed.copy(spot);
        }
      }
    }
  }

  #frame(dt: number, r: Rider): void {
    const p = r.root.position;
    const fwd = r.forward;
    const speed = r.speed;
    const yaw = Math.atan2(-fwd.z, fwd.x);
    const fresh = this.#fresh;
    const turnRate = fresh ? 0 : shortest(this.#yaw, yaw) / Math.max(dt, 1e-3);
    this.#yaw = yaw;
    const want = this.#want;
    const look = this.#wantLook;
    let near = 0.5;
    let posRate = 5;
    let lookRate = 9;
    let bank = 0;
    let shake = 0;

    switch (this.shot) {
      case 'chase': {
        const sway = Math.sin(this.#clock * 0.35) * 0.8;
        want.copy(p).addScaledVector(fwd, -(5.4 + speed * 0.12)).addScaledVector(new THREE.Vector3(-fwd.z, 0, fwd.x), sway);
        want.y = p.y + 2.5;
        look.copy(p).addScaledVector(fwd, 3.5);
        look.y = p.y + 1.7;
        bank = clamp(turnRate * 0.06, -0.15, 0.15);
        shake = 0.015;
        break;
      }
      case 'pov': {
        r.headPosition(this.#head);
        // Tipped down a little so the front end shows, and never staring at the sky off a ramp.
        const a = clamp(r.pitch * 0.9 - 0.2, -0.6, 0.02);
        want.copy(this.#head).addScaledVector(fwd, 0.5);
        want.y -= 0.2;
        look.copy(want).addScaledVector(fwd, Math.cos(a) * 12).addScaledVector(UP, Math.sin(a) * 12);
        near = 0.12;
        posRate = 40;
        lookRate = 12;
        bank = clamp(turnRate * 0.1, -0.25, 0.25);
        shake = 0.035;
        break;
      }
      case 'kicker': {
        want.copy(this.#fixed);
        look.copy(p);
        look.y += 1.5;
        posRate = 100;
        lookRate = 7;
        break;
      }
      case 'orbit': {
        this.#orbit += dt * 0.25;
        const centre = look.copy(p);
        centre.y += 1.7;
        want.set(Math.cos(this.#orbit) * 6.2, 0.2, Math.sin(this.#orbit) * 6.2).add(centre);
        posRate = 3;
        lookRate = 6;
        break;
      }
    }

    this.#pos.lerp(want, fresh ? 1 : damp(posRate, dt));
    this.#look.lerp(look, fresh ? 1 : damp(lookRate, dt));
    this.#roll += (bank - this.#roll) * (fresh ? 1 : damp(6, dt));
    const fovWant = BASE_FOV[this.shot] + (this.shot === 'chase' || this.shot === 'pov' ? Math.min(speed, 7) * 1.4 : 0);
    this.#fov += (fovWant - this.#fov) * (fresh ? 1 : damp(3, dt));

    // Rough ground and a landing thump, stronger the faster they go.
    const t = this.#clock;
    const amp = shake * Math.min(1, speed / 6) + (this.shot === 'pov' || this.shot === 'chase' ? this.#impact * 0.25 : 0);
    const sx = Math.sin(t * 41) + 0.6 * Math.sin(t * 17.3 + 2);
    const sy = Math.sin(t * 37 + 1) + 0.6 * Math.sin(t * 23.1);
    const pose = this.pose;
    pose.position.copy(this.#pos);
    pose.position.x += sx * amp;
    pose.position.y += sy * amp;
    // Keep the lens above the ground and the kickers.
    pose.position.y = Math.max(pose.position.y, groundTop(pose.position.x, pose.position.z) + JUMP.ramp.height + 0.5);
    pose.target.copy(this.#look);
    pose.target.y += sy * amp * 0.5;
    pose.fov = this.#fov + this.#impact * 2.5;
    pose.near = near;
    pose.roll = this.#roll;
    if (this.#mix < 1) {
      const from = this.#from;
      if (this.#mix === 0 && from.position.distanceTo(pose.position) > 45) this.#mix = 1;
      else {
        this.#mix = Math.min(1, this.#mix + dt / 0.8);
        const k = this.#mix * this.#mix * (3 - 2 * this.#mix);
        pose.position.lerpVectors(from.position, pose.position, k);
        pose.target.lerpVectors(from.target, pose.target, k);
        pose.fov = from.fov + (pose.fov - from.fov) * k;
        pose.roll = from.roll + (pose.roll - from.roll) * k;
        // Never dip into the ground on the way.
        pose.position.y = Math.max(pose.position.y, groundTop(pose.position.x, pose.position.z) + JUMP.ramp.height + 0.5);
      }
    }
    this.#hard = false;
  }
}

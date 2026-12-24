import { chairSag } from './chair-motion.ts';

/** Metres, +Y up. The fall line is +Z, so +X is left looking down the mountain. */
export interface BasePark {
  height(x: number, z: number): number;
  rail(x: number, z: number): number | undefined;
  blocked(x: number, z: number): boolean;
  safe(x: number, z: number): boolean;
  pump(x: number, z: number): boolean;
  actions: { x: number; z: number; radius: number; label: string; use(): void }[];
  tick(seconds: number, x: number, z: number, grounded: boolean, speed: number, grinding: boolean): string;
  dispose?(): void;
}
export const EDGE = 110, TOP = -436, BOTTOM = 150, SUMMIT = -420;
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
function smooth(x: number) {
  const v = clamp(x, 0, 1);
  return v * v * (3 - 2 * v);
}
const spread = (z: number) => smooth((z - SUMMIT) / 62) * smooth(-z / 68);
const switchbacks = (z: number) => spread(z) * (34 + 21 * Math.tanh(1.8 * Math.sin((z + 338) / 19)));
const quarry = (z: number) => spread(z) * (-29 + 14 * Math.sin((z + 283) / 22));
const spur = (z: number) => smooth((z + 386) / 79) * smooth((-z - 38) / 90);
export const lines = [
  { name: 'High wire', color: '#ff974e', x: (_z: number) => 0, width: 3.6, from: SUMMIT, to: 0 },
  { name: 'S-bends', color: '#8ce788', x: switchbacks, width: 3.4, from: SUMMIT, to: 0 },
  { name: 'Slab city', color: '#70e2ff', x: quarry, width: 3, from: SUMMIT, to: 0 },
  { name: 'Old logging grade', color: '#ffdc68', x: (z: number) => switchbacks(z) * (1 - spur(z)) + spur(z) * (79 + 8 * Math.sin(z / 18)), width: 2.4, from: -386, to: -38 },
  { name: 'Lost & found', color: '#eb9afa', x: (z: number) => quarry(z) * (1 - spur(z)) - spur(z) * (74 + 9 * Math.cos(z / 21)), width: 2.7, from: -386, to: -38 },
];
export const marked = 3;
export const bridges = [{ x: 0, z: -228, half: 17 }, { x: 0, z: -104, half: 15 }];
export const jumps = [
  { line: 0, z: -364, h: 1.6 }, { line: 0, z: -308, h: 2 }, { line: 0, z: -176, h: 1.9 },
  { line: 0, z: -54, h: 1.5 }, { line: 1, z: -283, h: 1.6 }, { line: 2, z: -261, h: 1.3 },
  { line: 4, z: -313, h: 2.2 }, { line: 4, z: -268, h: 2.7 }, { line: 4, z: -198, h: 2.5 },
  { line: 4, z: -155, h: 2.8 },
];
export const grade = (z: number) => clamp(-z, 0, -SUMMIT) * .236;
export const inGlade = (x: number, z: number) => (x - 48) ** 2 + (z + 149) ** 2 < 23 ** 2;
export const onSlab = (x: number, z: number) => (x + 49) ** 2 / 35 ** 2 + (z + 284) ** 2 / 48 ** 2 < 1;

/** Distance normal to the line, not just across a slice. Keeps the hairpins rideable. */
export function trailDistance(i: number, x: number, z: number): number {
  const line = lines[i]!;
  if (z < line.from || z > line.to) return Infinity;
  const dx = Math.abs(line.x(z) - x);
  if (!i || dx > 24) return dx;
  return dx / Math.hypot(1, (line.x(z + 1) - line.x(z - 1)) / 2);
}
export function lineAt(x: number, z: number, margin = 0): number {
  for (let i = 0; i < lines.length; i++) {
    if (trailDistance(i, x, z) <= lines[i]!.width + margin) return i;
  }
  return -1;
}
export function bridgeAt(x: number, z: number) {
  return Math.abs(x) <= 2.6 ? bridges.find(b => Math.abs(z - b.z) <= b.half) : undefined;
}
function elevation(x: number, z: number): number {
  if (z >= 0) return 0;
  const base = grade(z);
  for (const b of bridges) {
    const dz = Math.abs(z - b.z);
    if (dz <= b.half) {
      // Every deck abutment meets the grade. The dry riverbed is a second, transverse trail.
      const cut = smooth((b.half - dz) / (b.half - 4)) * smooth((83 - Math.abs(x)) / 48);
      return base - 7 * cut;
    }
  }
  let relief = 2 * Math.sin(x * .11 + z * .08) + 1.8 * Math.cos(z * .16 - x * .06);
  relief += 10 * smooth((36 - Math.abs(x + 48)) / 20) * smooth((z + 332) / 26) * smooth((-z - 256) / 16);
  let roughness = smooth(Math.abs(x) / 12);
  for (const b of bridges) roughness *= smooth((Math.abs(z - b.z) - b.half) / 12);
  for (const j of jumps) {
    const t = z - j.z;
    if (t < -6 || t > 3) continue;
    const side = smooth((4.5 - Math.abs(x - lines[j.line]!.x(z))) / 2);
    // Concave face into a lip, then a steep cutaway, not a teleport or a jump trigger.
    return base + relief * roughness * spread(z) + side * j.h * (t < 0 ? (1 + t / 6) ** 2 : 1 - t / 3);
  }
  return base + relief * roughness * spread(z);
}

/** The renderer and wheel contacts share the very same triangle diagonal. */
export class Hillside {
  readonly stride = EDGE * 2 + 1;
  readonly heights = new Float32Array((1 - TOP) * this.stride);
  constructor() {
    let i = 0;
    for (let z = TOP; z <= 0; z++) for (let x = -EDGE; x <= EDGE; x++) this.heights[i++] = elevation(x, z);
  }
  ground(x: number, z: number) {
    if (z >= 0) return 0;
    const u = clamp(x, -EDGE, EDGE) + EDGE, v = Math.max(TOP, z) - TOP;
    const col = Math.min(this.stride - 2, Math.floor(u)), row = Math.floor(v);
    const dx = u - col, dz = v - row, a = row * this.stride + col, b = a + this.stride;
    const h = this.heights;
    return dx + dz < 1 ? h[a]! * (1 - dx - dz) + h[a + 1]! * dx + h[b]! * dz
      : h[b + 1]! * (dx + dz - 1) + h[a + 1]! * (1 - dz) + h[b]! * (1 - dx);
  }
}

export const chairX = 1.8;
/** Cable follows the pylons at 60 m intervals, not the ravine floor. */
export function cable(z: number) {
  return grade(z) + 4.7 + 5.6 * Math.min(1, -z / 60, (z - SUMMIT) / 60) - chairSag(z, 60);
}

export interface Pose { x: number; y: number; z: number; yaw: number; speed: number }
export interface Drive { turn: number; pedal: number; brake: number; push: boolean; jump: boolean; trick: boolean }
export function startPose(start: 'base' | 'summit'): Pose {
  const z = start === 'base' ? 9 : SUMMIT + 6;
  return { x: 0, y: grade(z), z, yaw: 0, speed: 0 };
}
export class RangeRide implements Pose {
  readonly hill: Hillside;
  readonly park: BasePark;
  readonly trunk?: (x: number, z: number) => boolean;
  x = 0; y = 0; z = 0; yaw = 0; speed = 0;
  vy = 0; pitch = 0; lean = 0; trick = 0; roll = 0; crank = 0; impact = 0;
  ground = true; grinding = false; pushing = false; lift = false; moving = false;
  note = ''; noteTime = 0;
  constructor(hill: Hillside, park: BasePark, start: 'base' | 'summit', trunk?: (x: number, z: number) => boolean) {
    this.hill = hill;
    this.park = park;
    this.trunk = trunk;
    this.restore(startPose(start));
  }
  message(text: string) {
    this.note = text;
    this.noteTime = 2.2;
  }
  restore(p: Pose) {
    this.x = p.x; this.y = p.y; this.z = p.z; this.yaw = p.yaw; this.speed = p.speed;
    this.lean = this.trick = this.impact = 0;
    const ahead = this.floor(p.x + .25 * Math.sin(p.yaw), p.z + .25 * Math.cos(p.yaw), p.y);
    const slope = clamp((ahead - p.y) * 4, -1, 1);
    this.vy = p.speed * slope;
    this.pitch = Math.atan(slope);
    this.grinding = this.pushing = this.lift = false;
    this.ground = true;
    this.moving = p.speed > 0;
  }
  get canBoard() {
    return !this.lift && this.ground && Math.hypot(this.x, this.z) <= 11;
  }
  board() {
    if (!this.canBoard) return;
    this.restore({ x: chairX, y: cable(0) - 2.9, z: 0, yaw: Math.PI, speed: 0 });
    this.lift = true;
    this.pitch = 0;
    this.ground = false;
  }
  floor(x: number, z: number, y: number) {
    if (z >= 0) return this.park.height(x, z);
    // Only catch a wheel coming down from the top of the deck. Riding across the bed
    // must never snap up to it, even on a jump under the bridge.
    if (bridgeAt(x, z) && y >= grade(z) - .24) return grade(z);
    return this.hill.ground(x, z);
  }
  step(dt: number, c: Drive) {
    this.noteTime -= dt;
    if (this.lift) {
      this.z -= (c.pedal > .2 ? 42 : 16) * dt;
      if (this.z <= SUMMIT) {
        this.restore(startPose('summit'));
        this.message('Summit  /  choose your line');
      } else this.y = cable(this.z) - 2.9;
      return;
    }
    const pumping = c.push && this.speed > 4 && this.z >= 0 && this.park.pump(this.x, this.z);
    this.pushing = this.ground && c.push && !pumping && !this.grinding;
    if (c.pedal || this.pushing || c.jump) this.moving = true;
    this.yaw += c.turn * dt * (this.ground ? 2.65 - .065 * this.speed : .8);
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    const next = this.floor(this.x + dx * .38, this.z + dz * .38, this.y);
    const slope = this.grinding ? 0 : clamp((next - this.floor(this.x, this.z, this.y)) / .38, -1.3, 1.3);
    if (this.pushing) {
      this.speed += clamp(3.6 - this.speed, -23 * dt, 12 * dt);
    } else if (this.ground && this.moving) {
      const drive = c.pedal * Math.max(0, 7 - this.speed * .32) + (pumping ? slope < 0 ? 4.8 : -5 : 0);
      const drag = .52 + .018 * this.speed ** 2 + (this.z < 0 && lineAt(this.x, this.z) < 0 ? 1 : 0);
      this.speed = clamp(this.speed + dt * (drive - drag - slope * 9.5 - c.brake * 23), 0, 19);
    }
    const distance = this.speed * dt;
    const x = this.x + dx * distance, z = this.z + dz * distance;
    if (Math.abs(x) >= EDGE - 1 || z <= TOP + 1 || z >= BOTTOM - 1 || (z >= 0 ? this.park.blocked(x, z) : this.trunk?.(x, z))) {
      this.speed = 0;
      this.message('Turn to ride away');
    } else {
      this.x = x; this.z = z;
    }
    this.roll += this.speed * dt / .355;
    if (this.ground && (this.pushing || c.pedal)) this.crank += this.speed * dt * (this.pushing ? 2.3 : .7);
    const floor = this.floor(this.x, this.z, this.y);
    const rail = this.z >= 0 ? this.park.rail(this.x, this.z) : undefined;
    const catchRail = rail !== undefined && this.y >= rail - .14 && (this.grinding || this.vy <= 0);
    const level = catchRail ? rail : floor;
    const rise = (level - this.y) / dt;
    this.impact *= Math.exp(-dt * 8);
    if (this.ground && !this.pushing && (c.jump || (this.speed > 3 && this.vy - rise > 1.7 && rise < 2))) {
      this.ground = this.grinding = false;
      this.vy = clamp(this.vy + (c.jump ? 4.5 : 0), -6, 10);
    }
    const airborne = !this.ground;
    if (airborne) {
      this.vy -= 14 * dt;
      if (bridgeAt(this.x, this.z) && floor < grade(this.z) - 2 && this.y + 2 >= grade(this.z)) {
        this.vy = Math.min(this.vy, 0);
      }
      const landing = this.y + this.vy * dt <= level;
      if (landing) {
        const hit = Math.max(0, slope * this.speed - this.vy);
        this.impact = clamp(hit * .085, 0, 1);
        if (catchRail) this.message('Locked in  /  grind');
        else if (this.z >= 0 && this.park.safe(this.x, this.z)) {
          this.speed *= .38;
          this.message('Soft landing');
        } else if (hit > 13 || this.trick > .58) {
          this.speed *= .42;
          this.message('Hard landing');
        }
        this.ground = true;
      } else this.y += this.vy * dt;
    }
    if (this.ground) {
      this.grinding = catchRail;
      this.vy = this.pushing || !this.speed || catchRail ? 0 : clamp(airborne ? slope * this.speed : rise, -10, 10);
      this.y = level;
    }
    const angle = this.ground ? Math.atan(slope) : Math.atan2(this.vy, Math.max(5, this.speed)) * .67;
    this.pitch += (angle - this.pitch) * Math.min(1, dt * 10);
    this.lean += (c.turn * Math.min(.46, this.speed * .04) - this.lean) * Math.min(1, dt * 9);
    this.trick += ((!this.ground && c.trick ? 1 : 0) - this.trick) * Math.min(1, dt * 8);
  }
}

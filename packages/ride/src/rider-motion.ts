import * as THREE from 'three';
import type { TrickPose } from './tricks.ts';

const { smoothstep } = THREE.MathUtils;

/** The outgoing hold keeps its own side and extension until the incoming
 * one has taken its weight. The chase rig and the cockpit share this mix. */
export class HoldMix {
  table = 0;
  tableTweak = 0;
  hands = 0;
  handsTweak = 0;
  superman = 0;
  split = 0;
  spread = 0;

  set(pose: TrickPose | null): void {
    this.table = this.tableTweak = this.hands = this.handsTweak = 0;
    this.superman = this.split = this.spread = 0;
    if (!pose) return;
    if (pose.from) this.#add(pose.from.id, 1 - pose.p, pose.from.dir, pose.from.tweak);
    this.#add(pose.id, pose.p, pose.dir ?? 1, pose.tweak ?? 0);
  }

  #add(id: TrickPose['id'], amount: number, side: number, tweak: number): void {
    if (id === 'table') {
      this.table += side * amount;
      this.tableTweak += side * amount * tweak;
    } else if (id === 'hands') {
      this.hands += amount;
      this.handsTweak += side * amount * tweak;
    } else if (id === 'superman') {
      this.superman += amount;
      this.split += side * amount * tweak;
      this.spread += amount * tweak;
    }
  }
}

/** A seekable sequence on the simulation's wipeout clock. The last life
 * uses the whole shot for the fall; only a surviving rider gets back up. */
export class CrashMotion {
  flight = 0;
  release = 0;
  brace = 0;
  rise = 0;
  collect = 0;
  grip = 0;
  mount = 0;
  stride = 0;

  set(t: number, recover: boolean): void {
    this.flight = recover ? Math.min(1, t / 0.57) : t;
    this.release = smoothstep(this.flight, 0, 0.22);
    const recovery = recover ? t : 0;
    this.brace = smoothstep(recovery, 0.48, 0.66);
    this.rise = smoothstep(recovery, 0.57, 0.78);
    this.collect = smoothstep(recovery, 0.61, 0.91);
    this.grip = smoothstep(recovery, 0.76, 0.91);
    this.mount = smoothstep(recovery, 0.84, 1);
    this.stride = Math.sin(3 * Math.PI * this.collect) * this.rise;
  }
}

const RADIUS = 0.355;
const MAX_FLEX = 0.045;

/** A shared contact shape, not a fresh vertex buffer for every bike or
 * pressure. The main squash is a scale about the crown (also moves ink's
 * hull). The morph flattens the sole and pushes the sidewalls out locally. */
function casing(major: number, tube: number, sides: number): THREE.TorusGeometry {
  const shape = new THREE.TorusGeometry(major, tube, sides, 32);
  const flat = shape.getAttribute('position').clone();
  for (let i = 0; i < flat.count; i++) {
    const y = flat.getY(i);
    const floor = -major - tube + MAX_FLEX;
    const target = Math.max(y, floor);
    flat.setY(i, (target - MAX_FLEX / 2) / (1 - MAX_FLEX / (2 * RADIUS)));
    flat.setZ(i, flat.getZ(i) * (1 + 0.54 * smoothstep(-y, 0.22, 0.31)));
  }
  shape.morphAttributes.position = [flat];
  return shape;
}
const RUBBER = casing(0.31, 0.045, 8);
const TREAD = casing(0.354, 0.009, 5);

/** Child of the spinning hub. Only the casing follows the contact plane;
 * never squash the rim, rotor, spokes or the opposite unloaded tyre. */
export class RiderTyre extends THREE.Group {
  readonly rubber: THREE.Mesh;
  readonly stripe: THREE.Mesh;

  constructor(tyre: THREE.Material, paint: THREE.Material) {
    super();
    this.rubber = new THREE.Mesh(RUBBER, tyre);
    this.rubber.castShadow = true;
    this.rubber.matrixAutoUpdate = false;
    this.stripe = new THREE.Mesh(TREAD, paint);
    this.stripe.userData.inkNoHull = true;
    this.rubber.add(this.stripe);
    this.add(this.rubber);
  }

  /** Returns the loss of rolling radius in metres to subtract at the axle. */
  load(stroke: number, pressure: number, surface: number, lateral: number): number {
    const amount = Math.min(1, Math.sqrt(stroke) * 24 / pressure);
    const flex = amount * MAX_FLEX;
    this.rotation.z = stroke ? surface : 0;
    // Shear, don't tilt: the tread walks under the rim in a loaded berm
    // while the crown stays put and the entire patch stays on the ground.
    const shear = 0.075 * lateral * amount;
    this.rubber.matrix.set(
      1, 0, 0, 0,
      0, 1 - flex / (2 * RADIUS), 0, flex / 2,
      0, -shear, 1, shear * RADIUS,
      0, 0, 0, 1,
    );
    this.rubber.matrixWorldNeedsUpdate = true;
    this.rubber.morphTargetInfluences![0] = this.stripe.morphTargetInfluences![0] = amount;
    return flex;
  }
}

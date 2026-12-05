import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RideCam } from './ride-cam.ts';
import type { Rider } from './rider.ts';

/** Just the parts of a rider the director reads: one riding steadily along +x. */
function fakeRider(): { rider: Rider; set: (leg: string, x: number) => void } {
  const root = new THREE.Object3D();
  let leg = 'climb';
  const rider = {
    root,
    riding: true,
    airborne: false,
    trick: null,
    speed: 5,
    pitch: 0,
    distance: 20,
    route: { jumps: [], up: false },
    get leg() {
      return leg;
    },
    get forward() {
      return new THREE.Vector3(1, 0, 0);
    },
    headPosition(out: THREE.Vector3) {
      return out.copy(root.position).setY(root.position.y + 2.2);
    },
  } as unknown as Rider;
  return {
    rider,
    set(nextLeg, x) {
      leg = nextLeg;
      root.position.set(x, 3, 0);
    },
  };
}

describe('RideCam', () => {
  it('flies between the chase and helmet shots instead of cutting', () => {
    const cam = new RideCam();
    const { rider, set } = fakeRider();
    let x = 0;
    const step = () => {
      x += 5 / 60;
      set(x > 28 ? 'jump' : 'climb', x);
      return cam.update(1 / 60, rider);
    };
    let last = step().position.clone();
    let biggest = 0;
    let switched = false;
    for (let i = 0; i < 60 * 12; i++) {
      const pose = step();
      const stride = pose.position.distanceTo(last) - 5 / 60;
      if (cam.shot === 'pov') switched = true;
      biggest = Math.max(biggest, Math.abs(stride));
      last = pose.position.clone();
    }
    expect(switched).toBe(true);
    // The two shots sit about six units apart; a cut would jump that far in one frame.
    expect(biggest).toBeLessThan(0.5);
  });

  it('starts cleanly on a new rider', () => {
    const cam = new RideCam();
    const { rider, set } = fakeRider();
    set('climb', 0);
    cam.update(1 / 60, rider);
    set('climb', 500);
    cam.cut();
    const pose = cam.update(1 / 60, rider);
    expect(pose.position.x).toBeGreaterThan(480);
  });
});

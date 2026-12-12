import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Camera, tiltFor } from './camera.ts';
import { FEEL } from './feel.ts';
import { R3, rollFor } from './render3d.ts';

const deg = (r: number) => (r * 180) / Math.PI;

describe('the 2D view tilts so a descent reads steep', () => {
  it('rolls by tilt times the true angle of the grade, and not at all on the flat, uphill, or with tilt 0', () => {
    expect(tiltFor(0.18, { ...FEEL, tilt: 0.8 })).toBeCloseTo(0.8 * Math.atan(0.18));
    expect(tiltFor(0, FEEL)).toBe(0);
    expect(tiltFor(-0.1, FEEL)).toBe(0);
    expect(tiltFor(0.23, { ...FEEL, tilt: 0 })).toBe(0);
  });

  it('eases into the roll as the grade changes', () => {
    const cam = new Camera();
    const f = { x: 0, y: 0, vx: 14, vy: -2, speed: 14 };
    cam.snap(f, 0, 900, FEEL, 0.08);
    expect(cam.roll).toBeCloseTo(tiltFor(0.08));
    cam.follow(1 / 60, f, 0, 900, FEEL, 0.23);
    expect(cam.roll).toBeGreaterThan(tiltFor(0.08));
    expect(cam.roll).toBeLessThan(tiltFor(0.23));
    for (let i = 0; i < 300; i++) cam.follow(1 / 60, f, 0, 900, FEEL, 0.23);
    expect(cam.roll).toBeCloseTo(tiltFor(0.23), 4);
  });
});

describe('the 3D chase camera', () => {
  /** The renderer's rig, travelling +X down a straight run: 7 m back, 11 m to the side, 5 m up, looking at the trail ahead. */
  function rig(grade: number, v: number) {
    const cam = new THREE.PerspectiveCamera(R3.fov + Math.min(R3.fovMax, v * R3.fovPerSpeed), 16 / 9, 0.3, 1500);
    const cy = -grade * v * FEEL.lookAheadY;
    cam.position.set(-R3.camBack, cy + R3.camUp, R3.camSide);
    const lead = Math.min(9, Math.max(2, v * 0.3));
    cam.lookAt(lead, 0.5 * (cy + 0.9) + 0.5 * (-grade * 8 + 1), 0);
    return cam;
  }
  /** On-screen angle (deg, positive downhill to the right) of the run's grade from 3 m behind the bike to 3 m ahead. */
  function shown(cam: THREE.PerspectiveCamera, grade: number) {
    cam.updateMatrixWorld();
    const a = new THREE.Vector3(-3, 3 * grade, 0).project(cam);
    const b = new THREE.Vector3(3, -3 * grade, 0).project(cam);
    return deg(Math.atan2(-(b.y - a.y), (b.x - a.x) * cam.aspect));
  }

  it('on its own shows the run flatter than it is: an 18% descent looks like it climbs', () => {
    for (const g of [0.12, 0.18, 0.23]) expect(shown(rig(g, 15), g)).toBeLessThan(deg(Math.atan(g)) - 10);
    expect(shown(rig(0.18, 15), 0.18)).toBeLessThan(0);
  });

  it('rolled by rollFor, shows the run at (1 + tilt) times its true angle', () => {
    for (const g of [0.08, 0.12, 0.18, 0.23]) {
      for (const v of [8, 14, 20]) {
        const cam = rig(g, v);
        const r = rollFor(cam, new THREE.Vector3(-3, 0, 0), new THREE.Vector3(3, 0, 0), g)!;
        cam.rotateZ(r);
        expect(shown(cam, g)).toBeCloseTo(deg((1 + FEEL.tilt) * Math.atan(g)), 0);
      }
    }
  });

  it('has nothing to read where the route runs straight into the screen', () => {
    const cam = new THREE.PerspectiveCamera(52, 16 / 9, 0.3, 1500);
    cam.position.set(0, 0, 10);
    cam.lookAt(0, 0, 0);
    expect(rollFor(cam, new THREE.Vector3(0, 0, 3), new THREE.Vector3(0, 0, -3), 0)).toBeNull();
  });
});

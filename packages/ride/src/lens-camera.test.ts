import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PhotoRig } from './lens-camera.ts';
import { tyreSpray } from './lens-trail.ts';
import { Run } from './run.ts';
import { signatureCourse, WATER_CROSSINGS, WATERFALL } from './signature.ts';

describe('free camera', () => {
  it('walks independently of the rider and focuses on a plane, not a sphere', () => {
    for (const heading of [-Math.PI, -1.2, 0, 1.7, Math.PI]) {
      const subject = new THREE.Vector3(77, -12, 26);
      const chase = new THREE.PerspectiveCamera(70, 1.7, .3, 1500);
      chase.position.set(77 - Math.cos(heading) * 6, -12, 26 - Math.sin(heading) * 6);
      const original = chase.position.clone();
      const rig = new PhotoRig(chase, subject, heading);
      rig.move(3, 0, 1);
      expect(rig.focus()).toBeCloseTo(5);
      expect(rig.camera.position.distanceTo(subject)).toBeCloseTo(Math.hypot(3, 5));
      const station = rig.camera.position.clone();
      rig.turn(1.3, .7);
      expect(rig.camera.position.distanceTo(station)).toBe(0);
      rig.frame();
      expect(rig.focus()).toBeCloseTo(station.distanceTo(subject));
      rig.camera.updateMatrixWorld();
      const center = subject.clone().project(rig.camera);
      expect(Math.hypot(center.x, center.y)).toBeLessThan(1e-6);
      expect(chase.position.distanceTo(original)).toBe(0);
      rig.reset();
      expect(rig.camera.position.distanceTo(original)).toBe(0);
    }
  });

  it('starts outside the helmet and keeps the rider framed after extreme free look', () => {
    const chase = new THREE.PerspectiveCamera();
    const rider = new THREE.Vector3(10, 4, -7);
    chase.position.copy(rider);
    const rig = new PhotoRig(chase, rider, -1.7);
    expect(rig.focus()).toBeGreaterThan(2);
    for (const dy of [100, -400, 500]) {
      rig.turn(.4, dy);
      expect(rig.camera.getWorldDirection(new THREE.Vector3()).y).toBeCloseTo(Math.sign(dy), 2);
      rig.frame();
      expect(rig.focus()).toBeCloseTo(rig.camera.position.distanceTo(rider));
    }
  });
});

it('only throws water from real contacts and the airborne waterfall; seeks clear the plume', () => {
  const course = signatureCourse({ kind: 'signature', trail: 'waterworks' });
  const world = new THREE.Group();
  const update = tyreSpray(world, course, (x, d) => {
    const p = course.plan.at(x);
    return [p.x - Math.sin(p.h) * d, course.ground.line(x), p.z + Math.cos(p.h) * d];
  });
  const spray = world.children.find(o => o instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  for (const crossing of WATER_CROSSINGS) {
    const run = Run.solo(course, (crossing.x0 + crossing.x1) / 2);
    const b = run.bike;
    b.time = 10;
    update(run, 10);
    expect(spray.visible).toBe(false);
    b.frontOn = b.rearOn = true;
    update(run, 10);
    expect(spray.visible).toBe(true);
    // Measure along the bike, not the world axes: each tyre also kicks
    // water out sideways, and the three crossings have different headings.
    const h = course.plan.at(b.x).h;
    const along = new THREE.Vector3(Math.cos(h), course.ground.slope(b.x), Math.sin(h)).normalize();
    let back = Infinity, front = -Infinity;
    for (let i = 0; i < spray.count; i++) {
      spray.getMatrixAt(i, m);
      const distance = new THREE.Vector3().setFromMatrixPosition(m).dot(along);
      back = Math.min(back, distance);
      front = Math.max(front, distance);
    }
    expect(front - back).toBeCloseTo(b.tuning.wheelbase, 2);
    b.frontOn = b.rearOn = false;
    b.time = 9.95;
    update(run, 9.95);
    expect(spray.visible).toBe(false);
    b.x = WATERFALL;
    b.y = course.ground.line(b.x) + 4;
    update(run, 9.95);
    expect(spray.visible).toBe(true);
    spray.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).y).toBeGreaterThan(b.y - 1);
  }
});

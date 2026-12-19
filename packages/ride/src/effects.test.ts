import * as THREE from 'three';
import { expect, it } from 'vitest';
import { Bike, STEP } from './bike.ts';
import { Fx } from './fx.ts';
import { Ground } from './ground.ts';
import { WheelPaint } from './motion.ts';
import { RUSH, Rush } from './rush.ts';

const flat = new Ground([0, 500], [0, 0]);

it('slows a save once, with the same release at different refresh rates, and never replays it on a reset', () => {
  const bike = new Bike(flat, undefined, 20, 16);
  const rush = new Rush();
  for (const hz of [17, 30, 60, 144]) {
    const fx = new Fx(bike, rush);
    rush.handling.saveSeq++;
    fx.update(STEP, bike, false);
    expect(fx.heartbeat).toBe(true);
    let elapsed = 0;
    for (let i = 0; i < hz; i++) {
      const dt = fx.pace(1 / hz) / hz;
      elapsed += dt;
      fx.update(dt, bike, false);
      expect(fx.heartbeat).toBe(false);
    }
    // 280ms at 34%, then a linear 280ms return to real time.
    expect(elapsed).toBeCloseTo(.28 * .34 + .28 * .67 + .44, 9);
    rush.handling.saveSeq++;
    fx.update(STEP, bike, false);
    fx.reset(bike);
    fx.update(STEP, bike, false);
    expect(fx.heartbeat).toBe(false);
    expect(fx.pace(STEP)).toBe(1);
  }
});

it('arrests the tumble once and releases it without a simulation tick, even across a frame boundary', () => {
  for (const hz of [12, 60, 144]) {
    const bike = new Bike(flat, undefined, 20, 18);
    const rush = new Rush();
    const fx = new Fx(bike, rush);
    rush.crash();
    fx.update(STEP, bike, false);
    expect(fx.pace(STEP)).toBe(1);
    rush.wipeout = RUSH.wipeout - .2;
    fx.update(STEP, bike, false);
    let elapsed = 0;
    for (let i = 0; i < hz; i++) {
      const dt = fx.pace(1 / hz) / hz;
      if (i === 0) expect(dt).toBe(0);
      elapsed += dt;
      rush.wipeout -= dt;
      fx.update(dt, bike, false);
    }
    expect(elapsed).toBeCloseTo(.76, 9);
    expect(fx.pace(STEP)).toBe(1);
  }
});

it('leaves wheel paint in world space and does not connect a rewind to the previous jump', () => {
  const paint = new WheelPaint();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(-3, 2, 1);
  const bike = new THREE.Group();
  const wheels = [new THREE.Object3D(), new THREE.Object3D()];
  bike.add(...wheels);
  wheels[1]!.position.x = 1;
  paint.update(2, true, wheels, camera);
  bike.position.set(1, 1, 0);
  paint.update(2.05, true, wheels, camera);
  expect(paint.mesh.visible).toBe(true);
  const position = paint.mesh.geometry.getAttribute('position');
  for (const i of [0, 1]) {
    const j = i * 2;
    expect((position.getX(j) + position.getX(j + 1)) / 2).toBeCloseTo(1 + i);
    expect((position.getX(j + 4) + position.getX(j + 5)) / 2).toBeCloseTo(i);
  }
  paint.update(1, true, wheels, camera);
  expect(paint.mesh.visible).toBe(false);
  paint.update(1.05, true, wheels, camera);
  paint.update(1.5, false, wheels, camera);
  expect(paint.mesh.visible).toBe(false);
});

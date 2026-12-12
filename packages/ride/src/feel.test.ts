import { describe, expect, it } from 'vitest';
import { chimeFreq, mix, thudGain } from './audio.ts';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { bikeLength, Camera, focusY, pixelsPerMetre } from './camera.ts';
import { FEEL } from './feel.ts';
import { Fx, lineStrength } from './fx.ts';
import { Ground } from './ground.ts';

const flat = new Ground([0, 800], [0, 0]);
const decked = new Ground([0, 800], [0, 0], [], [{ xs: [10, 60], ys: [2, 2] }]);

/** Step bike and effects together for `s` seconds. */
function ride(b: Bike, fx: Fx, s: number, c: Controls = NO_INPUT): void {
  for (let i = 0; i < s / STEP; i++) {
    b.step(c);
    fx.update(STEP, b, c.brake);
  }
}

/** Drop a rolling bike from `h` metres above its resting height. */
function drop(h: number): { b: Bike; fx: Fx } {
  const b = new Bike(flat, undefined, 20, 8);
  ride(b, new Fx(b), 1);
  b.y += h;
  const fx = new Fx(b);
  ride(b, fx, 1.5);
  return { b, fx };
}

describe('touchdown impact', () => {
  it('is about the fall speed and grows with the drop', () => {
    const small = drop(1).b;
    const big = drop(4).b;
    expect(small.impact).toBeGreaterThan(Math.sqrt(2 * 9.81 * 1) * 0.7);
    expect(small.impact).toBeLessThan(Math.sqrt(2 * 9.81 * 1) * 1.1);
    expect(big.impact).toBeGreaterThan(small.impact + 3);
    expect(big.impactSeq).toBeGreaterThan(0);
  });

  it('stays below the effects threshold when just rolling', () => {
    const b = new Bike(flat, undefined, 2, 10);
    ride(b, new Fx(b), 5);
    expect(b.impact).toBeLessThan(FEEL.landMin);
  });
});

describe('surface', () => {
  it('is air in the air, dirt on the ground, wood on a deck and dirt under one', () => {
    const air = new Bike(flat, undefined, 20, 8);
    air.y += 5;
    expect(air.surface).toBe('air');
    air.step(NO_INPUT);
    expect(air.surface).toBe('air');

    const dirt = new Bike(flat, undefined, 20, 5);
    ride(dirt, new Fx(dirt), 1);
    expect(dirt.surface).toBe('dirt');

    const wood = new Bike(decked, undefined, 20, 0);
    wood.y = 2 + 1.2;
    ride(wood, new Fx(wood), 1.5);
    expect(wood.surface).toBe('wood');

    const under = new Bike(decked, undefined, 20, 5);
    ride(under, new Fx(under), 0.5);
    expect(under.surface).toBe('dirt');
  });
});

describe('camera', () => {
  it('shows the bike about bikePx long at cruise speed, smaller when fast, bigger when slow, clamped', () => {
    const px = (speed: number) => pixelsPerMetre(speed, 900) * bikeLength();
    expect(px(FEEL.cruiseSpeed)).toBeCloseTo(FEEL.bikePx, 5);
    expect(px(25)).toBeLessThan(px(14));
    expect(px(3)).toBeGreaterThan(px(14));
    expect(px(500)).toBeCloseTo(FEEL.bikePx * (1 - FEEL.zoomRange), 5);
    expect(px(0)).toBeLessThanOrEqual(FEEL.bikePx * (1 + FEEL.zoomRange) + 1e-9);
    expect(pixelsPerMetre(14, 1800)).toBeGreaterThan(pixelsPerMetre(14, 900));
  });

  it('looks ahead of the bike and settles on the look-ahead point', () => {
    const cam = new Camera();
    const f = { x: 100, y: 0, vx: 14, vy: 0, speed: 14 };
    cam.snap(f, 0, 900);
    expect(cam.x).toBeCloseTo(100 + 14 * FEEL.lookAhead, 6);
    for (let i = 0; i < 300; i++) cam.follow(1 / 60, f, 0, 900);
    expect(cam.x).toBeCloseTo(100 + 14 * FEEL.lookAhead, 3);
  });

  it('in the air follows the ground more than the rider, so a jump is seen rising and falling on screen', () => {
    // A 1.2 m hop over flat ground: where the rider sits on screen, above the camera's aim, at the top of the arc.
    const onScreen = (airFollow: number) => {
      const feel = { ...FEEL, airFollow };
      const cam = new Camera();
      cam.snap({ x: 0, y: 0, vx: 14, vy: 0, speed: 14, grounded: true }, 0, 900, feel);
      let top = 0;
      for (let t = 0; t <= 1; t += 1 / 120) {
        const vy = 4.85 - 9.81 * t;
        const y = Math.max(0, 4.85 * t - 4.905 * t * t);
        cam.follow(1 / 120, { x: 14 * t, y, vx: 14, vy, speed: 14, grounded: y <= 0 }, 0, 900, feel);
        top = Math.max(top, y - cam.y);
      }
      return top;
    };
    expect(focusY({ x: 0, y: 2, vx: 0, vy: 0, speed: 0, grounded: false }, 0)).toBeCloseTo(2 * (1 - FEEL.airFollow), 9);
    expect(focusY({ x: 0, y: 2, vx: 0, vy: 0, speed: 0, grounded: true }, 0)).toBeCloseTo(2, 9);
    expect(onScreen(FEEL.airFollow)).toBeGreaterThan(0.6);
    expect(onScreen(FEEL.airFollow)).toBeGreaterThan(2 * onScreen(0));
  });

  it('does not shake at rest, shakes on a kick, then calms down', () => {
    const cam = new Camera();
    cam.follow(0.1, { x: 0, y: 0, vx: 0, vy: 0, speed: 0 }, 0, 900);
    expect(Math.hypot(cam.shake(0).x, cam.shake(0).y)).toBe(0);
    cam.kick(0.8);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      cam.follow(1 / 60, { x: 0, y: 0, vx: 0, vy: 0, speed: 0 }, 0, 900);
      const s = cam.shake(0);
      peak = Math.max(peak, Math.hypot(s.x, s.y));
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(FEEL.shakeTrauma * 2 + 1e-9);
    for (let i = 0; i < 120; i++) cam.follow(1 / 60, { x: 0, y: 0, vx: 0, vy: 0, speed: 0 }, 0, 900);
    expect(cam.trauma).toBe(0);
    expect(Math.hypot(cam.shake(0).x, cam.shake(0).y)).toBe(0);
  });

  it('caps trauma at 1', () => {
    const cam = new Camera();
    cam.kick(0.7);
    cam.kick(0.7);
    expect(cam.trauma).toBe(1);
  });
});

describe('effects', () => {
  it('kick up dust when rolling on dirt, and none in the air', () => {
    const b = new Bike(flat, undefined, 2, 10);
    const fx = new Fx(b);
    ride(b, fx, 1);
    expect(fx.particles.some((p) => p.kind === 'dust')).toBe(true);

    const a = new Bike(flat, undefined, 20, 10);
    a.y += 30;
    const afx = new Fx(a);
    for (let i = 0; i < 30; i++) {
      a.step(NO_INPUT);
      afx.update(STEP, a, false);
    }
    expect(a.surface).toBe('air');
    expect(afx.particles.length).toBe(0);
  });

  it('scrubs only when braking on the ground', () => {
    const coast = new Bike(flat, undefined, 2, 14);
    const cfx = new Fx(coast);
    ride(coast, cfx, 0.5);
    expect(cfx.particles.some((p) => p.kind === 'scrub')).toBe(false);
    const brake = new Bike(flat, undefined, 2, 14);
    const bfx = new Fx(brake);
    ride(brake, bfx, 0.5, { ...NO_INPUT, brake: true });
    expect(bfx.particles.some((p) => p.kind === 'scrub')).toBe(true);
  });

  it('squashes and bursts more for a harder landing, and the squash fades', () => {
    const peak = (h: number) => {
      const b = new Bike(flat, undefined, 20, 8);
      ride(b, new Fx(b), 1);
      b.y += h;
      const fx = new Fx(b);
      let squash = 0;
      let burst = 0;
      for (let i = 0; i < 1.5 / STEP; i++) {
        b.step(NO_INPUT);
        const before = fx.particles.length;
        fx.update(STEP, b, false);
        squash = Math.max(squash, fx.squash);
        burst = Math.max(burst, fx.particles.length - before);
      }
      return { squash, burst, end: fx.squash };
    };
    const soft = peak(0.3);
    const hard = peak(4);
    expect(hard.squash).toBeGreaterThan(soft.squash);
    expect(hard.squash).toBeLessThanOrEqual(FEEL.squashMax);
    expect(hard.burst).toBeGreaterThan(soft.burst);
    expect(hard.end).toBeLessThan(0.01);
  });

  it('never holds more than its particle budget', () => {
    const b = new Bike(flat, undefined, 2, 30);
    const fx = new Fx(b);
    ride(b, fx, 4, { ...NO_INPUT, brake: false, pedal: true });
    expect(fx.particles.length).toBeLessThanOrEqual(300);
  });

  it('speed lines fade in between lineSpeed and 10 m/s above it', () => {
    expect(lineStrength(FEEL.lineSpeed - 1)).toBe(0);
    expect(lineStrength(FEEL.lineSpeed + 5)).toBeCloseTo(0.5, 6);
    expect(lineStrength(FEEL.lineSpeed + 50)).toBe(1);
  });
});

describe('sound model', () => {
  it('wind rises with speed', () => {
    const w = (speed: number) => mix({ speed, surface: 'air', brake: false }).wind;
    expect(w(5).gain).toBeLessThan(w(15).gain);
    expect(w(15).gain).toBeLessThan(w(25).gain);
    expect(w(5).freq).toBeLessThan(w(25).freq);
  });

  it('tyres are silent in the air, differ on wood, and squeal when braking', () => {
    const t = (surface: 'air' | 'dirt' | 'wood', brake = false) => mix({ speed: 12, surface, brake }).tyre;
    expect(t('air').gain).toBe(0);
    expect(t('air', true).gain).toBe(0);
    expect(t('dirt').gain).toBeGreaterThan(0);
    expect(t('wood').freq).not.toBe(t('dirt').freq);
    expect(t('wood').q).toBeGreaterThan(t('dirt').q);
    expect(t('dirt', true).freq).toBeGreaterThan(t('dirt').freq);
  });

  it('thud scales with impact and is silent for a roll', () => {
    expect(thudGain(FEEL.landMin - 0.1)).toBe(0);
    expect(thudGain(4)).toBeGreaterThan(0);
    expect(thudGain(8)).toBeGreaterThan(thudGain(4));
    expect(thudGain(40)).toBeCloseTo(FEEL.thudGain, 6);
  });

  it('combo chime rises every step up to the cap', () => {
    for (let c = 1; c < 6; c++) expect(chimeFreq(c + 1)).toBeGreaterThan(chimeFreq(c));
    expect(chimeFreq(99)).toBe(chimeFreq(6));
    expect(chimeFreq(0)).toBe(chimeFreq(1));
  });
});

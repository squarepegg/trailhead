import { expect, it } from 'vitest';
import { Pressure } from './pressure.ts';

const rolling = { grounded: true, speed: 18, ext: -.13 };
const straight = { slip: 0, rough: 0, bank: 0, activeLine: null, braking: 0, wipeout: 0 };

it('reads loss of control at equal speed, not speed alone, then releases on recovery', () => {
  const p = new Pressure();
  for (const speed of [10, 18, 27]) {
    const bike = { ...rolling, speed };
    p.update(.1, bike, straight);
    expect(p.danger).toBeLessThan(.01);
    p.update(.1, bike, { ...straight, slip: .85 });
    expect(p.danger).toBeGreaterThan(.4);
    for (let i = 0; i < 12; i++) p.update(.1, bike, straight);
  }
});

it('does not carry a slide, camera kick or crouch across a wipeout or reset', () => {
  const p = new Pressure();
  for (const reset of [false, true]) {
    p.update(.1, rolling, straight);
    p.update(.1, { ...rolling, speed: 24 }, { ...straight, activeLine: 'Transfer' });
    expect(p.lag).toBeGreaterThan(0);
    expect(p.danger).toBeGreaterThan(0);
    if (reset) p.reset();
    else p.update(.1, rolling, { ...straight, wipeout: 1 });
    p.update(.016, { ...rolling, speed: 8, ext: 0 }, straight);
    expect([p.lag, p.danger, p.tuck]).toEqual([0, 0, 0]);
  }
});

it('bounds acceleration lag across frame rates and eases the lens back on braking and flight', () => {
  for (const fps of [30, 60, 144]) {
    const p = new Pressure();
    for (let i = 0; i <= fps; i++) {
      p.update(1 / fps, { ...rolling, speed: 12 + 10 * i / fps }, straight);
      expect(p.lag).toBeLessThanOrEqual(.5);
    }
    expect(p.lag).toBeGreaterThan(.24);
    expect(p.tuck).toBeGreaterThan(.6);
    for (let i = 0; i < fps / 2; i++) p.update(1 / fps, rolling, { ...straight, braking: 1 });
    expect(p.lag).toBeLessThan(0);
    expect(p.tuck).toBeLessThan(.05);
    for (let i = 0; i < fps; i++) p.update(1 / fps, { ...rolling, grounded: false }, { ...straight, slip: 1 });
    expect(Math.abs(p.lag) + p.tuck + p.danger).toBeLessThan(.01);
  }
});

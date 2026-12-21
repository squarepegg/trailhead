import { expect, it } from 'vitest';
import { RaceSounds, FlightSounds, mix } from './audio.ts';
import { Rush } from './rush.ts';

it('only calls a clear regain, never a start, tie, missing challenger or repeat', () => {
  const race = new RaceSounds();
  for (const gap of [-4, 4, -4, 4]) expect(race.regain(1, gap)).toBe(false);
  for (const gap of [4, 0, -0.3, 2, -3, 0.2, -0.2]) expect(race.regain(6, gap)).toBe(false);
  expect(race.regain(7, 3)).toBe(true);
  for (const gap of [3, -0.3, 3, -3, Infinity, 4]) expect(race.regain(8, gap)).toBe(false);
});

it('breathes once per substantial jump and punches only that touchdown', () => {
  for (const dt of [1 / 120, 1 / 30, 0.1]) {
    const flight = new FlightSounds();
    flight.update(0.08);
    expect(flight.breath).toBe(false);
    flight.update(0);
    expect(flight.landed).toBe(false);
    for (let jump = 0; jump < 2; jump++) {
      let breaths = 0;
      for (let t = dt; t < 1; t += dt) {
        flight.update(t);
        if (flight.breath) breaths++;
      }
      expect(breaths).toBe(1);
      flight.update(0);
      expect(flight.landed).toBe(true);
      flight.update(0);
      expect(flight.landed).toBe(false);
    }
  }
});

it('exposes the spinning wheel over the wind while airborne', () => {
  const rush = new Rush();
  rush.coasting = true;
  for (const speed of [10, 22]) {
    const state = { speed, wheelSpeed: speed, rush, brake: false };
    const ground = mix({ ...state, surface: 'dirt' });
    const air = mix({ ...state, surface: 'air', airTime: 0.55 });
    expect(air.hub / air.wind.gain).toBeGreaterThan(ground.hub / ground.wind.gain);
  }
});

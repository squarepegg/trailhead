import { describe, expect, it } from 'vitest';
import { ContactSounds, mix } from './audio.ts';
import { crossing } from './audio-signature.ts';
import { Rush } from './rush.ts';
import { FIREWORKS, MINE_EXIT, WATER_CROSSINGS, WATERFALL } from './signature.ts';

describe('drivetrain', () => {
  it('lets the rear wheel freewheel independently of forward motion, including in flight', () => {
    const rush = new Rush();
    const hub = (speed: number, wheelSpeed: number, airTime = 0) =>
      mix({ speed, wheelSpeed, airTime, surface: airTime ? 'air' : 'dirt', rush, brake: false }).hub;
    for (const speed of [3, 13, 25]) {
      rush.coasting = true;
      for (const flight of [0, 0.06, 0.8]) {
        expect(hub(speed, -speed, flight)).toBe(0);
        expect(hub(speed, 0, flight)).toBe(0);
        expect(hub(speed, 3, flight)).toBeGreaterThan(0);
        expect(hub(speed, 18, flight)).toBeGreaterThan(hub(speed, 3, flight));
        expect(hub(speed, 18, flight)).toBe(hub(10, 18, flight));
      }
      expect(hub(speed, speed, 0.06)).toBeLessThan(hub(speed, speed, 0.8));
      expect(hub(speed, speed, 0.8)).toBeLessThan(hub(speed, speed));
      rush.coasting = false;
      expect(hub(speed, speed, 0.8)).toBe(0);
    }
    rush.coasting = true;
    rush.crash();
    expect(hub(15, 15, 0.8)).toBe(0);
  });

  it('whips the chain on rebound, damped by drive tension and disarmed by losing contact', () => {
    const rush = new Rush();
    for (const dt of [1 / 120, 1 / 30, 1 / 10]) {
      const contact = new ContactSounds();
      const release = (coasting: boolean, lift: boolean) => {
        rush.coasting = coasting;
        rush.compression = 0.9;
        contact.update(rush, dt);
        if (lift) contact.update(null, dt);
        rush.compression = 0;
        contact.update(rush, dt);
        return mix({ speed: 15, surface: 'dirt', brake: false, rush, rebound: contact.rebound });
      };
      const loose = release(true, false);
      const taut = release(false, false);
      expect(loose.rattle).toBeGreaterThan(taut.rattle);
      expect(taut.rattle).toBeGreaterThan(0);
      expect(loose.hydraulic).toBe(0);
      contact.update(rush, dt);
      expect(contact.rebound).toBe(0);
      expect(release(true, true).rattle).toBe(0);
    }
  });
});

describe('signature cues', () => {
  it('splashes on fords and wet landings, not jumps clearing the stream', () => {
    for (const { x0, x1 } of WATER_CROSSINGS) {
      const before = { x: x0 - 1, surface: 'dirt' };
      const above = { x: (x0 + x1) / 2, surface: 'air' };
      const wet = { ...above, surface: 'rock' };
      const after = { x: x1 + 1, surface: 'dirt' };
      expect(crossing('waterworks', before, after, 500)).toBe('creek');
      expect(crossing('waterworks', before, above, 500)).toBeUndefined();
      expect(crossing('waterworks', above, after, 500)).toBeUndefined();
      expect(crossing('waterworks', above, wet, 500)).toBe('creek');
      expect(crossing('waterworks', wet, after, 500)).toBeUndefined();
    }
  });

  it('plays one cue passing an aerial landmark, not on a pause, backwards seek or another course', () => {
    for (const finish of [500, 820]) {
      for (const [id, x, cue] of [['waterworks', WATERFALL, 'curtain'], ['underground', MINE_EXIT, 'exit'],
        ['last-light', finish - FIREWORKS, 'fireworks']] as const) {
        const before = { x: x - 0.1, surface: 'air' };
        const at = { x, surface: 'air' };
        expect(crossing(id, before, at, finish)).toBe(cue);
        expect(crossing(id, at, at, finish)).toBeUndefined();
        expect(crossing(id, at, before, finish)).toBeUndefined();
        expect(crossing('cathedral', before, at, finish)).toBeUndefined();
      }
    }
  });
});

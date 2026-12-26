import { memoryStorage } from '@viz/core';
import { afterEach, expect, test, vi } from 'vitest';

async function open(search = '') {
  vi.resetModules();
  vi.stubGlobal('location', { search });
  return import('./ride-quality.ts');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test.each([['low', 'high'], ['high', 'low']] as const)('a %s preference survives a shared %s link', async (saved, linked) => {
  vi.stubGlobal('localStorage', memoryStorage());
  const lobby = await open();
  expect(lobby.rideQuality()).toBe('auto');
  lobby.setRideQuality(saved);

  const direct = await open(`?q=${linked}`);
  expect(direct.rideQuality()).toBe(linked);
  expect(direct.lowPowerRide()).toBe(linked === 'low');
  expect((await open('?q=invalid')).rideQuality()).toBe(saved);

  const menu = await open(`?q=${linked}`);
  menu.setRideQuality('auto');
  expect(menu.rideQuality()).toBe('auto');
  expect(menu.lowPowerRide()).toBe(false);
  expect((await open()).rideQuality()).toBe('auto');
});

test('low power takes effect this session when browser storage is blocked', async () => {
  const blocked = () => { throw new DOMException('Storage is blocked', 'SecurityError'); };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  const menu = await open();
  expect(menu.rideQuality()).toBe('auto');
  menu.setRideQuality('low');
  expect(menu.lowPowerRide()).toBe(true);
});

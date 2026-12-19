import { expect, it, vi } from 'vitest';
import { Bike, NO_INPUT, TUNING } from './bike.ts';
import { bikeHandling, bikeTuning, BIKES, factory, PARTS, setupKey, validSetup, type Frame, type Setup } from './bikes.ts';
import { Ground } from './ground.ts';
import { RUSH } from './rush.ts';
import { loadCareer, saveCareer } from './sponsors.ts';
import { Workshop } from './workshop.ts';

const frames = Object.keys(BIKES) as Frame[];

it('rewards a light short bike for the same airborne lean, but gives a long bike more landing margin', () => {
  const flat = new Ground([0, 80], [0, 0]);
  function rotate(s: Setup) {
    const b = new Bike(flat, bikeTuning(TUNING, s), 2, 10, bikeHandling(RUSH, s));
    b.y += 8;
    b.vy = 6;
    for (let i = 0; i < 48; i++) b.step({ ...NO_INPUT, lean: -1 });
    return b.angle;
  }
  const jump = factory('jumper'), free = factory('freeride'), dh = factory('downhill');
  expect(rotate(jump)).toBeGreaterThan(rotate(free));
  expect(rotate(free)).toBeGreaterThan(rotate(dh));
  expect(bikeTuning(TUNING, dh).bailImpact).toBeGreaterThan(bikeTuning(TUNING, jump).bailImpact);
  expect(bikeTuning(TUNING, factory('hardtail')).pedalTorque).toBeGreaterThan(bikeTuning(TUNING, factory('enduro')).pedalTorque);
  expect(bikeHandling(RUSH, factory('hardtail')).rearTravel!).toBeLessThan(bikeHandling(RUSH, factory('enduro')).rearTravel!);
  for (const bike of frames) {
    expect(rotate({ ...factory(bike), geometry: 'short' })).toBeGreaterThan(rotate({ ...factory(bike), geometry: 'long' }));
  }
});

it('keeps the race loaner live and every custom build independent of later part choices', () => {
  const base = { ...TUNING, brakeTorque: 97, spring: 19300, grip: 0.84 };
  const original = { ...base };
  expect(bikeTuning(base)).toBe(base);
  expect(bikeHandling(RUSH)).toBe(RUSH);
  for (const bike of frames) {
    const s = factory(bike);
    const race = bikeTuning(base, { ...s, suspension: 'firm', brakes: 'race', tyres: 'slick' });
    const tech = bikeTuning(base, { ...s, suspension: 'plush', brakes: 'trail', tyres: 'soft' });
    expect(tech.spring).toBeLessThan(race.spring);
    expect(tech.bailImpact).toBeGreaterThan(race.bailImpact);
    expect(tech.brakeTorque).toBeLessThan(original.brakeTorque);
    expect(race.brakeTorque).toBeGreaterThan(original.brakeTorque);
    expect(tech.grip).toBeGreaterThan(race.grip);
    expect(tech.pedalSpeed).toBeLessThan(race.pedalSpeed);
  }
  expect(base).toEqual(original);
});

it('accepts recorded sponsor builds independently of the viewer, rejects malformed equipment and impossible wear', () => {
  const build: Setup = { ...factory('enduro'), brakes: 'surge', tyres: 'claw', suspension: 'launch', padWear: 100 };
  expect(validSetup(JSON.parse(JSON.stringify(build)))).toBe(true);
  for (const k of ['bike', 'suspension', 'brakes', 'tyres', 'geometry']) {
    for (const value of ['constructor', '__proto__', null, ['stock']]) expect(validSetup({ ...build, [k]: value })).toBe(false);
  }
  for (const k of ['treadWear', 'padWear', 'shockWear']) {
    for (const value of [-1, 101, 0.5, NaN, '1', undefined]) expect(validSetup({ ...build, [k]: value })).toBe(false);
  }
});

function storage() {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, value: string) => values.set(k, value) };
}

it('unlocks sponsor parts for the rider who earned them and keeps distinct ghost classes per component', () => {
  vi.stubGlobal('localStorage', storage());
  try {
    const shop = new Workshop();
    shop.select('enduro');
    shop.fit('tyres', 'claw');
    shop.fit('brakes', 'surge');
    shop.fit('suspension', 'launch');
    expect(shop.equipped).toEqual(factory('enduro'));
    saveCareer({ ...loadCareer(), contracts: ['pine'] });
    shop.fit('tyres', 'claw');
    shop.fit('brakes', 'surge');
    const pine = new Workshop().equipped!;
    expect(pine.tyres).toBe('claw');
    expect(pine.brakes).toBe('stock');
    expect(setupKey(pine)).not.toBe(setupKey(factory('enduro')));
    expect(bikeTuning(TUNING, pine).rockGrip).toBeGreaterThan(TUNING.rockGrip);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('wear follows the ridden frame, not a recording, practice lap, loaner or another frame; calibration restores one part at a time', () => {
  const store = storage();
  for (const bike of frames) {
    const shop = new Workshop(store);
    shop.select(bike);
    shop.fit('brakes', 'race');
    const fresh = shop.equipped!;
    const ride = { setup: fresh, crashes: 2, bike: { x: 790, sketchy: 2 }, practice: false };
    shop.afterRide({ ...ride, practice: true });
    expect(new Workshop(store).equipped).toEqual(fresh);
    shop.select();
    expect(new Workshop(store).equipped).toBeUndefined();
    for (let i = 0; i < 24; i++) shop.afterRide(ride);
    shop.select(bike);
    const loaded = new Workshop(store);
    const worn = loaded.equipped!;
    expect(validSetup(worn)).toBe(true);
    expect(setupKey(worn)).toBe(setupKey(fresh));
    const before = bikeTuning(TUNING, fresh), after = bikeTuning(TUNING, worn);
    expect(after.grip).toBeLessThan(before.grip);
    expect(after.bailImpact).toBeLessThan(before.bailImpact);
    expect(after.brakeTorque).toBeLessThan(before.brakeTorque);
    loaded.service('padWear', PARTS.brakes.stock.torque);
    expect(loaded.equipped).toEqual(worn);
    loaded.service('padWear', PARTS.brakes.race.torque);
    const fixed = bikeTuning(TUNING, new Workshop(store).equipped);
    expect(fixed.brakeTorque).toBe(before.brakeTorque);
    expect(fixed.grip).toBe(after.grip);
    loaded.service('treadWear', PARTS.tyres.stock.psi);
    loaded.service('shockWear', PARTS.suspension.stock.sag);
    expect(new Workshop(store).equipped).toEqual(fresh);
  }
});

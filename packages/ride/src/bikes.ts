import type { Bike, Tuning } from './bike.ts';

// Ratios to the race loaner, not absolute physics values: a recorded base tune
// applies to every chassis. The two rigid rears still have tyre and leg travel.
export const BIKES = {
  downhill: { name: 'Downhill', use: 'Long and planted. Absorbs big hits but takes work to rotate.',
    travel: 1.05, rear: 1.05, spin: 0.9, assist: 1.1, length: 1.05, inertia: 1.12, pedal: 0.92, spring: 0.96, impact: 1.08 },
  enduro: { name: 'Enduro', use: 'Pedal out of corners quickly. Less room for a flat landing.',
    travel: 0.84, rear: 0.8, spin: 1.02, assist: 1, length: 0.99, inertia: 0.98, pedal: 1.09, spring: 1.05, impact: 0.97 },
  jumper: { name: 'Dirt jumper', use: 'Short, rigid rear. Fast flips and manuals; land on the downslope.',
    travel: 0.56, rear: 0.45, spin: 1.22, assist: 0.75, length: 0.92, inertia: 0.84, pedal: 0.97, spring: 1.16, impact: 0.89 },
  hardtail: { name: 'Hardtail', use: 'Light and efficient on smooth ground. No rear shock on the rough.',
    travel: 0.66, rear: 0.48, spin: 1.08, assist: 0.9, length: 0.97, inertia: 0.92, pedal: 1.15, spring: 1.1, impact: 0.92 },
  freeride: { name: 'Freeride', use: 'Big drops and floaty rotations. Slower out of the gate.',
    travel: 1, rear: 0.96, spin: 1.12, assist: 0.95, length: 1.01, inertia: 0.97, pedal: 0.87, spring: 0.98, impact: 1.05 },
};

export const PARTS = {
  suspension: {
    plush: { name: 'Plush', note: 'Softer spring and slower rebound. Extra landing margin; less pop.', spring: 0.88, rebound: 1.1, pop: 0.91, impact: 1.04, sag: 32 },
    stock: { name: 'Balanced', note: 'Standard spring and rebound for mixed terrain.', spring: 1, rebound: 1, pop: 1, impact: 1, sag: 26 },
    firm: { name: 'Firm', note: 'Quick rebound off rollers; less forgiving at touchdown.', spring: 1.12, rebound: 0.93, pop: 1.09, impact: 0.97, sag: 21 },
    launch: { name: 'Launch Coil', note: 'Peak · Explosive pop. Needs a precise landing.', spring: 1.16, rebound: 0.89, pop: 1.16, impact: 0.93, sag: 18 },
  },
  tyres: {
    slick: { name: 'Fast roll', note: 'Easy acceleration, less bite on loose ground.', grip: 0.91, rock: 0.9, inertia: 0.88, speed: 1.035, psi: 31 },
    stock: { name: 'All trail', note: 'Even balance of grip and rolling speed.', grip: 1, rock: 1, inertia: 1, speed: 1, psi: 26 },
    soft: { name: 'Soft compound', note: 'Better hold in turns, heavier under power.', grip: 1.09, rock: 1.05, inertia: 1.12, speed: 0.96, psi: 22 },
    claw: { name: 'Root Claw', note: 'Pine · Grabs slippery rock at the cost of rolling speed.', grip: 1.04, rock: 1.4, inertia: 1.15, speed: 0.94, psi: 24 },
  },
  brakes: {
    trail: { name: 'Feather', note: 'Gentle bite preserves trick flow under braking.', bite: 0.86, flow: 1.24, torque: 5 },
    stock: { name: 'Standard', note: 'Predictable bite with steady trick flow loss.', bite: 1, flow: 1, torque: 6 },
    race: { name: 'Race', note: 'Stop sooner, spend trick flow faster.', bite: 1.13, flow: 0.84, torque: 8 },
    surge: { name: 'Surge', note: 'Storm · Maximum bite drains trick flow quickly.', bite: 1.24, flow: 0.68, torque: 9 },
  },
  geometry: {
    short: { name: 'Short stays', note: 'Quick to lift and rotate. Less stable at speed.', length: 0.965, spin: 1.06, damping: 0.9 },
    stock: { name: 'Factory', note: 'Original wheelbase and pitch response.', length: 1, spin: 1, damping: 1 },
    long: { name: 'Long stays', note: 'Calmer over bumps. More effort to lift and rotate.', length: 1.035, spin: 0.94, damping: 1.1 },
  },
};

export type Frame = keyof typeof BIKES;
export type Part = keyof typeof PARTS;
export type Setup = { [K in Part]: keyof typeof PARTS[K] } & {
  bike: Frame;
  /** Wear is captured at drop-in. Never consult the workshop during playback. */
  treadWear: number;
  padWear: number;
  shockWear: number;
};

export function factory(bike: Frame): Setup {
  return { bike, suspension: 'stock', tyres: 'stock', brakes: 'stock', geometry: 'stock', treadWear: 0, padWear: 0, shockWear: 0 };
}

function option(catalog: object, id: unknown): boolean {
  return typeof id === 'string' && Object.hasOwn(catalog, id);
}

function percent(n: unknown): boolean {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100;
}

/** Shared rides may use sponsor parts even when the viewer hasn't earned them. */
export function validSetup(x: unknown): x is Setup {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const s = x as Partial<Setup>;
  return Object.keys(s).length === 8 && option(BIKES, s.bike) && option(PARTS.suspension, s.suspension) &&
    option(PARTS.tyres, s.tyres) && option(PARTS.brakes, s.brakes) && option(PARTS.geometry, s.geometry) &&
    percent(s.treadWear) && percent(s.padWear) && percent(s.shockWear);
}

/** One record class per build. Servicing restores performance, never adds a bonus. */
export function setupKey(s: Setup): string {
  return `${s.bike}:${s.suspension}:${s.tyres}:${s.brakes}:${s.geometry}`;
}

export function bikeTuning(base: Tuning, setup?: Setup): Tuning {
  if (!setup) return base;
  const frame = BIKES[setup.bike];
  const spring = PARTS.suspension[setup.suspension];
  const tyre = PARTS.tyres[setup.tyres];
  const brake = PARTS.brakes[setup.brakes];
  const geo = PARTS.geometry[setup.geometry];
  return {
    ...base,
    wheelbase: base.wheelbase * frame.length * geo.length,
    inertia: base.inertia * frame.inertia,
    angularDamping: base.angularDamping * geo.damping,
    pedalTorque: base.pedalTorque * frame.pedal,
    strokeTorque: base.strokeTorque * frame.pedal,
    strokePower: base.strokePower * frame.pedal,
    pedalSpeed: base.pedalSpeed * tyre.speed,
    wheelInertia: base.wheelInertia * tyre.inertia,
    grip: base.grip * tyre.grip * (1 - setup.treadWear * 0.0015),
    rockGrip: base.rockGrip * tyre.rock,
    brakeTorque: base.brakeTorque * brake.bite * (1 - setup.padWear * 0.002),
    flowBrakeTime: base.flowBrakeTime * brake.flow,
    spring: base.spring * frame.spring * spring.spring,
    reboundDamper: base.reboundDamper * spring.rebound,
    pumpReach: base.pumpReach * spring.pop,
    pumpOut: base.pumpOut * spring.pop,
    bailImpact: base.bailImpact * frame.impact * spring.impact * (1 - setup.shockWear * 0.001),
    airSpin: base.airSpin * frame.spin * geo.spin,
  };
}

type Handling = NonNullable<Bike['handling']>;

export function bikeHandling(base: Handling, setup?: Setup): Handling {
  if (!setup) return base;
  const frame = BIKES[setup.bike];
  return {
    ...base,
    travel: base.travel * frame.travel,
    rearTravel: base.travel * frame.rear,
    airAssist: base.airAssist * frame.assist,
    airSpin: base.airSpin * frame.spin * PARTS.geometry[setup.geometry].spin,
  };
}

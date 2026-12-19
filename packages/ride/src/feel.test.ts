import { describe, expect, it } from 'vitest';
import { chimeFreq, ContactSounds, mix, RiderSounds, thudGain } from './audio.ts';
import { Bike, NO_INPUT, STEP, type Controls } from './bike.ts';
import { Camera, focusY } from './camera.ts';
import { FEEL } from './feel.ts';
import { Fx, lineStrength, openSky } from './fx.ts';
import { Ground } from './ground.ts';
import { Audience } from './park-events.ts';
import { buildTrail } from './park.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH, Rush } from './rush.ts';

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
  it('in the air follows the ground more than the rider, so a jump is seen rising and falling on screen', () => {
    // The top of a 1.2 m hop over flat ground: how far the rider is above the camera's aim.
    const onScreen = (airFollow: number) => {
      const t = 4.85 / 9.81;
      const y = 4.85 * t - 4.905 * t * t;
      return y - focusY({ x: 14 * t, y, vx: 14, vy: 0, speed: 14, grounded: false }, 0, { ...FEEL, airFollow });
    };
    expect(focusY({ x: 0, y: 2, vx: 0, vy: 0, speed: 0, grounded: false }, 0)).toBeCloseTo(2 * (1 - FEEL.airFollow), 9);
    expect(focusY({ x: 0, y: 2, vx: 0, vy: 0, speed: 0, grounded: true }, 0)).toBeCloseTo(2, 9);
    expect(onScreen(FEEL.airFollow)).toBeGreaterThan(0.6);
    expect(onScreen(FEEL.airFollow)).toBeGreaterThan(2 * onScreen(0));
  });

  it('does not shake at rest, shakes on a kick, then calms down', () => {
    const cam = new Camera();
    cam.follow(0.1);
    expect(Math.hypot(cam.shake(0).x, cam.shake(0).y)).toBe(0);
    cam.kick(0.8);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
      cam.follow(1 / 60);
      const s = cam.shake(0);
      peak = Math.max(peak, Math.hypot(s.x, s.y));
    }
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(FEEL.shakeTrauma * 2 + 1e-9);
    for (let i = 0; i < 120; i++) cam.follow(1 / 60);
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

  it('throws roost outside a sliding turn without braking, mirrored with the line', () => {
    const b = new Bike(flat, undefined, 20, 14);
    ride(b, new Fx(b), 0.5);
    for (const side of [-1, 1]) {
      const rush = new Rush();
      rush.offset = side;
      rush.carve = side;
      rush.slip = 0.8;
      const fx = new Fx(b, rush);
      fx.update(0.1, b, false);
      const spray = fx.particles.filter(p => p.kind === 'scrub');
      expect(spray.some(p => side * p.offset < 1)).toBe(true);
      expect(spray.every(p => side * p.offset > 0 && side * p.offset <= 1)).toBe(true);
    }
  });

  it('flings ballistic grit with the rear wheel even when countersteering', () => {
    const b = new Bike(flat, undefined, 50, 18);
    ride(b, new Fx(b), 0.5);
    for (const side of [-1, 1]) {
      const rush = new Rush();
      rush.drift = side * 0.35;
      rush.carve = side;
      rush.slip = 0.9;
      const fx = new Fx(b, rush);
      fx.update(0.1, b, false);
      const stone = fx.particles.find(p => p.kind === 'grit')!;
      const { offset, vy } = stone;
      expect(offset * side).toBeGreaterThan(0);
      fx.update(0.05, b, false);
      expect(stone.offset * side).toBeGreaterThan(offset * side);
      expect(stone.vy).toBeLessThan(vy);
      const dust = fx.particles.find(p => p.kind === 'dust')!;
      expect(dust.size).toBeGreaterThan(stone.size);
    }
  });

  it('leaves sunlit motes drifting over a gap without a trail from airborne tyres', () => {
    const gap = new Ground([0, 800], [0, 0], [{ x0: 190, x1: 240 }]);
    for (const ground of [flat, gap]) {
      const b = new Bike(ground, undefined, 200, 18);
      b.y += 4;
      const rush = new Rush();
      rush.slip = rush.rough = 1;
      const fx = new Fx(b, rush);
      fx.update(0.1, b, false);
      if (ground === flat) {
        expect(fx.particles).toHaveLength(0);
        continue;
      }
      expect(fx.particles.every(p => p.kind === 'mote' && p.x > b.x)).toBe(true);
      const mote = fx.particles[0]!;
      const { offset, y } = mote;
      fx.update(0.1, b, false);
      expect(mote.offset).not.toBe(offset);
      expect(mote.y).toBeGreaterThan(y);
    }
  });

  it('throws a single burst at the crash site, not a tyre trail through recovery', () => {
    const b = new Bike(flat, undefined, 20, 14);
    ride(b, new Fx(b), 0.5);
    const rush = new Rush();
    const fx = new Fx(b, rush);
    rush.offset = -1.8;
    rush.slip = 1;
    rush.crash();
    fx.update(STEP, b, false);
    expect(fx.particles.some(p => p.kind === 'dust' && p.offset === rush.offset)).toBe(true);
    for (let i = 0; i < 120; i++) fx.update(STEP, b, false);
    expect(fx.particles).toHaveLength(0);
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

  it('separates grip loss from rough ground and cuts both sounds when the tyres stop rolling', () => {
    const rush = new Rush();
    rush.braking = 1;
    const sound = (surface: 'air' | 'dirt' = 'dirt', speed = 16) => mix({ speed, surface, brake: true, rush });
    const braking = sound();
    expect(braking.skid).toBe(0);
    expect(braking.chatter).toBe(0);
    for (const amount of [0.1, 0.35, 0.75, 1]) {
      const before = sound();
      rush.slip = amount;
      const slide = sound();
      expect(slide.skid).toBeGreaterThan(before.skid);
      expect(slide.chatter).toBe(before.chatter);
      rush.rough = amount;
      expect(sound().chatter).toBeGreaterThan(slide.chatter);
      expect(sound().skid).toBe(slide.skid);
    }
    expect(sound('air')).toMatchObject({ tyre: { gain: 0 }, skid: 0, chatter: 0 });
    const stopped = sound('dirt', 0);
    expect(stopped).toMatchObject({ tyre: { gain: 0 }, skid: 0, chatter: 0 });
    rush.crash();
    expect(sound()).toEqual(stopped);
  });

  it('only buzzes on a free-spinning coast; a locked wheel silences the rotor but still scrapes dirt', () => {
    const rush = new Rush();
    for (const speed of [3, 12, 22, 30]) {
      const sound = (wheelSpeed = speed) => mix({ speed, surface: 'dirt', brake: true, wheelSpeed, rush });
      rush.braking = 1;
      rush.coasting = false;
      expect(sound().hub).toBe(0);
      rush.coasting = true;
      expect(sound().hub).toBeGreaterThan(0);
      expect(sound().disc).toBeGreaterThan(0);
      expect(sound(0)).toMatchObject({ hub: 0, disc: 0 });
      expect(sound(0).gravel).toBeGreaterThan(0);
    }
  });

  it('hushes the whole scene at takeoff, lets wind back into a long flight and snaps back even after a short hop', () => {
    const rush = new Rush();
    rush.rough = rush.slip = rush.braking = rush.bank = rush.chatter = 1;
    rush.coasting = true;
    const trees = [{ x: 10, d: 2 }];
    for (const sky of [0, 1]) {
      const state = { speed: 22, brake: true, rush, stroke: 1, x: 10, trees, sky };
      const ground = mix({ ...state, surface: 'dirt' });
      const out = mix({ ...state, surface: 'dirt' });
      for (const flight of [STEP, 0.08, 0.7]) {
        const air = mix({ ...state, surface: 'air', airTime: flight }, FEEL, out);
        expect(air).toMatchObject({ dig: 0, hub: 0, gravel: 0, disc: 0, hydraulic: 0, skid: 0, chatter: 0, rattle: 0, tyre: { gain: 0 } });
        expect(air.wind.gain).toBeGreaterThan(0);
        if (flight < 0.1) {
          expect(air.wind.gain).toBeLessThan(ground.wind.gain / 3);
          expect(air.right.gain).toBeLessThan(ground.right.gain / 3);
        } else expect(air.wind.gain).toBeGreaterThan(ground.wind.gain / 2);
        expect(mix({ ...state, surface: 'dirt' }, FEEL, out)).toEqual(ground);
      }
    }
  });

  it('separates bank bite from skid and makes a loaded brake sing even at the same wheel speed', () => {
    const rush = new Rush();
    const sound = () => mix({ speed: 19, surface: 'dirt', brake: false, rush });
    for (const pressure of [0.25, 0.6, 1]) {
      rush.bank = rush.compression = 0;
      rush.braking = pressure;
      const flat = sound();
      rush.bank = pressure;
      const bank = sound();
      expect(bank.dig).toBeGreaterThan(flat.dig);
      expect(bank.skid).toBe(0);
      expect(bank.disc).toBeGreaterThan(flat.disc);
      rush.compression = pressure;
      expect(sound().dig).toBeGreaterThan(bank.dig);
      expect(sound().disc).toBeGreaterThan(bank.disc);
      rush.braking = 0;
      expect(sound().disc).toBe(0);
      expect(sound().dig).toBeGreaterThan(0);
    }
  });

  it('distinguishes loose grit, hollow roots, rut rumble and hard slab; bumps kick the chain without a skid', () => {
    const rush = new Rush();
    const sound = (tread: Rush['tread']) => {
      rush.tread = tread;
      return mix({ speed: 17, surface: 'dirt', brake: false, rush });
    };
    const packed = sound('hardpack');
    expect(sound('marbles').gravel).toBeGreaterThan(packed.gravel);
    expect(sound('blown').gravel).toBeGreaterThan(packed.gravel);
    expect(sound('roots').tyre.q).toBeGreaterThan(packed.tyre.q);
    expect(sound('rut').tyre.freq).toBeLessThan(packed.tyre.freq);
    for (const vibration of [0.3, 0.65, 1]) {
      rush.chatter = vibration;
      const bumps = sound('bumps');
      expect(bumps.rattle).toBeGreaterThan(packed.rattle);
      expect(bumps.chatter).toBeGreaterThan(packed.chatter);
      expect(bumps.skid).toBe(0);
      const slab = sound('slab');
      expect(slab.tyre.freq).toBeGreaterThan(packed.tyre.freq);
      expect(slab.gravel).toBe(0);
      expect(slab.chatter).toBeGreaterThan(0);
    }
  });

  it('rattles under load but only hisses on compression and clunks once per deep stroke', () => {
    const rush = new Rush();
    for (const dt of [STEP, 1 / 30, 0.1]) {
      const contact = new ContactSounds();
      const sample = (load: number) => {
        rush.compression = load;
        contact.update(rush, dt);
        return mix({ speed: 18, surface: 'dirt', brake: false, rush, stroke: contact.stroke });
      };
      const easy = sample(0);
      const hit = sample(1);
      expect(hit.rattle).toBeGreaterThan(easy.rattle);
      expect(hit.hydraulic).toBeGreaterThan(0);
      expect(contact.bottom).toBe(true);
      expect(sample(1).hydraulic).toBe(0);
      expect(contact.bottom).toBe(false);
      expect(sample(0.8).hydraulic).toBe(0);
      sample(1);
      expect(contact.bottom).toBe(false);
      sample(0.3);
      contact.update(rush, dt, 1);
      expect(contact.bottom).toBe(true);
      sample(1);
      expect(contact.bottom).toBe(false);
    }
  });

  it('gives one bite on regaining grip, never on a jump or remount', () => {
    const rush = new Rush();
    const contact = new ContactSounds();
    for (const peak of [0.55, 0.8, 1]) {
      const slip = (amount: number) => {
        rush.slip = amount;
        contact.update(rush, STEP);
        return contact.bite;
      };
      expect(slip(peak)).toBe(0);
      expect(slip(0.25)).toBe(0);
      expect(slip(0.05)).toBe(peak);
      expect(slip(0)).toBe(0);
      slip(peak);
      contact.update(null, STEP);
      expect(slip(0)).toBe(0);
      slip(peak);
      rush.crash();
      contact.update(rush, STEP);
      rush.wipeout = 0;
      rush.remount();
      expect(slip(0)).toBe(0);
    }
  });

  it('breathes harder and faster with sustained effort, without retriggering on a paused frame', () => {
    for (const fps of [10, 30, 60]) {
      const rider = new RiderSounds(), hits = new ContactSounds(), rush = new Rush();
      let before = 0, after = 0, initial = 0;
      for (let i = 1; i <= 24 * fps; i++) {
        const t = i / fps;
        rider.update(t, rush, 20, true, -1, hits);
        if (t === 3) initial = rider.effort;
        if (rider.breath) {
          if (t <= 12) before++;
          else after++;
          rider.update(t, rush, 20, true, -1, hits);
          expect(rider.breath).toBe(false);
        }
      }
      expect(initial).toBeGreaterThan(0);
      expect(rider.effort).toBeGreaterThan(initial);
      expect(before).toBeGreaterThan(0);
      expect(after).toBeGreaterThan(before);
    }
  });

  it('exhales once on a save, not on leaving the dirt or returning after a crash', () => {
    for (const event of ['save', 'jump', 'crash']) {
      const rider = new RiderSounds(), hits = new ContactSounds(), rush = new Rush();
      rider.update(1, rush, 16, true, 0.2, hits);
      expect(rider.brush).toBe(true);
      expect(rider.relief).toBe(false);
      if (event === 'crash') rush.crash();
      rider.update(1.1, rush, 16, event !== 'jump', 0, hits);
      rush.wipeout = 0;
      rider.update(1.2, rush, 16, true, -0.5, hits);
      expect(rider.relief).toBe(event === 'save');
      rider.update(4, rush, 16, true, -0.5, hits);
      expect(rider.relief).toBe(false);
    }
  });

  it('reserves the grunt for a deep stroke and catches a big slide with a separate exhale', () => {
    const rider = new RiderSounds(), hits = new ContactSounds(), rush = new Rush();
    for (const [i, travel] of [0.5, 1, 1, 0, 1].entries()) {
      hits.update(rush, STEP, travel);
      rider.update((i + 1) * STEP, rush, 16, true, -1, hits);
      expect(rider.grunt).toBe(i === 1);
    }
    rush.slip = 0.85;
    hits.update(rush, STEP);
    rider.update(2, rush, 16, true, -1, hits);
    expect(rider.relief).toBe(false);
    rush.slip = 0;
    hits.update(rush, STEP);
    rider.update(2.1, rush, 16, true, -1, hits);
    expect(rider.relief).toBe(true);
  });

  it('times one shutter with a send, not a roll, a distant jump or a seek into the same shot', () => {
    const course = buildTrail(A_LINE_RUSH);
    const run = Run.solo(course);
    const photo = new Audience(course);
    const lip = course.features.findLast(f => f.lip !== undefined)!.lip!;
    const frame = (x: number, time: number, air: number) => {
      run.bike.x = x;
      run.bike.time = time;
      run.bike.airTime = air;
      photo.update(run);
      return photo.shutter;
    };
    expect(frame(lip - 15, 1, 0)).toBe(false);
    expect(frame(lip - 13, 1.1, 0.4)).toBe(false);
    expect(frame(lip + 6, 2, 0)).toBe(false);
    const roll = photo.response;
    expect(frame(lip + 6, 2.4, 0.4)).toBe(true);
    expect(photo.response).toBeGreaterThan(roll);
    expect(frame(lip + 8, 2.5, 0.5)).toBe(false);
    expect(frame(lip + 6, 2.4, 0.4)).toBe(false);
    expect(frame(lip, 2, 0)).toBe(false);
    expect(frame(lip + 6, 2.4, 0.4)).toBe(true);
    run.rush!.crash();
    expect(frame(lip + 7, 2.5, 0.5)).toBe(false);
    expect(photo.response).toBe(0);
  });

  it('opens the wind on exposed chutes and sweeps only past nearby trunks on their own side', () => {
    const rush = new Rush();
    const trees = [{ x: 12, d: -3 }, { x: 50, d: -3 }, { x: 50, d: 3 }, { x: 75, d: 3 }];
    const sound = (x: number, speed = 20) => mix({ x, trees, rush, surface: 'dirt', speed, brake: false, sky: openSky(flat, x) });
    const forest = sound(50);
    for (const x of [116, 410, 570]) {
      expect(sound(x).wind.gain).toBeGreaterThan(forest.wind.gain);
      expect(sound(x).wind.freq).toBeGreaterThan(forest.wind.freq);
      expect(sound(x).left.gain + sound(x).right.gain).toBe(0);
    }
    expect(sound(50, 5).left.gain).toBe(0);
    expect(sound(75).left.gain).toBe(0);
    expect(sound(75).right.gain).toBeGreaterThan(sound(74).right.gain);
    expect(sound(74).right.freq).toBeGreaterThan(sound(76).right.freq);
    for (const side of [-1, 1]) {
      rush.offset = side;
      const pass = sound(50);
      expect((pass.right.gain - pass.left.gain) * side).toBeGreaterThan(0);
    }
    rush.crash();
    expect(sound(50)).toMatchObject({ left: { gain: 0 }, right: { gain: 0 }, wind: { gain: 0 } });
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

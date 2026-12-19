import { expect, it } from 'vitest';
import { assist } from './assist.ts';
import { DEFAULT_RIDE } from './mountain.ts';
import { NO_INPUT, STEP, type Controls } from './bike.ts';
import { Digest } from './digest.ts';
import type { Furniture } from './freestyle.ts';
import { Ground } from './ground.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH } from './rush.ts';
import { NO_TRICKS, TrickTracker, tricksFromKeys } from './tricks.ts';

function air(t: TrickTracker, frames: number, c: Controls = NO_INPUT) {
  for (let i = 0; i < frames; i++) t.update(STEP, c.tricks, 1 + i * STEP, c);
}

it('a deeper directional whip needs more time to return; reversing the bars catches either side sooner', () => {
  for (const steer of [-1, 1] as const) {
    const push = { ...NO_INPUT, steer, tricks: { ...NO_TRICKS, whip: true } };
    const throwTail = (frames: number) => {
      const t = new TrickTracker();
      air(t, frames, push);
      return t;
    };
    const shallow = throwTail(18);
    const deep = throwTail(40);
    const caught = throwTail(40);
    expect(steer * deep.pose!.whip!).toBeGreaterThan(steer * shallow.pose!.whip!);
    const crossed = throwTail(40);
    expect(crossed.finish().botched).toBe('tap');
    expect(crossed.crossed * steer).toBeGreaterThan(0.9);
    air(shallow, 34);
    air(deep, 34);
    air(caught, 22, { ...push, steer: steer === 1 ? -1 : 1 });
    expect(deep.risky).toBe(true);
    expect(caught.risky).toBe(false);
    const small = shallow.finish();
    expect(small.names).toEqual(['whip']);
    const big = caught.finish();
    expect(big.points).toBeGreaterThan(small.points);
    expect(big.style!.moves[0]!.dir).toBe(steer);
  }
});

it('left and right one-foot kicks have distinct poses and replay state, unlike no-foot and neutral can-can', () => {
  const kick = (steer: -1 | 0 | 1, brake = false) => {
    const t = new TrickTracker();
    air(t, 5, { ...NO_INPUT, brake, steer, tricks: { ...NO_TRICKS, kick: true } });
    return t;
  };
  const l = kick(-1), r = kick(1);
  expect(l.pose).toMatchObject({ foot: 'one', dir: -1 });
  expect(r.pose).toMatchObject({ foot: 'one', dir: 1 });
  expect(l.digest(new Digest()).hex()).not.toBe(r.digest(new Digest()).hex());
  expect(kick(0).pose?.foot).toBe('can-can');
  expect(kick(0, true).pose?.foot).toBe('none');
});

it('held extensions pay for time under tension; a tap can finish during a hold, but neither banks through a late release', () => {
  for (const key of ['KeyT', 'KeyY', 'KeyW']) {
    const hit = (steer: -1 | 0 | 1, rest: number) => {
      const t = new TrickTracker();
      air(t, 1, { ...NO_INPUT, steer, tricks: tricksFromKeys(new Set([key, 'KeyX'])) });
      air(t, 65, { ...NO_INPUT, steer, tricks: tricksFromKeys(new Set([key])) });
      air(t, rest);
      return t.finish();
    };
    const plain = hit(0, 45), tweaked = hit(1, 45);
    expect(tweaked.names).toHaveLength(2);
    expect(tweaked.botched).toBeNull();
    expect(tweaked.points).toBeGreaterThan(plain.points);
    expect(hit(-1, 6).botched).toBe('hold');
  }
});

it('half turns change stance on contact, persist over a straight hop and can be linked or reversed', () => {
  for (const steer of [-1, 1] as const) {
    const q = { ...NO_INPUT, spin: true, steer };
    const t = new TrickTracker();
    air(t, 55, q);
    expect(t.yaw).toBeCloseTo(steer * Math.PI);
    expect(t.finish().style?.moves[0]?.name).toBe('180');
    expect(t.fakie).toBe(true);
    t.finish();
    expect(t.fakie).toBe(true);
    air(t, 55, q);
    expect(t.finish().style?.fakie).toBe(true);
    expect(t.fakie).toBe(false);
    air(t, 1, q);
    air(t, 1);
    air(t, 100, q);
    expect(t.finish().style?.moves[0]?.name).toBe('360');
    expect(t.fakie).toBe(false);
    air(t, 20, q);
    expect(t.finish().botched).toBe('hold');
    air(t, 55, q);
    t.finish();
    t.reset();
    expect(t.yaw).toBe(0);
  }
});

function flat(furniture: Furniture[] = []) {
  return Run.solo({ ground: new Ground([0, 100], [0, 0]), plan: new Plan(100, [], 1), features: [], checkpoints: [2],
    stretches: [], trail: A_LINE_RUSH, furniture });
}

it('uses the fork at the trailing end on first contact after a 180 in either direction', () => {
  for (const steer of [-1, 1] as const) {
    const b = flat().bike;
    air(b.jumpTricks, 55, { ...NO_INPUT, spin: true, steer });
    b.angle = 0.15;
    b.y = b.tuning.wheelRadius + b.tuning.wheelDrop + 0.04;
    b.step(NO_INPUT);
    expect(b.frontOn).toBe(true);
    expect(b.rearOn).toBe(false);
    expect(b.frontPitch).toBeLessThan(0);
  }
});

it('leaves a grind to the rider and only counts the best crossing after a jam remount', () => {
  const course = flat([{ kind: 'rail', x0: 6, x1: 21, d: 0.85 }]).course;
  const run = new Run(course, undefined, 2, 12, false, { activity: { kind: 'jam', trail: 'jam' } });
  const f = run.freestyle;
  const options = { ...DEFAULT_RIDE, line: true };
  for (let pass = 1; pass <= 3; pass++) {
    run.bike.respawn(2, 12);
    run.rush!.remount();
    run.rush!.offset = 0.85;
    f.reset();
    for (let i = 0; i < 300 && run.bike.x < 23; i++) {
      const c = { ...NO_INPUT, pedal: true, steer: f.balance > 0.1 ? -1 as const : 0 as const };
      if (f.on) expect(assist(run, { ...c }, options).steer).toBe(c.steer);
      run.step(c);
    }
    expect(f.seq).toBe(pass);
    expect(f.total).toBe(f.banks[0]!.points);
  }
});

it('only confirmed clean jumps bank, once; repeating a move after remount pays less than switching feet', () => {
  const run = flat();
  const f = run.freestyle;
  const toss = (steer: -1 | 1, start: number) => {
    const b = run.bike;
    b.respawn(2, 12);
    f.reset();
    b.vy = 9;
    const before = f.total;
    const c = { ...NO_INPUT, steer, tricks: { ...NO_TRICKS, kick: true } };
    for (let i = 0; i < 180; i++) {
      run.step(i === start ? c : NO_INPUT);
      if (b.landingPending) expect(f.total).toBe(before);
    }
    return f.total - before;
  };
  const first = toss(-1, 25);
  expect(first).toBeGreaterThan(0);
  expect(f.last!.names).toEqual(['ONE FOOT']);
  expect(f.last!.takeoffX).toBeGreaterThanOrEqual(2);
  expect(f.last!.takeoffX).toBeLessThan(f.last!.x);
  expect(toss(-1, 25)).toBeLessThan(first);
  expect(toss(1, 25)).toBe(first);
  expect(toss(1, 87)).toBe(0);
  expect(f.seq).toBe(3);
});

it('only a complete balanced crossing pays, not a parallel line or a slide off either edge', () => {
  for (const kind of ['rail', 'skinny'] as const) {
    const ride = (offset: number, force?: -1 | 1) => {
      const run = flat([{ kind, x0: 6, x1: 21, d: 0 }]);
      run.rush!.offset = offset;
      const f = run.freestyle;
      for (let i = 0; i < 300 && run.bike.x < 23 && !run.crashes; i++) {
        const steer = f.on ? force ?? (f.balance > 0.1 ? -1 : f.balance < -0.1 ? 1 : 0) : 0;
        run.step({ ...NO_INPUT, pedal: true, steer });
        if (run.bike.x < 21) expect(f.total).toBe(0);
      }
      return f;
    };
    const clear = ride(0);
    expect(clear.last?.names).toEqual([kind === 'rail' ? 'GRIND' : 'SKINNY']);
    expect(clear.total).toBeGreaterThan(0);
    expect(clear.lift).toBe(0);
    for (const side of [-1, 1] as const) {
      expect(ride(side * 0.7).total).toBe(0);
      expect(ride(0, side).total).toBe(0);
    }
  }
});

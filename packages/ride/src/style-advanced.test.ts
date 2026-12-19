import { expect, it } from 'vitest';
import { NO_INPUT, STEP, type Controls } from './bike.ts';
import { contestCourse, Festival } from './festivals.ts';
import { Ground } from './ground.ts';
import { Plan } from './plan.ts';
import { Run } from './run.ts';
import { A_LINE_RUSH } from './rush.ts';
import { StyleBook } from './style-book.ts';
import { NO_TRICKS, TrickTracker } from './tricks.ts';

function flat() {
  const r = Run.solo({ ground: new Ground([0, 120], [0, 0]), plan: new Plan(120, [], 1), features: [], checkpoints: [2], stretches: [], trail: A_LINE_RUSH });
  for (let i = 0; i < 30; i++) r.step();
  return r;
}

it('a rising scrub flies lower on either side, and the opposite rotation pays more', () => {
  const fly = (dir: number) => {
    const r = flat(), b = r.bike;
    b.vy = 11;
    for (let i = 0; i < 180; i++) {
      const out = b.airTime >= 0.16 && b.airTime < 0.36;
      r.step({ ...NO_INPUT, steer: out ? dir : b.airTime >= 0.36 && b.airTime < 0.5 ? -dir : 0,
        tricks: { ...NO_TRICKS, whip: out } });
    }
    return r;
  };
  const plain = fly(0), left = fly(-1), right = fly(1);
  for (const r of [left, right]) {
    expect(r.freestyle.last?.names).toEqual(['SCRUB WHIP']);
    expect(r.bike.last!.height).toBeLessThan(plain.bike.last!.height);
    expect(r.bike.last!.airTime).toBeLessThan(plain.bike.last!.airTime);
  }
  expect(left.freestyle.total).toBeGreaterThan(right.freestyle.total);
});

it('transfers only from a committed pose, with a bonus only for completing both', () => {
  const blend = (breakTicks: number, first: number) => {
    const t = new TrickTracker();
    const feed = (frames: number, key?: 'table' | 'superman') => {
      const input = key ? { ...NO_TRICKS, [key]: true } : NO_TRICKS;
      for (let i = 0; i < frames; i++) t.update(STEP, input, 1, NO_INPUT);
    };
    feed(first, 'table');
    feed(breakTicks);
    feed(40, 'superman');
    const from = t.pose?.from?.id;
    feed(40);
    return { from, result: t.finish() };
  };
  const direct = blend(0, 40);
  expect(direct.from).toBe('table');
  expect(direct.result.points).toBeGreaterThan(blend(1, 40).result.points);
  expect(blend(0, 5).from).toBeUndefined();
  expect(direct.result.style?.moves[1]?.transition).toBe(true);
});

it('only a loaded flat hop can start its rotation on release, and two taps land forward', () => {
  for (const turns of [0, 1, 2]) {
    const r = flat();
    for (let i = 0; i < 48; i++) r.step({ ...NO_INPUT, pump: true });
    for (let i = 0; i < 135; i++) r.step({ ...NO_INPUT, spin: (i < 6 && turns > 0) || (i === 11 && turns === 2) });
    expect(r.crashes).toBe(0);
    expect(r.bike.jumpTricks.fakie).toBe(turns === 1);
    expect(r.freestyle.last?.names ?? []).toEqual(turns ? [`BUNNY HOP ${turns * 180}`] : []);
  }
});

it('links two hops only while the front stays off the ground, and banks a brief rear tap on the first', () => {
  for (const keepUp of [true, false]) {
    const r = flat(), b = r.bike;
    for (let i = 0; i < 48; i++) r.step({ ...NO_INPUT, pump: true });
    let rideAway = 0;
    for (let i = 0; i < 300; i++) {
      const first = !rideAway && !b.grounded;
      r.step({ ...NO_INPUT, pump: rideAway > 48 && rideAway < 88,
        spin: i < 6 || i === 11 || (rideAway >= 88 && rideAway < 94) || rideAway === 99,
        lean: (first && b.vy < -2) || (keepUp && rideAway > 0 && rideAway < 88) ? -1 : 0,
        rear: first && b.vy < -4 });
      if (rideAway || (first && b.grounded)) rideAway++;
    }
    const banks = r.freestyle.banks;
    expect(banks[0]?.names).toEqual(['BUNNY HOP 360', 'REAR TAP']);
    expect(banks[1]?.names).toEqual(keepUp ? ['MANUAL LINK', 'BUNNY HOP 360'] : ['BUNNY HOP 360']);
    expect(banks[1]?.linked).toBe(keepUp ? 0 : undefined);
  }
});

it('distinguishes a centred endo from a recovered pivot on either side', () => {
  for (const steer of [0, -1, 1]) {
    const r = flat();
    let ticks = 0;
    for (let i = 0; i < 150; i++) {
      const swing = r.rush!.handling.stoppie && ticks++ < 15;
      r.step({ ...NO_INPUT, front: i < 70, steer: swing ? steer : 0 });
    }
    expect(r.freestyle.last?.names).toEqual([steer ? 'NOSE PIVOT' : 'ENDO']);
    expect(r.bike.jumpTricks.pivot).toBe(0);
  }
});

it('banks a laid-over flip with an inverted extension and only calls the twisting version a cork', () => {
  for (const spin of [false, true]) {
    const r = Run.solo(contestCourse('best-trick')), b = r.bike;
    while (!r.over && b.time < 12) {
      const t = b.airTime;
      r.step({ ...NO_INPUT, pedal: true, lean: t > 0 && b.airRot < 4.45 ? -1 : 0,
        rear: spin && t > 0.95, front: !spin && t > 0.95, steer: t > 0.2 && t < 0.86 ? -0.8 : 0,
        spin: spin && t > 0.35 && t < 0.38, tricks: { ...NO_TRICKS, superman: t > 0.28 && t < 0.78 } });
    }
    expect(r.freestyle.last?.names).toEqual(spin ? ['SUPERMAN', '180', 'EXTENDED CORK BACKFLIP'] : ['SUPERMAN', 'EXTENDED OFF-AXIS BACKFLIP']);
    expect(b.jumpTricks.cork).toBe(0);
  }
});

function routine(kind: 'best-trick' | 'slopestyle', combo: boolean, beforeFinish = false) {
  const r = Run.solo(contestCourse(kind)), b = r.bike;
  while (!r.over && b.time < 45 && !(beforeFinish && r.freestyle.seq)) {
    const c: Controls = { ...NO_INPUT, pedal: true, lean: b.vy < 0 && b.airTime > 0.2 && b.angle > -0.32 ? 1 : 0,
      tricks: { ...NO_TRICKS, whip: b.airTime > 0.17 && b.airTime < 0.2, barspin: combo && b.airTime > 0.66 && b.airTime < 0.69 } };
    r.step(c);
  }
  return r;
}

it('shows independent scorecard marks which add up to the judged total', () => {
  const result = new Festival('slopestyle').finish(routine('slopestyle', false));
  let sum = 0;
  for (const name of ['Amplitude', 'Smoothness', 'Variety', 'Precision', 'Difficulty']) {
    const mark = Number(result.match(new RegExp(`${name} ([0-9]+)/20`))?.[1]);
    expect(mark).toBeGreaterThanOrEqual(0);
    expect(mark).toBeLessThanOrEqual(20);
    sum += mark;
  }
  expect(sum).toBeGreaterThan(0);
  expect(result).toContain(`Best ${sum}/100`);
});

it('saves only completed combinations, deduplicating repeated rides without losing their names', () => {
  const data = new Map<string, string>();
  const store = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
  const book = new StyleBook(store);
  book.capture(routine('best-trick', false));
  book.capture(routine('best-trick', true, true));
  expect(book.entries).toHaveLength(0);
  const r = routine('best-trick', true);
  book.capture(r);
  book.name(book.entries[0]!, ' Sidewinder ');
  book.capture(r);
  const reopened = new StyleBook(store);
  expect(reopened.entries).toEqual([{ name: 'Sidewinder', line: 'R WHIP + R BARSPIN', points: r.freestyle.total }]);
  reopened.remove(reopened.entries[0]!);
  expect(new StyleBook(store).entries).toHaveLength(0);
});

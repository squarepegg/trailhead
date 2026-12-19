import { expect, it } from 'vitest';
import type { Heat } from '../rooms/wire.ts';
import { NO_INPUT, type Controls } from './bike.ts';
import { REVIEWED } from './gallery.ts';
import { DOWNHILL } from './park.ts';
import { invitation, inviteLink } from './room-client.ts';
import { roomCourse, roomRide, validRoomRide } from './room-course.ts';
import { Following, landedMove, syncBoard, weekendBoard } from './room-game.ts';
import { Field, snapshot } from './room-riders.ts';
import { Run } from './run.ts';

function heat(): Heat {
  return { id: 1, mode: 'sync', startAt: 1000, leader: 'a', trail: 'bike', weekend: 'Alpine',
    riders: ['a', 'b', 'c'].map(id => ({ id, name: id, role: 'ride' })), tricks: [], results: [] };
}

it('invites carry a room capability, never local repo selection, credentials, tuning or a foreign server', () => {
  for (const key of ['a'.repeat(22), '_-'.repeat(11), '0'.repeat(22)]) {
    const link = inviteLink('https://me:pw@game.test/ride/?repo=private&tune#trail=secret', key);
    expect(link).toBe(`https://game.test/ride/#room=${key}`);
    expect(invitation(link)).toBe(key);
    for (const bad of [key + '&tune', key.slice(1), key + 'x', key + '#trail=test', 'https://bad.example/', '']) {
      expect(invitation('#room=' + bad)).toBeUndefined();
    }
  }
});

it('a room recording rebuilds the locked course from its own snapshot, never a later edit or a partial start', () => {
  for (const source of REVIEWED) {
    const design = structuredClone(source);
    const a = roomRide('custom', design);
    const course = roomCourse(a);
    design.pieces[0]!.grade = 0;
    expect(roomCourse(JSON.parse(JSON.stringify(a))).ground).toEqual(course.ground);
    expect(validRoomRide({ ...a, blueprint: { ...design, start: 0 } })).toBe(false);
    expect(validRoomRide({ ...a, trail: DOWNHILL[0]!.id })).toBe(false);
    expect(validRoomRide({ ...a, condition: 'rain' })).toBe(false);
  }
  for (const invalid of ['custom', 'repo', 'javascript:foo', 'a-line']) expect(() => roomCourse({ kind: 'room', trail: invalid })).toThrow();
});

it('replicas interpolate flips the short way, snap on respawn, switch through all riders and expire stale signals', () => {
  const h = heat(), course = roomCourse(roomRide(h.trail));
  const camera = Run.solo(course), field = new Field();
  const p = snapshot(camera);
  for (const [i, { id }] of h.riders.entries()) {
    field.receive(h, course, id, { ...p, x: 10 + i, angle: Math.PI - 0.1 }, 0);
    field.receive(h, course, id, { ...p, x: 12 + i, angle: -Math.PI + 0.1, time: 0.1 }, 100);
  }
  for (const x of [11, 12, 13, 11]) {
    field.update(150, camera);
    expect(camera.bike.x).toBe(x);
    expect(camera.bike.angle).toBeCloseTo(Math.PI);
    field.cycle(1);
  }
  field.receive(h, course, 'b', { ...p, time: 1, x: 2, crashes: 1 }, 200);
  field.update(200, camera);
  expect(camera.bike.x).toBe(2);
  field.update(2201, camera);
  expect(field.visible).toEqual([]);
});

it('scores only new on-line metres despite respawns, passing, signal loss and a late return to the line', () => {
  const course = roomCourse(roomRide('bike'));
  const leader = Run.solo(course), rider = Run.solo(course);
  for (const repeats of [0, 1, 10]) {
    const follow = new Following();
    const at = (portion: number, gap: number, offset: number, lost = false) => {
      rider.bike.x = 2 + portion * (rider.finishX - 2);
      leader.bike.x = rider.bike.x + gap;
      leader.rush!.offset = offset;
      follow.track(rider, lost ? undefined : leader);
    };
    at(0.25, 10, 1);
    at(0.35, 16, 0);
    at(0.45, -2, 0);
    at(0.55, 8, 1.01);
    at(0.65, 8, 0, true);
    for (let i = 0; i < repeats; i++) { at(0, 1, 0); at(0.65, 1, 0); }
    at(1, 2, 0);
    expect(follow.score).toBe(60);
  }
});

it('ends the room show jump on the first crash but remounts on an ordinary party lap', () => {
  for (const trail of ['bike', DOWNHILL[0]!.id]) {
    const r = Run.solo(roomCourse(roomRide(trail)));
    const braking = { ...NO_INPUT, brake: true };
    for (let i = 0; i < 1200 && (!r.crashes || r.rush!.wipeout); i++) r.step(braking);
    expect(r.crashes).toBe(1);
    expect(r.over).toBe(trail === 'bike');
    expect(r.dead).toBe(trail === 'bike');
  }
});

it('matches clean real show-jump moves once per opponent, with shared-clock and distance cutoffs', () => {
  const r = Run.solo(roomCourse(roomRide('bike')));
  const c: Controls = { ...NO_INPUT, pedal: true };
  while (!r.over && r.bike.time < 30) {
    const b = r.bike;
    c.lean = b.vy < 0 && b.airTime > 0.2 && b.angle > -0.32 ? 1 : 0;
    c.tricks = b.airTime > 0.17 && b.airTime < 0.2 ? { ...NO_INPUT.tricks, barspin: true } : NO_INPUT.tricks;
    r.step(c);
  }
  const bank = r.freestyle.banks[0]!;
  expect(landedMove(r, bank)).toBe('BARSPIN');
  expect(landedMove(r, { ...bank, takeoffX: 0 })).toBeUndefined();
  for (const dt of [0, 800, 801]) for (const dx of [0, 10, 11]) {
    const h = heat();
    const first = { id: 'a', x: 100, move: 'BARSPIN', at: 2000, time: 1 };
    h.tricks = [first, { ...first, id: 'b', move: 'WHIP' }, { ...first, id: 'b', at: 2000 + dt, x: 100 + dx },
      { ...first, id: 'b', at: 2000 + dt, x: 100 + dx }];
    const scores = syncBoard(h);
    expect(scores.get('a') ?? 0).toBe(dt <= 800 && dx <= 10 ? 1 : 0);
    expect(scores.get('b')).toEqual(scores.get('a'));
  }
});

it('ranks tied weekend finishers equally and separates named series, dates and DNFs', () => {
  const stage = heat();
  stage.mode = 'weekend';
  stage.date = '2027-01-02';
  stage.results = stage.riders.map(({ id }) => ({ id, time: 20, dead: id === 'b', crashes: 0, score: 0, follow: 0 }));
  const series = weekendBoard([stage, { ...stage, date: '2027-02-06' }, { ...stage, weekend: 'Other' }, { ...stage, mode: 'party' }], stage);
  expect(series.stages).toBe(1);
  expect(series.rows.map(r => [r.name, r.points, r.wins])).toEqual([['a', 3, 1], ['c', 3, 1], ['b', 0, 0]]);
});

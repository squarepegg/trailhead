import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { roomServer } from './server.ts';
import type { Action, Pose, ServerMessage } from './wire.ts';

let server: Server;
let base: string, dist: string, clock: number;
beforeEach(async () => {
  dist = await mkdtemp(join(await realpath(tmpdir()), 'trailhead-'));
  clock = Date.UTC(2026, 10, 1);
  server = roomServer({ dist, now: () => clock }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
  await rm(dist, { recursive: true });
});

function post(path: string, data: unknown, origin = base) {
  return fetch(`${base}/rooms/${path}`, { method: 'POST', body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json', Origin: origin } });
}

async function enter(name: string, room?: string) {
  const response = await post('join', { name, room });
  expect(response.status).toBe(200);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function next(): Promise<ServerMessage> {
    while (!buffer.includes('\n')) {
      const { value, done } = await reader.read();
      if (done) throw new Error('Room closed');
      buffer += value;
    }
    const cut = buffer.indexOf('\n');
    const message = JSON.parse(buffer.slice(0, cut));
    buffer = buffer.slice(cut + 1);
    return message;
  }
  const welcome = await next();
  if (welcome.type !== 'welcome') throw new Error('Missing welcome');
  return {
    ...welcome, next,
    disconnect: () => reader.cancel(),
    async action(action: Action) { return (await post('send', { token: welcome.token, action })).status; },
    async update() {
      const message = await next();
      if (message.type !== 'state') throw new Error(`Expected a state update instead of ${message.type}`);
      return message.state;
    },
  };
}

const pose: Pose = { x: 30, y: -7, angle: 0, vx: 17, vy: -1, time: 1.3, ext: 1, offset: 0, heading: 0, carve: 0,
  whip: 0, drift: 0, weight: 0, bank: 0, yaw: 0, crashes: 0, wipeout: 0, grounded: false, trick: { id: 'whip', p: 0.25, scrub: true } };
const finish = { time: 41.25, dead: false, crashes: 1, score: 500, follow: 0 };

test('a disconnected host loses control, its successor inherits the room, and the last leave retires the link', async () => {
  const host = await enter('Host');
  const guest = await enter('Guest', host.room);
  expect(JSON.stringify(guest.state)).not.toContain(host.token);
  expect(await guest.action({ type: 'start' })).toBe(403);
  await host.disconnect();
  expect((await guest.update()).host).toBe(guest.id);
  expect(await host.action({ type: 'start' })).toBe(403);
  expect(await guest.action({ type: 'start' })).toBe(204);
  expect((await guest.update()).heat?.riders.map(m => m.id)).toEqual([guest.id]);
  expect(await guest.action({ type: 'leave' })).toBe(204);
  expect((await post('join', { name: 'Returning', room: host.room })).status).toBe(404);
});

test('concurrent editors converge on one revision; a malformed or practice-only design cannot consume a revision', async () => {
  const a = await enter('Builder A');
  const b = await enter('Builder B', a.room);
  await a.update();
  const blueprint = { version: 1, name: 'Shared', pieces: [{ kind: 'logs', grade: 10, decor: [] }] } as const;
  for (const bad of [{ ...blueprint, start: 0 }, { ...blueprint, pieces: [] }, { ...blueprint, extra: 'untrusted' }]) {
    expect((await post('send', { token: a.token, action: { type: 'edit', revision: 0, blueprint: bad } })).status).toBe(400);
  }
  const statuses = await Promise.all([a, b].map((peer, i) => post('send', { token: peer.token,
    action: { type: 'edit', revision: 0, blueprint: { ...blueprint, name: `Jump ${i}` } } }).then(r => r.status)));
  expect([...statuses].sort()).toEqual([204, 409]);
  const state = await a.update();
  expect(await b.update()).toEqual(state);
  expect(state).toMatchObject({ revision: 1, blueprint: { name: `Jump ${statuses.indexOf(204)}` } });
  expect(await a.action({ type: 'config', config: { ...state.config, trail: 'custom' } })).toBe(204);
  expect(await a.action({ type: 'start' })).toBe(204);
  expect(await b.action({ type: 'edit', revision: 1, blueprint: state.blueprint! })).toBe(409);
});

test('live snapshots stay in the room, only racers can send, and reordering cannot rewind the field', async () => {
  const rider = await enter('Racer');
  const other = await enter('Other');
  const spectator = await enter('Fan', rider.room);
  await spectator.action({ type: 'role', role: 'watch' });
  await spectator.update();
  await rider.action({ type: 'start' });
  const heat = (await spectator.update()).heat!;
  clock = heat.startAt;
  const packet = { type: 'pose', heat: heat.id, seq: 2, pose } as const;
  expect(await spectator.action(packet)).toBe(403);
  for (const key of Object.keys(pose)) {
    expect((await post('send', { token: rider.token, action: { ...packet, pose: { ...pose, [key]: 'bad' } } })).status).toBe(400);
  }
  expect(await rider.action(packet)).toBe(204);
  await rider.action({ ...packet, seq: 1, pose: { ...pose, x: 1 } });
  const from = { id: 'hands', dir: -1, tweak: 0.7 } as const;
  const transition = { ...pose, x: 45, trick: { id: 'table', p: 0.4, from } } as const;
  for (const bad of [null, { ...from, id: 'whip' }, { ...from, dir: 8 }, { ...from, extra: {} }]) {
    const altered = { ...transition, trick: { ...transition.trick, from: bad } };
    expect((await post('send', { token: rider.token, action: { ...packet, seq: 3, pose: altered } })).status).toBe(400);
  }
  expect(await rider.action({ ...packet, seq: 3, pose: transition })).toBe(204);
  for (const frame of [pose, transition]) expect(await spectator.next()).toMatchObject({ type: 'pose', id: rider.id, pose: frame });
  await other.action({ type: 'start' });
  expect((await other.update()).heat!.riders.map(m => m.id)).toEqual([other.id]);
});

test('weekend results are single-entry, survive departure, and never accept a delayed finish from another stage', async () => {
  const host = await enter('Director');
  const guest = await enter('Rider', host.room);
  const config = { ...host.state.config, mode: 'weekend', date: '2026-11-08' } as const;
  expect(await host.action({ type: 'config', config: { ...config, date: '2026-02-30' } })).toBe(400);
  await host.action({ type: 'config', config });
  await guest.update();
  await host.action({ type: 'start' });
  const heat = (await guest.update()).heat!;
  const packet = { type: 'finish', heat: heat.id, finish } as const;
  expect(await guest.action(packet)).toBe(409);
  clock = heat.startAt + 50000;
  expect(await guest.action(packet)).toBe(204);
  expect(await guest.action({ ...packet, finish: { ...finish, time: 0 } })).toBe(409);
  await host.action({ type: 'end', heat: heat.id });
  await host.action({ type: 'start' });
  expect(await guest.action(packet)).toBe(409);
  const visitor = await enter('Visitor', host.room);
  expect(visitor.state.heat?.results).toEqual([]);
  expect(await visitor.action({ ...packet, heat: visitor.state.heat!.id })).toBe(403);
  await guest.action({ type: 'leave' });
  const after = await visitor.update();
  expect(after.history[0]).toMatchObject({ ...config, results: [{ ...finish, id: guest.id }] });
  expect(after.heat?.results).toMatchObject([{ id: guest.id, dead: true }]);
});

test('only the game build is public; an unrelated browser origin cannot create a stream', async () => {
  await mkdir(join(dist, 'assets'));
  await writeFile(join(dist, 'index.html'), '<title>Ride</title>');
  await writeFile(join(dist, 'private.js'), 'private');
  await symlink(join(dist, 'private.js'), join(dist, 'assets', 'escape.js'));
  expect(await (await fetch(base)).text()).toBe('<title>Ride</title>');
  for (const path of ['/assets/escape.js', '/private.js', '/assets/..%2fprivate.js', '/rooms/join', '/src/main.ts']) {
    expect((await fetch(base + path)).status).toBe(404);
  }
  expect((await post('join', { name: 'Guest' }, 'https://other.invalid')).status).toBe(403);
  expect((await post('join', { name: 'a'.repeat(17000) })).status).toBe(413);
});

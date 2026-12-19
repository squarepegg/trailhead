import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { apply, lobby, Refusal, requireInput } from './actions.ts';
import type { Action, Member, RoomState, ServerMessage } from './wire.ts';

interface Room { code: string; state: RoomState; peers: Set<Peer> }
interface Peer {
  room: Room; member: Member; stream: ServerResponse; token: string;
  seq: number; credit: number; refill: number;
}

function write(stream: ServerResponse, line: string): void {
  // A stalled reader can't be allowed to queue unbounded state snapshots.
  if (stream.writableLength > 1024 * 1024) stream.destroy();
  else if (!stream.destroyed) stream.write(line);
}

function broadcast(room: Room, message: ServerMessage, except?: Peer): void {
  if (room.peers.size <= (except ? 1 : 0)) return;
  const line = JSON.stringify(message) + '\n';
  for (const peer of room.peers) if (peer !== except) write(peer.stream, line);
}

async function readJSON(req: IncomingMessage): Promise<Record<string, unknown>> {
  requireInput(req.headers['content-type']?.split(';')[0]?.trim() === 'application/json', 'Expected JSON', 415);
  const limit = 16 * 1024;
  requireInput(Number(req.headers['content-length'] ?? 0) <= limit, 'Packet too large', 413);
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    requireInput(bytes <= limit, 'Packet too large', 413);
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse((chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, bytes)).toString('utf8')); }
  catch { throw new Refusal(400, 'Malformed JSON'); }
  requireInput(data && typeof data === 'object' && !Array.isArray(data), 'Expected a JSON object');
  return data;
}

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain',
};

/** Serve only the ride build, not the workspace, repository data or a dashboard fallback. */
async function serveBuild(root: string, path: string, res: ServerResponse, head: boolean): Promise<void> {
  const name = path === '/' ? '/index.html' : path;
  const mime = types[extname(name)];
  requireInput(mime && (name === '/index.html' || /^\/(assets|audio)\/[\w-][\w.-]*$/.test(name)), 'Not found', 404);
  const file = join(root, name);
  const resolved = await realpath(file).catch(() => undefined);
  requireInput(resolved === file, 'Not found. Build @viz/ride before serving.', 404);
  res.setHeader('Content-Type', mime);
  if (head) res.end();
  else await pipeline(createReadStream(file), res);
}

interface Options { origin?: string; dist?: string; now?: () => number }

export function roomServer({ origin, dist = fileURLToPath(new URL('../dist/', import.meta.url)), now = Date.now }: Options = {}) {
  const rooms = new Map<string, Room>();
  const sessions = new Map<string, Peer>();
  const external = origin ? new URL(origin) : undefined;
  if (external && (!['http:', 'https:'].includes(external.protocol) || external.origin !== origin)) {
    throw new Error('ROOMS_ORIGIN should be an origin without credentials, path or trailing slash');
  }

  function leave(peer: Peer): void {
    if (!sessions.delete(peer.token)) return;
    const { room, member } = peer;
    const { state } = room;
    room.peers.delete(peer);
    state.members.splice(state.members.indexOf(member), 1);
    const heat = state.heat;
    if (heat && heat.riders.some(r => r.id === member.id) && !heat.results.some(r => r.id === member.id)) {
      const elapsed = Math.max(0, now() - heat.startAt) / 1000;
      heat.results.push({ id: member.id, time: elapsed, dead: true, score: 0, crashes: 0, follow: 0 });
    }
    if (!room.peers.size) rooms.delete(room.code);
    else {
      state.host = state.members[0]!.id;
      broadcast(room, { type: 'state', state, now: now() });
    }
    if (!peer.stream.destroyed) peer.stream.end();
  }

  function enter(res: ServerResponse, data: Record<string, unknown>): void {
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    requireInput(/^[\p{L}\p{N} _.'-]{1,24}$/u.test(name), 'Use 1–24 letters or numbers for your name');
    requireInput(sessions.size < 128, 'Room server full', 503);
    let room: Room;
    if (data.room === undefined) {
      room = { code: randomBytes(16).toString('base64url'), peers: new Set(), state: lobby() };
      rooms.set(room.code, room);
    } else {
      const existing = typeof data.room === 'string' && rooms.get(data.room);
      requireInput(existing, 'Invite not found or room closed', 404);
      requireInput(existing.peers.size < 8, 'Room full (8 people)', 409);
      room = existing;
    }
    const { state } = room;
    const member: Member = { id: randomBytes(12).toString('base64url'), name, role: 'ride' };
    const token = randomBytes(24).toString('base64url');
    const peer = { room, member, stream: res, token, seq: -1, credit: 80, refill: now() };
    sessions.set(token, peer);
    room.peers.add(peer);
    state.members.push(member);
    state.host ||= member.id;
    res.once('close', () => leave(peer));
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' });
    const welcome: ServerMessage = { type: 'welcome', id: member.id, token, room: room.code, now: now(), state };
    write(res, JSON.stringify(welcome) + '\n');
    broadcast(room, { type: 'state', state, now: now() }, peer);
  }

  function send(data: Record<string, unknown>): void {
    const peer = typeof data.token === 'string' && sessions.get(data.token);
    requireInput(peer, 'Session expired', 403);
    const action = data.action as Action;
    requireInput(action && typeof action.type === 'string');
    if (action.type === 'leave') return leave(peer);
    const time = now();
    const cost = action.type === 'pose' ? 1 : 5;
    peer.credit = Math.min(80, peer.credit + Math.max(0, time - peer.refill) * 0.04);
    peer.refill = time;
    requireInput(peer.credit >= cost, 'Slow down', 429);
    peer.credit -= cost;
    const { room, member } = peer;
    apply(room.state, member, action, time);
    if (action.type === 'pose') {
      if (action.seq > peer.seq) {
        peer.seq = action.seq;
        broadcast(room, { type: 'pose', heat: action.heat, id: member.id, pose: action.pose }, peer);
      }
      return;
    }
    if (action.type === 'start') for (const rider of room.peers) rider.seq = -1;
    broadcast(room, { type: 'state', state: room.state, now: time });
  }

  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    try {
      const host = req.headers.host;
      const port = req.socket.localPort;
      const local = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
      requireInput(local || (external && external.host === host), 'Unknown host', 403);
      const path = req.url!.split('?')[0]!;
      if (req.method === 'GET' || req.method === 'HEAD') return await serveBuild(dist, path, res, req.method === 'HEAD');
      requireInput(req.method === 'POST' && (path === '/rooms/join' || path === '/rooms/send'), 'Not found', 404);
      requireInput(req.headers.origin === (local ? `http://${host}` : external!.origin), 'Use the same origin', 403);
      const data = await readJSON(req);
      if (res.destroyed) return;
      if (path === '/rooms/join') return enter(res, data);
      send(data);
      res.writeHead(204).end();
    } catch (error) {
      if (res.destroyed || res.headersSent) return;
      if (!req.complete) res.setHeader('Connection', 'close');
      const problem = error instanceof Refusal ? error : new Refusal(500, 'Room server error');
      res.writeHead(problem.status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(problem.message);
    }
  });
  server.maxConnections = 512;
  const heartbeat = setInterval(() => {
    const line = JSON.stringify({ type: 'ping', now: now() } satisfies ServerMessage) + '\n';
    for (const peer of sessions.values()) write(peer.stream, line);
  }, 10000).unref();
  server.once('close', () => clearInterval(heartbeat));
  return server;
}

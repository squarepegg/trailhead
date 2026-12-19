import { roomServer } from './server.ts';

const host = process.env.ROOMS_HOST || '127.0.0.1';
const port = Number(process.env.ROOMS_PORT || '5201');
const origin = process.env.ROOMS_ORIGIN;
if (host !== '127.0.0.1' && !origin) throw new Error('Set ROOMS_ORIGIN to the public game origin before changing ROOMS_HOST');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid ROOMS_PORT');

roomServer({ origin }).listen(port, host, () => {
  console.log(`Trailhead rooms: ${origin || `http://${host}:${port}`}/ (listening on ${host}:${port})`);
});

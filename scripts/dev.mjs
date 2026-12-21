// One command for everything: local SpacetimeDB, the module, the collector, the web app and the game.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOST = '127.0.0.1';
const PORT = 3000;
const DATABASE = 'trailhead';

const spacetime = [join(homedir(), '.local', 'bin', 'spacetime'), 'spacetime'].find((p) => p === 'spacetime' || existsSync(p));
const children = [];

function shutdown(code = 0) {
  for (const c of children) c.kill('SIGTERM');
  process.exit(code);
}
process.on('SIGINT', () => shutdown());
process.on('SIGTERM', () => shutdown());

const portOpen = () =>
  new Promise((resolve) => {
    const s = createConnection({ host: HOST, port: PORT });
    s.once('connect', () => (s.destroy(), resolve(true)));
    s.once('error', () => resolve(false));
  });

if (spawnSync(spacetime, ['--version'], { stdio: 'ignore' }).error) {
  console.error('spacetime CLI not found. Install it: curl -sSf https://install.spacetimedb.com | sh');
  process.exit(1);
}

if (await portOpen()) {
  console.log(`[dev] SpacetimeDB already running on ${HOST}:${PORT}`);
} else {
  // Loopback only: the CLI default listens on every interface, and the first writer owns the database.
  const db = spawn(spacetime, ['start', '--listen-addr', `${HOST}:${PORT}`], { stdio: 'ignore' });
  children.push(db);
  db.once('exit', (code) => {
    console.error(`[dev] SpacetimeDB exited (${code})`);
    shutdown(1);
  });
  for (let i = 0; !(await portOpen()); i++) {
    if (i > 60) {
      console.error('[dev] SpacetimeDB did not come up in 30s');
      shutdown(1);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log(`[dev] started SpacetimeDB on ${HOST}:${PORT}`);
}

// Publishing an unchanged module is a no-op, and it keeps the database in step with packages/server.
const publish = spawnSync(spacetime, ['publish', DATABASE, '--module-path', 'packages/server', '--server', 'local', '--yes'], {
  encoding: 'utf8',
});
if (publish.status !== 0) {
  console.error(publish.stdout, publish.stderr);
  shutdown(1);
}
console.log(`[dev] module published as "${DATABASE}"`);

// Serve the two pages on one origin, just as on Pages: the logbook and cached observations are browser-local.
const apps = spawn('pnpm', ['--filter', '@viz/collector', '--filter', '@viz/web', '--filter', '@viz/ride', '--parallel', 'dev'], {
  stdio: 'inherit', env: { ...process.env, VITE_JOINED: '1' },
});
children.push(apps);
apps.once('exit', (code) => shutdown(code ?? 0));

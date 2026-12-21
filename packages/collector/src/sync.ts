import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DbConnection } from '@viz/bindings';
import { toBuckets, type ProjectInput } from '@viz/core';

const TOKEN_FILE = join(homedir(), '.config', 'trailhead', 'token');

async function loadToken(): Promise<string | undefined> {
  return readFile(TOKEN_FILE, 'utf8').then((t) => t.trim() || undefined, () => undefined);
}

/** The first connection to a fresh database becomes its owner, so keep the identity across runs. */
async function saveToken(token: string): Promise<void> {
  await mkdir(dirname(TOKEN_FILE), { recursive: true });
  await writeFile(TOKEN_FILE, token, { mode: 0o600 });
  await chmod(TOKEN_FILE, 0o600);
}

export interface Uplink {
  /** Send what changed since the last call, and drop projects that are gone. */
  push(items: readonly ProjectInput[]): Promise<{ sent: number; dropped: number }>;
  close(): void;
}

export async function connect(uri: string, database: string): Promise<Uplink> {
  const token = await loadToken();
  const conn = await new Promise<DbConnection>((resolve, reject) => {
    const builder = DbConnection.builder()
      .withUri(uri)
      .withDatabaseName(database)
      .withAutomaticReconnect()
      .onConnect((c, identity, issued) => {
        console.error(`connected to ${database} as ${identity.toHexString().slice(0, 12)}…`);
        void saveToken(issued).then(() => resolve(c), reject);
      })
      .onConnectError((_ctx, error) => reject(error))
      .onDisconnect((_ctx, error, attempt, delayMs) => {
        console.error(attempt === undefined ? 'disconnected' : `reconnect attempt ${attempt} in ${delayMs}ms`, error ?? '');
      });
    (token ? builder.withToken(token) : builder).build();
  });

  return uplink(conn.reducers, () => conn.disconnect());
}

type Writers = Pick<DbConnection['reducers'], 'ingestProject' | 'keepProjects'>;

export function uplink(reducers: Writers, close: () => void): Uplink {
  let reconciled = false;
  /** JSON of what we last sent per path, so quiet projects cost nothing. */
  const sent = new Map<string, string>();

  return {
    async push(items) {
      let count = 0;
      for (const p of items) {
        const args = {
          path: p.path,
          name: p.name,
          url: p.url ?? '',
          firstSeen: p.firstSeen,
          events: p.activity.length,
          buckets: toBuckets(p.activity),
          health: p.health && {
            pushedAt: p.health.pushedAt ?? undefined,
            ci: p.health.ci,
            openPrs: p.health.openPrs,
            checkedAt: p.health.checkedAt,
            release: p.health.release,
            releaseCheckedAt: p.health.releaseCheckedAt,
          },
        };
        const fingerprint = JSON.stringify(args);
        if (sent.get(p.path) === fingerprint) continue;
        await reducers.ingestProject(args);
        if (!sent.has(p.path)) reconciled = false;
        sent.set(p.path, fingerprint);
        count++;
      }
      const live = new Set(items.map((p) => p.path));
      const gone = [...sent.keys()].filter((path) => !live.has(path));
      if (gone.length > 0 || !reconciled) {
        await reducers.keepProjects({ paths: [...live] });
        reconciled = true;
        for (const path of gone) sent.delete(path);
      }
      return { sent: count, dropped: gone.length };
    },
    close,
  };
}

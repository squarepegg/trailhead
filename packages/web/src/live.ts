import { DbConnection, DEFAULT_DATABASE, DEFAULT_URI, tables } from '@viz/bindings';
import type { Condition, Health, ProjectView, Stage } from '@viz/core';

export interface LiveHandlers {
  onViews(views: ProjectView[]): void;
  onStatus(text: string): void;
  /** The very first connection attempt failed; nothing was ever shown. */
  onUnavailable(): void;
}

/** Mirror the database's `project` table: the module places projects, we just render its rows. */
export function connectLive(handlers: LiveHandlers, uri = DEFAULT_URI, database = DEFAULT_DATABASE): DbConnection {
  let everConnected = false;
  let flushQueued = false;

  const flush = (): void => {
    if (flushQueued) return;
    flushQueued = true;
    // A subscription applies many rows in one go; render once per burst.
    queueMicrotask(() => {
      flushQueued = false;
      handlers.onViews(
        [...conn.db.project.iter()].map(
          (p): ProjectView => ({
            path: p.path,
            name: p.name,
            url: p.url,
            firstSeen: p.firstSeen,
            lastTouched: p.lastTouched,
            heat: p.heat,
            stage: p.stage as Stage,
            progress: p.progress,
            hue: p.hue,
            size: p.size,
            events: p.events,
            health: p.health && { ...p.health, pushedAt: p.health.pushedAt ?? null, ci: p.health.ci as Health['ci'] },
            condition: p.condition as Condition,
          }),
        ),
      );
    });
  };

  const conn: DbConnection = DbConnection.builder()
    .withUri(uri)
    .withDatabaseName(database)
    .withAutomaticReconnect()
    .onConnect((c) => {
      everConnected = true;
      c.db.project.onInsert(flush);
      c.db.project.onUpdate(flush);
      c.db.project.onDelete(flush);
      c.subscriptionBuilder()
        .onApplied(() => {
          handlers.onStatus('live · spacetimedb');
          flush();
        })
        .subscribe(tables.project);
    })
    .onAutomaticReconnect(() => handlers.onStatus('live · spacetimedb'))
    .onConnectError(() => {
      if (!everConnected) handlers.onUnavailable();
    })
    .onDisconnect((_ctx, _error, attempt) => {
      if (attempt !== undefined) handlers.onStatus('database offline, retrying…');
    })
    .build();
  return conn;
}

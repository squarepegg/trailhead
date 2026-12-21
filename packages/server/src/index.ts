import { ScheduleAt } from 'spacetimedb';
import { schema, SenderError, t, table, type InferSchema, type ReducerCtx } from 'spacetimedb/server';
import { buildViews, fromBuckets, type Health, type ProjectInput } from '@viz/core';

const health = t.option(t.object('TrailHealth', {
  pushedAt: t.option(t.f64()),
  ci: t.option(t.object('TrailCi', { state: t.string(), failed: t.array(t.string()), sha: t.string(), at: t.f64() })),
  openPrs: t.option(t.u32()),
  checkedAt: t.option(t.f64()),
  release: t.option(t.object('TrailRelease', { tag: t.string(), at: t.f64() })),
  releaseCheckedAt: t.option(t.f64()),
}));

/**
 * One row per project, with its placement on the mountain. The collector writes
 * raw facts (name, first seen, hourly activity); this module owns the placement so
 * every client agrees on it and it keeps updating as time passes.
 */
const project = table(
  { name: 'project', public: true },
  {
    path: t.string().primaryKey(),
    name: t.string(),
    firstSeen: t.f64(),
    lastTouched: t.f64(),
    heat: t.f64(),
    /** 'climb' | 'summit' | 'descent' | 'pub' */
    stage: t.string(),
    progress: t.f64(),
    hue: t.u32(),
    size: t.f64(),
    events: t.u32(),
    /** Append defaulted columns so existing databases migrate in place. */
    url: t.string().default(''),
    health: health.default(undefined),
    condition: t.string().default('open'),
  },
);

/** Private: attention folded into one weight per UTC hour. */
const activityBucket = table(
  { name: 'activity_bucket' },
  {
    id: t.u64().primaryKey().autoInc(),
    path: t.string().index('btree'),
    hour: t.u32(),
    weight: t.f64(),
  },
);

/** The one identity allowed to write: whoever sends the first ingest. */
const owner = table({ name: 'owner' }, { id: t.u8().primaryKey(), identity: t.identity() });

/** Fires `tick` once a minute so heat keeps decaying while the collector is quiet. */
const tickTimer = table({ name: 'tick_timer' }, { scheduledId: t.u64().primaryKey().autoInc(), scheduledAt: t.scheduleAt() });

const spacetimedb = schema({ project, activityBucket, owner, tickTimer });
export default spacetimedb;

type Ctx = ReducerCtx<InferSchema<typeof spacetimedb>>;

const TICK_MICROS = 60_000_000n;

function requireOwner(ctx: Ctx): void {
  const existing = ctx.db.owner.id.find(0);
  if (!existing) {
    ctx.db.owner.insert({ id: 0, identity: ctx.sender });
  } else if (!existing.identity.isEqual(ctx.sender)) {
    throw new SenderError('only the collector may write');
  }
}

/** Re-place every project, because summit spots are shared. Only touches rows whose placement changed. */
function replaceAll(ctx: Ctx): void {
  const now = Number(ctx.timestamp.microsSinceUnixEpoch / 1000n);
  const rows = [...ctx.db.project.iter()];
  const inputs: ProjectInput[] = rows.map((p) => ({
    path: p.path,
    name: p.name,
    firstSeen: p.firstSeen,
    health: p.health && { ...p.health, pushedAt: p.health.pushedAt ?? null, ci: p.health.ci as Health['ci'] },
    activity: fromBuckets([...ctx.db.activityBucket.path.filter(p.path)].map((b) => ({ hour: b.hour, weight: b.weight }))),
  }));
  const views = buildViews(inputs, now);
  rows.forEach((row, i) => {
    const v = views[i]!;
    const next = { ...row, lastTouched: v.lastTouched, heat: v.heat, stage: v.stage, progress: v.progress, hue: v.hue, size: v.size, condition: v.condition ?? 'open' };
    if (
      next.condition !== row.condition ||
      next.lastTouched !== row.lastTouched ||
      next.heat !== row.heat ||
      next.stage !== row.stage ||
      next.progress !== row.progress ||
      next.hue !== row.hue ||
      next.size !== row.size
    ) {
      ctx.db.project.path.update(next);
    }
  });
}

export const init = spacetimedb.init((ctx) => {
  ctx.db.tickTimer.insert({ scheduledId: 0n, scheduledAt: ScheduleAt.interval(TICK_MICROS) });
});

export const tick = spacetimedb.reducer(
  { onSchedule: tickTimer },
  { timer: tickTimer.rowType },
  (ctx) => {
    if (!ctx.sender.isEqual(ctx.databaseIdentity)) throw new SenderError('scheduler only');
    replaceAll(ctx);
  },
);

const BucketArg = t.object('BucketArg', { hour: t.u32(), weight: t.f64() });

/** Replace everything known about one project. Idempotent: safe to resend. */
export const ingestProject = spacetimedb.reducer(
  {
    path: t.string(),
    name: t.string(),
    url: t.string(),
    firstSeen: t.f64(),
    events: t.u32(),
    buckets: t.array(BucketArg),
    health,
  },
  (ctx, { path, name, url, firstSeen, events, buckets, health }) => {
    requireOwner(ctx);
    for (const old of [...ctx.db.activityBucket.path.filter(path)]) ctx.db.activityBucket.id.delete(old.id);
    for (const b of buckets) ctx.db.activityBucket.insert({ id: 0n, path, hour: b.hour, weight: b.weight });

    const existing = ctx.db.project.path.find(path);
    if (existing) ctx.db.project.path.update({ ...existing, name, url, firstSeen, events, health });
    else ctx.db.project.insert({ path, name, url, firstSeen, events, health, condition: 'open', lastTouched: firstSeen, heat: 0, stage: 'climb', progress: 0, hue: 0, size: 1 });
    replaceAll(ctx);
  },
);

/** Drop every project not listed: it went dormant or left the disk. */
export const keepProjects = spacetimedb.reducer({ paths: t.array(t.string()) }, (ctx, { paths }) => {
  requireOwner(ctx);
  const keep = new Set(paths);
  for (const p of [...ctx.db.project.iter()]) {
    if (keep.has(p.path)) continue;
    for (const b of [...ctx.db.activityBucket.path.filter(p.path)]) ctx.db.activityBucket.id.delete(b.id);
    ctx.db.project.path.delete(p.path);
  }
  replaceAll(ctx);
});

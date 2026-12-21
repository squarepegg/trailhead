import { describe, expect, it } from 'vitest';
import { ConnectionId, Timestamp } from 'spacetimedb';
import { createModuleTestHarness, TestAuth } from 'spacetimedb/server/test-utils';
import spacetimedb, * as mod from './index.ts';

const HOUR = 3_600_000;
const NOW_HOUR = 24 * 100; // the test clock sits 100 days after the epoch
const collector = () => TestAuth.fromJwtPayload(JSON.stringify({ iss: 'test', sub: 'collector' }), new ConnectionId(1n));
const stranger = () => TestAuth.fromJwtPayload(JSON.stringify({ iss: 'test', sub: 'stranger' }), new ConnectionId(2n));

function harness() {
  const test = createModuleTestHarness(spacetimedb, mod);
  test.clock.set(new Timestamp(BigInt(NOW_HOUR) * BigInt(HOUR) * 1000n));
  return test;
}

const project = (path: string, buckets: { hour: number; weight: number }[], firstSeenDaysAgo = 100) => ({
  path,
  name: path.split('/').pop()!,
  url: `https://example.com${path}`,
  firstSeen: (NOW_HOUR - firstSeenDaysAgo * 24) * HOUR,
  events: buckets.length,
  buckets,
  health: undefined,
});

describe('ingestProject', () => {
  it('ages facts on scheduler ticks even with no activity or collector writes', () => {
    const test = harness();
    const now = NOW_HOUR * HOUR;
    const day = 24 * HOUR;
    const health = {
      pushedAt: now - 52 * day, openPrs: 3, checkedAt: now, releaseCheckedAt: now,
      ci: { state: 'failed', at: now, failed: ['build, test', 'lint'], sha: 'head' },
      release: { tag: 'v1', at: now },
    };
    test.withReducerTx(collector(), (ctx) => {
      mod.ingestProject(ctx, project('/empty', []));
      mod.ingestProject(ctx, { ...project('/hot', []), health });
      mod.ingestProject(ctx, { ...project('/building', []), health: { ...health, ci: undefined, release: undefined } });
    });
    expect(test.db.project.path.find('/hot')).toMatchObject({ condition: 'closed', health });
    expect(test.db.project.path.find('/building')?.condition).toBe('building');
    for (const [elapsed, expected] of [[day, 'closed'], [day + 1, 'race'], [7 * day + 1, 'open'], [8 * day, 'overgrown']] as const) {
      test.clock.set(new Timestamp(BigInt(now + elapsed) * 1000n));
      test.withReducerTx(TestAuth.internal(), (ctx) => mod.tick(ctx, { timer: [...ctx.db.tickTimer.iter()][0]! }));
      expect(test.db.project.path.find('/hot')?.condition).toBe(expected);
      expect(test.db.project.path.find('/empty')?.condition).toBe('open');
      expect(test.db.project.path.find('/building')?.condition).toBe(elapsed === day ? 'building' : expected === 'overgrown' ? 'overgrown' : 'open');
    }
  });
  it('places a hot project on the summit and a long-idle one at the pub', () => {
    const test = harness();
    test.withReducerTx(collector(), (ctx) => {
      mod.ingestProject(ctx, project('/p/hot', [{ hour: NOW_HOUR - 1, weight: 30 }]));
      // Past the 60-day pub (`DEFAULTS.pubAfterDays`).
      mod.ingestProject(ctx, project('/p/old', [{ hour: NOW_HOUR - 24 * 70, weight: 1 }]));
    });
    const byPath = Object.fromEntries([...test.db.project.iter()].map((p) => [p.path, p]));
    expect(byPath['/p/hot']?.stage).toBe('summit');
    expect(byPath['/p/old']).toMatchObject({ stage: 'pub', progress: 1 });
  });

  it('is idempotent: resending replaces buckets rather than adding to them', () => {
    const test = harness();
    const args = project('/p/a', [{ hour: NOW_HOUR - 5, weight: 3 }, { hour: NOW_HOUR - 9, weight: 3 }]);
    test.withReducerTx(collector(), (ctx) => {
      mod.ingestProject(ctx, args);
      mod.ingestProject(ctx, args);
    });
    expect(test.db.activityBucket.count()).toBe(2n);
    expect(test.db.project.count()).toBe(1n);
  });

  it('rejects anyone but the first writer, and leaves no trace', () => {
    const test = harness();
    test.withReducerTx(collector(), (ctx) => mod.ingestProject(ctx, project('/p/a', [{ hour: NOW_HOUR, weight: 1 }])));
    expect(() => test.withReducerTx(stranger(), (ctx) => mod.ingestProject(ctx, project('/p/evil', [])))).toThrow(/collector/);
    expect(() => test.withReducerTx(stranger(), (ctx) => mod.keepProjects(ctx, { paths: [] }))).toThrow(/collector/);
    expect(test.db.project.count()).toBe(1n);
  });
});

describe('keepProjects', () => {
  it('drops unlisted projects together with their activity', () => {
    const test = harness();
    test.withReducerTx(collector(), (ctx) => {
      mod.ingestProject(ctx, project('/p/a', [{ hour: NOW_HOUR, weight: 1 }]));
      mod.ingestProject(ctx, project('/p/b', [{ hour: NOW_HOUR, weight: 1 }, { hour: NOW_HOUR - 1, weight: 1 }]));
      mod.keepProjects(ctx, { paths: ['/p/a'] });
    });
    expect([...test.db.project.iter()].map((p) => p.path)).toEqual(['/p/a']);
    expect(test.db.activityBucket.count()).toBe(1n);
  });
});

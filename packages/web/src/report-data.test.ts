import { DAY_MS, Demo, buildViews, memoryStorage, type ProjectView, type StorageLike } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { ReportHistory, activityDays, favoriteUsers, filterProjects, githubUser, projectKey, releaseCalendar, reportLinks, reportProjects, signalRows } from './report-data.ts';

const now = Date.UTC(2026, 11, 20, 12);
function repo(owner: string, name = 'bike', extra: Partial<ProjectView> = {}): ProjectView {
  const url = `https://github.com/${owner}/${name}`;
  const [view] = buildViews([{ url, path: url, name, firstSeen: now - 100 * DAY_MS, activity: [] }], now);
  return { ...view!, ...extra };
}

describe('visit history', () => {
  it('does not classify a clock shift of the same simulated feed as activity on every repo', () => {
    const store = memoryStorage();
    new ReportHistory(store, 'demo').observe(new Demo(now).snapshot(now), now);
    const restored = new ReportHistory(store, 'demo');
    const views = new Demo(now + DAY_MS).snapshot(now + DAY_MS);
    restored.observe(views, now + DAY_MS);
    expect(views.flatMap(v => restored.changes(v))).toEqual([]);
    const active = { ...views[0]!, events: views[0]!.events + 1 };
    restored.observe([active, ...views.slice(1)], now + DAY_MS + 1);
    expect(restored.changes(active)).toContain('New activity');
  });
  it('prunes vanished trails and their pins when the active list changes', () => {
    const store = memoryStorage();
    const history = new ReportHistory(store, 'test');
    const old = repo('Ada'), current = repo('Bo');
    history.observe([old, current], now);
    history.togglePin(old);
    history.observe([current], now + 1);
    expect(new ReportHistory(store, 'test').pinned(old)).toBe(false);
  });
  it('keeps a fixed visit baseline through refreshes, a timeline without duplicate changes and a new baseline on return', () => {
    const storage = memoryStorage();
    const v = repo('Ada', 'bike', { condition: 'closed', health: { pushedAt: null, ci: { state: 'failed', at: now, failed: ['build'], sha: '1234' } } });
    const first = new ReportHistory(storage, 'ada');
    first.observe([v], now);
    expect(first.changes(v)).toEqual([]);
    const next = new ReportHistory(storage, 'ada');
    const recovered = repo('ada', 'BIKE', { health: { pushedAt: null, ci: { state: 'passed', at: now + 1, failed: [], sha: 'abc' } } });
    for (let i = 1; i <= 40; i++) next.observe([recovered], now + i);
    expect(next.changes(recovered).join(' ')).toMatch(/CI recovered/);
    expect(next.timeline(recovered)).toHaveLength(1);
    const later = new ReportHistory(storage, 'ada');
    later.observe([recovered], now + DAY_MS);
    expect(later.changes(recovered)).toEqual([]);
    expect(later.timeline(recovered)).toEqual(next.timeline(recovered));
  });

  it('never invents a recovery or a PR closure from missing data; preserves the last known signal for comparison', () => {
    const history = new ReportHistory(undefined, 'local');
    const v = repo('Ada', 'bike', { condition: 'closed', health: { pushedAt: null, ci: { state: 'failed', at: now, failed: [], sha: '1234' }, openPrs: 1, checkedAt: now } });
    const absent = repo('Ada');
    history.observe([v], now);
    history.observe([absent], now + 1);
    expect(history.changes(absent)).toEqual([]);
    const known = { ...v, health: { pushedAt: null, openPrs: 0, checkedAt: now + 2 } };
    history.observe([known], now + 2);
    expect(history.timeline(known).map(item => item.text).join(' ')).toMatch(/1 → 0/);
  });

  it('isolates pins, history and new arrivals by owner and full repo, independent of list order and casing', () => {
    const storage = memoryStorage();
    const a = repo('Ada'), b = repo('Bob'), c = repo('Ada', 'new');
    const visit = new ReportHistory(storage, 'local');
    visit.observe([a, b], now);
    visit.togglePin(a);
    for (const projects of [[a, b, c], [c, b, a], [b, a, c]]) {
      const restored = new ReportHistory(storage, 'local');
      restored.observe(projects, now + 1);
      expect(restored.pinned(repo('ADA', 'BIKE'))).toBe(true);
      expect(restored.pinned(b)).toBe(false);
      expect(restored.changes(b)).toEqual([]);
      expect(visit.pinned(c)).toBe(false);
      visit.observe(projects, now + 1);
      expect(visit.changes(c)).toContain('New trail');
    }
    expect(new ReportHistory(storage, 'ada').pinned(a)).toBe(false);
    const demo = repo('Ada', 'bike', { url: '', path: '/demo/bike' });
    expect(projectKey(demo)).not.toBe(projectKey(a));
  });

  it('works in memory if storage is blocked, corrupt or full and does not save local paths', () => {
    const fail = (): never => { throw new Error('blocked'); };
    const v = repo('A', 'bike', { url: '', path: '/Users/private/repos/bike' });
    const writes: string[] = [];
    const full: StorageLike = { getItem: () => '{"projects":[null],"pins":{}}', setItem: (k, value) => { writes.push(k, value); fail(); } };
    for (const storage of [undefined, full, { getItem: fail, setItem: fail }]) {
      const book = new ReportHistory(storage, 'local');
      book.observe([v], now);
      book.togglePin(v);
      expect(book.pinned(v)).toBe(true);
      expect(book.temporary).toBe(true);
      book.togglePin(v);
      expect(book.pinned(v)).toBe(false);
    }
    expect(writes.join('')).not.toContain('/Users/private');
  });
});

describe('actual activity', () => {
  it('buckets only real events by UTC day, preserving simultaneous events and excluding future and out-of-window items', () => {
    const times = [now - 30 * DAY_MS, now - 29 * DAY_MS, now - 13 * 3600000, now, now, now + 1, NaN];
    const v = repo('A', 'bike', { activity: times.map(ts => ({ ts, weight: 1 })) });
    const days = activityDays(v, now);
    expect(days).toHaveLength(30);
    expect(days[0]).toBe(1);
    expect(days.slice(-2)).toEqual([1, 2]);
    expect(days.reduce((a, b) => a + b)).toBe(4);
    expect(activityDays(repo('A', 'bike', { activity: undefined, events: 300 }), now)).toEqual([]);
  });

  it('orders release dates, keeps the seven-day boundary, deduplicates repos and never schedules unknown dates', () => {
    const release = (owner: string, days: number) => repo(owner, 'bike', { health: { pushedAt: null, release: { at: now - days * DAY_MS, tag: 'v1' } } });
    const entries = releaseCalendar([release('A', 7), release('B', 8), release('C', 2), release('c', 2), repo('D'), release('E', -1)], now);
    expect(entries.map(e => [e.view.url, e.active])).toEqual([[repo('C').url, true], [repo('A').url, true], [repo('B').url, false]]);
  });
});

describe('report controls and signal links', () => {
  it('intersects search with stage, condition, pin and overlapping signal filters, without mutating the source', () => {
    const a = repo('Ada', 'Bike', { stage: 'summit', condition: 'closed', health: { pushedAt: null, openPrs: 4, checkedAt: now } });
    const b = repo('Bob', 'bike', { stage: 'pub' });
    const book = new ReportHistory(undefined, 'local');
    book.observe([b, a], now);
    book.togglePin(a);
    const rows = Object.freeze([b, a]);
    for (const filter of ['pinned', 'summit', 'closed', 'prs'] as const) {
      expect(filterProjects(rows, '  BIke ', filter, book, now)).toEqual([a]);
      expect(filterProjects(rows, 'bob', filter, book, now)).toEqual([]);
    }
    expect(filterProjects(rows, 'bob', 'pub', book, now)).toEqual([b]);
    expect(filterProjects(rows, 'ada', 'prs', book, now + 2 * DAY_MS)).toEqual([]);
  });

  it('shows one current result per GitHub project, retaining unrelated local checkouts', () => {
    const older = repo('A'), latest = repo('a', 'BIKE', { lastTouched: now });
    const local = ['one', 'two'].map(path => repo('A', 'bike', { path, url: '' }));
    for (const rows of [[older, latest], [latest, older], [latest, latest]]) {
      expect(reportProjects([...rows, ...local])).toEqual([latest, ...local]);
    }
  });

  it('links CI checks for a specific commit and never interprets malformed data as a path traversal', () => {
    const ci = { state: 'failed' as const, failed: ['lint'], at: now, sha: '1234567' };
    const v = repo('A', 'bike', { health: { pushedAt: now, ci, release: { tag: '..', at: now } } });
    expect(signalRows(v, now)[0]!.href).toBe(`${v.url}/commit/${ci.sha}/checks`);
    expect(signalRows(v, now)[2]!.href).toBe(`${v.url}/releases`);
    for (const sha of ['../', 'wrong#', 'x'.repeat(64)]) {
      const bad = { ...v, health: { pushedAt: null, ci: { ...ci, sha } } };
      expect(signalRows(bad, now)[0]!.href).toBe(`${v.url}/actions`);
    }
  });

  it('distinguishes observed zeros, stale checks and an unverified event tag; never uses push or release time as checked time', () => {
    const v = repo('A', 'bike', { health: { pushedAt: now, openPrs: 0, checkedAt: now - 100, release: { tag: 'hot/fix#1', at: now } } });
    const [ci, prs, release] = signalRows(v, now);
    expect(ci!.value).toBe('Unknown');
    expect(prs).toMatchObject({ value: '0 PRs', checked: now - 100 });
    expect(release!.checked).toBeUndefined();
    expect(release!.href).toBe(`${v.url}/releases/tag/hot%2Ffix%231`);
    expect(signalRows(v, now + 2 * DAY_MS)[1]).toMatchObject({ value: 'Unknown', checked: now - 100 });
  });

  it('links aliases by canonical repo, never makes an arbitrary remote executable and keeps markdown destinations intact', () => {
    const base = 'https://example.org/site/ride/';
    const real = reportLinks(repo('Ada', 'bike', { name: 'checkout' }), false, base);
    expect(real.ride).toBe(`${base}?user=Ada&repo=bike`);
    expect(real.badge).toContain(`(${base}trailhead.svg)](${real.ride})`);
    for (const url of ['javascript:alert(1)', 'https://github.com.evil/a/b', 'https://github.com/a/..', 'https://github.com/a/b?url=x', 'https://github.com/a/b#frag', 'https://github.com/a/b)']) {
      const v = repo('Ada', 'bike', { url });
      expect(reportLinks(v, false, base).ride).toBeUndefined();
      expect(signalRows(v, now).some(row => row.href)).toBe(false);
    }
    expect(reportLinks(repo('A', 'demo & 1', { url: '' }), true, base).ride).toBe(`${base}?demo=&repo=demo+%26+1`);
  });

  it('accepts only GitHub logins and saves unique, bounded favorites', () => {
    for (const bad of ['a/b', 'a--b', '', '-a', 'a-', '<b>', 'a'.repeat(40), 'x?demo']) expect(githubUser(bad)).toBeNull();
    expect(githubUser('  Ada-L  ')).toBe('Ada-L');
    expect(favoriteUsers(['Ada', 'ada', null, 'a/b', 'Bob'])).toEqual(['Ada', 'Bob']);
    expect(favoriteUsers(Array.from({ length: 100 }, (_, i) => `user${i}`))).toHaveLength(20);
  });
});

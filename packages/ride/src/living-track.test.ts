import { DAY_MS, Demo, type Health } from '@viz/core';
import { expect, it } from 'vitest';
import { trailState, validSnapshot, type LivingTrail } from './living-data.ts';
import { fromView, livingCourse, trailVersion } from './living.ts';
import { Run } from './run.ts';
import { rushBot } from './rush.ts';
import { treadAt } from './tread.ts';

const now = Date.UTC(2026, 8, 1);
const merged = (n: number) => ({ number: 100 + n, merged: now - (10 - n) * DAY_MS });
const base: LivingTrail = { id: 300, owner: 'owner', repo: 'line', created: now - 180 * DAY_MS, surveyed: now, pushed: now,
  health: { pushedAt: now }, commits: 11, merges: 6, prs: Array.from({ length: 6 }, (_, i) => merged(i)),
  contributors: [], release: { id: 99, tag: 'été' }, restored: false, race: false };
const course = (t: LivingTrail) => livingCourse({ kind: 'living', trail: 'living', living: t });
const closed: Health = { pushedAt: now, ci: { state: 'failed', failed: ['build'], sha: 'abc', at: now } };
const quiet: Health = { pushedAt: now - 60 * DAY_MS };

it('changes the trailhead, not tyre contact, replay geometry or the best-time key when health changes', () => {
  const original = course(base);
  for (const [state, health] of Object.entries({ Open: base.health!, Closed: closed, Overgrown: quiet,
    'Under construction': { ...quiet, openPrs: 3, checkedAt: now }, 'Race day': { ...quiet, release: { tag: 'été', at: now } } })) {
    const t = { ...base, health, surveyed: now + 1000 };
    const c = course(t);
    expect(trailState(t)).toBe(state);
    expect(c.trail!.about).toContain(state);
    expect(c.ground).toEqual(original.ground);
    expect(c.plan.turns).toEqual(original.plan.turns);
    expect(c.trail!.track).toEqual(original.trail!.track);
    expect(trailVersion(t)).toBe(trailVersion(base));
  }
  expect(trailState({ ...base, health: closed, surveyed: now + 2 * DAY_MS })).toBe('Open');
});

it('maps the same public repo to the same trail, never mistaking dashboard events for commits or PRs', () => {
  const views = new Demo(now).snapshot(now);
  const v = views.find(v => v.name === 'laceup')!;
  const demo = fromView(v, now);
  expect(demo).toMatchObject({ demo: true, edition: 'preview', owner: 'demo', commits: 0, merges: 0, contributors: [], release: { tag: 'v2.1.0' } });
  expect(course({ ...demo, race: true }).stretches[0]!.sections.some(s => s.kind === 'send' && /demo/i.test(s.label!))).toBe(true);
  expect(views.every(v => validSnapshot(fromView(v, now)))).toBe(true);
  const publicView = { ...v, path: 'https://github.com/Demo/laceup', url: 'https://github.com/Demo/laceup' };
  const real = fromView(publicView, now);
  expect(real.demo).toBeUndefined();
  expect(real).toMatchObject({ owner: 'Demo', repo: 'laceup', commits: 0, merges: 0, contributors: [] });
  expect(course(real).features.some(f => f.kind === 'table')).toBe(false);
  expect(trailVersion(real)).not.toBe(trailVersion(demo));
  expect(trailVersion(fromView({ ...publicView, url: publicView.url.toLowerCase(), events: 998 }, now + DAY_MS))).toBe(trailVersion(real));
  expect(() => fromView({ ...v, path: '/private/project', url: '' }, now)).toThrow();
});

it('rejects unsafe snapshots, non-chronological, oversized, duplicate or untrusted PR and health metadata', () => {
  expect(validSnapshot(JSON.parse(JSON.stringify(base)))).toBe(true);
  for (const bad of [{ prs: [merged(1)] }, { prs: [...base.prs!, merged(6)] }, { prs: [...base.prs!].reverse() },
    { prs: [merged(0), merged(0)], merges: 2 }, { prs: [{ number: 3, merged: NaN }], merges: 1 },
    { prs: [{ ...merged(0), title: '<img>' }], merges: 1 }, { demo: true }, { edition: '../bad' },
    { health: { ...closed, raw: true } }, { health: { ...quiet, openPrs: -2 } }, { health: { ...quiet, checkedAt: 'yesterday' } },
    { health: { ...closed, ci: { ...closed.ci, failed: ['<b>'] } } }, { health: { ...quiet, release: { tag: 'v1', at: 0 } } }]) {
    expect(validSnapshot({ ...base, ...bad }), JSON.stringify(bad)).toBe(false);
  }
});

it('keeps existing jumps, turns and bank heights in place as commits grow or one old merge rotates out', () => {
  const c = course(base), first = c.stretches[0]!;
  const sends = first.sections.filter(s => s.kind === 'send');
  expect(sends).toHaveLength(6);
  const rotated = { ...base, merges: 7, prs: [...base.prs!.slice(1), merged(6)] };
  const after = course(rotated);
  expect(after.stretches[0]!.sections.some(s => s.label?.includes('#106'))).toBe(true);
  for (let i = 1; i < 6; i++) {
    const s = sends[i]!;
    expect(s.label).toContain(`#${100 + i}`);
    expect(after.stretches[0]!.sections.find(next => next.label === s.label)).toMatchObject({ x0: s.x0, x1: s.x1 });
    for (let x = s.x0; x < s.x1; x += 2) expect(after.ground.height(x)).toBeCloseTo(c.ground.height(x));
  }
  for (const commits of [0, 1, 2, 8, 15, 31, 1023, 999_999_999]) {
    const before = course({ ...base, commits }), next = course({ ...base, commits: commits + 1 });
    expect(next.ground.length).toBeGreaterThan(before.ground.length);
    expect(next.ground.length).toBeLessThan(2400);
    expect(next.plan.turns.slice(0, before.plan.turns.length)).toEqual(before.plan.turns);
    expect(next.features.slice(0, before.features.length)).toEqual(before.features);
  }
  for (const t of [rotated, { ...base, race: true }, { ...base, commits: 12 }, { ...base, repo: 'another' }]) {
    expect(trailVersion(t)).not.toBe(trailVersion(base));
    expect(trailVersion(t)).toMatch(/^[a-z0-9_-]{1,48}$/i);
  }
  expect(course({ ...base, repo: 'another' }).plan.turns).not.toEqual(c.plan.turns);
});

it('gives the local line a real discovery and preserves original survey order with fewer than six merges', () => {
  for (let merges = 1; merges < 6; merges++) {
    const t = { ...base, merges, prs: base.prs!.slice(0, merges) };
    const c = course(t), run = new Run(c), bot = rushBot(13, 'Local');
    const sends = c.stretches[0]!.sections.filter(s => s.kind === 'send');
    for (const [i, pr] of t.prs.entries()) expect(sends[i]!.label).toContain(`#${pr.number}`);
    while (run.bike.x < c.trail!.secret!.x1 + 1 && run.bike.time < 12) run.step(bot(run));
    expect(run.rush!.secret).toBe(true);
  }
});

it('offers a hardpack bypass and a finishable main line even with no commits, failed builds, or long-idle trails', () => {
  for (const [i, health] of [base.health!, quiet, closed, quiet].entries()) {
    const t = { ...base, repo: `trail-${i}`, health, race: i === 2, commits: i === 3 ? 1_000_000_000 : i * 11,
      ...(i === 0 ? { prs: [], merges: 0 } : {}) };
    const c = course(t), s = c.trail!.secret!;
    const mid = (s.x0 + s.x1) / 2;
    expect(treadAt(mid, s.side * s.offset, c.plan.turn(mid), c.trail)).toBe('hardpack');
    expect(treadAt(mid, 0, c.plan.turn(mid), c.trail)).not.toBe('hardpack');
    const run = new Run(c), bot = rushBot(15);
    while (!run.over && run.bike.time < run.finishX / 9) run.step(bot(run));
    expect(run.over && !run.dead && !run.crashes, `${t.repo}: ${run.lastCrash}`).toBe(true);
  }
});

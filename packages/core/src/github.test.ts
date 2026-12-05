import { describe, expect, it } from 'vitest';
import { listPublicRepos, type FetchLike } from './github.ts';

const repo = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  html_url: `https://github.com/me/${name}`,
  fork: false,
  archived: false,
  created_at: '2026-01-01T00:00:00Z',
  pushed_at: '2026-03-01T00:00:00Z',
  ...extra,
});

const pages = (...batches: unknown[][]): { fetch: FetchLike; urls: string[] } => {
  const urls: string[] = [];
  return {
    urls,
    fetch: async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => batches[urls.length - 1] ?? [] };
    },
  };
};

describe('listPublicRepos', () => {
  it('keeps your own repos and drops archived ones and forks you never pushed to', async () => {
    const { fetch } = pages([
      repo('mine'),
      repo('old', { archived: true }),
      repo('untouched-fork', { fork: true, pushed_at: '2025-12-01T00:00:00Z' }),
      repo('same-day-fork', { fork: true, pushed_at: '2026-01-01T05:00:00Z' }),
      repo('worked-on-fork', { fork: true, pushed_at: '2026-02-01T00:00:00Z' }),
    ]);
    const names = (await listPublicRepos('me', fetch)).map((r) => r.name);
    expect(names).toEqual(['mine', 'worked-on-fork']);
  });

  it('follows pagination until a short page', async () => {
    const full = Array.from({ length: 100 }, (_, i) => repo(`r${i}`));
    const { fetch, urls } = pages(full, [repo('last')]);
    const repos = await listPublicRepos('me', fetch);
    expect(repos).toHaveLength(101);
    expect(urls.map((u) => new URL(u).searchParams.get('page'))).toEqual(['1', '2']);
  });

  it('never sends credentials and fails closed on an API error', async () => {
    const seen: Record<string, string>[] = [];
    const denied: FetchLike = async (_url, init) => {
      seen.push(init?.headers ?? {});
      return { ok: false, status: 403, json: async () => ({}) };
    };
    await expect(listPublicRepos('me', denied)).rejects.toThrow(/403/);
    expect(Object.keys(seen[0]!)).toEqual(['accept']);
  });
});

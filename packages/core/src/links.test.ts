import { describe, expect, it } from 'vitest';
import { appBase, githubOwner, isFeaturedRepo, repoReportQuery, rideQuery, sameRepos } from './links.ts';

const loc = { protocol: 'http:', hostname: '127.0.0.1' };

describe('links between the dashboard and the game', () => {
  it('finds the other app on the same site, or on its dev server', () => {
    expect(appBase('ride', false, loc)).toBe('ride/');
    expect(appBase('web', false, loc)).toBe('../');
    expect(appBase('ride', true, loc)).toBe('http://127.0.0.1:5200/');
    expect(appBase('web', true, loc)).toBe('http://127.0.0.1:5173/');
  });

  it('rides a GitHub repo as its owner, a simulated one on the demo lap, and a repo with no GitHub address not at all', () => {
    expect(githubOwner('https://github.com/squarepegg/trailhead')).toBe('squarepegg');
    expect(githubOwner('https://gitlab.com/a/b')).toBeNull();
    expect(githubOwner('')).toBeNull();
    expect(rideQuery({ name: 'trailhead', url: 'https://github.com/squarepegg/trailhead' }, false)).toBe('?user=squarepegg&repo=trailhead');
    expect(rideQuery({ name: 'brain', url: '' }, false)).toBeNull();
    expect(rideQuery({ name: 'lib', url: 'https://gitlab.com/a/lib' }, false)).toBeNull();
    expect(rideQuery({ name: 'brain', url: '' }, true)).toBe('?demo=&repo=brain');
    expect(new URLSearchParams(rideQuery({ name: 'a b', url: '' }, true) ?? '').get('repo')).toBe('a b');
  });

  it('preserves owner, repo and edition separately on the way to the report', () => {
    for (const [owner, repo, demo] of [['squarepegg', 'trailhead', false], ['Other', 'trailhead', false], ['squarepegg', 'a?b&report=changes', true]] as const) {
      const query = new URLSearchParams(repoReportQuery({ owner, repo, demo }, 'l2-8-abc&user=x'));
      expect(query.get('report')).toBe('repo');
      expect(query.get('repo')).toBe(repo);
      expect(query.get('edition')).toBe('l2-8-abc&user=x');
      expect(query.get('user')).toBe(demo ? null : owner);
      expect(query.has('demo')).toBe(demo);
    }
    expect(isFeaturedRepo('SquarePegG', 'TRAILHEAD')).toBe(true);
    expect(isFeaturedRepo('SquarePegG', 'event-flow')).toBe(true);
    expect(isFeaturedRepo('SquarePegG', 'STREAMING-OPS')).toBe(true);
    expect(isFeaturedRepo('someone-else', 'streaming-ops')).toBe(false);
    expect(isFeaturedRepo('Other', 'trailhead')).toBe(false);
    expect(isFeaturedRepo('SquarePegG', 'trailhead-2')).toBe(false);
  });

  it('keeps the same repos on the way back', () => {
    expect(sameRepos(new URLSearchParams('user=someone&repo=x'))).toBe('?user=someone');
    expect(sameRepos(new URLSearchParams('demo&repo=x'))).toBe('?demo=');
    expect(sameRepos(new URLSearchParams('trail=a-line'))).toBe('');
    expect(sameRepos(new URLSearchParams('demo&user=someone'))).toBe('?demo=');
  });
});

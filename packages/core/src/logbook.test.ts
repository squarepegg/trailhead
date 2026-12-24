import { expect, it } from 'vitest';
import { memoryStorage } from './health.ts';
import { fetchGithubProjects } from './github.ts';
import { buildViews } from './view.ts';
import { readStamps, recordStamp, readEditions, archiveEdition, keepRideReceipt, takeRideReceipt, type RideReceipt, type TrailStamp } from './logbook.ts';

const url = 'https://github.com/Me/Line';
const stamp: TrailStamp = { url, name: 'Line', rider: 'June', time: 40, at: 100, clean: true, version: 'v2', challenge: '' };
it('takes the minimum per owner, repo and edition regardless of finish order or reload', () => {
  const storage = memoryStorage();
  for (let n = 0; n < 80; n++) {
    const time = 10 + (n * 37) % 41;
    recordStamp(storage, { ...stamp, time, url: n % 2 ? url : url.toLowerCase() });
  }
  for (const other of [{ url: '/demo/Line' }, { url: url.replace('Me', 'you') }, { version: 'v3' }]) {
    expect(recordStamp(storage, { ...stamp, ...other, at: 200 })).toBe('best');
  }
  expect(recordStamp(storage, stamp)).toBe('held');
  expect(readStamps(storage).map(s => s.time)).toEqual([40, 40, 40, 10]);
});
it('freezes the first observation of a release; never substitutes another project', () => {
  const storage = memoryStorage();
  const e = { url, version: 'cup1', release: 'v1', at: 1, merges: 2, label: 'Sprint', snapshot: { commits: 3 } };
  archiveEdition(storage, e);
  archiveEdition(storage, { ...e, at: 2, snapshot: { commits: 4 } });
  archiveEdition(storage, { ...e, version: 'cup2', release: 'v2', at: 3 });
  expect(readEditions(storage, url.toLowerCase()).map(x => x.version)).toEqual(['cup2', 'cup1']);
  expect(readEditions(storage, url)[1]).toEqual(e);
  expect(readEditions(storage, '/demo/Line')).toEqual([]);
});
it('does not claim a saved record on quota failure or treat damaged data as a win', () => {
  for (const raw of ['{', '[]', '[null]', '[{"time":0}]', 'false']) {
    const broken = { getItem: () => raw, setItem() { throw new Error('quota'); } };
    expect(readStamps(broken)).toEqual([]);
    expect(recordStamp(broken, stamp)).toBe('unsaved');
    expect(readEditions(broken, url)).toEqual([]);
  }
});
it('hands off only to the matching repo edition, once, without recording a PB', () => {
  const session = memoryStorage();
  for (const receipt of [
    { url, version: 'v2', outcome: 'finish', time: 42, record: 'held' },
    { url, version: 'v2', outcome: 'finish', time: 10, record: 'unranked' },
    { url, version: 'v2', outcome: 'dnf' },
  ] satisfies RideReceipt[]) {
    keepRideReceipt(session, receipt);
    expect(takeRideReceipt(session, url, 'v3')).toBeUndefined();
    expect(takeRideReceipt(session, url.replace('/Me/', '/Other/'), 'v2')).toBeUndefined();
    expect(takeRideReceipt(session, url.toLowerCase(), 'v2')).toEqual(receipt);
    expect(takeRideReceipt(session, url, 'v2')).toBeUndefined();
  }
  expect(readStamps(session)).toEqual([]);
});

it('ignores broken session receipts and does not prevent a return without storage', () => {
  for (const receipt of ['{', JSON.stringify({ url, version: 'v2', outcome: 'finish', time: -1, record: 'best' }),
    JSON.stringify({ url, version: 'v2', outcome: 'finish', time: 40, record: 'fake' })]) {
    expect(takeRideReceipt({ getItem: () => receipt, setItem: () => {} }, url, 'v2')).toBeUndefined();
  }
  const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  keepRideReceipt(denied, { url, version: 'v2', outcome: 'dnf' });
  expect(takeRideReceipt(denied, url, 'v2')).toBeUndefined();
});

it('only attributes a public event to its actual owner, case-insensitively, including the report timeline', async () => {
  const events = ['me/LINE','another/Line'].map((name, i) => ({type:'PushEvent',repo:{name},created_at:`2026-02-0${i+1}T00:00:00Z`}));
  const input = await fetchGithubProjects('Me', async path => ({ ok:true, status:200, json: async () => path.includes('/events/') ? events :
    [{ name:'Line', html_url:url, created_at:'2026-01-01T00:00:00Z', pushed_at:null }] }));
  const [view] = buildViews(input, Date.UTC(2026,2));
  expect(view!.activity?.map(a => a.ts)).toEqual([Date.UTC(2026,1,1)]);
});

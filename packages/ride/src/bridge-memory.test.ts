import { DAY_MS, type StorageLike } from '@viz/core';
import { afterEach, expect, it, vi } from 'vitest';
import { readBridgeMemory, rememberBridgeExit, type BridgeLine } from './bridge-memory.ts';
import { comparisonReceipt, type ComparisonAttempt } from './comparison-ride.ts';
import { featuredSurvey } from './living-panel.ts';
import { trailVersion } from './living-track.ts';
import type { Run } from './run.ts';

function persisted(entries = new Map<string, string>()): StorageLike {
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value); },
  };
}

afterEach(() => vi.unstubAllGlobals());

it('keeps the latest speed per actual line in just one exact physics and geometry edition', () => {
  const entries = new Map<string, string>();
  for (let edition = 0; edition < 12; edition++) {
    // Alternate changing just the physics and just the geometry.
    const physics = 1 + Math.floor((edition + 1) / 2), geometry = Math.floor(edition / 2).toString(16);
    const version = `l2-${physics}-0000000${geometry}`;
    const exits = new Map<BridgeLine, number>();
    expect(readBridgeMemory(persisted(entries), version)).toBeUndefined();
    for (let ride = 0; ride < 8; ride++) {
      const line = (edition + Math.floor(ride / 3)) % 2 ? 'timber' : 'dirt';
      const kph = (edition * 17 + ride * 23) % 101;
      rememberBridgeExit(persisted(entries), version, line, kph);
      exits.set(line, kph);
      expect(readBridgeMemory(persisted(entries), version)).toEqual({ exits: Object.fromEntries(exits), last: line });
    }
    expect(readBridgeMemory(persisted(entries), `l2-${physics + 1}-0000000${geometry}`)).toBeUndefined();
    expect(readBridgeMemory(persisted(entries), `l2-${physics}-0000000f`)).toBeUndefined();
    expect(entries.size).toBe(1);
  }
  expect(readBridgeMemory(persisted(entries), 'l2-1-00000000')).toBeUndefined();
});

it('rejects corrupt records and can replace them with the next clean reading', () => {
  const entries = new Map<string, string>();
  const version = 'l2-7-00000000';
  const store = persisted(entries);
  rememberBridgeExit(store, version, 'dirt', 41);
  const [key] = entries.keys();
  const valid = { version, last: 'timber', exits: { dirt: 41, timber: 59 } };
  const badRecords = [
    { ...valid, version: 7 }, { ...valid, last: 'elsewhere' }, { ...valid, exits: [] },
    { ...valid, exits: { dirt: 41 } }, { ...valid, exits: { ...valid.exits, road: 2 } },
    ...[null, -1, 8.5, '47', Number.MAX_SAFE_INTEGER + 1].map(dirt => ({ ...valid, exits: { ...valid.exits, dirt } })),
  ];
  for (const bad of ['{', 'null', '[]', ...badRecords.map(data => JSON.stringify(data)),
    `{"version":"${version}","last":"dirt","exits":{"dirt":1e999}}`]) {
    entries.set(key!, bad);
    expect(readBridgeMemory(store, version), bad).toBeUndefined();
    rememberBridgeExit(store, version, 'timber', 53);
    expect(readBridgeMemory(store, version), bad).toEqual({ exits: { timber: 53 }, last: 'timber' });
  }
});

it('retains existing readings when a new speed or storage operation fails', () => {
  const store = persisted();
  const version = 'l2-9-abcd';
  rememberBridgeExit(store, version, 'dirt', 43);
  for (const speed of [-1, 12.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    rememberBridgeExit(store, version, 'timber', speed);
  }
  const disabled = () => { throw new Error('Storage unavailable'); };
  const unreadable = { ...store, getItem: disabled }, unwritable = { ...store, setItem: disabled };
  expect(readBridgeMemory(undefined, version)).toBeUndefined();
  expect(readBridgeMemory(unreadable, version)).toBeUndefined();
  rememberBridgeExit(unreadable, version, 'timber', 37);
  rememberBridgeExit(unwritable, version, 'timber', 37);
  expect(readBridgeMemory(store, version)).toEqual({ exits: { dirt: 43 }, last: 'dirt' });
});

it('remembers the clean classified exit from the receipt, never the suggested line or a failed attempt', () => {
  vi.stubGlobal('document', { createElement: () => ({ childElementCount: 0, append() {} }) });
  const survey = featuredSurvey('event-flow', undefined);
  const version = trailVersion(survey.trail);
  const entries = new Map<string, string>();
  const attempt: ComparisonAttempt = {
    side: 'current', goal: 'timber', session: {
      offer: { kind: 'bridge', current: { survey, landmark: { section: 0, name: 'The broken bridge' } } },
      tried: new Set(), exits: {}, backToBoard() {},
    },
  };
  const line = 'Broken timber';
  const rush = { activeLine: null, completedLine: null, failedLine: null };
  const clean = { course: { trail: { choice: { line: { name: line } } } }, bike: { speed: 12.1 },
    rush, over: true, dead: false, crashes: 0 };
  function receipt(run: object): void {
    comparisonReceipt(run as Run, attempt, () => {}, persisted(entries));
  }
  receipt(clean);
  expect(readBridgeMemory(persisted(entries), version)).toEqual({ exits: { dirt: 44 }, last: 'dirt' });
  const timber = { ...clean, bike: { speed: 15.9 }, rush: { ...rush, completedLine: line } };
  receipt(timber);
  const measured = { exits: { dirt: 44, timber: 57 }, last: 'timber' };
  const tomorrow = { ...survey.trail, surveyed: survey.trail.surveyed + DAY_MS };
  expect(readBridgeMemory(persisted(entries), trailVersion(tomorrow))).toEqual(measured);
  for (const failed of [
    { over: false }, { dead: true }, { crashes: 1 },
    { rush: { ...rush, activeLine: line } }, { rush: { ...rush, failedLine: line } },
  ]) {
    receipt({ ...clean, bike: { speed: 31.3 }, ...failed });
    expect(readBridgeMemory(persisted(entries), version)).toEqual(measured);
    expect(attempt.session.exits).toEqual(measured.exits);
  }
});

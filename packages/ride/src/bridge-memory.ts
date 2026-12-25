import type { StorageLike } from '@viz/core';

export type BridgeLine = 'dirt' | 'timber';
interface BridgeMemory {
  exits: Partial<Record<BridgeLine, number>>;
  last: BridgeLine;
}

const KEY = 'trailhead.bridge-memory.v1';

function isLine(value: unknown): value is BridgeLine {
  return value === 'dirt' || value === 'timber';
}

function isExit(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function decode(raw: string | null, version: string): BridgeMemory | undefined {
  if (raw === null) return;
  let data: unknown;
  try { data = JSON.parse(raw); }
  catch { return; }
  if (!isObject(data) || data.version !== version || !isLine(data.last) || !isObject(data.exits)) return;
  const exits: BridgeMemory['exits'] = {};
  for (const [line, speed] of Object.entries(data.exits)) {
    if (!isLine(line) || !isExit(speed)) return;
    exits[line] = speed;
  }
  if (exits[data.last] !== undefined) return { exits, last: data.last };
}

export function readBridgeMemory(store: StorageLike | undefined, version: string): BridgeMemory | undefined {
  try { if (store) return decode(store.getItem(KEY), version); }
  catch { /* Practice can still show readings for this visit. */ }
}

/** A clean exit replaces only its line's reading, or starts a single record for the new edition. */
export function rememberBridgeExit(store: StorageLike, version: string, line: BridgeLine, kph: number): void {
  if (!isExit(kph)) return;
  try {
    const exits = decode(store.getItem(KEY), version)?.exits ?? {};
    exits[line] = kph;
    store.setItem(KEY, JSON.stringify({ version, exits, last: line }));
  } catch { /* Practice can still show readings for this visit. */ }
}

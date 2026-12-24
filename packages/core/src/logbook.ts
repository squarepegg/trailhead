import type { StorageLike } from './health.ts';

/** The dashboard can link a historical survey, but only race current inputs. */
export const DOWNHILL_PHYSICS = 8;

/** A personal record is never a GitHub signal or a claim about another rider. */
export interface TrailStamp {
  url: string;
  version: string;
  name: string;
  time: number;
  at: number;
  clean: boolean;
  release?: string;
  rider: string;
  challenge: string;
}

export interface Edition {
  url: string;
  version: string;
  at: number;
  release?: string;
  label: string;
  merges: number;
  /** Only the ride understands (and validates) the frozen course recipe. */
  snapshot: unknown;
}

/** A single navigation handoff, kept in session storage, never a personal-best record. */
export type RideReceipt = { url: string; version: string } & (
  | { outcome: 'finish'; time: number; record: 'best' | 'held' | 'unavailable' | 'unranked' }
  | { outcome: 'dnf' }
);

const RECEIPT = 'trailhead.return.v1';

export function keepRideReceipt(store: StorageLike | undefined, receipt: RideReceipt): void {
  try { store?.setItem(RECEIPT, JSON.stringify(receipt)); }
  catch { /* Without session storage the report still has the normal logbook. */ }
}

export function takeRideReceipt(store: StorageLike | undefined, url: string, version: string): RideReceipt | undefined {
  try {
    const raw = store?.getItem(RECEIPT);
    if (!raw || raw.length > 2048) return;
    const receipt = JSON.parse(raw) as RideReceipt | null;
    if (!receipt || typeof receipt.url !== 'string' || receipt.url.toLowerCase() !== url.toLowerCase() || receipt.version !== version) return;
    if (receipt.outcome !== 'dnf' && (receipt.outcome !== 'finish' || !Number.isFinite(receipt.time) || receipt.time <= 0 ||
      !['best', 'held', 'unavailable', 'unranked'].includes(receipt.record))) return;
    store?.setItem(RECEIPT, '');
    return receipt;
  } catch { return undefined; }
}

const TIMES = 'trailhead.stamps.v1', ARCHIVE = 'trailhead.editions.v1';
function entries<T extends Edition | TrailStamp>(store: StorageLike | undefined, key: string): T[] {
  try {
    const rows: T[] = JSON.parse(store?.getItem(key) ?? '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => row && typeof row.url === 'string' && typeof row.version === 'string' && Number.isFinite(row.at)
      && (row.release === undefined || typeof row.release === 'string')
      && (key === ARCHIVE ? 'label' in row && typeof row.label === 'string' && Number.isSafeInteger(row.merges) && row.merges >= 0 :
        'time' in row && Number.isFinite(row.time) && row.time > 0 && typeof row.name === 'string' && typeof row.rider === 'string'
        && typeof row.clean === 'boolean' && typeof row.challenge === 'string' && (!row.challenge || row.challenge.startsWith('#line='))));
  } catch { return []; }
}
function save(store: StorageLike | undefined, key: string, rows: (Edition | TrailStamp)[], limit: number): boolean {
  if (!store) return false;
  rows.sort((a,b) => b.at - a.at);
  if (rows.length > limit) rows.length = limit;
  try { store.setItem(key, JSON.stringify(rows)); return true; }
  catch { return false; }
}
function same(a: Edition | TrailStamp, b: Edition | TrailStamp) {
  return a.version === b.version && a.url.toLowerCase() === b.url.toLowerCase();
}
export function readStamps(store: StorageLike | undefined): TrailStamp[] {
  return entries<TrailStamp>(store, TIMES);
}
export function recordStamp(store: StorageLike | undefined, stamp: TrailStamp): 'best' | 'held' | 'unsaved' {
  const rows = readStamps(store);
  const i = rows.findIndex(r => same(r, stamp));
  if (i !== -1 && rows[i]!.time <= stamp.time) return 'held';
  if (i === -1) rows.push(stamp);
  else rows[i] = stamp;
  return save(store, TIMES, rows, 36) ? 'best' : 'unsaved';
}
export function readEditions(store: StorageLike | undefined, url: string): Edition[] {
  const key = url.toLowerCase();
  return entries<Edition>(store, ARCHIVE).filter(row => row.url.toLowerCase() === key);
}
export function archiveEdition(store: StorageLike | undefined, edition: Edition): boolean {
  const rows = entries<Edition>(store, ARCHIVE);
  if (rows.some(r => same(r, edition))) return true;
  rows.push(edition);
  return save(store, ARCHIVE, rows, 96);
}

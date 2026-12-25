import type { StorageLike } from './health.ts';

const KEY = 'trailhead.village-visit.v1';

export function hasVillageVisit(store?: StorageLike): boolean {
  try { return (store ?? globalThis.localStorage)?.getItem(KEY) === '1'; }
  catch { return false; }
}

/** Only mark a visit once the Today on the Mountain board has opened. */
export function rememberVillageVisit(store?: StorageLike): void {
  try { (store ?? globalThis.localStorage)?.setItem(KEY, '1'); }
  catch { /* Returning is optional when storage is unavailable. */ }
}

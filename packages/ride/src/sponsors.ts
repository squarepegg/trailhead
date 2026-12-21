import { SUPPORTED_PHYSICS } from './mountain.ts';

export type Sponsor = 'pine' | 'peak' | 'storm';
export interface Career {
  contracts: Sponsor[];
  stamps: string[];
  rivals: Record<string, { wins: number; losses: number }>;
  best: Record<string, number>;
  tour?: { week: string; times: number[] };
}

// A single finish can improve several records and unlock a component at once.
// Read at the point of use rather than caching the shop's initial inventory.
const key = `trailhead.career.v1.physics${SUPPORTED_PHYSICS}`;
let session: Career | undefined;

export function loadCareer(): Career {
  if (session) return session;
  try {
    const current = globalThis.localStorage?.getItem(key);
    const raw = current ?? globalThis.localStorage?.getItem('trailhead.career.v1');
    if (raw) {
      const data: Career = JSON.parse(raw);
      if (Array.isArray(data?.contracts) && Array.isArray(data.stamps) &&
          data.rivals && typeof data.rivals === 'object' &&
          Object.values(data.rivals).every(r => Number.isSafeInteger(r?.wins) && Number.isSafeInteger(r?.losses)) &&
          data.best && typeof data.best === 'object' && Object.values(data.best).every(Number.isFinite) &&
          (!data.tour || (Array.isArray(data.tour.times) && data.tour.times.every(Number.isFinite)))) {
        if (!current) {
          data.best = {};
          delete data.tour;
        }
        return data;
      }
    }
  } catch (e) {
    if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
  }
  return { contracts: [], stamps: [], rivals: {}, best: {} };
}

export function saveCareer(data: Career): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    session = undefined;
    return true;
  } catch (e) {
    if (!(e instanceof DOMException || e instanceof ReferenceError)) throw e;
    session = data;
    return false;
  }
}

export function sponsorUnlocked(id: Sponsor): boolean {
  return loadCareer().contracts.includes(id);
}

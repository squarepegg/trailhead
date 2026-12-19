import { validateBlueprint, type Blueprint } from './blueprint.ts';

const KEY = 'trailhead.ride2.trails';
const MAX_SAVES = 32;
const PREFIX = '#trail=';
export const LINK_LIMIT = 8192;

/** Recordings can start partway down a trail. Library snapshots always start at the gate. */
function snapshot(value: unknown): Blueprint {
  const design = validateBlueprint(value);
  delete design.start;
  return design;
}

/** URL-safe UTF-8 JSON. Links are data only: no remote loading or navigation. */
export function trailHash(b: Blueprint): string {
  const design = snapshot(b);
  const bytes = new TextEncoder().encode(JSON.stringify(design));
  return PREFIX + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeTrail(hash: string): Blueprint {
  if (hash.length > LINK_LIMIT || !hash.startsWith(PREFIX) || !/^[a-zA-Z0-9_-]+$/.test(hash.slice(PREFIX.length))) {
    throw new Error('Invalid trail link');
  }
  const raw = atob(hash.slice(PREFIX.length).replaceAll('-', '+').replaceAll('_', '/'));
  const json = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
  return snapshot(JSON.parse(json));
}

/** The reviewed catalog ships with the game. To publish a reviewed submission,
 * add decodeTrail('#trail=…') to this list using the submitted fragment. */
export const REVIEWED: readonly Blueprint[] = [
  {
    version: 1, name: 'Fern Gully', pieces: [
      { kind: 'earth', grade: 16, heights: [3, -5, 5], decor: [{ kind: 'fir', at: 30, distance: 5, side: -1 }] },
      { kind: 'berm', grade: 9, side: 1, length: 62, sweep: 24, apex: 45, decor: [{ kind: 'cairn', at: 68, distance: 4, side: 1 }] },
      { kind: 'table', grade: 18, ramp: 7, rise: 15, span: 4, drop: 6, decor: [{ kind: 'flag', at: 27, distance: 3, side: 1 }] },
      { kind: 'bridge', grade: 8, length: 18, depth: 42, decor: [{ kind: 'tent', at: 100, distance: 6, side: -1 }] },
    ],
  },
  {
    version: 1, name: 'North Shore Social', pieces: [
      { kind: 'bridge', grade: 16, length: 18, depth: 52, decor: [{ kind: 'fir', at: 0, distance: 4, side: -1 }] },
      { kind: 'skinny', grade: 12, length: 20, offset: 0, decor: [] },
      { kind: 'wallride', grade: 15, decor: [{ kind: 'flag', at: 5, distance: 4, side: 1 }] },
      { kind: 'fork', grade: 14, decor: [] },
      { kind: 'berm', grade: 9, side: -1, length: 74, sweep: 32, apex: 56, decor: [{ kind: 'tent', at: 80, distance: 6, side: 1 }] },
    ],
  },
  {
    version: 1, name: 'Switchyard', pieces: [
      { kind: 'earth', grade: 23, heights: [0, -4, -9, 0], decor: [{ kind: 'flag', at: 0, side: -1, distance: 3 }] },
      { kind: 'table', grade: 24, ramp: 7, rise: 23, span: 6, drop: 5, decor: [] },
      { kind: 'rail', grade: 13, length: 16, offset: 5, decor: [{ kind: 'cairn', at: 12, side: 1, distance: 4 }] },
      { kind: 'gap', grade: 28, ramp: 8, rise: 27, span: 6, drop: 16, decor: [{ kind: 'flag', at: 35, side: -1, distance: 3 }] },
      { kind: 'earth', grade: 5, heights: [0, 3, 0, -4], decor: [] },
    ],
  },
];

/** Newest first. A save is a snapshot, so a remix never overwrites another rider's version. */
export function savedTrails(): Blueprint[] {
  const data = localStorage.getItem(KEY);
  if (!data) return [];
  if (data.length > MAX_SAVES * LINK_LIMIT) throw new Error('Gallery is too large');
  const designs: unknown = JSON.parse(data);
  if (!Array.isArray(designs) || designs.length > MAX_SAVES) throw new Error('Invalid gallery');
  return designs.map(snapshot);
}

export function updateGallery(b: Blueprint, remove = false): string {
  try {
    const design = snapshot(b);
    const json = JSON.stringify(design);
    const kept = savedTrails().filter(d => JSON.stringify(d) !== json);
    if (!remove) {
      if (kept.length === MAX_SAVES) return 'Gallery full. Remove a saved version first.';
      kept.unshift(design);
    }
    localStorage.setItem(KEY, JSON.stringify(kept));
    return remove ? 'Removed from this browser.' : 'Saved to this browser.';
  } catch {
    return 'Could not change browser storage. Copy a share link to keep this trail.';
  }
}

import { validSetup } from './bikes.ts';
import { STEP } from './bike.ts';
import { CONDITIONS, DEFAULT_RIDE, DIFFICULTIES, SUPPORTED_PHYSICS, type RideOptions } from './mountain.ts';
import { trailById, type Trail } from './park.ts';
import { validMask, type Recording } from './replay.ts';

export interface Challenge {
  trail: Trail;
  options: RideOptions;
  inputs: Recording['inputs'];
  ticks: number;
}

// Only public park coordinates and buttons go in the fragment. Never share repo
// views, browser identity or tune events; never apply a recording's global settings.
const PREFIX = '#ghost=4.';
// Older readers ignore extra header fields. Keep short links compatible, but
// don't let those readers race a long ghost with the wrong physics.
const LONG_PREFIX = '#ghost=5.';
const SUPPORTED_PREFIX = `#ghost=${SUPPORTED_PHYSICS}.`;
// Allow a slow summit-to-village descent. Even full analogue input every tick
// stays below a 2 MiB URL at 120 Hz (12 base64 characters per tick).
export const MAX_GHOST_TICKS = 20 * 60 / STEP;

// Base-128 integers. A mask can span eight bytes; shifts silently discard
// the high bits carrying trigger and body positions.
function pack(value: number): string {
  let out = '';
  while (value >= 128) {
    out += String.fromCharCode(128 + value % 128);
    value = Math.floor(value / 128);
  }
  return out + String.fromCharCode(value);
}

/** Both shared and personal ghosts start at the gate on fresh dirt. */
export function isGhostStart(run: Recording['run']): boolean {
  return run.at === 2 && (run.speed === undefined || run.speed === 12) && !run.initialRuts?.length;
}

export function challengeLink(rec: Recording, settings: RideOptions, page: string): string {
  const { run, course } = rec;
  const trail = trailById(course.trail);
  if (!rec.expect?.finished || !trail?.downhill || !isGhostStart(run) || run.activity || run.practice || run.party || run.event ||
      rec.strokes?.length || rec.tuneEvents?.length || Object.keys(run.tune).length || Object.keys(course.tune).length || rec.ticks > MAX_GHOST_TICKS) {
    throw new Error('Finish a full park race to share a ghost.');
  }
  const assists = +settings.line | (+settings.brake << 1) | (+settings.landing << 2);
  const header = [trail.id, run.condition, assists, run.setup ?? null, rec.ticks];
  if (trail.wild) header.push(course.difficulty ?? 'simulation');
  const url = new URL(page);
  url.search = '';
  const supported = course.difficulty && course.difficulty !== 'simulation';
  url.hash = (supported ? SUPPORTED_PREFIX : trail.wild ? LONG_PREFIX : PREFIX) + btoa(JSON.stringify(header)) + '.' + packInputs(rec);
  return url.href;
}

export function packInputs(rec: Pick<Recording, 'inputs' | 'ticks'>): string {
  let packed = '';
  let ticks = 0;
  for (const [mask, count] of rec.inputs) {
    if (!validMask(mask) || !Number.isSafeInteger(count) || count < 1 || (ticks += count) > MAX_GHOST_TICKS) throw new Error('Invalid ghost inputs');
    packed += pack(mask) + pack(count);
  }
  if (!ticks || ticks !== rec.ticks) throw new Error('Incomplete ghost');
  return btoa(packed);
}

export function readChallenge(hash: string): Challenge {
  const invalid = new Error('Invalid ghost or incompatible physics. Ask for a new race link.');
  // Worst case: one eight-byte mask and one count byte per tick, then base64.
  const supported = hash.startsWith(SUPPORTED_PREFIX);
  const long = supported || hash.startsWith(LONG_PREFIX);
  const prefix = supported ? SUPPORTED_PREFIX : long ? LONG_PREFIX : PREFIX;
  if (!hash.startsWith(prefix) || hash.length > MAX_GHOST_TICKS * 12 + 2048) throw invalid;
  const [head, body, extra] = hash.slice(prefix.length).split('.');
  if (!head || head.length > 2048 || !body || extra !== undefined) throw invalid;
  const header = JSON.parse(atob(head));
  if (!Array.isArray(header) || header.length !== (long ? 6 : 5)) throw invalid;
  const [id, condition, flags, setup, expectedTicks, difficulty] = header;
  if (!Number.isSafeInteger(expectedTicks) || expectedTicks < 1 || expectedTicks > MAX_GHOST_TICKS) throw invalid;
  const trail = trailById(id);
  if (!trail?.downhill || !CONDITIONS.includes(condition) || !Number.isInteger(flags) || flags < 0 || flags > 7 || (setup !== null && !validSetup(setup))) throw invalid;
  if (long && (!trail.wild || !DIFFICULTIES.includes(difficulty) || supported !== (difficulty !== 'simulation'))) throw invalid;
  const options: RideOptions = { ...DEFAULT_RIDE, condition, setup: setup ?? undefined, line: !!(flags & 1), brake: !!(flags & 2), landing: !!(flags & 4) };
  if (trail.wild) options.difficulty = difficulty ?? 'simulation';
  return { trail, options, inputs: unpackInputs(body, expectedTicks), ticks: expectedTicks };
}

export function unpackInputs(body: string, expectedTicks: number): Challenge['inputs'] {
  const invalid = new Error('Invalid ghost inputs');
  if (!Number.isSafeInteger(expectedTicks) || expectedTicks < 1 || expectedTicks > MAX_GHOST_TICKS || body.length > expectedTicks * 12) throw invalid;
  const bytes = atob(body);
  const inputs: Challenge['inputs'] = [];
  let ticks = 0;
  let i = 0;
  function next(): number {
    let value = 0;
    for (let place = 1; i < bytes.length && place <= 2 ** 49; place *= 128) {
      const byte = bytes.charCodeAt(i++);
      value += (byte & 127) * place;
      if (byte < 128) {
        if (!byte && place !== 1) throw invalid;
        return value;
      }
    }
    throw invalid;
  }
  while (i < bytes.length) {
    const mask = next(), n = next();
    ticks += n;
    if (!n || ticks > expectedTicks || !validMask(mask)) throw invalid;
    inputs.push([mask, n]);
  }
  if (ticks !== expectedTicks) throw invalid;
  return inputs;
}

import { archiveEdition, readEditions, readStamps, recordStamp, type StorageLike, type TrailStamp } from '@viz/core';
import { isGhostStart, packInputs, unpackInputs } from './challenge.ts';
import { canyonName, isQuiet } from './descent.ts';
import { livingCourse, trailVersion, type LivingTrail } from './living.ts';
import { trailState, validSnapshot } from './living-data.ts';
import { STEP } from './bike.ts';
import { SUPPORTED_PHYSICS } from './mountain.ts';
import { decode, type Recording } from './replay.ts';
import { Run } from './run.ts';

export function trailUrl(t: LivingTrail) {
  return t.demo ? `/demo/${t.repo}` : `https://github.com/${t.owner}/${t.repo}`;
}

export function edition(store: StorageLike | undefined, url: string, version: string) {
  const t = readEditions(store, url).find(e => e.version === version)?.snapshot;
  // A frozen survey survives a drivetrain change; only the ghost needs
  // identical physics. Still require the entire geometry digest to match.
  if (validSnapshot(t) && trailUrl(t).toLowerCase() === url.toLowerCase() &&
      trailVersion(t) === version.replace(/^l2-\d+-/, `l2-${SUPPORTED_PHYSICS}-`)) return t;
}

function keep(store: StorageLike | undefined, snapshot: LivingTrail) {
  const release = snapshot.race ? snapshot.release!.tag : undefined;
  return archiveEdition(store, { url: trailUrl(snapshot), snapshot, version: trailVersion(snapshot), release,
    label: release ? `${release} Cup` : snapshot.edition ? 'Trail preview' : `${snapshot.commits} commits`,
    at: Date.now(), merges: snapshot.merges });
}

/** A Cup is the first survey seen for a release, not today's head with an old tag painted over it. */
export function archiveTrail(store: StorageLike | undefined, t: LivingTrail) {
  const url = trailUrl(t);
  const saved = keep(store, t);
  if (!t.release) return { saved };
  for (const { snapshot } of readEditions(store, url)) {
    if (validSnapshot(snapshot) && snapshot.race && snapshot.id === t.id && snapshot.release?.id === t.release.id &&
        trailUrl(snapshot).toLowerCase() === url.toLowerCase()) return { saved: keep(store, snapshot) && saved, cup: snapshot };
  }
  const cup = { ...t, race: true };
  return { saved: keep(store, cup) && saved, cup };
}

export function raceGoal(t: LivingTrail) {
  const pr = t.prs?.at(-1);
  if (t.race) return { label: `${t.release!.tag} Cup · ${t.contributors.length ? 'Beat the contributor bots' : 'Clean sprint'}`,
    passed: (r: Run) => t.contributors.length ? r.rank === 1 : !r.crashes };
  if (t.descent === 'spillway') return { label: 'Tailrace · Finish without a crash', passed: (r: Run) => !r.crashes };
  if (t.descent && isQuiet(t)) return { label: `Clear ${canyonName(t)} · finish without a crash`, passed: (r: Run) => !r.crashes };
  if (pr) return { label: `PR #${pr.number} · Land every merge clean`, passed: (r: Run) => t.prs!.every(p => r.cleanMerges?.has(p.number)) };
  if (t.restored) return { label: 'Reopening · Bring it home without a crash', passed: (r: Run) => !r.crashes };
  if (trailState(t) === 'Closed') return { label: 'Patrol · Inspect the line without crashing', passed: (r: Run) => !r.crashes };
  return { label: 'First tracks · Finish clean', passed: (r: Run) => !r.crashes };
}

const PREFIX = '#line=1.';
const BOARD = 'trailhead.invitations.v1';
const MAX_TICKS = 36000;
interface Rival { url: string; version: string; name: string; ticks: number; challenge: string }
export interface LineMatch extends Rival { trail: LivingTrail; inputs: Recording['inputs'] }

/** A share contains only the public course recipe, volunteered alias and buttons. No page URL, recording or browser identifiers. */
export function invite(rec: Recording, name: string) {
  const { run, course } = rec;
  const t = run.activity?.living;
  if (course.physics !== SUPPORTED_PHYSICS || !t || !validSnapshot(t) || run.activity?.kind !== 'living' || !rec.expect?.finished || !isGhostStart(run) || run.practice || run.party ||
      run.event || run.setup || run.section !== undefined || run.condition !== 'bluebird' || rec.tuneEvents?.length || rec.strokes?.length ||
      Object.keys(run.tune).length || Object.keys(course.tune).length || rec.ticks > MAX_TICKS) throw new Error('Complete a stock trail to share a ghost.');
  const head = encodeURIComponent(JSON.stringify([t, trailVersion(t), name.trim().slice(0, 24) || 'Visitor', rec.ticks]));
  if (head.length > 24000) throw new Error('This survey is too large to share.');
  return `${PREFIX}${btoa(head)}.${packInputs(rec)}`;
}

function rivals(store: StorageLike | undefined): Rival[] {
  try {
    const rows = JSON.parse(store?.getItem(BOARD) ?? '[]');
    if (!Array.isArray(rows) || rows.length > 16) return [];
    return rows.filter(r => typeof r?.url === 'string' && typeof r.name === 'string' && r.name.length <= 24 && typeof r.version === 'string' &&
      Number.isSafeInteger(r.ticks) && r.ticks > 0 && r.ticks <= MAX_TICKS && typeof r.challenge === 'string' && r.challenge.startsWith(PREFIX));
  } catch { return []; }
}
export function friendBoard(store: StorageLike | undefined, t: LivingTrail) {
  const url = trailUrl(t).toLowerCase(), version = trailVersion(t);
  return rivals(store).filter(r => {
    if (r.url.toLowerCase() !== url || r.version !== version) return false;
    try {
      const match = join(r.challenge);
      return match.url.toLowerCase() === url && match.version === version && r.ticks === match.ticks && r.name === match.name;
    } catch { return false; }
  }).sort((a, b) => a.ticks - b.ticks);
}

function unpack(hash: string): LineMatch {
  const error = new Error('Incomplete challenge or incompatible course.');
  if (!hash.startsWith(PREFIX) || hash.length > 33000 + 12 * MAX_TICKS) throw error;
  const [head, body, extra] = hash.slice(PREFIX.length).split('.');
  if (!head || head.length > 32000 || !body || extra !== undefined) throw error;
  const header = JSON.parse(decodeURIComponent(atob(head)));
  if (!Array.isArray(header) || header.length !== 4) throw error;
  const [trail, version, name, ticks] = header;
  if (!validSnapshot(trail) || version !== trailVersion(trail) || typeof name !== 'string' || !name.trim() || name.length > 24 || ticks > MAX_TICKS) throw error;
  return { url: trailUrl(trail), version, name, ticks, challenge: hash, trail, inputs: unpackInputs(body, ticks) };
}

export function savedRaces(store: StorageLike | undefined) {
  return rivals(store).flatMap(row => {
    try { return [join(row.challenge)]; }
    catch { return []; }
  });
}

const verified = new Map<string, LineMatch>();
/** Verify the actual finish before offering a race. The sender never chooses a time or contributes a personal stamp. */
export function join(hash: string): LineMatch {
  const known = verified.get(hash);
  if (known) return known;
  const match = unpack(hash);
  const { trail, inputs } = match;
  const run = Run.solo(livingCourse({ kind:'living', trail:'living', living:trail }));
  for (const [mask,n] of inputs) {
    const buttons = decode(mask);
    for (let i = 0; i < n; i++) {
      if (run.over) throw new Error('Ghost goes beyond the finish.');
      run.step(buttons);
    }
  }
  if (!run.over || run.dead) throw new Error('Ghost never finished.');
  if (verified.size >= 16) verified.delete(verified.keys().next().value!);
  verified.set(hash, match);
  return match;
}

export function acceptRace(store: StorageLike | undefined, match: LineMatch) {
  if (!store) return false;
  const rows = rivals(store);
  if (rows.some(r => r.challenge === match.challenge)) return true;
  const { trail: _trail, inputs: _inputs, ...rival } = match;
  try { store.setItem(BOARD, JSON.stringify([rival, ...rows.slice(0, 15)])); return true; }
  catch { return false; }
}

export function personalGhost(store: StorageLike | undefined, t: LivingTrail) {
  const version = trailVersion(t), url = trailUrl(t).toLowerCase();
  const stamp = readStamps(store).find(s => s.version === version && s.url.toLowerCase() === url);
  if (!stamp?.challenge) return;
  try {
    const match = join(stamp.challenge);
    if (match.version === version && match.url.toLowerCase() === url && Math.abs(match.ticks * STEP - stamp.time) < .001) return match;
  } catch { /* An incompatible old ghost does not stop the rider starting. */ }
}

export function markFinish(store: StorageLike | undefined, rec: Recording, rider: string) {
  const t = rec.run.activity!.living!;
  const stamp: TrailStamp = { url: trailUrl(t), name: t.repo, rider, time: rec.expect!.time, at: Date.now(),
    clean: rec.expect!.crashes === 0, version: trailVersion(t), release: t.race ? t.release!.tag : undefined,
    challenge: invite(rec, rider) };
  keep(store, t);
  return { result: recordStamp(store, stamp), stamp };
}

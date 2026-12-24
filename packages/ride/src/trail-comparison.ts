import { DAY_MS, readStamps, type StorageLike, type TrailStamp } from '@viz/core';
import { choiceSection, runIn } from './agenda.ts';
import type { BoardLandmark } from './board-landmark.ts';
import type { Course, Section } from './course.ts';
import { shippedSurvey } from './descent-pair.ts';
import { isQuiet } from './descent.ts';
import { edition, trailUrl } from './dispatch.ts';
import type { FeaturedSurvey } from './living-panel.ts';
import { livingCourse, trailVersion, type LivingTrail } from './living.ts';
import { TROUGH } from './rush.ts';

export type ComparisonVariant = { survey: FeaturedSurvey; landmark: BoardLandmark };
export type TrailComparison =
  | { kind: 'edition'; detail: string; current: ComparisonVariant; previous?: ComparisonVariant }
  | { kind: 'bridge'; current: ComparisonVariant };

const TRAILHEAD_URL = 'https://github.com/squarepegg/trailhead';
const LAST_RANKED = 'trailhead.comparison-ride.v1';
const RECENT = 7 * DAY_MS;
const METRE_TOLERANCE = .05;

function featuredDescent(t: LivingTrail, repo: 'trailhead' | 'event-flow'): boolean {
  const shipped = shippedSurvey(t.owner, t.repo);
  return !!t.descent && !t.race && !t.demo && shipped?.repo === repo && t.id === shipped.id;
}

/** PBs only record when they were set. Keep the actual ride's edition even when the PB stood. */
export function rememberComparisonRide(store: StorageLike | undefined, stamp: TrailStamp): void {
  if (stamp.release !== undefined || stamp.url.toLowerCase() !== TRAILHEAD_URL) return;
  try { store?.setItem(LAST_RANKED, JSON.stringify({ version: stamp.version, at: stamp.at })); }
  catch { /* The ranked logbook still works without this extra local history. */ }
}

function latestRanked(store: StorageLike | undefined): TrailStamp | undefined {
  const stamps = readStamps(store).filter(s => s.release === undefined && s.url.toLowerCase() === TRAILHEAD_URL);
  let latest: TrailStamp | undefined;
  for (const stamp of stamps) if (!latest || stamp.at > latest.at) latest = stamp;
  try {
    const ride: { version?: unknown; at?: unknown } | null = JSON.parse(store?.getItem(LAST_RANKED) ?? 'null');
    const at = ride?.at;
    if (typeof ride?.version === 'string' && typeof at === 'number' && Number.isFinite(at) &&
        (!latest || at >= latest.at)) return stamps.find(s => s.version === ride.version && s.at <= at);
  } catch { /* Older logbooks and unavailable storage have no separate ride pointer. */ }
  return latest;
}

type BuiltSurvey = { survey: FeaturedSurvey; course: Course };
function courseFor(trail: LivingTrail, built?: BuiltSurvey): Course {
  return built?.survey.trail === trail ? built.course : livingCourse({ kind: 'living', trail: 'living', living: trail });
}

type Slot = {
  course: Course;
  section: Section;
  landmark: BoardLandmark;
  hit: { x0: number; x1: number };
  approach: number;
  rise: number;
  deck: number;
};

/** The six groomed jumps are fixed single-hit send sections. The two-hit finale is not a merge slot. */
function mergeSlots(course: Course): Slot[] {
  return course.stretches[0]!.sections.flatMap((section, index) => {
    if (section.kind !== 'send' || !section.label) return [];
    const hits = course.features.filter(f => f.lip !== undefined && f.x0 >= section.x0 && f.x1 <= section.x1);
    const hit = hits[0];
    if (hits.length !== 1 || (hit?.kind !== 'table' && hit?.kind !== 'stepdown') || hit.lip === undefined) return [];
    const lip = hit.lip;
    const deck = course.ground.cases.find(c => Math.abs(c.x0 - (lip + 1)) < METRE_TOLERANCE);
    if (!deck) return [];
    return [{ course, section, landmark: { section: index, name: section.label }, hit,
      approach: runIn(course, index), rise: course.ground.height(lip) - course.ground.height(hit.x0 + TROUGH), deck: deck.x1 - lip }];
  });
}

/** Compare collidable profiles in metres relative to the compression, ignoring uphill translation. */
function profileChanged(a: Slot, b: Slot, start: number, end: number): boolean {
  const ax = a.hit.x0, bx = b.hit.x0;
  const ag = a.course.ground, bg = b.course.ground;
  const elevationOffset = ag.height(ax) - bg.height(bx);
  const differs = (dx: number) => Math.abs(ag.height(ax + dx) - bg.height(bx + dx) - elevationOffset) > METRE_TOLERANCE;
  if (differs(start) || differs(end)) return true;
  // Between consecutive vertices from either profile, their difference is linear.
  for (let i = ag.seg(ax + start) + 1; ag.xs[i]! < ax + end; i++) if (differs(ag.xs[i]! - ax)) return true;
  for (let i = bg.seg(bx + start) + 1; bg.xs[i]! < bx + end; i++) if (differs(bg.xs[i]! - bx)) return true;
  return false;
}

function measuredChange(current: Slot, previous: Slot): string | undefined {
  const rise = current.rise - previous.rise, deck = current.deck - previous.deck;
  const currentStart = current.approach - current.hit.x0, previousStart = previous.approach - previous.hit.x0;
  const currentEnd = current.hit.x1 - current.hit.x0, previousEnd = previous.hit.x1 - previous.hit.x0;
  const approachChanged = Math.abs(currentStart - previousStart) > METRE_TOLERANCE ||
    profileChanged(current, previous, Math.max(currentStart, previousStart), 0);
  const jumpChanged = Math.abs(currentEnd - previousEnd) > METRE_TOLERANCE ||
    profileChanged(current, previous, 0, Math.min(currentEnd, previousEnd));
  const notes: string[] = [];
  if (Math.abs(rise) > METRE_TOLERANCE) notes.push(rise > 0 ? 'a taller lip' : 'a lower lip');
  if (Math.abs(deck) > METRE_TOLERANCE) notes.push(deck > 0 ? 'a longer deck' : 'a shorter deck');
  if (!notes.length && jumpChanged) notes.push('a different jump profile');
  const approach = approachChanged ? ' The run-in also differs.' : '';
  if (notes.length) return `Same jump slot. The current section has ${notes.join(' and ')}.${approach}`;
  if (approachChanged) return 'Same jump shape, with a different run-in in the current section.';
}

function trailheadComparison(survey: FeaturedSurvey, store: StorageLike | undefined, now: number, built?: BuiltSurvey): TrailComparison | undefined {
  const trail = survey.trail, merge = trail.prs?.at(-1);
  if (!featuredDescent(trail, 'trailhead') || isQuiet(trail) || !merge || merge.merged > trail.surveyed || merge.merged > now) return;
  const recent = now - merge.merged <= RECENT;
  const latest = latestRanked(store);
  if (!recent && (!latest || latest.version === trailVersion(trail))) return;
  const slots = mergeSlots(courseFor(trail, built));
  const slot = slots.findIndex(s => s.section.pullRequest === merge.number);
  if (slot < 0) return;
  const next = slots[slot]!;
  const current = { survey, landmark: next.landmark };
  if (!latest) return { kind: 'edition', current, detail: 'Practice the recent merge jump. No earlier ranked section to compare.' };
  if (latest.version === trailVersion(trail)) {
    return { kind: 'edition', current, detail: 'Same edition as your latest ranked ride. Practice the recent merge jump.' };
  }
  const old = edition(store, TRAILHEAD_URL, latest.version);
  if (old && featuredDescent(old, 'trailhead') && !isQuiet(old) && old.surveyed < trail.surveyed &&
      (old.prs?.at(-1)?.merged ?? 0) <= merge.merged) {
    const prior = mergeSlots(courseFor(old))[slot];
    if (prior) {
      const detail = measuredChange(next, prior);
      if (detail) return { kind: 'edition', detail, current, previous: {
        survey: { trail: old, source: 'saved', note: 'Frozen survey from your latest ranked ride.' }, landmark: prior.landmark,
      } };
      if (recent) return { kind: 'edition', current, detail: 'Same section shape as your latest ranked ride. Practice the current jump.' };
    }
  }
  if (recent) return { kind: 'edition', current, detail: 'Practice the recent merge jump. No matching earlier ranked section is available.' };
}

export function trailComparison(trailhead: FeaturedSurvey, eventFlow: FeaturedSurvey, store: StorageLike | undefined,
    now: number, built?: BuiltSurvey): TrailComparison | undefined {
  const park = trailheadComparison(trailhead, store, now, built);
  if (park) return park;
  const trail = eventFlow.trail;
  if (!featuredDescent(trail, 'event-flow') || !isQuiet(trail)) return;
  const course = courseFor(trail, built);
  const choice = course.trail?.choice;
  if (choice?.safe !== 'Dirt roll' || choice.line.name !== 'Broken timber' || !choice.line.wood) return;
  const section = choiceSection(course);
  if (section !== undefined) return { kind: 'bridge', current: { survey: eventFlow, landmark: { section, name: 'The broken bridge' } } };
}

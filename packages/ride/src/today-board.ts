import {
  MOUNTAIN_NOTICE_KIND, MOUNTAIN_NOTICE_REPORT, mountainNoticeSource, rememberVillageVisit, selectMountainNotice,
  type MountainNotice, type StorageLike,
} from '@viz/core';
import { choiceSection } from './agenda.ts';
import { BOARD_DIAMOND, type BoardLandmark } from './board-landmark.ts';
import { readBridgeMemory } from './bridge-memory.ts';
import { BRIDGE_LINES, type BridgeLine, type ComparisonSession } from './comparison-ride.ts';
import type { Course } from './course.ts';
import type { FeaturedRepo } from './featured-flow.ts';
import { describeFeatured, featuredSurvey, refreshFeaturedSurvey, type FeaturedSurvey } from './living-panel.ts';
import { livingCourse, trailVersion } from './living.ts';
import { bridgeComparison, trailheadComparison, type TrailComparison } from './trail-comparison.ts';
import './today-board.css';

export interface Recommendation {
  repo: FeaturedRepo;
  survey: FeaturedSurvey;
  course: Course;
  landmark: BoardLandmark;
  notice: MountainNotice;
}

/** Build the exact course and checkpoint named by the validated public notice. */
export function noticeRecommendation(notice: MountainNotice, store: StorageLike | undefined): Recommendation {
  const survey = describeFeatured(notice.trail, store, notice.source);
  const course = livingCourse({ kind: 'living', trail: 'living', living: notice.trail });
  const sections = course.stretches[0]!.sections;
  const isMerge = notice.kind === 'merge';
  const section = isMerge ? sections.findIndex(s => s.pullRequest === notice.pr && s.label === notice.landmark) : choiceSection(course);
  // These are reconstruction invariants: merge label and terrain share their seed, and the bundled bridge has its choice track.
  if (section === undefined || section < 0) throw new Error('Mountain notice is missing its landmark');
  return { repo: isMerge ? 'trailhead' : 'event-flow', survey, course, landmark: { section, name: notice.landmark }, notice };
}

export interface TodayBoardVisit {
  current?: Recommendation;
  offer?: TrailComparison;
  frozen?: boolean;
  comparison?: ComparisonSession;
}

export function mountTodayBoard(visit: TodayBoardVisit, signal: AbortSignal, actions: {
  ride: (recommendation: Recommendation, event: MouseEvent) => void;
  report: (recommendation: Recommendation) => void;
  compare: (offer: TrailComparison, variant: 'current' | 'previous', goal?: BridgeLine, exits?: ComparisonSession['exits']) => void;
}, bridgeStore: StorageLike | undefined): HTMLElement {
  let store: Storage | undefined;
  try { store = localStorage; } catch { /* The included surveys also work without storage. */ }
  const current = (visit.frozen ? visit.current : undefined) ?? noticeRecommendation(selectMountainNotice(store), store);
  visit.current = current;
  if (!visit.frozen || !Object.hasOwn(visit, 'offer')) {
    visit.offer = current.notice.kind === 'bridge'
      ? bridgeComparison(current.survey, current)
      : trailheadComparison(current.survey, store, Date.now(), current);
  }
  const offer = visit.offer;
  let bridgeGoal: BridgeLine | undefined;
  let bridgeExits: ComparisonSession['exits'] | undefined;

  const root = document.createElement('section');
  root.className = 'today-board';
  root.innerHTML = `<h2>Today on the Mountain</h2>
    <div class="today-board-notice" aria-live="polite" aria-atomic="true">
      <small data-today-kind></small>
      <div class="today-board-title"><span aria-hidden="true">${BOARD_DIAMOND}</span><h3 data-today-landmark></h3></div>
      <p data-today-detail></p>
      <small data-today-source></small>
    </div>
    <div class="today-board-actions">
      <button type="button" class="primary" data-today-ride>Ride this line</button>
      <button type="button" data-today-report>${MOUNTAIN_NOTICE_REPORT[current.notice.kind]}</button>
    </div>
    <div class="today-board-comparison" data-today-comparison hidden>
      <h3>${current.notice.kind === 'bridge' ? 'Compare the bridge lines' : 'Ride what changed'}</h3>
      <p data-today-comparison-detail aria-live="polite"></p>
      <small data-today-comparison-progress></small>
      <div class="today-board-actions">
        <button type="button" data-today-compare-current>Try this section</button>
        <button type="button" data-today-compare-previous hidden>Ride the old section</button>
      </div>
    </div>`;
  const kind = root.querySelector<HTMLElement>('[data-today-kind]')!;
  const landmark = root.querySelector<HTMLElement>('[data-today-landmark]')!;
  const detail = root.querySelector<HTMLElement>('[data-today-detail]')!;
  const source = root.querySelector<HTMLElement>('[data-today-source]')!;
  const ride = root.querySelector<HTMLButtonElement>('[data-today-ride]')!;
  const report = root.querySelector<HTMLButtonElement>('[data-today-report]')!;
  const comparison = root.querySelector<HTMLElement>('[data-today-comparison]')!;
  const comparisonDetail = root.querySelector<HTMLElement>('[data-today-comparison-detail]')!;
  const progress = root.querySelector<HTMLElement>('[data-today-comparison-progress]')!;
  const compareCurrent = root.querySelector<HTMLButtonElement>('[data-today-compare-current]')!;
  const comparePrevious = root.querySelector<HTMLButtonElement>('[data-today-compare-previous]')!;
  const { owner, repo } = current.survey.trail;
  kind.textContent = `${MOUNTAIN_NOTICE_KIND[current.notice.kind]} · ${owner}/${repo}`;
  landmark.textContent = current.landmark.name;
  detail.textContent = current.notice.detail;
  source.textContent = mountainNoticeSource(current.notice);
  const displayComparison = (next: TrailComparison | undefined) => {
    comparison.hidden = !next;
    if (!next) return;
    const session = visit.comparison?.offer === next ? visit.comparison : undefined;
    const previous = next.kind === 'edition' ? next.previous : undefined;
    comparePrevious.hidden = !previous;
    if (next.kind === 'edition') {
      comparisonDetail.textContent = previous
        ? `You rode ${previous.landmark.name} on your last ranked trailhead lap. ${next.detail}` : next.detail;
      compareCurrent.textContent = 'Try this section';
      progress.textContent = session
        ? (['current', 'previous'] as const).filter(side => session.tried.has(side))
          .map(side => side === 'current' ? 'Current section ridden' : 'Old section ridden').join(' · ') : '';
      return;
    }
    const memory = readBridgeMemory(bridgeStore, trailVersion(next.current.survey.trail));
    bridgeExits = session?.exits ?? memory?.exits;
    const other = (line: BridgeLine): BridgeLine => line === 'dirt' ? 'timber' : 'dirt';
    const lines: readonly BridgeLine[] = memory ? [memory.last, other(memory.last)] : ['dirt', 'timber'];
    const measured = lines.filter(line => bridgeExits?.[line] !== undefined);
    if (measured.length === 1) bridgeGoal = other(measured[0]!);
    comparisonDetail.textContent = bridgeGoal ? 'Same start. Try the other line.'
      : measured.length ? '' : 'Same bridge. Compare Dirt roll and Broken timber at the exit.';
    compareCurrent.textContent = bridgeGoal ? `Try ${BRIDGE_LINES[bridgeGoal]}` : 'Try the bridge';
    const readings = measured.map(line => `${BRIDGE_LINES[line]} · ${bridgeExits![line]} km/h`).join(' / ');
    progress.textContent = bridgeGoal ? `Last clean exit: ${readings}` : readings;
  };
  displayComparison(offer);
  ride.addEventListener('click', event => { visit.frozen = true; actions.ride(current, event); }, { signal });
  report.addEventListener('click', () => { visit.frozen = true; actions.report(current); }, { signal });
  compareCurrent.addEventListener('click', () => {
    if (offer) {
      visit.frozen = true;
      actions.compare(offer, 'current', bridgeGoal, bridgeExits);
    }
  }, { signal });
  comparePrevious.addEventListener('click', () => {
    if (offer?.kind === 'edition' && offer.previous) {
      visit.frozen = true;
      actions.compare(offer, 'previous');
    }
  }, { signal });

  if (store && !visit.frozen && !signal.aborted && typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function') {
    const survey = current.notice.kind === 'merge' ? current.survey : featuredSurvey('trailhead', store);
    const request = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    // A new observation is for the next opening. Today's notice and both actions stay pinned.
    void refreshFeaturedSurvey(survey.trail, store, request).catch(() => { /* The pinned notice works without a refresh. */ });
  }
  rememberVillageVisit(store);
  return root;
}

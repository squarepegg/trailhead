import { DAY_MS, rememberVillageVisit, type StorageLike } from '@viz/core';
import { choiceSection } from './agenda.ts';
import { BOARD_DIAMOND, type BoardLandmark } from './board-landmark.ts';
import { readBridgeMemory } from './bridge-memory.ts';
import { BRIDGE_LINES, type BridgeLine, type ComparisonSession } from './comparison-ride.ts';
import type { Course } from './course.ts';
import { isQuiet } from './descent.ts';
import type { FeaturedRepo } from './featured-flow.ts';
import { featuredSurvey, refreshFeaturedSurvey, type FeaturedSurvey } from './living-panel.ts';
import { livingCourse, trailVersion } from './living.ts';
import { trailComparison, type TrailComparison } from './trail-comparison.ts';
import './today-board.css';

const RECENT_MERGE = 7 * DAY_MS;
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const SOURCE = { included: 'Included GitHub survey', saved: 'Saved GitHub survey', live: 'Live GitHub survey' };

type Recommendation = { repo: FeaturedRepo; survey: FeaturedSurvey; course: Course;
  kind: string; landmark: BoardLandmark; detail: string; pr?: number };

function mergeRecommendation(survey: FeaturedSurvey): Recommendation | undefined {
  const { trail } = survey;
  const merge = trail.prs?.at(-1);
  if (!merge || isQuiet(trail)) return;
  const age = Date.now() - merge.merged;
  if (age < 0 || age > RECENT_MERGE || merge.merged > trail.surveyed) return;
  const course = livingCourse({ kind: 'living', trail: 'living', living: trail });
  const sections = course.stretches[0]!.sections;
  const section = sections.findIndex(s => s.pullRequest === merge.number);
  const name = sections[section]?.label;
  if (!name) return;
  return { repo: 'trailhead', survey, course, kind: 'Recent merge', landmark: { section, name },
    detail: `Merged ${DATE.format(merge.merged)} UTC`, pr: merge.number };
}

function recommendation(trailhead: FeaturedSurvey, survey: FeaturedSurvey): Recommendation {
  const merge = mergeRecommendation(trailhead);
  if (merge) return merge;
  const quiet = isQuiet(survey.trail);
  const course = livingCourse({ kind: 'living', trail: 'living', living: survey.trail });
  const name = quiet ? 'The broken bridge' : 'Station bend';
  const section = (quiet ? choiceSection(course) : undefined) ??
    course.stretches[0]!.sections.findIndex(s => s.label === (quiet ? 'The bridge that was' : name));
  return {
    repo: 'event-flow', survey, course, kind: 'Suggested landmark',
    landmark: { section, name },
    detail: quiet ? 'Follow the dirt around the broken deck or ride out over the timber.' : 'Take the banked turn on the groomed line.',
  };
}

export interface TodayBoardVisit {
  current?: Recommendation;
  offer?: TrailComparison;
  frozen?: boolean;
  comparison?: ComparisonSession;
}

export function mountTodayBoard(visit: TodayBoardVisit, signal: AbortSignal, actions: {
  ride: (repo: FeaturedRepo, survey: FeaturedSurvey, landmark: BoardLandmark, event: MouseEvent) => void;
  report: (recommendation: Recommendation) => void;
  compare: (offer: TrailComparison, variant: 'current' | 'previous', goal?: BridgeLine, exits?: ComparisonSession['exits']) => void;
}, bridgeStore: StorageLike | undefined): HTMLElement {
  let store: Storage | undefined;
  try { store = localStorage; } catch { /* The included surveys also work without storage. */ }
  const surveys = visit.frozen ? undefined : {
    trailhead: featuredSurvey('trailhead', store), eventFlow: featuredSurvey('event-flow', store),
  };
  if (surveys) {
    visit.current = recommendation(surveys.trailhead, surveys.eventFlow);
    visit.offer = trailComparison(surveys.trailhead, surveys.eventFlow, store, Date.now(), visit.current);
  }
  let current = visit.current!;
  let offer = visit.offer;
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
      <button type="button" data-today-report>See the repo change</button>
    </div>
    <div class="today-board-comparison" data-today-comparison hidden>
      <h3>Ride what changed</h3>
      <small data-today-comparison-name></small>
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
  const comparisonName = root.querySelector<HTMLElement>('[data-today-comparison-name]')!;
  const progress = root.querySelector<HTMLElement>('[data-today-comparison-progress]')!;
  const compareCurrent = root.querySelector<HTMLButtonElement>('[data-today-compare-current]')!;
  const comparePrevious = root.querySelector<HTMLButtonElement>('[data-today-compare-previous]')!;
  const display = ({ survey, kind: category, landmark: label, detail: note }: Recommendation) => {
    const { owner, repo } = survey.trail;
    kind.textContent = `${category} · ${owner}/${repo}`;
    landmark.textContent = label.name;
    detail.textContent = note;
    source.textContent = SOURCE[survey.source];
  };
  const displayComparison = (next: TrailComparison | undefined) => {
    bridgeGoal = bridgeExits = undefined;
    if (!next && comparison.contains(root.ownerDocument.activeElement)) ride.focus();
    comparison.hidden = !next;
    if (!next) return;
    const session = visit.comparison?.offer === next ? visit.comparison : undefined;
    const previous = next.kind === 'edition' ? next.previous : undefined;
    if (root.ownerDocument.activeElement === comparePrevious && !previous) compareCurrent.focus();
    comparePrevious.hidden = !previous;
    if (next.kind === 'edition') {
      comparisonName.textContent = next.current.survey.trail === current.survey.trail && next.current.landmark.section === current.landmark.section
        ? '' : `trailhead · ${next.current.landmark.name}`;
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
    comparisonName.textContent = '';
    comparisonDetail.textContent = bridgeGoal ? 'Same start. Try the other line.'
      : measured.length ? '' : 'Same bridge. Compare Dirt roll and Broken timber at the exit.';
    compareCurrent.textContent = bridgeGoal ? `Try ${BRIDGE_LINES[bridgeGoal]}` : 'Try the bridge';
    const readings = measured.map(line => `${BRIDGE_LINES[line]} · ${bridgeExits![line]} km/h`).join(' / ');
    progress.textContent = bridgeGoal ? `Last clean exit: ${readings}` : readings;
  };
  display(current);
  displayComparison(offer);
  ride.addEventListener('click', event => actions.ride(current.repo, current.survey, current.landmark, event), { signal });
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

  if (surveys && !signal.aborted) {
    const request = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    void refreshFeaturedSurvey(surveys.trailhead.trail, store, request).then(latest => {
      if (request.aborted || visit.frozen) return;
      const next = recommendation(latest, surveys.eventFlow);
      if (next.survey.trail !== current.survey.trail || next.survey.source !== current.survey.source) {
        visit.current = current = next;
        // Keep the action nodes in place, including whichever one has keyboard focus.
        display(current);
      }
      visit.offer = offer = trailComparison(latest, surveys.eventFlow, store, Date.now(), next);
      displayComparison(offer);
    }, () => { /* Keep the displayed local recommendation if GitHub is unavailable. */ });
  }
  rememberVillageVisit(store);
  return root;
}

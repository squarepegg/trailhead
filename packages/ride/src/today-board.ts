import { DAY_MS } from '@viz/core';
import { choiceSection } from './agenda.ts';
import { BOARD_DIAMOND, type BoardLandmark } from './board-landmark.ts';
import { isQuiet } from './descent.ts';
import type { FeaturedRepo } from './featured-flow.ts';
import { featuredSurvey, refreshFeaturedSurvey, type FeaturedSurvey } from './living-panel.ts';
import { livingCourse } from './living.ts';
import './today-board.css';

const RECENT_MERGE = 7 * DAY_MS;
const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const SOURCE = { included: 'Included GitHub survey', saved: 'Saved GitHub survey', live: 'Live GitHub survey' };

type Recommendation = { repo: FeaturedRepo; survey: FeaturedSurvey; kind: string; landmark: BoardLandmark; detail: string; pr?: number };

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
  return { repo: 'trailhead', survey, kind: 'Recent merge', landmark: { section, name },
    detail: `Merged ${DATE.format(merge.merged)} UTC`, pr: merge.number };
}

function recommendation(trailhead: FeaturedSurvey, store: Storage | undefined): Recommendation {
  const merge = mergeRecommendation(trailhead);
  if (merge) return merge;
  const survey = featuredSurvey('event-flow', store);
  const quiet = isQuiet(survey.trail);
  const course = livingCourse({ kind: 'living', trail: 'living', living: survey.trail });
  const name = quiet ? 'The broken bridge' : 'Station bend';
  const section = (quiet ? choiceSection(course) : undefined) ??
    course.stretches[0]!.sections.findIndex(s => s.label === (quiet ? 'The bridge that was' : name));
  return {
    repo: 'event-flow', survey, kind: 'Suggested landmark',
    landmark: { section, name },
    detail: quiet ? 'Follow the dirt around the broken deck or ride out over the timber.' : 'Take the banked turn on the groomed line.',
  };
}

export function mountTodayBoard(signal: AbortSignal, actions: {
  ride: (repo: FeaturedRepo, survey: FeaturedSurvey, landmark: BoardLandmark, event: MouseEvent) => void;
  report: (survey: FeaturedSurvey, pr?: number) => void;
}): HTMLElement {
  let store: Storage | undefined;
  try { store = localStorage; } catch { /* The included surveys also work without storage. */ }
  const trailhead = featuredSurvey('trailhead', store);
  let current = recommendation(trailhead, store);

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
    </div>`;
  const kind = root.querySelector<HTMLElement>('[data-today-kind]')!;
  const landmark = root.querySelector<HTMLElement>('[data-today-landmark]')!;
  const detail = root.querySelector<HTMLElement>('[data-today-detail]')!;
  const source = root.querySelector<HTMLElement>('[data-today-source]')!;
  const ride = root.querySelector<HTMLButtonElement>('[data-today-ride]')!;
  const report = root.querySelector<HTMLButtonElement>('[data-today-report]')!;
  const display = ({ survey, kind: category, landmark: label, detail: note }: Recommendation) => {
    const { owner, repo } = survey.trail;
    kind.textContent = `${category} · ${owner}/${repo}`;
    landmark.textContent = label.name;
    detail.textContent = note;
    source.textContent = SOURCE[survey.source];
  };
  display(current);
  ride.addEventListener('click', event => actions.ride(current.repo, current.survey, current.landmark, event), { signal });
  report.addEventListener('click', () => actions.report(current.survey, current.pr), { signal });

  if (!signal.aborted) {
    const request = AbortSignal.any([signal, AbortSignal.timeout(6000)]);
    void refreshFeaturedSurvey(trailhead.trail, store, request).then(latest => {
      if (request.aborted) return;
      const next = recommendation(latest, store);
      if (next.survey.trail === current.survey.trail && next.survey.source === current.survey.source) return;
      current = next;
      // Keep the action nodes in place, including whichever one has keyboard focus.
      display(current);
    }, () => { /* Keep the displayed local recommendation if GitHub is unavailable. */ });
  }
  return root;
}

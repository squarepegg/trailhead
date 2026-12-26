import { LIVING_SURVEY_KEY, memoryStorage, mountainNoticeRideQuery, readMountainNotice, selectMountainNotice } from '@viz/core';
import { expect, it } from 'vitest';
import { shippedSurvey } from './descent-pair.ts';
import { noticeRecommendation } from './today-board.ts';

it('targets the advertised built jump in every position of the rotating merge slots', () => {
  const base = shippedSurvey('squarepegg', 'trailhead')!;
  const surveyed = base.surveyed;
  const store = memoryStorage();
  for (let merges = 1; merges <= 12; ++merges) {
    const prs = Array.from({ length: Math.min(merges, 6) }, (_, i) => ({ number: 100 + 10 * merges + i, merged: surveyed - 60_000 + i }));
    const trail = { ...base, merges, prs };
    store.setItem(LIVING_SURVEY_KEY, JSON.stringify([{ trail, best: null }]));
    const selected = selectMountainNotice(store, surveyed);
    const notice = readMountainNotice(new URLSearchParams(mountainNoticeRideQuery(selected)), surveyed)!;
    const { course, landmark, survey } = noticeRecommendation(notice, undefined);
    const section = course.stretches[0]!.sections[landmark.section];
    expect(survey.trail).toEqual(trail);
    expect(section).toMatchObject({ kind: 'send', pullRequest: prs.at(-1)!.number, label: selected.landmark });
    expect(course.features.some(feature => feature.lip !== undefined && feature.lip >= section!.x0 && feature.lip < section!.x1)).toBe(true);
  }
});

it('targets the bundled bridge checkpoint, where both real riding lines start', () => {
  const notice = selectMountainNotice(undefined);
  const { course, landmark } = noticeRecommendation(notice, undefined);
  const section = course.stretches[0]!.sections[landmark.section]!;
  expect(landmark.name).toBe('The broken bridge');
  expect(section.label).toBe('The bridge that was');
  const choice = course.trail!.choice!;
  expect(choice).toMatchObject({ safe: 'Dirt roll', line: { name: 'Broken timber', wood: true } });
  expect(choice.line.lip).toBeGreaterThanOrEqual(section.x0);
  expect(choice.line.lip).toBeLessThan(section.x1);
});

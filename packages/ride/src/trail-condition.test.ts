import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Demo, type ProjectView } from '@viz/core';
import { describe, expect, it } from 'vitest';
import { buildCourse, DEMO_NOW, lapWith, signText } from './course.ts';
import { buildingJumps, freshDirt, jumpsOf, stretchCondition, stretchConditionText } from './trail-condition.ts';

const views = new Demo(DEMO_NOW).snapshot(DEMO_NOW);
const course = buildCourse(views, DEMO_NOW);
const strip = (v: ProjectView): ProjectView => {
  const { condition: _c, health: _h, ...rest } = v;
  return rest;
};

describe('trail conditions on the repo lap', () => {
  it('each run carries its repo\'s condition: closed, race day, under construction and open on the demo lap', () => {
    const byName = Object.fromEntries(course.stretches.map((s) => [s.view.name, stretchCondition(s)]));
    expect(byName).toEqual({ laceup: 'race', 'synth-lab': 'building', brain: 'closed', 'recipe-bot': 'building', 'otel-kotlin': 'open', 'kanban-ugh': 'open' });
  });

  it('shows the condition on the trail sign', () => {
    const sign = (name: string) => signText(course.stretches.find((s) => s.view.name === name)!);
    expect(sign('brain')).toMatch(/^closed · CI: build · /);
    expect(sign('laceup')).toMatch(/^race day · v2\.1\.0 · /);
    expect(sign('synth-lab')).toMatch(/^under construction · 3 PRs · /);
    expect(sign('otel-kotlin')).not.toMatch(/closed|race|construction|overgrown/);
  });

  it('puts stakes and fresh dirt on the first N jumps, N = open PRs, capped at the run\'s jumps', () => {
    const synth = course.stretches.find((s) => s.view.name === 'synth-lab')!;
    const jumps = jumpsOf(course, synth);
    expect(jumps.length).toBeGreaterThan(0);
    expect(buildingJumps(course, synth)).toEqual(jumps.slice(0, Math.min(3, jumps.length)));
    const recipe = course.stretches.find((s) => s.view.name === 'recipe-bot')!;
    expect(buildingJumps(course, recipe)).toHaveLength(1);
    expect(buildingJumps(course, course.stretches.find((s) => s.view.name === 'brain')!)).toEqual([]);
    for (const f of freshDirt(course)) expect(course.stretches.some((s) => f.x0 >= s.x0 && f.x0 < s.x1)).toBe(true);
  });

  it('dresses an overgrown run when the lap includes a quiet repo', () => {
    const quiet = views.find((v) => v.condition === 'overgrown')!;
    const lap = buildCourse(lapWith(views, quiet.name), DEMO_NOW);
    const s = lap.stretches.find((st) => st.view.name === quiet.name)!;
    expect(stretchCondition(s)).toBe('overgrown');
    expect(stretchConditionText(s)).toBe('overgrown');
  });

  it('never changes a course: the demo lap is the same ground bit for bit without conditions', () => {
    const plain = buildCourse(views.map(strip), DEMO_NOW);
    expect(course.ground.xs).toEqual(plain.ground.xs);
    expect(course.ground.ys).toEqual(plain.ground.ys);
    expect(course.features).toEqual(plain.features);
  });

  it('builds the demo course from the same repos the recordings were made on', () => {
    // A recording keeps the views it was built from. The fields a course reads must match today's demo, or the demo course moved.
    // Heat is compared to 12 digits: one recording was made on an engine whose last digit differs.
    const pick = ({ path, name, firstSeen, lastTouched, heat, events, hue, size }: ProjectView) => ({ path, name, firstSeen, lastTouched, heat: heat.toPrecision(12), events, hue, size });
    const dir = join(import.meta.dirname, 'replays');
    const demos = readdirSync(dir).filter((f) => f.endsWith('-demo-lap.json'));
    expect(demos.length).toBeGreaterThan(0);
    for (const f of demos) {
      const rec = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { course: { now: number; views: ProjectView[] } };
      expect(rec.course.now, f).toBe(DEMO_NOW);
      expect(rec.course.views.map(pick), f).toEqual(views.map(pick));
    }
  });

  it('reads an older recording, with no condition, as open', () => {
    const old = buildCourse(views.map(strip), DEMO_NOW);
    for (const s of old.stretches) {
      expect(stretchCondition(s)).toBe('open');
      expect(signText(s)).not.toMatch(/closed|race day|construction|overgrown/);
    }
  });
});

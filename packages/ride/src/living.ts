import { conditionOf, hash32 } from '@viz/core';
import type { Activity } from './activity.ts';
import { drawPiece } from './blueprint.ts';
import { rollers } from './chunks.ts';
import { sectionAt, type Course } from './course.ts';
import { descentHint } from './descent.ts';
import { log2 } from './fmath.ts';
import { trailState, validSnapshot, type LivingTrail } from './living-data.ts';
import { livingTrack } from './living-track.ts';
import { buildTrail } from './park.ts';
import type { Run } from './run.ts';

export { fromView, type LivingTrail } from './living-data.ts';
export { trailVersion } from './living-track.ts';
export { livingPanel, livingFinish } from './living-panel.ts';

export function validLiving(a: Activity): boolean {
  return a?.kind === 'living' && a.trail === 'living' && validSnapshot(a.living);
}

/** Original surveys had no health or PR metadata. Their geometry (including
 * roots, narrowed tread and cumulative table positions) is part of replay. */
function legacyTrack(t: LivingTrail): Course {
  const state = trailState(t), wild = state === 'Overgrown';
  const seed = hash32(String(t.id)), hue = seed % 360;
  const pumps: number[] = [], roots: { x: number; skew: number }[] = [];
  const width = wild ? 1.35 : state === 'Under construction' ? 1.7 : 2;
  return buildTrail({
    id: 'living', name: t.race ? `${t.repo} · ${t.release!.tag} Cup` : t.repo,
    grade: wild || t.merges ? 'blue' : 'green', hue, downhill: true, real: null,
    about: `${t.owner}/${t.repo} · ${state} · ${t.commits} commits · ${t.merges} merges`,
    line: {}, brake: true, track: { width, shoulder: wild ? .72 : 1.1, swing: .23 + seed % 12 / 100, rollers: pumps, roots },
    build(b) {
      const p = b.p;
      const bank = () => {
        b.go(-.12, 8, 12);
        const x0 = p.x;
        b.go(-.12, 36 + seed % 9);
        p.features.push({ kind: 'berm', x0, x1: p.x });
      };
      const rhythm = () => {
        pumps.push(p.x);
        b.chunk(path => rollers(path, 2, 6, .13 + (seed % 5) * .01, 'swell'));
      };
      b.section('drop-in', state, () => {
        b.go(-.12, 14);
        if (wild) roots.push({ x: 29, skew: .72 }, { x: 33, skew: -.9 });
        rhythm();
        bank();
      });
      // A fixed pitch and a continuously growing tail: adding one commit
      // never shortens or reshuffles the previously built pump line.
      const extension = 24 * log2(1 + t.commits);
      b.section('pump', `Commit ridge · ${t.commits}`, () => {
        for (let i = 0; i < Math.floor(extension / 60); i++) {
          b.go(-.12, 16);
          if (wild) roots.push({ x: p.x - 6, skew: i % 2 ? .8 : -.7 });
          rhythm();
          const x0 = p.x;
          b.go(-.12, 32);
          p.features.push({ kind: 'berm', x0, x1: p.x });
        }
        b.go(-.12, 14 + extension % 60);
      });
      for (let i = Math.max(0, t.merges - 6); i < t.merges; i++) {
        b.section('send', `Merge table · ${i + 1}`, () => {
          b.go(-.24, 14, 14);
          b.chunk(path => drawPiece(path, { kind: 'table', ramp: 6, rise: 18 + (seed + i) % 6,
            span: 5, drop: 2, grade: 24, decor: [] }, []));
          bank();
        });
      }
      if (t.race) b.section('flow', `Release sprint · ${t.release!.tag}`, () => {
        b.go(-.2, 20);
        rhythm();
        bank();
        b.go(-.18, 26);
      });
    },
  });
}

export function livingCourse(a: Activity): Course {
  if (!validLiving(a)) throw new Error('Invalid GitHub trail survey');
  const t = a.living!;
  const course = t.descent || t.health || t.prs ? livingTrack(t) : legacyTrack(t);
  const stretch = course.stretches[0]!;
  const url = t.demo ? '' : `https://github.com/${t.owner}/${t.repo}`;
  Object.assign(stretch.view, { path: url || `/demo/${t.repo}`, url, name: t.repo, firstSeen: t.created, lastTouched: t.pushed, events: t.commits });
  if (t.health || t.prs) {
    stretch.view.health = t.health ?? { pushedAt: t.pushed };
    stretch.view.condition = conditionOf(stretch.view.health, t.surveyed);
  }
  stretch.dormant = trailState(t) === 'Overgrown';
  stretch.rolls = course.trail!.track!.rollers!.length * 2;
  course.field = t.contributors.map((name, i) => ({
    ...stretch.view, path: `${url}/${name}`, name, url: `https://github.com/${name}`,
    hue: hash32(name) % 360, heat: t.contributors.length - i,
  }));
  course.activity = a;
  return course;
}

export function livingHint(r: Run): string {
  const t = r.activity!.living!;
  const section = sectionAt(r.course.stretches[0]!, r.bike.x);
  const event = t.race ? `${t.release!.tag} Cup · ${r.rivals.length ? `P${r.rank}/${r.rivals.length + 1}` : 'Time trial'}` : t.repo;
  if (t.descent) return descentHint(r);
  const cut = r.course.trail?.secret;
  if (cut && r.bike.x < cut.x1) {
    return `${trailState(t)} · ${cut.side < 0 ? 'Left' : 'Right'} cut · Hold the edge past the loose dirt`;
  }
  if (cut && r.rush?.secret && r.bike.x < cut.x1 + 24) return `${cut.name} · Clean line`;
  if (section?.kind === 'send') return `${event} · ${section.label} · Scrub for speed or pop for air`;
  return `${event} · ${section?.label ?? trailState(t)}`;
}

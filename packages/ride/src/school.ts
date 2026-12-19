import type { Activity, Desk } from './activity.ts';
import { DEMO_NOW, type Course } from './course.ts';
import type { Furniture } from './freestyle.ts';
import { Keys } from './input.ts';
import { buildTrail } from './park.ts';
import { Recorder, type Recording } from './replay.ts';
import { Run } from './run.ts';
import { disciplines, lessonFor, lessons, type Drill } from './school-lessons.ts';
import type { Track } from './tread.ts';
import { set, snapshot } from './tunables.ts';

export function validLesson(a: Activity): boolean {
  return !!lessonFor(a);
}

export function schoolCourse(a: Activity): Course {
  const lesson = lessonFor(a);
  if (!lesson) throw new Error('Unknown riding lesson');
  const track: Track = { width: 1.65, shoulder: .9, swing: .35 };
  const furniture: Furniture[] = [];
  const course = buildTrail({
    id: a.trail, name: lesson.title, about: lesson.goal, grade: lesson.level === 0 ? 'green' : lesson.level === 1 ? 'blue' : 'black',
    track, downhill: true, real: null, hue: 168, line: {}, brake: false,
    build(t) {
      t.section(lesson.group.section, lesson.title, () => lesson.shape(t, track, furniture));
    },
  });
  course.activity = a;
  course.field = [];
  course.furniture = furniture;
  return course;
}

/** Record only the requested lesson, on stock settings even in the tuning sandbox.
 * The next ride starts from the same gate with the player's own controls. */
export function schoolDemo(a: Activity): Recording {
  const before = snapshot();
  try {
    set();
    const run = Run.solo(schoolCourse(a));
    const lesson = lessonFor(a)!;
    const keys = new Keys();
    keys.steering = true;
    const recorder = new Recorder({ build: typeof __BUILD__ === 'string' ? __BUILD__ : 'school', rider: `bot:${lesson.group.coach}`,
      source: lesson.title, course: { now: DEMO_NOW, views: [], tune: {}, trail: a.trail }, at: run.bike.x });
    while (!run.over) {
      keys.clear();
      for (const [code, from, to, clock] of lesson.keys) {
        const at = clock ? run.bike.airTime : run.bike.x;
        if (at >= from && at < to) keys.down(code);
      }
      recorder.step(run, keys.take());
    }
    return recorder.recording(run);
  } finally {
    set({}, before);
  }
}

const labels: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', Space: 'Space' };

/** The same key windows that recorded the demonstration cue the player, synced
 * to their own progress rather than a stopwatch that runs ahead after a brake. */
export function schoolHint(r: Run): string {
  const lesson = lessonFor(r.activity);
  if (!lesson) return '';
  const { x, airTime } = r.bike;
  const coach = lesson.group.coach;
  if (r.crashes) return `${coach} · ${lesson.tip}`;
  const grade = lesson.judge(r);
  if (grade.passed) return `${coach} · ${grade.detail} · Ride it out`;
  const lip = r.course.features[0]?.lip;
  const inFlight = lip !== undefined && x >= lip - 1 && x < lip + 19 && !r.bike.landingPending && !r.bike.landings;
  let hold = '', next = '', release = '', remaining = Infinity, until = Infinity;
  for (const [code, start, end, clock] of lesson.keys) {
    if (clock && !inFlight) continue;
    const at = clock ? airTime : x;
    if (at >= end) continue;
    const key = labels[code] ?? code.slice(3);
    if (at >= start) {
      hold += (hold ? ' + ' : '') + key;
      if (!clock && end - x < until) {
        until = end - x;
        release = ` · Release ${key} in ${Math.ceil(until)} m`;
      }
    } else if (start - at < remaining) {
      remaining = start - at;
      next = `${key} in ${clock ? `${remaining.toFixed(1)} s` : `${Math.ceil(remaining)} m`}`;
    }
  }
  if (hold) return `${coach} · ${hold} now${next && inFlight ? ` · ${next}` : release}`;
  if (next) return `${coach} · ${next} · ${lesson.title}`;
  if (inFlight) return `${coach} · Hands back · Match the slope`;
  return `${coach} · ${grade.detail}`;
}

const key = 'trailhead.school.v1';
let session: Set<string> | undefined;
let selected: Drill['group'] | undefined;

function passedLessons(): Set<string> {
  if (session) return session;
  try {
    const saved = globalThis.localStorage?.getItem(key);
    const ids: unknown = saved && JSON.parse(saved);
    if (Array.isArray(ids)) return new Set(lessons.filter(l => ids.includes(l.id)).map(l => l.id));
  } catch (e) {
    if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
  }
  return new Set();
}

/** Called at the finish of live attempts only. No saves on a hint or replay. */
export function schoolFinish(r: Run): string {
  const lesson = lessonFor(r.activity);
  if (!lesson || !r.over) return '';
  selected = lesson.group;
  const { passed, detail } = lesson.judge(r);
  const coach = lesson.group.coach;
  if (r.crashes || !passed) return `${lesson.title} · ${r.crashes ? 'Ride it out without crashing' : detail}\n${coach}: ${lesson.tip}`;
  const done = passedLessons();
  if (!done.has(lesson.id)) {
    done.add(lesson.id);
    try {
      localStorage.setItem(key, JSON.stringify([...done]));
      session = undefined;
    } catch (e) {
      if (!(e instanceof DOMException || e instanceof ReferenceError)) throw e;
      session = done;
    }
  }
  const next = lesson.group.lessons.find(l => !done.has(l.id));
  const progress = done.size === lessons.length ? 'All lessons complete' : next ? `Next: ${next.title}` : `${lesson.group.name} complete`;
  return `Passed · ${lesson.title} · ${detail}\n${progress} · ${done.size}/${lessons.length}${session ? ' · Saved this session only' : ''}`;
}

const levels = ['Beginner', 'Intermediate', 'Expert'];
export function schoolPanel(desk: Desk): HTMLElement {
  const el = document.createElement('div');
  el.className = 'school';
  const done = passedLessons();
  selected ??= lessons.find(l => !done.has(l.id))?.group ?? disciplines[0]!;
  el.innerHTML = `<h2>Riding school · ${done.size}/${lessons.length}</h2>
    <p>Watch a local, then try the same line. Ride through the finish without crashing. All lessons are open.</p>
    <nav aria-label="Disciplines">${disciplines.map(d => `<button>${d.name} · ${d.lessons.filter(l => done.has(l.id)).length}/3</button>`).join(' ')}</nav>
    <p data-coach></p><div class="grid"></div>`;
  const tabs = el.querySelectorAll<HTMLButtonElement>('nav button');
  const grid = el.querySelector<HTMLElement>('.grid')!;
  function show(group: Drill['group']) {
    selected = group;
    tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(disciplines[i] === group)));
    el.querySelector('[data-coach]')!.textContent = `${group.name} with ${group.coach} · Stock bike, no assists`;
    grid.innerHTML = group.lessons.map((l, i) => `<section>
      <small>${levels[i]}${done.has(l.id) ? ' · Passed' : ''}</small>
      <h3>${l.title}</h3><p><strong>${l.goal}</strong></p><p>${l.tip}</p>
      ${desk.watch ? `<button data-watch>Watch ${group.coach}</button>` : ''}
      <button class="primary" data-try>${done.has(l.id) ? 'Try again' : 'Try it'}</button>
    </section>`).join('');
    grid.querySelectorAll('section').forEach((section, i) => {
      const a: Activity = { kind: 'school', trail: 'school', lesson: group.lessons[i]!.id };
      section.querySelector<HTMLButtonElement>('[data-watch]')?.addEventListener('click', () => desk.watch?.(schoolDemo(a), 'school'));
      section.querySelector<HTMLButtonElement>('[data-try]')!.onclick = () => desk.ride(a);
    });
  }
  tabs.forEach((b, i) => b.onclick = () => show(disciplines[i]!));
  show(selected);
  return el;
}

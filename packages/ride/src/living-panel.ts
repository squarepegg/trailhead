import {
  DAY_MS, Demo, LIVING_SURVEY_CAPACITY as CAPACITY, LIVING_SURVEY_KEY as KEY, readEditions, readHealthCache,
  readLivingSurveys as saved, readStamps, type LivingSurveyEntry as Entry, type StorageLike, type TrailStamp,
} from '@viz/core';
import type { Desk } from './activity.ts';
import { discover, survey, surveyByName, trailState, validSnapshot, type LivingTrail, type Repository } from './living-data.ts';
import { fromView, trailVersion } from './living.ts';
import { archiveTrail, edition, friendBoard, personalGhost, raceGoal, savedRaces, trailUrl } from './dispatch.ts';
import { DEMO_NOW } from './course.ts';
import { shippedSurvey } from './descent-pair.ts';
import { isQuiet } from './descent.ts';
import type { FeaturedAction, FeaturedRepo } from './featured-flow.ts';
import { STEP } from './bike.ts';
import { raceClock } from './mountain.ts';
import type { Run } from './run.ts';

const FEATURE_DATE = new Intl.DateTimeFormat(undefined, { timeZone: 'UTC' });

function save(store: StorageLike | undefined, entries: Entry[]) {
  if (!store) return false;
  try { store.setItem(KEY, JSON.stringify(entries)); return true; }
  catch { return false; }
}

function browserStore() {
  try { return localStorage; } catch { return undefined; }
}

function sameRepo(a: LivingTrail, b: LivingTrail) {
  return a.id === b.id && !!a.demo === !!b.demo;
}

function recent(t: LivingTrail, entries: Entry[]): Entry[] {
  const next = entries.filter(e => !sameRepo(e.trail, t));
  next.unshift({ trail: t, best: null });
  if (next.length > CAPACITY) next.length = CAPACITY;
  return next;
}

function observe(t: LivingTrail, entries: Entry[], store: StorageLike | undefined) {
  const previous = entries.find(e => sameRepo(e.trail, t));
  const next = recent(t, entries);
  const { saved: archived, cup } = archiveTrail(store, t);
  const persisted = save(store, next);
  const message = previous ? changes(previous.trail, t) || 'Survey current. No trail changes.' : `New trail · ${trailState(t)}`;
  return { entries: next, cup, note: message + (archived && persisted ? '' : ' · Storage unavailable. Ride before leaving.') };
}

export function livingFinish(r: Run): string {
  const t = r.activity!.living!;
  const title = `${t.owner}/${t.repo}${t.race ? ` · ${t.release!.tag} Cup` : ''}`;
  if (r.dead || !r.over) return `${title} · Did not finish. Try another line.`;
  const goal = raceGoal(t);
  const place = t.race && r.rivals.length ? ` · Place ${r.rank} of ${r.rivals.length + 1}` : '';
  return `${title} · ${raceClock(r.bike.time)}${place}\n${goal.passed(r) ? 'Complete' : 'Next target'} · ${goal.label}`;
}

function changes(old: LivingTrail, next: LivingTrail) {
  const notes: string[] = [];
  if (trailState(old) !== trailState(next)) notes.push(trailState(next));
  for (const key of ['commits', 'merges'] as const) {
    const delta = next[key] - old[key];
    if (delta) notes.push(`${delta > 0 ? '+' : ''}${delta} ${key}`);
  }
  if (next.release?.id !== old.release?.id) notes.push(next.release ? `${next.release.tag} Cup opened` : 'Cup closed');
  for (const rider of next.contributors) if (!old.contributors.includes(rider)) notes.push(`@${rider} joined the ride`);
  if (next.descent && trailVersion(next) !== trailVersion(old)) notes.push('New trail edition');
  return notes.join(' · ');
}

function addSources(root: HTMLElement, t: LivingTrail) {
  const url = trailUrl(t);
  const prs = t.descent === 'spillway' ? t.prs?.slice(-1) : t.prs;
  if (!t.demo && prs?.length && !(t.descent && isQuiet(t))) {
    const sources = document.createElement('details');
    const title = document.createElement('summary');
    title.textContent = t.descent === 'spillway' ? 'What shaped Tailrace?' : 'What built these jumps?';
    sources.append(title);
    for (const pr of prs) {
      const a = document.createElement('a');
      a.href = `${url}/pull/${pr.number}`;
      a.rel = 'noopener noreferrer';
      a.target = '_blank';
      a.textContent = `${t.descent === 'spillway' ? 'Tailrace' : t.descent ? 'Merge jump' : 'Merge table'} · PR #${pr.number} · ${new Date(pr.merged).toLocaleDateString()}`;
      sources.append(document.createElement('br'), a);
    }
    root.append(sources);
  }
  const store = browserStore();
  const stamp = readStamps(store).find(s => s.url.toLowerCase() === url.toLowerCase() && s.version === trailVersion(t));
  const friends = friendBoard(store,t);
  if (!stamp && !friends.length) return;
  const title = document.createElement('h3');
  title.textContent = 'Ghost board · this edition';
  root.append(title);
  const board = document.createElement('ol');
  const times = friends.map((f, i) => ({ name: `${f.name} · shared #${i + 1}`, time: f.ticks * STEP, hash: f.challenge }));
  if (stamp && personalGhost(store, t)) times.push({ name: `${stamp.rider} · you`, time: stamp.time, hash: '' });
  for (const row of times.sort((a,b) => a.time - b.time)) {
    const li = document.createElement('li');
    li.textContent = `${row.name} · ${raceClock(row.time)} `;
    if (row.hash) {
      const a = document.createElement('a');
      a.href = location.pathname + '?challenge' + row.hash;
      a.textContent = 'Race';
      li.append(a);
    }
    board.append(li);
  }
  root.append(board);
}

function cachedHealth(store: StorageLike | undefined, url: string) {
  const key = url.toLowerCase();
  for (const [name, h] of readHealthCache(store)) if (name.toLowerCase() === key) return h;
}

export interface FeaturedSurvey {
  trail: LivingTrail;
  note: string;
  comparison?: string;
  best?: number;
  source: 'included' | 'saved' | 'live';
}

function featureNote(t: LivingTrail) {
  const state = trailState(t);
  if (t.descent === 'spillway') {
    const pr = t.prs?.at(-1);
    return isQuiet(t) ? `${state} · Sluice gate · Quiet since ${FEATURE_DATE.format(t.pushed)}` :
      `${state} · Tailrace${pr ? ` · Shaped by merged PR #${pr.number}` : ''}`;
  }
  if (isQuiet(t)) {
    const pushed = t.health ? t.health.pushedAt : t.pushed;
    return `${state} · Backcountry canyon · ${pushed === null ? 'No public push date' : `Last push ${FEATURE_DATE.format(pushed)}`}`;
  }
  const pr = t.prs?.at(-1);
  return `${state} · ${pr ? `Latest merged PR #${pr.number} (${FEATURE_DATE.format(pr.merged)}) shapes a jump on this line` : 'No merged PRs in this survey'}`;
}

export function describeFeatured(trail: LivingTrail, store: StorageLike | undefined, source: FeaturedSurvey['source']): FeaturedSurvey {
  const url = trailUrl(trail).toLowerCase();
  const version = trailVersion(trail);
  let best: number | undefined;
  let latest: TrailStamp | undefined;
  for (const stamp of readStamps(store)) {
    if (stamp.url.toLowerCase() !== url || stamp.release !== undefined) continue;
    if (stamp.version === version && (best === undefined || stamp.time < best)) best = stamp.time;
    if (!latest || stamp.at > latest.at) latest = stamp;
  }

  let comparison: string | undefined;
  if (latest) {
    if (latest.version === version) {
      comparison = 'Same line as your latest saved ranked edition.';
    } else {
      const previous = edition(store, url, latest.version);
      if (previous && previous.id === trail.id && !previous.race && previous.surveyed <= trail.surveyed) {
        const difference = changes(previous, trail);
        if (difference) comparison = `Compared with your latest saved ranked edition: ${difference}`;
      }
    }
  }
  return { trail, source, note: featureNote(trail), comparison, best };
}

export function frozenFeaturedSurvey(owner: string, repo: string, version: string, store: StorageLike | undefined): FeaturedSurvey | undefined {
  const trail = edition(store, `https://github.com/${owner}/${repo}`, version);
  if (trail?.descent && !trail.race) return describeFeatured(trail, store, 'saved');
  const included = shippedSurvey(owner, repo);
  if (included && trailVersion(included) === version) return describeFeatured(included, store, 'included');
}

/** Browsing the mountain only reads local data. The latest saved featured line is available offline. */
export function featuredSurvey(repo: FeaturedRepo, store: StorageLike | undefined): FeaturedSurvey {
  const included = shippedSurvey('squarepegg', repo)!;
  const url = trailUrl(included);
  const cached = saved(store).find(({ trail }) =>
    trail.descent && sameRepo(trail, included) && trailUrl(trail).toLowerCase() === url,
  )?.trail;
  if (!cached) return describeFeatured(included, store, 'included');
  // Upgrade the drop, not the archived version that older recordings still use.
  return describeFeatured(cached.descent === true ? { ...cached, descent: 'lines' } : cached, store, 'saved');
}

/** Only the caller that still owns the preview may replace the saved survey. Drop archives the chosen edition. */
export async function refreshFeaturedSurvey(prior: LivingTrail, store: StorageLike | undefined, signal: AbortSignal): Promise<FeaturedSurvey> {
  signal.throwIfAborted();
  const included = shippedSurvey(prior.owner, prior.repo);
  if (!included || !sameRepo(prior, included)) throw new Error('No matching featured trail.');
  const trail = await survey(prior, prior, signal, cachedHealth(store, trailUrl(prior)));
  signal.throwIfAborted();
  if (store) save(store, recent(trail, saved(store)));
  return describeFeatured(trail, store, 'live');
}

/** Both the map and village drop into the same immutable survey. A failed refresh never selects a different repo. */
export async function openTrail(params: URLSearchParams, desk: Desk, root: HTMLElement, store: StorageLike | undefined, report?: FeaturedAction) {
  const repo = params.get('repo')!, owner = params.get('user') ?? 'squarepegg';
  const demo = params.has('demo');
  const url = demo ? `/demo/${repo}` : `https://github.com/${owner}/${repo}`;
  const version = params.get('edition');
  const entries = saved(store);
  const shipped = demo ? undefined : shippedSurvey(owner, repo);
  const savedTrail = entries.find(e => trailUrl(e.trail).toLowerCase() === url.toLowerCase())?.trail;
  const prior: LivingTrail | undefined = shipped && !savedTrail?.descent ? shipped :
    shipped && savedTrail?.id === shipped.id && savedTrail.descent === true ? { ...savedTrail, descent: 'lines' } : savedTrail ?? shipped;
  const appendReport = () => {
    if (!report) return;
    const back = document.createElement('button');
    back.textContent = report[0];
    back.onclick = report[1];
    root.append(back);
  };
  root.textContent = `Surveying ${repo}…`;
  let t: LivingTrail | undefined;
  let note = '', cup: LivingTrail | undefined;
  if (version !== null) {
    t = edition(store, url, version);
    if (!t) {
      root.innerHTML = '<h2>Edition unavailable</h2><p>This browser has no matching survey. Open the latest trail instead.</p>';
      const a = document.createElement('a');
      const latest = new URL(location.href);
      latest.searchParams.delete('edition');
      a.href = latest.href;
      a.textContent = 'Latest trail';
      root.append(a);
      appendReport();
      return;
    }
    note = 'Frozen edition · not live data';
  } else {
    try {
      if (demo) {
        const v = new Demo(DEMO_NOW).snapshot(DEMO_NOW).find(v => v.name.toLowerCase() === repo.toLowerCase());
        if (!v) throw new Error('No simulated trail by that name.');
        t = fromView(v, DEMO_NOW);
      } else {
        t = await surveyByName(owner, repo, prior, AbortSignal.timeout(20_000), cachedHealth(store, url));
      }
      if (!root.isConnected) return;
      ({ note, cup } = observe(t, entries, store));
    } catch (err) {
      if (!root.isConnected) return;
      note = err instanceof Error && err.name === 'Error' ? err.message : 'Could not reach GitHub.';
      if (!prior) {
        root.innerHTML = '<h2>Trail unavailable</h2><p></p><button>Retry survey</button>';
        root.querySelector('p')!.textContent = note;
        root.querySelector('button')!.onclick = () => void openTrail(params, desk, root, store);
        return;
      }
      t = prior;
      note += prior === shipped ? ' · Included survey, not live data.' : ' · Saved survey, not live data.';
    }
  }
  const trail = t;
  root.innerHTML = `<div class="welcome"><small></small><h2></h2><p></p><button class="primary">Ride trail</button></div>
    <p role="status"></p><p>Tap A / D to steer. Hold Shift to sprint. Brake early with S. Hold Space to tuck and recover, release downhill for speed or up the face to jump.</p>`;
  const date = trail.demo ? '' : ` · ${new Date(trail.surveyed).toLocaleDateString()}`;
  root.querySelector('small')!.textContent = `${trail.demo ? 'Simulation' : trail.owner} / ${trailState(trail)}${date}`;
  if (matchMedia('(any-pointer: coarse)').matches) {
    root.querySelector('p[role=status] + p')!.textContent = 'Drag the left stick to steer. Hold Crouch down a slope, let go up the ramp to jump. Brake before the bends, not before the jumps.';
  }
  if (trail.descent) root.querySelector('p[role=status] + p')!.append(' The bike helps level itself in the air.');
  root.querySelector('h2')!.textContent = trail.repo;
  root.querySelector('p')!.textContent = raceGoal(trail).label;
  root.querySelector('[role=status]')!.textContent = note;
  const start = (living: LivingTrail) => desk.ride({ kind:'living', trail:'living', living });
  root.querySelector('button')!.onclick = () => start(trail);
  if (cup) {
    const race = document.createElement('button');
    race.textContent = `Race ${cup.release!.tag} Cup`;
    const snapshot = cup;
    race.onclick = () => start(snapshot);
    root.querySelector('.welcome')!.append(race);
  }
  appendReport();
  addSources(root, trail);
  const back = document.createElement('button');
  back.textContent = 'Surveys & past editions';
  back.onclick = () => desk.show('living');
  root.append(back);
}

export function livingPanel(desk: Desk): HTMLElement {
  let entries = saved(browserStore());
  const root = document.createElement('section');
  root.style.overflowWrap = 'anywhere';
  root.innerHTML = `<div class="welcome"><small>Public GitHub · Trail crew</small><h2>Living mountain</h2></div>
    <p>Ride public GitHub history. On featured descents, the latest merges shape the jump line and a long silence cuts a canyon. Other repos get a ridge that grows with commits, merge tables, and release Cups.</p>
    <form class="grid"><label>GitHub username<input name="owner" maxlength="39" autocapitalize="none" spellcheck="false" autocomplete="off" required></label>
      <button style="align-self:end" class="primary">Find trails</button></form>
    <small>Public repositories only. No sign-in. Surveys and Cup times stay in this browser; ride recordings include the public trail and rider names.</small>`;
  const form = root.querySelector('form')!, input = root.querySelector('input')!;
  input.value = entries.find(e => !e.trail.demo)?.trail.owner ?? '';
  const picker = document.createElement('div'), status = document.createElement('p'), board = document.createElement('div');
  status.setAttribute('role', 'status');
  root.append(picker, status, board);
  const accepted = savedRaces(browserStore());
  if (accepted.length) {
    const races = document.createElement('details');
    races.innerHTML = '<summary>Accepted challenges</summary>';
    for (const match of accepted) {
      const item = document.createElement('a');
      item.href = location.pathname + '?challenge' + match.challenge;
      item.textContent = `${match.trail.repo} · ${match.name} · ${raceClock(match.ticks * STEP)}`;
      races.append(document.createElement('br'), item);
    }
    root.insertBefore(races, board);
  }

  function button(label: string, action: () => void, primary = false) {
    const b = document.createElement('button');
    b.type = 'button';
    if (primary) b.className = 'primary';
    b.textContent = label;
    b.onclick = action;
    b.style.margin = '6px 6px 0 0';
    return b;
  }
  let busy = false;
  async function load(message: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    busy = true;
    status.textContent = message;
    root.setAttribute('aria-busy', 'true');
    for (const c of root.querySelectorAll('button,input,select')) c.setAttribute('disabled', '');
    try { await operation(AbortSignal.timeout(20_000)); }
    catch (e) {
      status.textContent = e instanceof Error && e.name === 'Error' ? e.message
        : 'Could not reach GitHub or read its response. Check your connection and retry. Saved surveys are unchanged.';
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
      for (const c of root.querySelectorAll('button,input,select')) c.removeAttribute('disabled');
    }
  }

  function update(repo: Repository) {
    void load(`Surveying ${repo.owner}/${repo.repo}…`, async signal => {
      const store = browserStore();
      const previous = entries.find(e => !e.trail.demo && e.trail.id === repo.id);
      const trail = await survey(repo, previous?.trail, signal, cachedHealth(store, `https://github.com/${repo.owner}/${repo.repo}`));
      if (!root.isConnected) return;
      const change = observe(trail, entries, store);
      entries = change.entries;
      status.textContent = change.note;
      drawBoard();
    });
  }

  function list(owner: string, page: number) {
    picker.replaceChildren();
    void load(`Finding public trails for ${owner}…`, async signal => {
      const { repos, more } = await discover(owner, page, signal);
      if (!repos.length) {
        status.textContent = `No public repositories found for ${owner}.`;
        return;
      }
      const label = document.createElement('label'), select = document.createElement('select');
      label.textContent = `${owner} · public trails · page ${page}`;
      label.style.marginTop = '14px';
      for (const repo of repos) {
        const age = Date.now() - repo.created;
        select.add(new Option(repo.repo + (age < 7 * DAY_MS ? ' · New' : '')));
      }
      label.append(select);
      picker.append(label, button('Survey trail', () => update(repos[select.selectedIndex]!), true));
      if (page > 1) picker.append(button('Previous', () => list(owner, page - 1)));
      if (more) picker.append(button('Next', () => list(owner, page + 1)));
      status.textContent = 'Select a repository to read its default branch, contributors, merged PRs and releases.';
    });
  }
  form.onsubmit = e => {
    e.preventDefault();
    list(input.value.trim().replace(/^@/, ''), 1);
  };
  input.oninput = () => { picker.replaceChildren(); status.textContent = ''; };

  function drawBoard() {
    board.replaceChildren();
    if (!entries.length) return;
    const title = document.createElement('h3'), cards = document.createElement('div');
    title.textContent = `Recent surveys · ${entries.length}/${CAPACITY}`;
    cards.className = 'grid';
    board.append(title, cards);
    for (const { trail: t, best } of entries) {
      const card = document.createElement('article');
      card.style.cssText = 'padding:14px;border:2px solid var(--ink);border-radius:8px;background:#fffef7';
      const badge = document.createElement('small'), name = document.createElement('h3'), stats = document.createElement('p');
      badge.textContent = `${trailState(t)} · ${new Date(t.surveyed).toLocaleString()}`;
      badge.style.color = trailState(t) === 'Overgrown' ? '#934418' : '#146249';
      name.textContent = `${t.owner}/${t.repo}`;
      name.style.marginTop = '.5em';
      const layout = t.descent ? isQuiet(t) ? 'Abandoned backcountry' : 'Groomed jump line' : `${Math.min(t.merges, 6)} tables`;
      stats.textContent = t.demo ? 'Simulated jumps · not GitHub data' : `${t.commits} commits · ${t.merges} merged PRs · ${layout}`;
      const lineup = document.createElement('small');
      lineup.textContent = t.demo ? 'Solo time trial' : t.contributors.length ? `Contributor bots · @${t.contributors.join(' · @')}` : 'No public contributor riders yet.';
      const store = browserStore(), url = trailUrl(t);
      const history = readEditions(store, url);
      const ride = (living: LivingTrail) => desk.ride({ kind:'living', trail:'living', living });
      const goal = document.createElement('p');
      goal.textContent = raceGoal(t).label;
      card.append(badge, name, stats, lineup, goal, button('Ride trail', () => ride(t), true));
      if (t.release) {
        const sprint = document.createElement('small');
        const cup = history.map(e => e.snapshot).find((s): s is LivingTrail => validSnapshot(s) && s.race && s.id === t.id && s.release?.id === t.release?.id)
          ?? { ...t, race:true };
        sprint.textContent = `${t.release.tag} Cup${best !== null ? ` · Previous best ${best.toFixed(2)} s` : ''}`;
        card.append(button('Race release', () => ride(cup)), sprint);
        addSources(card, cup);
      }
      addSources(card, t);
      const past = history.filter(e => e.version !== trailVersion(t));
      if (past.length) {
        const dates = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = `Past editions · ${past.length}`;
        dates.append(title);
        for (const e of past) {
          const frozen = edition(store, url, e.version);
          if (frozen) dates.append(button(`${new Date(e.at).toLocaleDateString()} · ${e.label}`, () => ride(frozen)));
        }
        card.append(dates);
      }
      if (!t.demo) card.append(button('Refresh', () => update(t)));
      card.append(button('Remove from recent', () => {
        entries = entries.filter(e => e.trail !== t);
        status.textContent = save(browserStore(), entries) ? 'Survey removed.' : 'Storage unavailable. Could not remove the saved copy.';
        drawBoard();
      }));
      cards.append(card);
    }
  }
  drawBoard();
  return root;
}

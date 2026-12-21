import { CONDITIONS, DAY_MS, DOWNHILL_PHYSICS, readEditions, readStamps, type ProjectView, type StorageLike, type TrailStamp } from '@viz/core';
import { decorationOf } from './condition.ts';
import {
  ReportHistory, activityDays, ciKnown, favoriteUsers, filterProjects, githubUser, projectKey, releaseCalendar, reportLinks, reportProjects, signalRows, type Filter,
} from './report-data.ts';
import './report.css';

const FRIENDS = 'trailhead.mountains.v1';
const FILTERS: Record<Filter, string> = {
  all: 'All trails', pinned: 'Pinned', changed: 'Changed', closed: 'Closed · CI failed', prs: 'Open PRs', unchecked: 'CI unknown',
  race: 'Race day', building: 'Construction', overgrown: 'Overgrown', open: 'Open trails', summit: 'At summit', climb: 'Climbing', descent: 'Descending', pub: 'At the pub',
};
const PAGES = ['Trails', 'News', 'Calendar', 'Friends'] as const;
type Page = typeof PAGES[number];

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text: string, action: () => void, className = '') {
  const b = node('button', text, className);
  b.type = 'button';
  b.addEventListener('click', action);
  return b;
}

function link(text: string, href: string, className = '') {
  const a = node('a', text, className);
  a.href = href;
  if (a.hostname === 'github.com') {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  return a;
}

function date(at?: number): string {
  if (at === undefined || !Number.isFinite(at) || Math.abs(at) > 8.64e15) return 'unknown';
  return new Date(at).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

function best(stamp: TrailStamp): string {
  const hundredths = Math.round(stamp.time * 100);
  return `${Math.floor(hundredths / 6000)}:${((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')}${stamp.clean ? ' · clean' : ''}`;
}

function activity(v: ProjectView, now: number) {
  const section = node('section');
  section.append(node('h3', 'Recent activity'));
  const days = activityDays(v, now);
  if (days.length) {
    const bars = node('div', '', 'mr-bars');
    const max = Math.max(1, ...days);
    const detail = node('details');
    const total = days.reduce((a, b) => a + b);
    detail.append(node('summary', `${total} observed events · 30 days`));
    for (const [i, count] of days.entries()) {
      const label = `${date(now - (29 - i) * DAY_MS).slice(0, 10)} UTC · ${count}`;
      const bar = node('i');
      bar.style.height = `${100 * count / max}%`;
      bar.title = label;
      bars.append(bar);
      if (count) detail.append(node('p', label));
    }
    section.append(bars, detail, node('small', 'Recent feed only · gaps may be unobserved.'));
  } else {
    section.append(node('p', `${v.events} events recorded · daily breakdown unavailable`));
  }
  section.append(node('p', `Last activity · ${v.events ? date(v.lastTouched) : 'unknown'}`), node('p', `Last push · ${date(v.health?.pushedAt ?? undefined)}`));
  if (v.health?.release) section.append(node('p', `${v.health.release.tag} published · ${date(v.health.release.at)}`));
  return section;
}

/** Keep the markdown selectable even if clipboard permissions are denied. */
function badge(markdown: string) {
  const panel = node('details');
  const field = node('textarea');
  field.readOnly = true;
  field.rows = 4;
  field.value = markdown;
  field.setAttribute('aria-label', 'README badge markdown');
  const message = node('small');
  message.role = 'status';
  const copy = button('Copy markdown', async () => {
    field.select();
    try {
      await navigator.clipboard.writeText(markdown);
      message.textContent = 'Copied';
    } catch { message.textContent = 'Select the text and copy manually.'; }
  });
  panel.append(node('summary', 'Share a playable README badge'), field, copy, message);
  return panel;
}

export function mountReport(opts: { ride: string; inspect: (v: ProjectView) => void }) {
  const ride = new URL(opts.ride, location.href).href;
  const params = new URLSearchParams(location.search);
  let storage: StorageLike | undefined;
  try { storage = window.localStorage; } catch { /* Use the in-memory visit. */ }
  let favorites: string[] = [];
  try { favorites = favoriteUsers(JSON.parse(storage?.getItem(FRIENDS) ?? '[]')); } catch { /* Bad or unavailable storage. */ }
  let localOnly = !storage;
  let scope = '';
  let history = new ReportHistory(undefined, '');
  let demo = false;
  let source: readonly ProjectView[] = [];
  let views: readonly ProjectView[] = [];
  let observedAt = 0;
  let selected: string | undefined;
  let page: Page = 'Trails';
  let stamps = new Map<string, TrailStamp[]>();
  let trailScroll = 0;

  const root = node('div');
  root.id = 'mountain-report';
  const panel = node('aside');
  panel.id = 'mountain-board';
  panel.setAttribute('aria-label', 'Mountain report');
  panel.hidden = true;
  const toggle = button('Mountain report', () => show(), 'mr-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', panel.id);
  const header = node('header');
  const close = button('Close', hide);
  const status = node('small');
  const warning = node('small', 'Storage unavailable · changes kept only in this tab.', 'mr-warning');
  const nav = node('nav');
  nav.setAttribute('aria-label', 'Report sections');
  const tabs = PAGES.map(p => button(p, () => {
    page = p;
    selected = undefined;
    render();
    body.scrollTop = 0;
  }));
  nav.append(...tabs);
  const search = node('input');
  search.type = 'search';
  search.placeholder = 'Search repos';
  search.setAttribute('aria-label', 'Search repos');
  const filter = node('select');
  filter.setAttribute('aria-label', 'Filter trails');
  for (const [value, label] of Object.entries(FILTERS)) filter.add(new Option(label, value));
  const tools = node('div', '', 'mr-row');
  tools.append(search, filter);
  const body = node('div', '', 'mr-body');
  body.tabIndex = -1;
  header.append(node('h2', 'Mountain report'), close);
  panel.append(header, status, warning, nav, tools, body);
  root.append(toggle, panel);
  document.body.append(root);
  root.addEventListener('keydown', e => {
    // Don't let typing in the report trigger the mountain's M/R/V shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape' && !panel.hidden) {
      e.preventDefault();
      if (selected) back(); else hide();
    }
  });
  for (const control of [search, filter]) control.addEventListener('input', () => {
    render();
    body.scrollTop = 0;
  });

  function loadStamps() {
    stamps = new Map();
    for (const stamp of readStamps(storage)) {
      const key = stamp.url.toLowerCase().replace(/\/$/, '');
      const list = stamps.get(key);
      if (list) list.push(stamp);
      else stamps.set(key, [stamp]);
    }
  }

  function show() {
    toggle.hidden = true;
    toggle.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
    loadStamps();
    render();
    close.focus();
  }

  function hide() {
    panel.hidden = true;
    toggle.hidden = false;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  }

  function open(v: ProjectView) {
    if (panel.hidden || !selected) trailScroll = panel.hidden ? 0 : body.scrollTop;
    selected = projectKey(v);
    opts.inspect(v);
    if (panel.hidden) show(); else render();
    body.scrollTop = 0;
    body.focus({ preventScroll: true });
  }

  function back() {
    selected = undefined;
    render();
    body.scrollTop = trailScroll;
    body.focus({ preventScroll: true });
  }

  function pinButton(v: ProjectView) {
    const pinned = history.pinned(v);
    const pin = button(pinned ? 'Unpin' : 'Pin', () => {
      history.togglePin(v);
      render();
      body.focus({ preventScroll: true });
    });
    pin.setAttribute('aria-label', `${pin.textContent} ${v.name}`);
    pin.setAttribute('aria-pressed', String(pinned));
    return pin;
  }

  function inspect(v: ProjectView, now: number) {
    const key = projectKey(v);
    const links = reportLinks(v, demo, ride);
    const actions = node('div', '', 'mr-row');
    actions.append(button(`‹ ${page}`, back), pinButton(v));
    const title = node('h2', v.name);
    const state = node('p', `${v.stage} · ${decorationOf(v.condition).label}`, `mr-${v.condition ?? 'open'}`);
    const destinations = node('div', '', 'mr-row');
    if (links.ride) destinations.append(link('Ride this trail', links.ride, 'mr-ride'));
    if (links.repo) destinations.append(link('GitHub', links.repo));
    body.append(actions, title, state, destinations);
    if (v.condition === 'closed' && links.ride) body.append(node('small', 'Closed for CI · still rideable.'));
    const news = history.changes(v);
    if (news.length) body.append(node('p', news.join(' · '), 'mr-news'));
    const personal = stamps.get(key) ?? [];
    if (personal.length) body.append(node('p', `Latest personal best · ${best(personal[0]!)}`, 'mr-pb'));
    const health = node('section');
    health.append(node('h3', 'Repository health'));
    for (const row of signalRows(v, now)) {
      const line = node('div', '', 'mr-row');
      line.append(node('b', `${row.name} · ${row.value}`));
      if (row.href) line.append(link(row.action, row.href));
      health.append(line, node('small', `Last checked · ${date(row.checked)}`));
    }
    health.append(node('small', 'PRs exclude drafts and bots. Unknown is not a pass.'));
    body.append(health, activity(v, now));
    const timeline = history.timeline(v);
    if (timeline.length) {
      const log = node('section');
      log.append(node('h3', 'Changes observed here'));
      for (const item of timeline) log.append(node('p', item.text), node('small', date(item.at)));
      body.append(log);
    }
    if (!links.ride) return;
    const archive = node('section');
    archive.append(node('h3', 'Your trail history'));
    const editions = readEditions(storage, v.url || v.path).filter(e => e.version && !/[\uD800-\uDFFF]/u.test(e.version));
    if (!editions.length && !personal.length) archive.append(node('p', 'Ride this trail to save a version and earn your first stamp.'));
    for (const stamp of personal) {
      const row = node('div', '', 'mr-row');
      const saved = editions.some(e => e.version === stamp.version);
      row.append(node('b', `${stamp.release ?? stamp.version} · ${best(stamp)}`, 'mr-pb'));
      if (saved) row.append(link('Ride version', `${links.ride}&edition=${encodeURIComponent(stamp.version)}`));
      if (stamp.version.startsWith(`l2-${DOWNHILL_PHYSICS}-`) && stamp.challenge.startsWith('#line=')) row.append(link('Race ghost', ride + stamp.challenge));
      archive.append(row, node('small', `${stamp.rider} · ${date(stamp.at)}`));
    }
    for (const edition of editions) {
      if (personal.some(s => s.version === edition.version)) continue;
      archive.append(link(`Ride ${edition.release ?? edition.label} · ${edition.merges} merges`, `${links.ride}&edition=${encodeURIComponent(edition.version)}`), node('small', date(edition.at)));
    }
    body.append(archive);
    if (links.badge) body.append(badge(links.badge));
  }

  function trails(now: number) {
    const list = filterProjects(views, search.value, filter.value as Filter, history, now);
    const changed = views.filter(v => history.changes(v).length).length;
    const summary = node('p', `${list.length} of ${views.length} trails · ${changed} changed`);
    summary.role = 'status';
    body.append(summary);
    if (!list.length) body.append(node('p', views.length ? 'No matches. Try a different search or filter.' : 'No trails to show yet.'));
    for (const v of list) {
      const row = node('div', '', 'mr-row mr-trail');
      const details = button('', () => open(v));
      const unknown = !ciKnown(v, now);
      const condition = decorationOf(v.condition).label;
      details.append(node('b', v.name), node('small', `${v.stage} · ${condition}${unknown ? ' · CI unknown' : ''}`, `mr-${v.condition ?? 'open'}`));
      const change = history.changes(v);
      if (change.length) details.append(node('small', change.join(' · '), 'mr-news'));
      const pb = stamps.get(projectKey(v))?.[0];
      if (pb) details.append(node('small', `PB · ${best(pb)}`, 'mr-pb'));
      row.append(details, pinButton(v));
      body.append(row);
    }
  }

  function stories() {
    body.append(node('h3', history.lastVisit ? 'Since your last visit' : 'Since you arrived'));
    if (history.lastVisit) body.append(node('small', date(history.lastVisit)));
    const headlines = views.flatMap(v => {
      const latest = history.timeline(v)[0];
      const changes = history.changes(v);
      return changes.length ? [{ v, at: latest?.at, text: changes.join(' · ') }] : [];
    });
    if (!headlines.length) body.append(node('p', 'No changes observed yet. This visit is your next baseline.'));
    for (const { v, at, text } of headlines.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))) {
      body.append(button(`${v.name} · ${text}`, () => open(v), 'mr-story'), node('small', date(at)));
    }
    body.append(node('h3', 'On the mountain'));
    const stories = views.flatMap(v => {
      const h = v.health;
      const items: { at: number; text: string; v: ProjectView }[] = [];
      if (h?.ci && v.condition === 'closed') items.push({ v, at: h.ci.at, text: `Patrol alert · ${h.ci.failed.join(', ') || 'CI failed'}` });
      if (h?.release) items.push({ v, at: h.release.at, text: `Shipped ${h.release.tag}` });
      if (h?.openPrs && h.checkedAt && v.condition === 'building') items.push({ v, at: h.checkedAt, text: `Construction · ${h.openPrs} open PRs` });
      if (v.events) items.push({ v, at: v.lastTouched, text: 'Latest activity' });
      const pb = stamps.get(projectKey(v))?.[0];
      if (pb) items.push({ v, at: pb.at, text: `Your stamp · ${best(pb)}` });
      return items;
    });
    if (!stories.length) body.append(node('p', 'No recent activity recorded.'));
    for (const { v, at, text } of stories.sort((a, b) => b.at - a.at).slice(0, 20)) {
      body.append(button(`${v.name} · ${text}`, () => open(v), 'mr-story'), node('small', date(at)));
    }
  }

  function calendar(now: number) {
    body.append(node('h3', 'Release calendar'), node('p', `Latest observed release on each trail · race week lasts ${CONDITIONS.raceDays} days.`));
    const events = releaseCalendar(views, now);
    if (!events.length) body.append(node('p', 'No releases observed on this mountain.'));
    for (const { view, at, active, tag } of events) {
      const row = node('div', '', 'mr-row');
      row.append(button(`${view.name} · ${tag}`, () => open(view)));
      const run = reportLinks(view, demo, ride).ride;
      if (run) row.append(link(active ? 'Ride now' : 'Ride trail', run, active ? 'mr-ride' : ''));
      body.append(row, node('small', `Published ${date(at)}`));
      if (active) body.append(node('p', `Race week until ${date(at + CONDITIONS.raceDays * DAY_MS)}`, 'mr-news'));
    }
  }

  function friends() {
    const form = node('form', '', 'mr-row');
    const name = node('input');
    name.placeholder = 'GitHub username';
    name.setAttribute('aria-label', 'GitHub username');
    name.autocapitalize = 'none';
    name.required = true;
    const message = node('small');
    message.role = 'status';
    const visit = node('button', 'Visit');
    visit.type = 'submit';
    const save = button('Save', () => {
      const user = githubUser(name.value);
      if (!user) { message.textContent = 'Enter a GitHub username, not a URL.'; return; }
      if (favorites.some(f => f.toLowerCase() === user.toLowerCase())) { message.textContent = 'Already saved.'; return; }
      if (favorites.length >= 20) { message.textContent = 'Remove a favorite to save another.'; return; }
      favorites.push(user);
      saveFavorites();
    });
    function saveFavorites() {
      try { storage?.setItem(FRIENDS, JSON.stringify(favorites)); } catch { localOnly = true; }
      render();
    }
    form.addEventListener('submit', e => {
      e.preventDefault();
      const user = githubUser(name.value);
      if (user) location.assign(`?user=${encodeURIComponent(user)}`);
      else message.textContent = 'Enter a GitHub username, not a URL.';
    });
    form.append(name, visit, save);
    body.append(node('h3', 'Visit a mountain'), node('p', 'Explore public repos by GitHub username. Favorites stay on this device.'), form, message, node('h3', 'Favorite mountains'));
    for (const user of favorites) {
      const row = node('div', '', 'mr-row');
      const remove = button('Remove', () => {
        favorites = favorites.filter(f => f !== user);
        saveFavorites();
      });
      remove.setAttribute('aria-label', `Remove ${user}`);
      row.append(link(`Visit ${user}`, `?user=${encodeURIComponent(user)}`), remove);
      body.append(row);
    }
    if (!favorites.length) body.append(node('p', 'No favorites saved yet.'));
  }

  function render() {
    if (panel.hidden) return;
    const v = selected ? views.find(view => projectKey(view) === selected) : undefined;
    if (!v) selected = undefined;
    warning.hidden = !history.temporary && !localOnly;
    tools.hidden = !!v || page !== 'Trails';
    for (const [i, tab] of tabs.entries()) tab.setAttribute('aria-pressed', String(PAGES[i] === page));
    body.replaceChildren();
    const now = Date.now();
    if (v) inspect(v, now);
    else if (page === 'Trails') trails(now);
    else if (page === 'News') stories();
    else if (page === 'Calendar') calendar(now);
    else friends();
  }

  function update(next: readonly ProjectView[], simulated: boolean, text: string) {
    status.textContent = simulated ? `Demo · ${text}` : text;
    const owner = githubUser(params.get('user') ?? '') || (import.meta.env.VITE_DEMO === '1' ? 'squarepegg' : '');
    const mountain = simulated ? 'demo' : owner ? `github:${owner.toLowerCase()}` : 'local';
    const switched = scope !== mountain;
    if (switched) {
      scope = mountain;
      history = new ReportHistory(storage, scope);
      selected = undefined;
      demo = simulated;
    }
    // Placement heat decays every few seconds. It isn't a new report, and replacing
    // an unchanged panel would steal keyboard focus and collapse the activity view.
    const now = Date.now();
    const expired = (at?: number) => at !== undefined && observedAt <= at + CONDITIONS.staleMs && now > at + CONDITIONS.staleMs;
    const refresh = switched || next.length !== source.length || Math.floor(now / DAY_MS) !== Math.floor(observedAt / DAY_MS) || next.some((v, i) => {
      const prev = source[i]!;
      const a = v.health, b = prev.health;
      return v.path !== prev.path || v.url !== prev.url || v.name !== prev.name || v.stage !== prev.stage || v.events !== prev.events ||
        v.lastTouched !== prev.lastTouched || v.condition !== prev.condition || v.activity !== prev.activity ||
        a?.ci?.at !== b?.ci?.at || a?.ci?.state !== b?.ci?.state || a?.checkedAt !== b?.checkedAt || a?.openPrs !== b?.openPrs ||
        a?.releaseCheckedAt !== b?.releaseCheckedAt || a?.release?.at !== b?.release?.at || a?.release?.tag !== b?.release?.tag ||
        a?.pushedAt !== b?.pushedAt || expired(a?.ci?.at) || expired(a?.checkedAt) || expired(a?.releaseCheckedAt);
    });
    if (!refresh) return;
    source = next;
    views = reportProjects(next);
    observedAt = now;
    history.observe(views, now);
    const changes = views.filter(v => history.changes(v).length).length;
    toggle.textContent = changes ? `Report · ${changes} changed` : 'Mountain report';
    if (switched || page !== 'Friends' || selected) render();
  }

  function refreshLogbook() {
    if (panel.hidden || page === 'Friends' && !selected) return;
    loadStamps();
    render();
  }
  addEventListener('storage', refreshLogbook);
  addEventListener('pageshow', e => { if (e.persisted) refreshLogbook(); });
  return { update, open };
}

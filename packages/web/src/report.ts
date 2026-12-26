import {
  CONDITIONS, DAY_MS, DOWNHILL_PHYSICS, isFeaturedRepo, isMountainNoticeRoute, MOUNTAIN_NOTICE_KIND, mountainNoticeRideQuery,
  mountainNoticeSource, readEditions, readMountainNotice, readStamps, repoReportQuery, rideQuery, takeRideReceipt,
  type ProjectView, type RideReceipt, type StorageLike, type TrailStamp,
} from '@viz/core';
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

const GITHUB = 'https://github.com/';
const RECORD_LABELS = {
  best: 'New personal best', held: 'Personal best still stands', unavailable: 'Result not saved', unranked: 'Unranked lap',
};

function villageParentOrigin(ride: string): string | undefined {
  if (window.parent === window) return;
  const origin = new URL(ride).origin;
  if (origin !== location.origin) {
    // The unjoined dev servers run the report and ride on separate ports.
    if (import.meta.env.DEV && document.referrer && new URL(document.referrer).origin === origin) return origin;
    return;
  }
  try {
    if (window.parent.location.origin === origin) return origin;
  } catch { /* An unrelated cross-origin frame cannot opt into Village mode. */ }
}

function reportRoute(params: URLSearchParams) {
  const repo = params.get('repo');
  if (!repo || !/^[a-z0-9_.-]+$/i.test(repo) || repo === '.' || repo === '..') return;
  const demo = params.has('demo');
  const owner = demo ? undefined : githubUser(params.get('user') || (isMountainNoticeRoute(params) ? 'squarepegg' : ''));
  if (!demo && !owner) return;
  const identity = demo ? `Demo · ${repo}` : `${owner}/${repo}`;
  const url = demo ? `/demo/${repo}` : GITHUB + identity;
  return { repo, identity, url, key: url.toLowerCase(), demo, featured: !!owner && isFeaturedRepo(owner, repo) };
}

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

function lapTime(time: number): string {
  const hundredths = Math.round(time * 100);
  return `${Math.floor(hundredths / 6000)}:${((hundredths % 6000) / 100).toFixed(2).padStart(5, '0')}`;
}

function best(stamp: TrailStamp): string {
  return lapTime(stamp.time) + (stamp.clean ? ' · clean' : '');
}

function rideResult(receipt: RideReceipt, personal: readonly TrailStamp[]) {
  const result = node('div', '', 'mr-receipt');
  result.role = 'region';
  result.setAttribute('aria-label', 'Ride result');
  if (receipt.outcome === 'dnf') {
    result.append(node('strong', 'Did not finish (DNF)'));
    return result;
  }
  result.append(node('strong', `Finished in ${lapTime(receipt.time)}`), node('span', RECORD_LABELS[receipt.record]));
  if (receipt.record === 'held') {
    const stamp = personal.find(s => s.version === receipt.version);
    if (stamp) result.append(node('small', `Personal best on this edition · ${best(stamp)}`));
  }
  return result;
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

export function mountReport(opts: { ride: string; inspect?: (v: ProjectView) => void; host?: HTMLElement }) {
  const ride = new URL(opts.ride, location.href).href;
  const params = new URLSearchParams(location.search);
  const standalone = opts.host !== undefined;
  const owner = githubUser(params.get('user') ?? '') || (standalone || import.meta.env.VITE_DEMO === '1' ? 'squarepegg' : '');
  let routeActive = standalone && params.get('report') === 'repo';
  const route = routeActive ? reportRoute(params) : undefined;
  const edition = params.get('edition');
  const noticeRoute = !!route && isMountainNoticeRoute(params);
  const notice = noticeRoute ? readMountainNotice(params) : undefined;
  const boardLink = params.get('from') === 'board';
  const village = route && boardLink && params.get('embed') === 'village' ? villageParentOrigin(ride) : undefined;
  if (village) {
    document.body.classList.add('village-report');
    window.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.repeat) return;
      e.preventDefault();
      window.parent.postMessage({ type: 'trailhead:village-back' }, village);
    });
  }
  let receipt: RideReceipt | undefined;
  if (route && edition && !boardLink) {
    try { receipt = takeRideReceipt(window.sessionStorage, route.url, edition); } catch { /* No access to this tab's receipt. */ }
  }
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
  let page: Page = standalone && params.get('report') === 'changes' ? 'News' : 'Trails';
  let stamps = new Map<string, TrailStamp[]>();
  let trailScroll = 0;

  const root = node('div', '', standalone ? 'mr-standalone' : '');
  root.id = 'mountain-report';
  const panel = node('aside');
  panel.id = 'mountain-board';
  panel.setAttribute('aria-label', 'Mountain report');
  panel.hidden = !standalone;
  const toggle = button('Mountain report', () => show(), 'mr-toggle');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', panel.id);
  const header = node('header');
  const close = button('Close', hide);
  const status = node('small', standalone ? 'Loading mountain data…' : '');
  if (standalone) {
    status.role = 'status';
    status.setAttribute('aria-label', 'Mountain data');
  }
  const warning = node('small', 'Storage unavailable · changes kept only in this tab.', 'mr-warning');
  const nav = node('nav');
  nav.setAttribute('aria-label', 'Report sections');
  const tabs = PAGES.map(p => button(p, () => {
    page = p;
    selected = undefined;
    routeActive = false;
    render();
    scrollReport();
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
  header.append(node(standalone ? 'h1' : 'h2', 'Mountain report'));
  if (!standalone) {
    header.append(close);
    root.append(toggle);
  }
  if (village) panel.append(warning, body);
  else panel.append(header, status, warning, nav, tools, body);
  root.append(panel);
  (opts.host ?? document.body).append(root);
  root.addEventListener('keydown', e => {
    if (village) return;
    // Don't let typing in the report trigger the mountain's M/R/V shortcuts.
    e.stopPropagation();
    if (e.key === 'Escape' && !panel.hidden && (selected || routeActive || !standalone)) {
      e.preventDefault();
      if (selected || routeActive) back(); else hide();
    }
  });
  for (const control of [search, filter]) control.addEventListener('input', () => {
    render();
    scrollReport();
  });

  function scrollReport(top = 0) {
    if (standalone) window.scrollTo(0, top);
    else body.scrollTop = top;
  }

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
    if (panel.hidden || (!selected && !routeActive)) trailScroll = panel.hidden ? 0 : standalone ? window.scrollY : body.scrollTop;
    routeActive = false;
    selected = projectKey(v);
    opts.inspect?.(v);
    if (panel.hidden) show(); else render();
    scrollReport();
    body.focus({ preventScroll: true });
  }

  function back() {
    selected = undefined;
    routeActive = false;
    render();
    scrollReport(trailScroll);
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

  function rideLink(text: string, href: string, className = '') {
    const a = link(text, href, className);
    if (village) a.target = '_top';
    return a;
  }

  function destinations(links: { ride?: string; repo?: string }, featured = false, rideLabel = 'Ride this trail') {
    const row = node('div', '', 'mr-row mr-destinations');
    if (links.ride) {
      const primary = rideLink(rideLabel, featured ? `${links.ride}&from=report` : links.ride, 'mr-ride');
      if (village) primary.addEventListener('click', e => {
        if (e.defaultPrevented || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        window.parent.postMessage({ type: 'trailhead:village-ride' }, village);
      });
      row.append(primary);
    }
    if (links.repo) row.append(link('GitHub', links.repo));
    return row;
  }

  function detailLead(name: string, identity: string | undefined, links: { ride?: string; repo?: string }, featured: boolean, personal: readonly TrailStamp[]) {
    const lead = node('div', '', 'mr-lead');
    lead.append(node(village ? 'h1' : 'h2', name));
    if (identity) lead.append(node('small', identity, 'mr-identity'));
    if (routeActive && noticeRoute && route) {
      const pinned = node('section', '', 'mr-mountain-notice');
      pinned.append(node('h3', 'Today on the Mountain'));
      if (notice) {
        pinned.append(node('small', MOUNTAIN_NOTICE_KIND[notice.kind]), node('h4', notice.landmark),
          node('p', notice.detail), node('small', mountainNoticeSource(notice)));
        const actions = destinations({ repo: route.url, ride: ride + mountainNoticeRideQuery(notice) }, false, 'Ride this line');
        if (notice.pr !== undefined) actions.append(link(`View PR #${notice.pr}`, `${route.url}/pull/${notice.pr}`));
        pinned.append(actions);
      } else {
        pinned.append(node('p', 'This notice is unavailable. Its exact trail survey could not be opened.'),
          link('Open repository report', repoReportQuery({ owner, repo: route.repo })));
      }
      lead.append(pinned);
    } else {
      const fromBoard = routeActive && route?.featured && boardLink;
      const pinned = fromBoard && edition && route && readEditions(storage, route.url).some(e => e.version === edition);
      const actions = destinations(pinned && links.ride
        ? { ...links, ride: `${links.ride}&edition=${encodeURIComponent(edition)}` } : links, featured);
      const pr = fromBoard && params.get('pr');
      if (route && pr && /^[1-9][0-9]{0,14}$/.test(pr)) {
        actions.append(link(`View PR #${pr}`, `${route.url}/pull/${pr}`));
      }
      lead.append(actions);
    }
    if (routeActive && receipt) lead.append(rideResult(receipt, personal));
    return lead;
  }

  function inspect(v: ProjectView, now: number) {
    const key = projectKey(v);
    const links = reportLinks(v, demo, ride);
    const personal = stamps.get(key) ?? [];
    const actions = village ? undefined : node('div', '', 'mr-row');
    actions?.append(button(`‹ ${page}`, back), pinButton(v));
    const state = node('p', `${v.stage} · ${decorationOf(v.condition).label}`, `mr-${v.condition ?? 'open'}`);
    if (standalone) {
      const direct = routeActive ? route : undefined;
      const identity = links.repo?.slice(GITHUB.length);
      const [owner = '', repo = ''] = identity?.split('/') ?? [];
      body.append(detailLead(direct?.repo ?? (repo || v.name), direct?.identity ?? identity, links, isFeaturedRepo(owner, repo), personal), state);
      if (actions) body.append(actions);
    } else {
      if (actions) body.append(actions);
      body.append(node('h2', v.name), state, destinations(links));
    }
    if (v.condition === 'closed' && links.ride) body.append(node('small', 'Closed for CI · still rideable.'));
    const news = history.changes(v);
    if (news.length) body.append(node('p', news.join(' · '), 'mr-news'));
    if (personal.length && !(routeActive && receipt)) body.append(node('p', `Latest personal best · ${best(personal[0]!)}`, 'mr-pb'));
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
    if (links.ride) trailHistory(v.url || v.path, links.ride, personal);
    if (!village && links.badge) body.append(badge(links.badge));
  }

  function unavailableRepo() {
    if (!route) {
      body.append(node('h2', 'Repository not specified'), node('p', 'Choose a trail or open a repository report from a valid link.'), button('‹ Trails', back));
      return;
    }
    const personal = stamps.get(route.key) ?? [];
    const query = route.featured ? rideQuery({ url: route.url, name: route.repo }, false) : null;
    const run = query ? ride + query : undefined;
    body.append(detailLead(route.repo, route.identity, { repo: route.demo ? undefined : route.url, ride: run }, route.featured, personal));
    body.append(node('p', observedAt ? 'Repository details are not available in the current feed.' : 'Checking GitHub for repository details…'));
    if (!village) body.append(button('‹ Trails', back));
    if (run) trailHistory(route.url, run, personal);
  }

  function trailHistory(url: string, run: string, personal: readonly TrailStamp[]) {
    const archive = node('section');
    archive.append(node('h3', 'Your trail history'));
    const editions = readEditions(storage, url).filter(e => e.version && !/[\uD800-\uDFFF]/u.test(e.version));
    if (!editions.length && !personal.length) archive.append(node('p', 'Ride this trail to save a version and earn your first stamp.'));
    for (const stamp of personal) {
      const row = node('div', '', 'mr-row');
      const saved = editions.some(e => e.version === stamp.version);
      const result = node('b', stamp.release ? `${stamp.release} Cup · ${best(stamp)}` : best(stamp), 'mr-pb');
      result.title = `Edition ${stamp.version}`;
      row.append(result);
      if (saved) row.append(rideLink('Ride version', `${run}&edition=${encodeURIComponent(stamp.version)}`));
      if (stamp.version.startsWith(`l2-${DOWNHILL_PHYSICS}-`) && stamp.challenge.startsWith('#line=')) row.append(rideLink('Race ghost', ride + stamp.challenge));
      archive.append(row, node('small', `${stamp.rider} · ${date(stamp.at)}`));
    }
    for (const edition of editions) {
      if (personal.some(s => s.version === edition.version)) continue;
      archive.append(rideLink(`Ride ${edition.release ?? edition.label} · ${edition.merges} merges`, `${run}&edition=${encodeURIComponent(edition.version)}`), node('small', date(edition.at)));
    }
    body.append(archive);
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
    const visitQuery = standalone ? '?report=trails&user=' : '?overlook&user=';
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
      if (user) location.assign(visitQuery + encodeURIComponent(user));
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
      row.append(link(`Visit ${user}`, visitQuery + encodeURIComponent(user)), remove);
      body.append(row);
    }
    if (!favorites.length) body.append(node('p', 'No favorites saved yet.'));
  }

  function render() {
    if (panel.hidden) return;
    const key = routeActive ? route?.key : selected;
    const v = key ? views.find(view => projectKey(view) === key) : undefined;
    if (!v && !routeActive) selected = undefined;
    warning.hidden = !localOnly && (!scope || !history.temporary);
    tools.hidden = routeActive || !!v || page !== 'Trails';
    for (const [i, tab] of tabs.entries()) tab.setAttribute('aria-pressed', String(PAGES[i] === page));
    body.replaceChildren();
    const now = Date.now();
    if (v) inspect(v, now);
    else if (routeActive) unavailableRepo();
    else if (page === 'Trails') trails(now);
    else if (page === 'News') stories();
    else if (page === 'Calendar') calendar(now);
    else friends();
  }

  function update(next: readonly ProjectView[], simulated: boolean, text: string) {
    const note = simulated ? `Demo · ${text}` : text;
    if (status.textContent !== note) status.textContent = note;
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
    if (!standalone) {
      const changes = views.filter(v => history.changes(v).length).length;
      toggle.textContent = changes ? `Report · ${changes} changed` : 'Mountain report';
    }
    if (switched || page !== 'Friends' || selected || routeActive) render();
  }

  function refreshLogbook() {
    if (panel.hidden || (page === 'Friends' && !selected && !routeActive)) return;
    loadStamps();
    render();
  }
  addEventListener('storage', refreshLogbook);
  addEventListener('pageshow', e => { if (e.persisted) refreshLogbook(); });
  if (standalone) refreshLogbook();
  return { update, open };
}

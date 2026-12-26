import {
  appBase, hasVillageVisit, liftMap, MOUNTAIN_NOTICE_KIND, MOUNTAIN_NOTICE_REPORT, mountainNoticeReportQuery, mountainNoticeRideQuery,
  mountainNoticeSource, sameRepos, selectMountainNotice, type StorageLike,
} from '@viz/core';
import './front.css';

const DEFAULT_USER = 'squarepegg';
const OVERLOOK_PARAMS = [
  'overlook', 'cam', 'ride', 'hour', 'perf', 'q', 'follow', 'start', 'shot',
  'dpr', 'samples', 'shadow', 'trees', 'cover', 'bloom', 'tilt', 'grade', 'octaves', 'envStep', 'detail', 'mist', 'dof',
];
const params = new URLSearchParams(location.search);
const scope = sameRepos(params);
const ride = appBase('ride', import.meta.env.DEV && import.meta.env.VITE_JOINED !== '1', location);

if (!params.has('report') && OVERLOOK_PARAMS.some(key => params.has(key))) {
  const template = document.querySelector<HTMLTemplateElement>('#overlook-shell')!;
  document.body.replaceChildren(template.content);
  document.querySelector<HTMLAnchorElement>('.overlook-home')!.href = './' + scope;
  document.body.classList.remove('public-site');
  document.body.classList.toggle('overlook-perf', params.has('perf'));
  document.title = 'Trailhead · 3D overlook';
  // Evaluating the legacy entry creates WebGL immediately. Only load it in the overlook.
  await import('./style.css');
  await import('./main.ts');
} else {
  document.querySelector<HTMLAnchorElement>('.site-wordmark')!.href = './' + scope;
  if (scope) (document.getElementById('site-overlook') as HTMLAnchorElement).href = `?overlook&${scope.slice(1)}`;
  if (params.has('report')) {
    document.getElementById('public-home')!.hidden = true;
    const host = document.getElementById('public-report')!;
    host.hidden = false;
    document.title = 'Mountain report · Trailhead';
    // The public landing page needs neither the report code nor its data feed.
    const [{ mountReport }, { startMountainFeed }] = await Promise.all([import('./report.ts'), import('./mountain-feed.ts')]);
    const report = mountReport({ ride, host });
    if (!params.has('demo') && !params.get('user')) params.set('user', DEFAULT_USER);
    startMountainFeed(params, report.update);
  } else {
    (document.getElementById('site-first-ride') as HTMLAnchorElement).href = `${ride}?first=meadow`;
    (document.getElementById('site-ride') as HTMLAnchorElement).href = ride;
    const user = params.get('user');
    if (!params.has('demo') && (!user || user.toLowerCase() === DEFAULT_USER)) {
      let store: StorageLike | undefined;
      try { store = localStorage; } catch { /* The bundled notice has the same links without storage. */ }
      const notice = selectMountainNotice(store);
      document.getElementById('site-today-kind')!.textContent = `${MOUNTAIN_NOTICE_KIND[notice.kind]} · ${notice.trail.owner}/${notice.trail.repo}`;
      document.getElementById('site-today-landmark')!.textContent = notice.landmark;
      document.getElementById('site-today-detail')!.textContent = notice.detail;
      document.getElementById('site-today-source')!.textContent = mountainNoticeSource(notice);
      document.querySelector<HTMLAnchorElement>('#site-today-ride')!.href = ride + mountainNoticeRideQuery(notice);
      const report = document.querySelector<HTMLAnchorElement>('#site-today-report')!;
      report.href = mountainNoticeReportQuery(notice);
      report.textContent = MOUNTAIN_NOTICE_REPORT[notice.kind];
      document.getElementById('site-today-map')!.innerHTML = liftMap(undefined, notice.kind === 'merge' ? 'trailhead' : 'event-flow');
      document.getElementById('site-featured-story')!.hidden = true;
      document.getElementById('site-today')!.hidden = false;

      const returnLink = document.querySelector<HTMLAnchorElement>('#site-return-village')!;
      returnLink.href = `${ride}?return=village`;
      const syncVillageVisit = () => { returnLink.hidden = !hasVillageVisit(); };
      syncVillageVisit();
      window.addEventListener('pageshow', event => { if (event.persisted) syncVillageVisit(); });
    } else {
      document.getElementById('site-lift-map')!.innerHTML = liftMap(undefined, 'trailhead');
    }
    if (scope) (document.getElementById('site-news') as HTMLAnchorElement).href = `?report=changes&${scope.slice(1)}`;
  }
}

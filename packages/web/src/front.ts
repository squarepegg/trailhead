import { appBase, hasVillageVisit, liftMap, sameRepos } from '@viz/core';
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
      const returnLink = document.querySelector<HTMLAnchorElement>('#site-return-village')!;
      returnLink.href = `${ride}?return=village`;
      const syncVillageVisit = () => { returnLink.hidden = !hasVillageVisit(); };
      syncVillageVisit();
      window.addEventListener('pageshow', event => { if (event.persisted) syncVillageVisit(); });
    }
    if (scope) (document.getElementById('site-news') as HTMLAnchorElement).href = `?report=changes&${scope.slice(1)}`;
    document.getElementById('site-lift-map')!.innerHTML = liftMap(undefined, 'trailhead');
  }
}

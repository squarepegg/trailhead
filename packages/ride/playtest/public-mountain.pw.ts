import { expect, test, type Locator, type Page } from '@playwright/test';
import { LIVING_SURVEY_KEY, readMountainNotice } from '@viz/core';
import { choiceSection, runIn } from '../src/agenda.ts';
import { assist } from '../src/assist.ts';
import { shippedSurvey } from '../src/descent-pair.ts';
import { NO_INPUT, TUNING } from '../src/bike.ts';
import { CANYON_RETURN_START, canyonReturnCourse } from '../src/canyon-return.ts';
import { MEADOW_RUN } from '../src/downhill.ts';
import { livingCourse, trailVersion } from '../src/living.ts';
import { DEFAULT_RIDE, raceClock, SUPPORTED_PHYSICS } from '../src/mountain.ts';
import { buildTrail } from '../src/park.ts';
import { encode } from '../src/replay.ts';
import { A_LINE_RUSH } from '../src/rush.ts';
import { Run } from '../src/run.ts';
import { wildControls } from '../src/wild.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';
import { dockPlaza, plazaPose, reachable } from './plaza-touch.ts';
import { rideTo } from './ride-keys.ts';

const included = shippedSurvey('squarepegg', 'trailhead')!;
const githubUrl = 'https://github.com/squarepegg/trailhead';
const root = '/repos/squarepegg/trailhead';
const freshMerge = 987;
const oldEdition = trailVersion(included);

test.skip(process.env.MOUNTAIN_BUILD !== '1', 'Uses the production dashboard and game on one origin');
test.skip(({ browserName }) => browserName === 'firefox', 'Phone-browser coverage');
test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });

const rideOut = (page: Page) => page.locator('.lift-plaza-rideout');

async function rollToVillageBoard(page: Page, roll: Locator, capture?: (name: string) => Promise<void>) {
  await reachable(roll);
  await roll.tap();
  const range = page.locator('.range-ui');
  await expect(range).toBeVisible();
  const read = range.getByRole('button', { name: 'Read Today on the Mountain' });
  await idle(page);
  await expect(read).toBeHidden();
  await capture?.('village-roll-in');
  const ride = range.getByRole('button', { name: 'Ride', exact: true });
  await reachable(ride);
  const hit = (await ride.boundingBox())!;
  if (page.viewportSize()!.width <= 360) {
    const left = (await range.getByRole('button', { name: 'Left', exact: true }).boundingBox())!;
    expect(hit.y).toBe(left.y);
    expect(hit.x + hit.width).toBeGreaterThan(page.viewportSize()!.width - 24);
  }
  // Mouse maintains an actual captured pointer across virtual frames in both engines.
  await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2);
  await page.mouse.down();
  await sync(page);
  try {
    for (let i = 0; i < 28 && !await read.isVisible(); i++) await runTicks(page, 12, 2);
  } finally {
    await page.mouse.up();
  }
  await reachable(read);
  await capture?.('village-trailhead');
  await read.tap();
  const board = page.getByRole('dialog', { name: 'Today on the Mountain' });
  await expect(board.getByRole('heading', { name: 'Today on the Mountain' })).toBeVisible();
  return { board, range, read };
}

 const boardReturn = 'Back to the Village board';
 const villageReturnRoute = '/ride/?return=village';

async function openVillageReport(page: Page, board: Locator, repo: string) {
  const rideUrl = page.url();
  await usePhoneAction(board, repo === 'event-flow' ? 'See the repo' : 'See the repo change');
  const dialog = page.getByRole('dialog', { name: 'Repository report', exact: true });
  const iframe = 'iframe[title="Repository report"]';
  await expect(dialog.locator(iframe)).toBeVisible();
  const report = dialog.frameLocator(iframe).locator('#mountain-report');
  await expect(report.getByRole('heading', { name: repo, exact: true })).toBeVisible();
  await expect(page).toHaveURL(rideUrl);
  await reachable(dialog.getByRole('button', { name: boardReturn, exact: true }));
  return { dialog, report, frame: dialog.locator(iframe) };
}

async function parkFinish(page: Page) {
  await page.goto('/ride/');
  await page.locator('[data-featured="a-line-rush"]').tap();
  await page.getByRole('button', { name: 'Drop in', exact: true }).tap();
  const ride = new Run(buildTrail(A_LINE_RUSH));
  await rideTo(page, ride, ride.finishX, DEFAULT_RIDE);
  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  const plaza = rideOut(page);
  await expect(plaza.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
  return plaza;
}

async function rollParkToVillageBoard(page: Page, plaza: Locator) {
  const finishX = await page.evaluate(() => window.__ride.run!.finishX);
  return rollToVillageBoard(page, await dockPlaza(page, plaza, finishX, 'village'));
}

async function followBoardLine(page: Page, survey: typeof included, section: number, name: string, capture: () => Promise<void>) {
  const course = livingCourse({ kind: 'living', trail: 'living', living: survey });
  const target = course.stretches[0]!.sections[section]!;
  const choice = course.trail!.choice;
  const bridge = choice && choice.line.lip >= target.x0 && choice.line.lip < target.x1 ? choice : undefined;
  const approach = bridge?.approach ?? target.x0;
  const jump = course.features.find(feature => feature.lip !== undefined && feature.x0 >= target.x0 && feature.x0 < target.x1);
  // The bridge sign is next to the choice run-in; a merge sign is next to the jump itself.
  const photoStation = bridge ? approach - 14 : (jump?.x0 ?? target.x0) - 8;
  const edition = trailVersion(survey);
  const preview = page.locator('dialog[data-room=drop] .featured-card');
  const finish = page.locator('dialog[data-room=result] .featured-card');
  const cue = page.locator('[data-board-landmark]');
  const diamond = `◆ ${name}`;
  const readRun = async () => {
    const { survey: frozen, ...run } = await page.evaluate(() => {
      const { run, ticks } = window.__ride;
      return { survey: run!.activity!.living!, x: run!.bike.x, practice: run!.practice, section: run!.section,
        finish: run!.finishX, ticks };
    });
    return { ...run, edition: trailVersion(frozen), surveyed: frozen.surveyed, latestPR: frozen.prs?.at(-1)?.number };
  };
  const latestPR = survey.prs?.at(-1)?.number;
  const storedStamps = () => localStorage.getItem('trailhead.stamps.v1');
  const showCue = async () => {
    await expect(cue).toHaveText(diamond);
    await expect(cue).toBeInViewport({ ratio: .99 });
  };

  await expect(preview).toContainText('Edition from the village board');
  await expect(preview.getByText(`${diamond} · Look for the gold diamond on the approach.`, { exact: true })).toBeVisible();
  await expect(cue).toBeHidden();
  await runTicks(page, 60); // Expire the lock that prevents a second tap at the board button's old position.
  const drop = preview.getByRole('button', { name: 'Drop in', exact: true });
  await reachable(drop);
  await drop.tap();

  const options = { ...DEFAULT_RIDE, landing: true };
  const full = new Run(course);
  expect(await readRun()).toEqual({ x: 2, practice: false, section: undefined, finish: full.finishX, ticks: 0,
    edition, surveyed: survey.surveyed, latestPR });
  const notice = readMountainNotice(new URL(page.url()).searchParams);
  expect(notice?.landmark).toBe(name);
  expect(notice?.trail).toEqual(survey);
  await rideTo(page, full, full.finishX, options, [
    { x: approach - 70, observe: async () => { await expect(cue).toBeHidden(); } },
    { x: approach - 50, observe: showCue },
    { x: photoStation, observe: async () => {
      await showCue();
      expect(await cue.ariaSnapshot()).toContain(name);
      const quickRetry = page.locator('#thumbs [data-section-retry]');
      const sprint = page.locator('#thumbs [data-upper]');
      if (await quickRetry.isVisible()) {
        await reachable(quickRetry);
        const [a, b] = await Promise.all([quickRetry.boundingBox(), sprint.boundingBox()]);
        expect(a && b && a.x + a.width <= b.x).toBe(true);
      }
      await capture();
    } },
    { x: target.x1 - 5, observe: showCue },
    { x: target.x1 + 10, observe: async () => { await expect(cue).toBeHidden(); } },
  ]);
  if (survey.repo === 'trailhead') await usePhoneAction(rideOut(page), 'Lap details');
  await expect(finish).toContainText('Trail complete');
  await expect(finish.getByText(`${diamond} · Landmark passed`, { exact: true })).toBeVisible();
  await expect(finish.locator('time')).toHaveText(/^\d+:\d\d\.\d\d$/);
  await expect(cue).toBeHidden();
  const saved = await page.evaluate(storedStamps);
  const stamps = JSON.parse(saved ?? '[]') as { version: string; time: number; challenge?: string }[];
  const mark = stamps.find(stamp => stamp.version === edition);
  expect(mark?.time).toBeGreaterThan(0);
  expect(mark?.challenge).toBeTruthy();

  const retry = finish.getByRole('button', { name: `Retry ${name}`, exact: true });
  await reachable(retry);
  await retry.tap();
  const start = runIn(course, section);
  const practice = new Run(course, TUNING, start, 12, true, { ...options, practice: true, section });
  expect(await readRun()).toEqual({ x: start, practice: true, section, finish: target.x1, ticks: 0,
    edition, surveyed: survey.surveyed, latestPR });
  await rideTo(page, practice, practice.finishX, options);
  await expect(finish).toContainText('Section complete · Unranked');
  await idle(page); // The last riding frame may have still been inside the marked window.
  await expect(cue).toBeHidden();
  expect(readMountainNotice(new URL(page.url()).searchParams)?.token).toBe(notice?.token);
  expect(await page.evaluate(storedStamps)).toEqual(saved); // The ranked time and its saved ghost survive the drill intact.
}

async function seedSurvey(page: Page, survey: typeof included) {
  await page.addInitScript(({ key, trail }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify([{ trail, best: null }]));
  }, { key: LIVING_SURVEY_KEY, trail: survey });
}

async function supplyGithub(page: Page, heldReport: Promise<void>, next?: typeof included) {
  const now = next?.surveyed ?? Date.now();
  const pushed = next?.pushed ?? now - 60_000;
  const date = new Date(pushed).toISOString();
  const prs = next?.prs ?? Array.from({ length: 6 }, (_, i) => ({ number: freshMerge - 5 + i, merged: pushed - (5 - i) * 60_000 }));
  const source = next ?? {
    ...included, pushed, surveyed: now, commits: 1, merges: prs.length, contributors: ['squarepegg'],
    health: { pushedAt: pushed }, prs,
  };
  // A full first search page sorted by update, with earlier merges below the six that shape the trail.
  const older = Math.min(30, source.merges) - prs.length;
  const search = Array.from({ length: older }, (_, i) => ({ number: i + 1, merged: prs[0]!.merged - (older - i) * 60_000 }))
    .concat(prs).reverse().map(pr => {
      const at = new Date(pr.merged).toISOString();
      return { number: pr.number, updated_at: at, pull_request: { merged_at: at } };
    });
  const end = {
    id: included.id, name: 'trailhead', owner: { login: 'squarepegg' }, html_url: githubUrl, fork: false, private: false,
    archived: false, created_at: new Date(included.created).toISOString(), pushed_at: date,
  };
  let hold = false, updated = false;
  const oldPush = new Date(pushed - 60 * 60_000).toISOString();
  await page.route('https://api.github.com/**', async route => {
    const url = new URL(route.request().url());
    if (hold && url.pathname.startsWith('/users/')) await heldReport;
    const lastPush = updated ? date : oldPush;
    const json = url.pathname === '/users/squarepegg/repos' ? [{ ...end, pushed_at: lastPush }] :
      url.pathname === '/users/squarepegg/events/public' ? [{ type: 'PushEvent', repo: { name: 'squarepegg/trailhead' }, created_at: lastPush }] :
      url.pathname === root ? end : url.pathname === `${root}/commits` ? [{ author: { login: 'squarepegg' }, parents: [] }] :
      url.pathname === '/search/issues' ?
        { total_count: source.merges, incomplete_results: false, items: search } : [];
    const headers = url.pathname === `${root}/commits` && source.commits > 1
      ? { link: `<https://api.github.com${root}/commits?per_page=1&page=${source.commits}>; rel="last"` }
      : undefined;
    await route.fulfill({ json, headers }).catch(() => {}); // Navigation can cancel an outstanding survey.
  });
  return { source, publish: () => { updated = true; }, hold: () => { hold = true; } };
}

test('public home to a live merge jump, then back to the same report with the lap', async ({ page }, info) => {
  let release!: () => void;
  const heldReport = new Promise<void>(resolve => { release = resolve; });
  const api = await supplyGithub(page, heldReport);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto('/?user=squarepegg&report=changes');
    await expect(page.getByRole('button', { name: /trailhead · Latest activity/i })).toBeVisible();
    api.publish();
    await page.goto('/?user=squarepegg');
    await expect(page.getByRole('heading', { name: 'Your Mountain' })).toBeVisible();
    await expect(page.locator('#public-home [data-lift-map]')).toHaveAccessibleName(/Merge Flags.*Big Table|Big Table.*Merge Flags/i);
    await expect(page.locator('#app canvas')).toHaveCount(0);
    const news = page.getByText('See what changed', { exact: true });
    await reachable(news);
    await page.screenshot({ path: info.outputPath('public-home.png') });
    await news.tap();
    await page.getByRole('button', { name: /trailhead · New activity/i }).tap();
    const report = page.locator('#mountain-report');
    await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    const offer = report.getByRole('link', { name: 'Ride this trail', exact: true });
    await reachable(offer);
    await installClock(page);
    await offer.tap();
    const preview = page.locator('dialog[data-room=drop] .featured-card');
    await expect(preview.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(preview).toContainText(`#${freshMerge}`);
    await expect(preview.getByRole('status')).toHaveText('Live survey');
    const drop = preview.getByRole('button', { name: 'Drop in', exact: true });
    await reachable(drop);
    await page.screenshot({ path: info.outputPath('merge-drop.png') });
    await drop.tap();
    const edition = trailVersion(api.source);
    expect(edition).not.toBe(oldEdition);
    expect(new URL(page.url()).searchParams.get('edition')).toBe(edition);
    expect(await page.evaluate(() => window.__ride.run!.course.stretches[0]!.sections.some(s => s.pullRequest === 987))).toBe(true);
    const model = new Run(livingCourse({ kind: 'living', trail: 'living', living: api.source }));
    await rideTo(page, model, model.finishX, { ...DEFAULT_RIDE, landing: true });
    const plaza = rideOut(page);
    const finish = page.locator('dialog[data-room=result] .featured-card');
    await expect(plaza.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(finish).toBeHidden();
    await reachable(plaza.getByRole('button', { name: 'Take the lift to A-Line', exact: true }));
    await reachable(plaza.getByRole('button', { name: 'Ride again', exact: true }));
    const time = (await plaza.locator('[data-plaza-time]').innerText()).trim();
    expect(time).toMatch(/^\d+:\d\d\.\d\d$/);
    await page.screenshot({ path: info.outputPath('ride-finish.png') });
    await usePhoneAction(plaza, 'Lap details');
    await expect(finish.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(finish.locator('[data-lift-map]')).toHaveAttribute('data-lift-place', 'plaza');
    await expect(finish.locator('time')).toHaveText(time);
    await reachable(finish.getByRole('button', { name: 'Back to Lift Plaza', exact: true }));
    const back = finish.getByRole('button', { name: 'Back to repo report', exact: true });
    await reachable(back);
    await finish.getByText('Film, analysis & more', { exact: true }).tap();
    await finish.getByRole('button', { name: 'Watch section', exact: true }).tap();
    await sync(page);
    await runTicks(page, 24);
    expect(await page.evaluate(() => window.__ride.playback?.tick)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(finish.locator('time')).toHaveText(time);
    await reachable(back);
    api.hold();
    await back.tap();
    await expect(page).toHaveURL(url => url.pathname === '/' && url.searchParams.get('report') === 'repo' &&
      url.searchParams.get('user') === 'squarepegg' && url.searchParams.get('repo') === 'trailhead' && url.searchParams.get('edition') === edition);
    await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    const receipt = report.getByRole('region', { name: 'Ride result' });
    await expect(receipt.getByText(time, { exact: false })).toBeInViewport();
    await expect(receipt).toContainText(/Personal best/i);
    await reachable(offer);
    await page.screenshot({ path: info.outputPath('same-repo-result.png') });
    release();
    await expect(report.getByRole('heading', { name: 'Repository health' })).toBeVisible();
    await expect(report.getByRole('link', { name: 'Ride version', exact: true })).toHaveAttribute('href', new RegExp(`edition=${edition}$`));
    await page.reload();
    await expect(report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);
    await expect(report.getByRole('link', { name: 'Ride version', exact: true })).toHaveAttribute('href', new RegExp(`edition=${edition}$`));
    await expect(page.locator('#app canvas')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { release(); }
});

test('offline report opens the included line and reloads the exact edition on a small phone', async ({ page }) => {
  await page.route('https://api.github.com/**', route => route.abort());
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/?user=squarepegg');
  await reachable(page.getByText('See what changed', { exact: true }));
  await page.getByRole('link', { name: '3D overlook', exact: true }).tap();
  await expect(page.locator('#app canvas')).toBeVisible();
  await page.getByRole('link', { name: 'Your Mountain', exact: true }).tap();
  await expect(page).toHaveURL(url => url.searchParams.get('user') === 'squarepegg' && !url.searchParams.has('overlook'));
  await page.getByRole('link', { name: 'Ride', exact: true }).tap();
  await expect(page).toHaveURL(/\/ride\/$/);
  await expect(page.getByRole('heading', { name: 'Your Mountain', exact: true })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/?user=squarepegg&report=repo&repo=trailhead&edition=made-up&time=9%3A59.99');
  const report = page.locator('#mountain-report');
  await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
  await expect(report).not.toContainText('9:59.99');
  const offer = report.getByRole('link', { name: 'Ride this trail', exact: true });
  await reachable(offer);
  await installClock(page);
  await offer.tap();
  const preview = page.locator('dialog[data-room=drop]');
  const drop = preview.getByRole('button', { name: 'Drop in', exact: true });
  await expect(preview.getByRole('status')).toContainText('Included survey');
  await reachable(drop);
  await drop.tap();
  expect(new URL(page.url()).searchParams.get('edition')).toBe(oldEdition);
  await page.reload();
  await expect(preview).toContainText('Frozen edition');
  await reachable(drop);
  await drop.tap();
  await sync(page);
  await runTicks(page, 24);
  expect(await page.evaluate(() => window.__ride.ticks)).toBe(24);
  await page.getByRole('button', { name: 'Leave ride', exact: true }).tap();
  await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
  await expect(report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);

  await offer.tap();
  const alternate = preview.getByRole('button', { name: 'Switch to A-Line', exact: true });
  await reachable(alternate);
  await alternate.tap();
  await expect(preview.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
  await expect(drop).toBeInViewport();
  const address = new URL(page.url()).searchParams;
  for (const key of ['edition', 'repo', 'from']) expect(address.has(key)).toBe(false);
  await expect(preview.getByRole('button', { name: 'Back to repo report', exact: true })).toHaveCount(0);
});

test('a small phone can roll from canyon to the offline village board and keep the exact ranked lap', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('https://api.github.com/**', route => route.abort());
  await page.addInitScript(now => { Date.now = () => now; }, included.surveyed + 8 * 86_400_000);
  await installClock(page);
  await page.goto('/?user=squarepegg&report=repo&repo=event-flow');
  const report = page.locator('#mountain-report');
  await report.getByRole('link', { name: 'Ride this trail', exact: true }).tap();
  await page.getByRole('button', { name: 'Drop in', exact: true }).tap();
  const survey = shippedSurvey('squarepegg', 'event-flow')!;
  const ride = new Run(livingCourse({ kind: 'living', trail: 'living', living: survey }));
  const options = { ...DEFAULT_RIDE, landing: true };
  await rideTo(page, ride, ride.finishX, options);
  const result = page.locator('dialog[data-room=result] .featured-card');
  const plaza = rideOut(page);
  const time = (await result.locator('time').innerText()).trim();
  const receiptState = () => page.evaluate(() => {
    const { run, ticks, recording } = window.__ride;
    return { tape: recording()?.expect, crashes: run!.crashes, x: run!.bike.x, ticks,
      stamps: localStorage.getItem('trailhead.stamps.v1'), edition: new URL(location.href).searchParams.get('edition') };
  });
  const saved = await receiptState();
  const travel = result.getByRole('button', { name: 'Ride to Lift Plaza', exact: true });
  await reachable(travel);
  await travel.tap();
  expect(await page.evaluate(() => window.__ride.run!.bike.x)).toBe(CANYON_RETURN_START);
  // Let the return coast on the phone, without any input after the launch tap.
  await sync(page);
  await runTicks(page, 750);
  expect(await page.evaluate(() => window.__ride.run!.over)).toBe(false);
  expect(await page.evaluate(() => window.__ride.run!.crashes)).toBe(0);
  await runTicks(page, 750);
  await expect(plaza.getByRole('heading', { name: 'event-flow', exact: true })).toBeVisible();
  await expect(plaza.locator('[data-plaza-time]')).toHaveText(time);
  expect(await receiptState()).toEqual(saved);
  const connector = new Run(canyonReturnCourse());
  const enter = await dockPlaza(page, plaza, connector.finishX, 'village');
  const parked = await plazaPose(plaza);
  const { board, read, range } = await rollToVillageBoard(page, enter,
    async name => { await page.screenshot({ path: info.outputPath(`${name}.png`) }); });
  await expect(board.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(board).not.toContainText(/PR #/);
  await reachable(board.getByRole('button', { name: 'Ride this line', exact: true }));
  await reachable(board.getByRole('button', { name: 'See the repo', exact: true }));
  await page.screenshot({ path: info.outputPath('offline-trail-board.png') });
  const canyonReport = await openVillageReport(page, board, survey.repo);
  await canyonReport.dialog.getByRole('button', { name: boardReturn }).focus();
  await page.keyboard.press('r');
  await expect(canyonReport.dialog).toBeVisible();
  await canyonReport.report.getByRole('link', { name: 'Ride this line', exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(canyonReport.dialog).toBeHidden();
  await expect(board).toBeVisible();
  await runTicks(page, 240, 2); // The rider must still be next to the board after reading.
  await page.keyboard.press('Escape');
  await expect(board).toBeHidden();
  await reachable(read);
  await usePhoneAction(range, 'Back to Lift Plaza');
  await reachable(plaza.getByRole('button', { name: 'Take the lift to A-Line', exact: true }));
  expect(await plazaPose(plaza)).toEqual(parked);
  expect(await receiptState()).toEqual(saved);
  await usePhoneAction(plaza, 'Lap details');
  await expect(result.locator('time')).toHaveText(time);
  const back = result.getByRole('button', { name: 'Back to repo report', exact: true });
  await reachable(back);
  await back.tap();
  await expect(page).toHaveURL(url => url.searchParams.get('repo') === 'event-flow' && url.searchParams.get('edition') === trailVersion(survey));
  const receipt = report.getByRole('region', { name: 'Ride result' });
  await expect(receipt).toContainText(time);
  await expect(receipt).toContainText(/Personal best/i);

  // Reopen the board via the short park line after proving the original canyon receipt survived.
  const offline = await rollParkToVillageBoard(page, await parkFinish(page));
  const name = 'The broken bridge';
  await expect(offline.board.getByRole('heading', { name, exact: true })).toBeVisible();
  await offline.board.getByRole('button', { name: 'Ride this line', exact: true }).tap();
  const section = ride.course.stretches[0]!.sections.findIndex(part => part.label === 'The bridge that was');
  await followBoardLine(page, survey, section, name, async () => {
    await page.screenshot({ path: info.outputPath('bridge-approach-portrait.png') });
  });
});

for (const next of ['Ride this line', 'See the repo change'] as const) {
  test(`the village merge notice pins the same edition for ${next}`, async ({ page }, info) => {
    await installClock(page);
    const github = await supplyGithub(page, Promise.resolve());
    await seedSurvey(page, github.source);
    await page.unroute('https://api.github.com/**');
    await page.route('https://api.github.com/**', route => route.abort());
    await page.goto('/');
    const home = page.locator('#public-home');
    const advertised = new URL((await home.getByRole('link', { name: 'Ride this line', exact: true }).getAttribute('href'))!, page.url());
    const token = advertised.searchParams.get('notice');
    expect(token).toBeTruthy();
    const plaza = await parkFinish(page);
    await page.setViewportSize(landscape);
    const plazaTime = plaza.locator('[data-plaza-time]');
    const time = (await plazaTime.innerText()).trim();
    expect(time).toMatch(/^\d+:\d\d\.\d\d$/);
    const receipt = () => page.evaluate(() => ({ outcome: window.__ride.recording()?.expect,
      stamps: localStorage.getItem('trailhead.stamps.v1') }));
    const saved = await receipt();
    const { board, range } = await rollParkToVillageBoard(page, plaza);
    const edition = trailVersion(github.source);
    const course = surveyCourse(github.source);
    const section = course.stretches[0]!.sections.findIndex(part => part.pullRequest === freshMerge);
    const label = course.stretches[0]!.sections[section]?.label;
    if (!label) throw new Error(`Missing jump label for PR #${freshMerge}`);
    expect(label).toMatch(new RegExp(`^PR #${freshMerge} · .+$`));
    await expect(board.getByRole('heading', { name: label, exact: true })).toBeVisible();
    await expect(board.locator('[data-today-source]')).toContainText('Saved survey snapshot');
    await page.screenshot({ path: info.outputPath('live-board-landscape.png') });
    if (next === 'Ride this line') {
      await usePhoneAction(board, next);
      await followBoardLine(page, github.source, section, label, async () => {
        await page.screenshot({ path: info.outputPath('merge-approach-landscape.png') });
      });
      expect(new URL(page.url()).searchParams.get('notice')).toBe(token);
      return;
    }

    const notice = board.locator('.today-board-notice');
    const originalNotice = await notice.innerText();
    const { dialog, report, frame } = await openVillageReport(page, board, 'trailhead');
    const reportUrl = (await frame.getAttribute('src'))!;
    expect(new URL(reportUrl).searchParams.get('notice')).toBe(token);
    await expect(report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);
    const pr = report.getByRole('link', { name: `View PR #${freshMerge}`, exact: true });
    await pr.scrollIntoViewIfNeeded();
    await reachable(pr);
    await expect(pr).toHaveAttribute('href', `${githubUrl}/pull/${freshMerge}`);
    await expect(report.getByRole('link', { name: 'Ride this line', exact: true }))
      .toHaveAttribute('href', new RegExp(`notice=${token}$`));
    const stats = range.locator('output');
    const parked = await stats.innerText();
    await page.keyboard.down('w');
    try {
      await runTicks(page, 240, 2);
    } finally {
      await page.keyboard.up('w');
    }
    await expect(stats).toHaveText(parked);
    await page.screenshot({ path: info.outputPath('village-merge-report-landscape.png') });
    await usePhoneAction(dialog, boardReturn);
    await expect(dialog).toBeHidden();
    await expect(board.getByRole('heading', { name: label, exact: true })).toBeVisible();
    await expect(notice).toHaveText(originalNotice, { useInnerText: true });
    const escaped = await openVillageReport(page, board, 'trailhead');
    await escaped.dialog.getByRole('button', { name: boardReturn }).focus();
    await page.keyboard.press('Escape');
    await expect(escaped.dialog).toBeHidden();
    await expect(notice).toHaveText(originalNotice, { useInnerText: true });
    // Returning from the report did not require moving the rider or abandon the completed lap.
    await usePhoneAction(board, 'Back to Lift Plaza');
    await expect(plazaTime).toHaveText(time);
    expect(await receipt()).toEqual(saved);

    const nextVisit = await rollParkToVillageBoard(page, plaza);
    await expect(nextVisit.board.getByRole('heading', { name: label, exact: true })).toBeVisible();
    const embedded = await openVillageReport(page, nextVisit.board, 'trailhead');
    const offer = embedded.report.getByRole('link', { name: 'Ride this line', exact: true });
    await offer.scrollIntoViewIfNeeded();
    await reachable(offer);
    await offer.tap();
    await expect(embedded.dialog).toBeHidden();
    await expect(nextVisit.board).toBeHidden();
    await expect(nextVisit.range).toBeHidden();
    const preview = page.locator('dialog[data-room=drop] .featured-card');
    await expect(preview.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(preview).toContainText('Edition from the village board');
    await expect(preview.getByText(`◆ ${label} · Look for the gold diamond on the approach.`, { exact: true })).toBeVisible();
    await runTicks(page, 60);
    await usePhoneAction(preview, 'Drop in');
    expect(new URL(page.url()).searchParams.get('notice')).toBe(token);
    const dropped = await page.evaluate(() => ({ survey: window.__ride.run?.activity?.living, ticks: window.__ride.ticks }));
    expect(trailVersion(dropped.survey!)).toBe(edition);
    expect(dropped.ticks).toBe(0);

    // The very same report URL is public; a top-level visit has no Village board to go back to.
    await page.goto(reportUrl);
    const direct = page.locator('#mountain-report');
    await expect(direct.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(page.getByText(boardReturn, { exact: true })).toHaveCount(0);
    const directRide = direct.getByRole('link', { name: 'Ride this line', exact: true });
    await directRide.scrollIntoViewIfNeeded();
    await reachable(directRide);
    await directRide.tap();
    await expect(preview.getByRole('status')).toContainText('Edition from Today on the Mountain');
    await expect(preview).toContainText(`◆ ${label}`);
  });
}

test('the offline public notice opens the same landmark through the report with storage blocked', async ({ page }, info) => {
  await page.setViewportSize(portrait);
  const requested: string[] = [];
  await page.route('https://api.github.com/**', route => { requested.push(route.request().url()); return route.abort(); });
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get: () => { throw new DOMException('Storage blocked', 'SecurityError'); },
  }));
  await page.goto('/');
  const home = page.locator('#public-home');
  await expect(home.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(requested).toEqual([]);
  const ride = home.getByRole('link', { name: 'Ride this line', exact: true });
  const advertised = new URL((await ride.getAttribute('href'))!, page.url());
  await page.screenshot({ path: info.outputPath('notice-home-320.png') });

  const reportLink = home.getByRole('link', { name: 'See the repo', exact: true });
  await reportLink.scrollIntoViewIfNeeded();
  await reachable(reportLink);
  await reportLink.tap();
  const report = page.locator('#mountain-report');
  await expect(report.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  const reportRide = report.getByRole('link', { name: 'Ride this line', exact: true });
  expect(new URL((await reportRide.getAttribute('href'))!, page.url())).toEqual(advertised);
  await installClock(page);
  await reachable(reportRide);
  await reportRide.tap();
  const preview = page.locator('dialog[data-room=drop]');
  await expect(preview).toContainText('◆ The broken bridge');
  await page.setViewportSize(landscape);
  await expect(preview.getByRole('button', { name: 'Drop in', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('notice-drop-844.png') });
  await usePhoneAction(preview, 'Drop in');
  const observed = await page.evaluate(() => window.__ride.run?.activity?.living);
  expect(observed).toEqual(readMountainNotice(advertised.searchParams)?.trail);

  advertised.searchParams.set('at', '200');
  await page.goto(advertised.href);
  await expect(page.getByText('Mountain notice unavailable', { exact: true })).toBeVisible();
  advertised.searchParams.delete('at');
  advertised.searchParams.set('notice', 'wrong-edition');
  await page.goto(advertised.href);
  await expect(page.getByText('Mountain notice unavailable', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Drop in', exact: true })).toHaveCount(0);
});

test('the blue bench gets a named retry and returns the original lap to Lift Plaza on low power', async ({ page }, info) => {
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.setViewportSize(portrait);
  await page.goto('/ride/');
  await usePhoneAction(page.locator('.lodge'), 'Display');
  const quality = page.getByRole('button', { name: 'Low power', exact: true });
  await quality.tap();
  await expect(quality).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await usePhoneAction(page.locator('.lodge'), 'Display');
  await expect(quality).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/?user=squarepegg&report=repo&repo=streaming-ops');
  const report = page.locator('#mountain-report');
  await expect(report.getByRole('heading', { name: 'streaming-ops', exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  const link = report.getByRole('link', { name: 'Ride this trail', exact: true });
  await reachable(link);
  await link.tap();
  const preview = page.locator('dialog[data-room=drop]');
  await expect(preview).toContainText('Blue bench');
  await expect(preview.locator('[data-lift-map]')).toHaveAttribute('data-lift-trail', 'streaming-ops');
  await expect(preview.getByRole('button', { name: /Switch to/ })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('blue-bench-drop-320.png') });
  await usePhoneAction(preview, 'Drop in');

  const survey = shippedSurvey('squarepegg', 'streaming-ops')!;
  const course = surveyCourse(survey);
  const full = new Run(course);
  await rideTo(page, full, full.finishX, phoneRide);
  const plaza = rideOut(page);
  await expect(plaza.getByRole('heading', { name: 'streaming-ops', exact: true })).toBeVisible();
  await expect(plaza).toContainText('Service catwalk');
  const time = await plaza.locator('[data-plaza-time]').innerText();
  const ranks = await stamps(page);
  expect(JSON.parse(ranks ?? '[]')).toEqual([expect.objectContaining({ version: trailVersion(survey) })]);
  await page.setViewportSize(landscape);
  await page.screenshot({ path: info.outputPath('blue-bench-plaza-844.png') });
  await usePhoneAction(plaza, 'Retry Sluice gate');
  const section = choiceSection(course)!;
  await expectComparisonStart(page, survey, section);
  await page.keyboard.press('KeyR');
  const practice = await expectComparisonStart(page, survey, section);
  await rideTo(page, practice, practice.finishX, phoneRide);
  const result = page.locator('dialog[data-room=result]');
  await expect(result).toContainText('Section complete · Unranked');
  await expect(result).toContainText(/km\/h at the exit/);
  await expect(result).toContainText('Try Service catwalk');
  expect(await stamps(page)).toBe(ranks);
  await usePhoneAction(result, 'Back to Lift Plaza');
  await expect(plaza.locator('[data-plaza-time]')).toHaveText(time);
  expect(await stamps(page)).toBe(ranks);
  await usePhoneAction(plaza, 'Lap details');
  await usePhoneAction(result, 'Back to repo report');
  await expect(page).toHaveURL(url => url.searchParams.get('repo') === 'streaming-ops' &&
    url.searchParams.get('edition') === trailVersion(survey));
  await expect(report.getByRole('region', { name: 'Ride result' })).toContainText(time);
});

const phoneRide = { ...DEFAULT_RIDE, landing: true };
const portrait = { width: 320, height: 568 };
const landscape = { width: 844, height: 390 };
const stamps = (page: Page) => page.evaluate(() => localStorage.getItem('trailhead.stamps.v1'));

function surveyCourse(survey: typeof included) {
  return livingCourse({ kind: 'living', trail: 'living', living: survey });
}

async function earnIncludedStamp(page: Page, survey: typeof included) {
  await page.goto(`/?user=squarepegg&report=repo&repo=${survey.repo}`);
  await page.getByRole('link', { name: 'Ride this trail', exact: true }).tap();
  const preview = page.locator('dialog[data-room=drop]');
  await expect(preview.getByRole('status')).toContainText('Included survey');
  await preview.getByRole('button', { name: 'Drop in', exact: true }).tap();
  const full = new Run(surveyCourse(survey));
  await rideTo(page, full, full.finishX, phoneRide);
  const time = survey.repo === 'trailhead' ? rideOut(page).locator('[data-plaza-time]') : page.locator('dialog[data-room=result] time');
  await expect(time).toHaveText(/^\d+:\d\d\.\d\d$/);
  const saved = await stamps(page);
  expect(JSON.parse(saved ?? '[]')).toEqual([
    expect.objectContaining({ version: trailVersion(survey), time: expect.any(Number), challenge: expect.stringMatching(/^#line=/) }),
  ]);
  return saved;
}

async function expectComparisonStart(page: Page, survey: typeof included, section: number) {
  const course = surveyCourse(survey);
  const state = await page.evaluate(() => {
    const { run, ticks } = window.__ride;
    return { survey: run?.activity?.living, x: run?.bike.x, practice: run?.practice,
      section: run?.section, finish: run?.finishX, ticks };
  });
  const { survey: actual, ...start } = state;
  expect(actual).toMatchObject({ surveyed: survey.surveyed, prs: survey.prs });
  expect(trailVersion(actual!)).toBe(trailVersion(survey));
  expect(start).toEqual({ x: runIn(course, section), practice: true, section,
    finish: course.stretches[0]!.sections[section]!.x1, ticks: 0 });
  await expect(page.locator('dialog[data-room=drop]')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Retry section: Inside transfer', exact: true })).toBeHidden();
  return new Run(course, TUNING, start.x, 12, false, { ...phoneRide, practice: true, section });
}

async function usePhoneAction(scope: Locator, name: string) {
  const action = scope.getByRole('button', { name, exact: true });
  await reachable(action);
  await action.tap();
}

const meadowRoute = '/ride/?trail=meadow-run';
const rideSettingsKey = 'trailhead.ride2.options';

async function rollMeadowTo(page: Page, station: number) {
  const state = await page.evaluate(target => {
    const { run } = window.__ride;
    // Stay on the actual touch application's clock and inputs. Bound each roll to one minute of sim time.
    for (let frame = 0; frame < 660 && !run!.over && run!.bike.x < target; frame++) {
      window.__clock.run(run!.bike.x >= target - 8 ? 2 : 11);
    }
    return { trail: run!.course.trail?.id, x: run!.bike.x, crashes: run!.crashes, over: run!.over, dead: run!.dead };
  }, station);
  expect(state).toMatchObject({ trail: 'meadow-run', crashes: 0, dead: false });
  expect(state.x).toBeGreaterThanOrEqual(station);
  return state.over;
}

async function meadowPB(page: Page) {
  return page.evaluate(() => Object.keys(localStorage)
    .filter(key => /^trailhead\.downhill\.v1\.physics\d+\.meadow-run\./.test(key))
    .map(key => ({ key, value: JSON.parse(localStorage.getItem(key)!) as { time: number; inputs: number[][] } })));
}

async function expectMeadowDrop(page: Page, finishX: number, condition = 'bluebird') {
  await expect(page).toHaveURL(meadowRoute);
  expect(await page.evaluate(() => {
    const { run, ticks } = window.__ride;
    return { trail: run?.course.trail?.id, x: run?.bike.x, finish: run?.finishX,
      condition: run?.condition, section: run?.section, practice: run?.practice, ticks };
  })).toEqual({ trail: 'meadow-run', x: 2, finish: finishX, condition, section: undefined, practice: false, ticks: 0 });
  await sync(page);
  await runTicks(page, 2, 2);
  await expect(page.getByRole('navigation', { name: 'Ride menu' })).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__ride.ticks)).toBe(2);
}

test('public home First ride rolls all the way to Lift Plaza on a small phone', async ({ page }, info) => {
  await page.setViewportSize(portrait);
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.goto('/?user=squarepegg');

  const options = { ...DEFAULT_RIDE, condition: 'golden', ghost: false } as const;
  const savedSettings = JSON.stringify(options);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: rideSettingsKey, value: savedSettings });
  const home = page.locator('#public-home');
  const first = home.getByRole('link', { name: /First ride.*Meadow Run/i });
  await expect(home.getByRole('link', { name: 'Ride', exact: true })).toBeVisible();
  await expect(home.getByText('See what changed', { exact: true })).toBeVisible();
  await reachable(first);
  await page.screenshot({ path: info.outputPath('meadow-public-entry-320.png') });
  await first.tap();

  const model = new Run(buildTrail(MEADOW_RUN), TUNING, 2, 12, true, options);
  await expectMeadowDrop(page, model.finishX, options.condition);
  const plaza = rideOut(page);
  expect(await rollMeadowTo(page, model.finishX - 32)).toBe(false);
  await expect(plaza).toBeHidden();
  expect(await meadowPB(page)).toEqual([]);
  await page.screenshot({ path: info.outputPath('meadow-plaza-approach-320.png') });

  expect(await rollMeadowTo(page, model.finishX)).toBe(true);
  await expect(page.getByRole('region', { name: 'Lift Plaza', exact: true })).toBeVisible();
  await expect(plaza.getByRole('heading', { name: 'Meadow Run', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('meadow-plaza-finish-320.png') });
  await runTicks(page, 360, 4);
  const parked = await plaza.getAttribute('data-plaza-x');
  await usePhoneAction(plaza, 'Lap details');
  const result = page.locator('dialog[data-room=result]');
  const map = result.locator('[data-lift-map]');
  await expect(map).toHaveAttribute('data-lift-place', 'plaza');
  await expect(map).toHaveAttribute('data-lift-trail', 'meadow-run');
  await expect(map).toHaveAccessibleName(/Meadow Run.*Lift Plaza/i);
  const meadowLabel = map.locator('text').filter({ hasText: /Meadow Run/ });
  await expect(meadowLabel).toBeVisible();
  expect(await meadowLabel.evaluate(label => {
    const svg = label.closest('svg')!;
    const green = getComputedStyle(label).fill;
    const [r = 0, g = 0, b = 0] = green.match(/\d+/g)?.map(Number) ?? [];
    const circles = [...svg.querySelectorAll('circle')];
    const start = circles.find(circle => getComputedStyle(circle).stroke === green);
    const plaza = [...svg.querySelectorAll('text')].find(text => text.textContent === 'Lift Plaza');
    const arrival = plaza && circles.find(circle => getComputedStyle(circle).fill === getComputedStyle(plaza).fill);
    if (!(g > r && g > b) || !start || !arrival) return false;
    const startPoint = new DOMPoint(start.cx.baseVal.value, start.cy.baseVal.value);
    const arrivalPoint = new DOMPoint(arrival.cx.baseVal.value, arrival.cy.baseVal.value);
    return startPoint.y > arrivalPoint.y && [...svg.querySelectorAll('path')].some(path =>
      getComputedStyle(path).stroke === green && path.isPointInStroke(startPoint) && path.isPointInStroke(arrivalPoint));
  }), 'the green path joins its lower start to the active Plaza').toBe(true);

  const pedal = { ...NO_INPUT, pedal: true };
  let ticks = 0;
  while (!model.over && ticks < 7200) { model.step(pedal); ticks++; }
  expect(model.over && !model.dead).toBe(true);
  const rec = await page.evaluate(() => window.__ride.recording());
  expect(rec).toMatchObject({ course: { trail: 'meadow-run', physics: SUPPORTED_PHYSICS },
    run: { at: 2, condition: options.condition }, ticks, inputs: [[encode(pedal), ticks]],
    expect: { time: model.bike.time, finished: true, crashes: 0 } });
  await expect(result.locator('time')).toHaveText(raceClock(model.bike.time));
  const pb = await meadowPB(page);
  expect(pb).toEqual([{ key: expect.stringContaining('.meadow-run.golden.'), value: expect.objectContaining({
    time: model.bike.time, inputs: rec!.inputs,
  }) }]);
  expect(await page.evaluate(key => localStorage.getItem(key), rideSettingsKey)).toBe(savedSettings);

  await result.getByText('Film, analysis & more', { exact: true }).tap();
  await result.getByRole('button', { name: 'Share challenge', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Challenge a friend' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to results', exact: true }).tap();
  await result.getByText('Film, analysis & more', { exact: true }).tap();
  await result.getByRole('button', { name: 'Film replay', exact: true }).tap();
  await runTicks(page, 24, 4);
  expect(await page.evaluate(() => !!window.__ride.playback)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(result.getByRole('button', { name: 'Back to Lift Plaza', exact: true })).toBeVisible();
  await usePhoneAction(result, 'Back to Lift Plaza');
  await runTicks(page, 2);
  expect(await page.evaluate(() => window.__ride.scene3d.course === window.__ride.run!.course)).toBe(true);
  await expect(result).toBeHidden();
  await expect(plaza).toHaveAttribute('data-plaza-x', parked!);
  await expect(plaza.locator('[data-plaza-time]')).toHaveText(raceClock(model.bike.time));
  await reachable(plaza.getByRole('button', { name: 'Ride again', exact: true }));

  await runTicks(page, 48);
  await usePhoneAction(plaza, 'Take the lift to A-Line');
  const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
  await expect(chair).toBeVisible();
  await runTicks(page, 48); // Leave the finish button's double-tap guard before using the chair controls.
  await usePhoneAction(chair, 'Skip to Summit');
  await expect(chair).toBeHidden();
  const drop = page.locator('dialog[data-room=drop]');
  await expect(drop.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
  await expect(drop).toContainText('Summit · From Lift Plaza');
  await expect(drop.getByRole('button', { name: 'Drop in', exact: true })).toBeVisible();
  expect(await meadowPB(page)).toEqual(pb);
});

test('public home First ride leaves the reduced-motion rider stopped and the chair immediately usable', async ({ page }) => {
  await page.setViewportSize(portrait);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.goto('/ride/');
  await page.getByRole('button', { name: /First ride.*Meadow Run/i }).tap();
  await sync(page);
  const finish = new Run(buildTrail(MEADOW_RUN)).finishX;
  expect(await rollMeadowTo(page, finish)).toBe(true);

  const plaza = page.getByRole('region', { name: 'Lift Plaza', exact: true });
  const state = await plaza.getAttribute('data-plaza-x');
  expect(Number(state)).toBeGreaterThanOrEqual(finish);
  await runTicks(page, 240, 4);
  await expect(plaza).toHaveAttribute('data-plaza-x', state!);
  await expect(plaza).toHaveAttribute('data-plaza-speed', '0');
  await usePhoneAction(plaza, 'Take the lift to A-Line');
  const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
  await expect(chair).toContainText('Motion off');
  await runTicks(page, 48);
  await usePhoneAction(chair, 'Back to Lift Plaza');
  await expect(chair).toBeHidden();
  await expect(plaza).toHaveAttribute('data-plaza-x', state!);
  const pb = await meadowPB(page);
  expect(pb).toHaveLength(1);
  await page.keyboard.press('r');
  await expect(plaza).toBeHidden();
  expect(await page.evaluate(() => ({ x: window.__ride.run!.bike.x, ticks: window.__ride.ticks }))).toEqual({ x: 2, ticks: 0 });
  expect(await meadowPB(page)).toEqual(pb);
});

declare global {
  interface Window { tableStorageWrites: string[]; }
}

const tableStart = (page: Page) => page.evaluate(() => {
  const { run, ticks } = window.__ride;
  const r = run!;
  return {
    trail: r.course.trail?.id, section: r.section, practice: r.practice, ticks,
    x: r.bike.x, speed: r.bike.speed, startSpeed: r.startSpeed, finish: r.finishX,
  };
});

async function rollTableTo(page: Page, station: number) {
  const state = await page.evaluate(target => {
    const { run } = window.__ride;
    const r = run!, b = r.bike;
    for (let frame = 0; frame < 500 && !r.over && b.x < target; frame++) {
      // Stop on the first physics tick at the cue; releasing even a few metres late can scrub instead.
      window.__clock.run(b.x < target - 2 ? 11 : 1);
    }
    return {
      x: b.x, speed: b.speed, over: r.over, crashes: r.crashes, grounded: b.grounded,
      landing: b.last && { air: b.last.airTime, clean: b.last.clean, takeoff: b.last.takeoff },
    };
  }, station);
  expect(state.crashes, 'no respawn before reaching the station').toBe(0);
  expect(state.x).toBeGreaterThanOrEqual(station);
  return state;
}

for (const viewport of [portrait, landscape]) {
  test(`the real A-Line Upper table is an unranked touch drill from Summit (${viewport.width}×${viewport.height})`, async ({
    browserName, context, page,
  }, info) => {
    await page.setViewportSize(viewport);
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/ride/');
    await page.getByRole('button', { name: /First ride.*Meadow Run/i }).tap();
    const meadowFinish = new Run(buildTrail(MEADOW_RUN)).finishX;
    await expectMeadowDrop(page, meadowFinish);
    expect(await rollMeadowTo(page, meadowFinish)).toBe(true);
    await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
    const meadow = rideOut(page);
    await expect(meadow.getByRole('heading', { name: 'Meadow Run', exact: true })).toBeVisible();
    await expect(meadow.locator('[data-plaza-time]')).toHaveText(/^\d+:\d\d\.\d\d$/);
    expect(await meadowPB(page)).toHaveLength(1);

    await usePhoneAction(meadow, 'Take the lift to A-Line');
    const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
    await expect(chair).toBeVisible();
    await runTicks(page, 48);
    await usePhoneAction(chair, 'Skip to Summit');
    await expect(chair).toBeHidden();

    const summit = page.locator('dialog[data-room=drop]');
    const table = page.locator('dialog[open]').filter({ has: page.getByRole('heading', { name: 'Upper table', exact: true }) });
    const fullDrop = summit.getByRole('button', { name: 'Drop in', exact: true });
    await expect(summit.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
    await expect(summit).toContainText('Summit · From Lift Plaza');
    await reachable(fullDrop);
    await runTicks(page, 48);
    const rankedBefore = await page.evaluate(() => {
      const writes: string[] = [];
      window.tableStorageWrites = writes;
      const { setItem, removeItem, clear } = Storage.prototype;
      // Also catch writing the same PB/workshop value, invisible in a before/after snapshot.
      Storage.prototype.setItem = function (this: Storage, key, value) {
        if (this === localStorage) writes.push(`set ${key}`);
        return setItem.call(this, key, value);
      };
      Storage.prototype.removeItem = function (this: Storage, key) {
        if (this === localStorage) writes.push(`remove ${key}`);
        return removeItem.call(this, key);
      };
      Storage.prototype.clear = function (this: Storage) {
        if (this === localStorage) writes.push('clear');
        return clear.call(this);
      };
      return { records: Object.entries(localStorage).sort(), recording: window.__ride.recording() };
    });

    const stay = 'Stay low', pop = 'Pop for air', back = 'Back to Summit', retry = 'Retry this approach';
    await usePhoneAction(summit, 'Try Upper table');
    await expect(table).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(summit.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
    await usePhoneAction(summit, 'Try Upper table');
    await expect(table).toContainText(/unranked/i);
    for (const name of [stay, pop, back]) await reachable(table.getByRole('button', { name, exact: true }));
    const capture = (state: string) => page.screenshot({ path: info.outputPath(`upper-table-${state}-${viewport.width}x${viewport.height}.png`) });
    await capture('practice');

    const course = buildTrail(A_LINE_RUSH);
    const section = course.stretches[0]!.sections.findIndex(s => s.label === 'Upper table');
    const upper = course.stretches[0]!.sections[section]!;
    const lip = course.features.find(f => f.kind === 'table' && f.x0 === upper.x0)!.lip!;
    const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : undefined;
    await usePhoneAction(table, stay);
    const start = await tableStart(page);
    expect(start).toMatchObject({ trail: A_LINE_RUSH.id, section, practice: true, ticks: 0, startSpeed: 16, finish: upper.x1 });
    expect(start.x).toBeCloseTo(lip - 27);
    expect(start.speed).toBeCloseTo(start.startSpeed);

    async function rideTable(line: 'SCRUB' | 'POP') {
      expect(await tableStart(page), 'the same real table, run-in, launch speed and exit for every attempt').toEqual(start);
      await expect(table).toBeHidden();
      await sync(page);
      const crouch = page.getByRole('button', { name: 'Crouch', exact: true });
      await rollTableTo(page, lip - 25);
      await reachable(crouch);
      const { x, y, width, height } = (await crouch.boundingBox())!;
      if (cdp) await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2, id: 1 }],
      });
      else {
        await page.mouse.move(x + width / 2, y + height / 2);
        await page.mouse.down();
      }
      try {
        await expect(crouch).toHaveClass(/\bheld\b/);
        await rollTableTo(page, line === 'SCRUB' ? lip + 12 : lip - 3);
        if (line === 'POP') await capture('release-cue');
      } finally {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.mouse.up();
      }
      await expect(crouch).not.toHaveClass(/\bheld\b/);
      const exit = await rollTableTo(page, start.finish);
      expect(exit).toMatchObject({ over: true, grounded: true, landing: { clean: true, takeoff: { line } } });
      expect(exit.landing!.takeoff!.lip).toBeCloseTo(lip);

      await expect(table).toContainText(/unranked/i);
      const metrics = table.locator('.table-metrics');
      await expect(metrics).toBeInViewport({ ratio: .99 });
      await expect(metrics.locator('dt')).toHaveText(['Exit speed', 'Airtime', 'Landing']);
      const values = metrics.locator('dd');
      await expect(values.nth(0)).toHaveText(/^\d+(?:\.\d+)?\s*km\/h$/);
      await expect(values.nth(1)).toHaveText(/^\d+(?:\.\d+)?\s*s$/);
      await expect(values.nth(2)).toHaveText('Clean landing');
      const [speed, airtime] = (await values.allTextContents()).map(text => Number.parseFloat(text));
      expect(speed!).toBeCloseTo(Math.round(exit.speed * 3.6), 0);
      expect(airtime!).toBeCloseTo(exit.landing!.air);
      return { speed: speed!, airtime: airtime! };
    }

    const low = await rideTable('SCRUB');
    await capture('stay-low');
    await usePhoneAction(table, retry);
    // Keep the Stay low goal but actually pop. The receipt must follow the rider, not the card button.
    const alternate = await rideTable('POP');
    expect(alternate.airtime - low.airtime).toBeGreaterThan(0.4);
    expect(alternate.speed).not.toBe(low.speed);
    await usePhoneAction(table, pop);
    expect(await rideTable('POP')).toEqual(alternate);
    await capture('pop-for-air');
    await usePhoneAction(table, back);

    await expect(summit.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
    await expect(summit).toContainText('Summit · From Lift Plaza');
    expect(await page.evaluate(() => ({
      writes: window.tableStorageWrites, records: Object.entries(localStorage).sort(), recording: window.__ride.recording(),
    }))).toEqual({ writes: [], ...rankedBefore });
    await runTicks(page, 48);
    await usePhoneAction(summit, 'Drop in');
    expect(await tableStart(page)).toMatchObject({
      trail: A_LINE_RUSH.id, section: undefined, practice: false, x: 2, ticks: 0, finish: new Run(course).finishX,
    });
  });
}

test('a village lodge Meadow quick drop ranks the full lap but not section practice or a late start', async ({ page }, info) => {
  await page.setViewportSize(landscape);
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.goto('/ride/');
  const quick = page.locator('[data-meadow]');
  await expect(quick).toHaveAccessibleName(/First ride.*Meadow Run/i);
  await quick.scrollIntoViewIfNeeded();
  await quick.tap();
  const course = buildTrail(MEADOW_RUN);
  const finishX = new Run(course).finishX;
  await expectMeadowDrop(page, finishX);
  expect(await rollMeadowTo(page, finishX)).toBe(true);
  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  const plaza = rideOut(page);
  await reachable(plaza.getByRole('button', { name: 'Take the lift to A-Line', exact: true }));
  const pb = await meadowPB(page);
  expect(pb).toHaveLength(1);
  await page.screenshot({ path: info.outputPath('meadow-plaza-finish-landscape.png') });

  await usePhoneAction(plaza, 'Ride again');
  await expect(plaza).toBeHidden();
  await expectMeadowDrop(page, finishX);
  expect(await rollMeadowTo(page, finishX)).toBe(true);
  expect(await meadowPB(page)).toEqual(pb);
  await usePhoneAction(plaza, 'Lap details');
  const result = page.locator('dialog[data-room=result]');
  await result.getByRole('button', { name: /^Retry section:/ }).tap();
  const section = await page.evaluate(() => {
    const { run } = window.__ride;
    return { practice: run!.practice, index: run!.section, x: run!.bike.x, finish: run!.finishX };
  });
  expect(section).toMatchObject({ practice: true, index: expect.any(Number) });
  expect(section.x).toBe(runIn(course, section.index!));
  await sync(page);
  expect(await rollMeadowTo(page, section.finish)).toBe(true);
  const park = page.locator('.lodge[data-page=finish]');
  await expect(park.getByRole('heading', { name: 'Section complete', exact: true })).toBeVisible();
  await expect(park.locator('.result-time')).toContainText('Practice');
  await expect(plaza).toBeHidden();
  await expect(page.getByRole('button', { name: 'Take the lift to A-Line', exact: true })).toBeHidden();
  expect(await meadowPB(page)).toEqual(pb);

  const at = finishX - 11;
  await page.goto(`${meadowRoute}&at=${at}`);
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => ({ practice: window.__ride.run?.practice, x: window.__ride.run?.bike.x })))
    .toEqual({ practice: false, x: at });
  await sync(page);
  expect(await rollMeadowTo(page, finishX)).toBe(true);
  await expect(park.locator('.result-time')).toContainText('Unranked');
  await expect(plaza).toBeHidden();
  await expect(page.getByRole('button', { name: 'Take the lift to A-Line', exact: true })).toBeHidden();
  expect(await meadowPB(page)).toEqual(pb);
});

test('the village compares the current trailhead jump with the section in a ridden archived edition', async ({ page }, info) => {
  const nextPR = 46;
  const surveyed = included.surveyed + 3_600_000;
  const pushed = surveyed - 60_000;
  const current = { ...included, surveyed, pushed, health: { pushedAt: pushed }, commits: included.commits + 1, merges: included.merges + 1,
    prs: [...included.prs!.slice(1), { number: nextPR, merged: pushed }] };
  await page.setViewportSize(landscape);
  await page.route('https://api.github.com/**', route => route.abort());
  await page.addInitScript(now => { Date.now = () => now; }, surveyed);
  await installClock(page);
  const saved = await earnIncludedStamp(page, included);
  await usePhoneAction(rideOut(page), 'Lap details');
  await page.keyboard.press('r'); // Back to Lift Plaza must not take over the existing retry shortcut.
  await expect(rideOut(page)).toBeHidden();
  await expect(page.locator('dialog[data-room=result]')).toBeHidden();
  expect(await page.evaluate(() => {
    const { run, ticks } = window.__ride;
    return { repo: run!.activity!.living!.repo, x: run!.bike.x, practice: run!.practice, ticks,
      edition: new URL(location.href).searchParams.get('edition') };
  })).toEqual({ repo: 'trailhead', x: 2, practice: false, ticks: 0, edition: oldEdition });
  expect(await stamps(page)).toBe(saved);
  await page.unroute('https://api.github.com/**');
  await supplyGithub(page, Promise.resolve(), current);
  await page.evaluate(({ key, trail }) => localStorage.setItem(key, JSON.stringify([{ trail, best: null }])),
    { key: LIVING_SURVEY_KEY, trail: current });
  const { board } = await rollParkToVillageBoard(page, await parkFinish(page));
  await expect(board.getByRole('heading', { name: new RegExp(`^PR #${nextPR} ·`) })).toBeVisible();
  await expect(board.locator('[data-today-source]')).toContainText('Saved survey snapshot');
  for (const name of ['Ride this line', 'See the repo change', 'Try this section', 'Ride the old section']) {
    await reachable(board.getByRole('button', { name, exact: true }));
  }
  await expect(board.getByRole('button', { name: 'Try the bridge', exact: true })).toBeHidden();
  await page.screenshot({ path: info.outputPath('matched-board-landscape.png') });

  const currentIndex = surveyCourse(current).stretches[0]!.sections.findIndex(part => part.pullRequest === nextPR);
  const oldIndex = surveyCourse(included).stretches[0]!.sections.findIndex(part => part.pullRequest === 38);
  const result = page.locator('dialog[data-room=result]');
  await usePhoneAction(board, 'Try this section');
  const modern = await expectComparisonStart(page, current, currentIndex);
  await rideTo(page, modern, modern.finishX, phoneRide);
  await expect(result.getByRole('heading', { name: 'Ride what changed', exact: true })).toBeVisible();
  await expect(result).toContainText(/Current edition/);
  await expect(result.locator('time')).toHaveCount(0);
  expect(await stamps(page)).toBe(saved);
  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await page.setViewportSize(portrait);
  await idle(page);
  await page.screenshot({ path: info.outputPath('current-section-portrait.png') });

  await usePhoneAction(result, 'Ride the old section');
  const legacy = await expectComparisonStart(page, included, oldIndex);
  await rideTo(page, legacy, legacy.finishX, phoneRide);
  await expect(result.getByRole('heading', { name: 'Ride what changed', exact: true })).toBeVisible();
  await expect(result).toContainText(/Old edition/);
  await expect(result.locator('time')).toHaveCount(0);
  await reachable(result.getByRole('button', { name: 'Try this section', exact: true }));
  await page.screenshot({ path: info.outputPath('archived-section-portrait.png') });
  expect(await stamps(page)).toBe(saved);

  await page.goto(villageReturnRoute);
  const returned = page.getByRole('dialog', { name: 'Today on the Mountain' });
  await expect(returned.getByRole('heading', { name: /^PR #46 · / })).toBeVisible();
  const change = returned.locator('[data-today-comparison-detail]');
  await expect(change).toContainText(`You rode ${legacy.course.stretches[0]!.sections[oldIndex]!.label} on your last ranked trailhead lap.`);
  await expect(change).toContainText('a lower lip and a longer deck');
  await reachable(returned.getByRole('button', { name: 'Try this section', exact: true }));
  await reachable(returned.getByRole('button', { name: 'Ride the old section', exact: true }));
  await page.screenshot({ path: info.outputPath('village-return-archived-change-320.png') });
});

async function steerBridge(page: Page, model: Run, timber: boolean) {
  const stick = page.getByRole('group', { name: 'Steer and pitch' });
  await idle(page);
  await reachable(stick);
  const box = (await stick.boundingBox())!;
  const radius = box.width / 2, center = box.x + radius, y = box.y + box.height / 2;
  const lane = timber ? model.course.trail!.choice!.line.d : 0;
  const context = page.context();
  const touch = context.browser()?.browserType().name() === 'chromium' ? await context.newCDPSession(page) : null;
  let x = Math.round(center);
  if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  else {
    await page.mouse.move(x, y);
    await page.mouse.down();
  }
  await sync(page);
  try {
    let sent = 0;
    for (let i = 0; i < 240 && !model.over; i++) {
      const aim = wildControls(model, 24, lane, timber).steer ?? 0;
      // Convert steering force to the stick's progressive travel, then model integer screen pixels.
      const travel = (Math.sqrt(.65 ** 2 + 1.4 * Math.abs(aim)) - .65) / .7;
      const target = Math.round(center + Math.sign(aim) * (.12 + travel * .53) * radius);
      if (target !== x) {
        if (sent) await runTicks(page, sent);
        if (touch) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: target, y }] });
        else await page.mouse.move(target, y);
        x = target;
        sent = 0;
      }
      const displacement = (x - center) / radius;
      const held = Math.min(1, Math.max(0, (Math.abs(displacement) - .12) / .53));
      const steer = Math.sign(displacement) * held * (.65 + .35 * held);
      for (let step = 0; step < 8 && !model.over; step++) {
        model.step(assist(model, { ...NO_INPUT, pedal: true, steer }, phoneRide));
        sent++;
      }
    }
    if (sent) await runTicks(page, sent);
    expect(model.over && !model.dead).toBe(true);
  } finally {
    if (touch) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    } else await page.mouse.up();
  }
  // Screen-pixel quantization can leave the live bike a tyre short of the gate.
  // Let it roll out under its own momentum; the assertions use its actual finish, not the model's.
  await runTicks(page, 36, 2);
}

test('the stale offline village keeps both real bridge exits across public returns', async ({ page, context }, info) => {
  const survey = shippedSurvey('squarepegg', 'event-flow')!;
  const day = 86_400_000;
  const initialVisit = included.surveyed + 8 * day;
  await page.setViewportSize(portrait);
  await page.route('https://api.github.com/**', route => route.abort());
  await page.addInitScript(now => { Date.now = () => now; }, initialVisit);
  await installClock(page);
  await page.goto(villageReturnRoute);
  await expect(page.getByRole('heading', { name: 'Your Mountain', exact: true })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Today on the Mountain' })).toHaveCount(0);
  await expect(page.locator('.range-ui')).toHaveCount(0);

  const saved = await earnIncludedStamp(page, survey);
  const plaza = await parkFinish(page);
  const returnPage = await context.newPage();
  await returnPage.setViewportSize(portrait);
  await returnPage.route('https://api.github.com/**', route => route.abort());
  await returnPage.addInitScript(now => { Date.now = () => now; }, initialVisit + day);
  await installClock(returnPage);
  const home = returnPage.locator('#public-home');
  const firstRide = home.getByRole('link', { name: /First ride.*Meadow Run/i });
  const ride = home.getByRole('link', { name: 'Ride', exact: true });
  const backToVillage = home.getByRole('link', { name: 'Back to the Village', exact: true });
  await returnPage.goto('/?user=squarepegg');
  await expect(firstRide).toBeVisible();
  await expect(ride).toBeVisible();
  await expect(backToVillage).toHaveCount(0); // Two real finishes are not a board visit.

  const { board } = await rollParkToVillageBoard(page, plaza);
  await expect(board.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(board).not.toContainText(/PR #/);
  for (const name of ['Ride this line', 'See the repo', 'Try the bridge']) {
    await reachable(board.getByRole('button', { name, exact: true }));
  }
  for (const name of ['Try this section', 'Ride the old section']) {
    await expect(board.getByRole('button', { name, exact: true })).toBeHidden();
  }
  await page.screenshot({ path: info.outputPath('bridge-drill-board-portrait.png') });

  await returnPage.reload();
  await expect(backToVillage).toBeVisible(); // Opening the board unlocks the link even without a practice reading.

  const section = choiceSection(surveyCourse(survey))!;
  const result = page.locator('dialog[data-room=result]');
  const readExit = (ridePage: Page) => ridePage.evaluate(() => {
    const { run } = window.__ride;
    return { speed: Math.round(run!.bike.speed * 3.6), crashes: run!.crashes,
      finished: run!.over && !run!.dead && run!.bike.x >= run!.finishX,
      line: run!.rush!.completedLine ?? null, missed: run!.rush!.failedLine ?? null };
  });
  const rankedRecords = (ridePage: Page) => ridePage.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => /^trailhead\.(?:stamps\.v1|comparison-ride\.v1|ride2\.best|downhill\.v1)(?:\.|$)/.test(key)).sort());
  const ranked = await rankedRecords(page);
  const speeds = result.locator('.comparison-speeds');
  await usePhoneAction(board, 'Try the bridge');
  await steerBridge(page, await expectComparisonStart(page, survey, section), false);
  const dirt = await readExit(page);
  expect(dirt).toMatchObject({ finished: true, crashes: 0, line: null, missed: null });
  expect(dirt.speed).toBeGreaterThan(0);
  await expect(result.getByRole('heading', { name: 'Same bridge, two lines', exact: true })).toBeVisible();
  await expect(speeds.locator('dt')).toHaveText(['Dirt roll', 'Broken timber']);
  await expect(speeds.locator('dd')).toHaveText([`${dirt.speed} km/h`, 'No clean exit yet']);
  await expect(result.locator('time')).toHaveCount(0);
  expect(await stamps(page)).toBe(saved);
  expect(await rankedRecords(page)).toEqual(ranked);

  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await idle(page);
  await usePhoneAction(result, boardReturn);
  const progress = board.locator('[data-today-comparison-progress]');
  const dirtReading = new RegExp(`Dirt roll\\s*·\\s*${dirt.speed} km/h`);
  await expect(board.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(progress).toBeVisible();
  await expect(progress).toContainText(dirtReading);
  const embedded = await openVillageReport(page, board, survey.repo);
  await expect(embedded.report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('village-bridge-report-portrait.png') });
  await usePhoneAction(embedded.dialog, boardReturn);
  await expect(embedded.dialog).toBeHidden();
  await expect(board.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(progress).toBeVisible();
  await expect(progress).toContainText(dirtReading);
  await page.screenshot({ path: info.outputPath('village-bridge-progress-portrait.png') });

  await page.close();
  await returnPage.reload();
  await expect(firstRide).toBeVisible();
  await expect(ride).toBeVisible();
  await reachable(backToVillage);
  await returnPage.screenshot({ path: info.outputPath('village-return-public-home-320.png') });
  const pinnedRide = home.getByRole('link', { name: 'Ride this line', exact: true });
  await pinnedRide.scrollIntoViewIfNeeded();
  await reachable(pinnedRide);
  await pinnedRide.tap();
  const pinnedPreview = returnPage.locator('dialog[data-room=drop]');
  await expect(pinnedPreview).toContainText('◆ The broken bridge');
  await reachable(pinnedPreview.getByRole('button', { name: 'Try Broken timber', exact: true }));
  await returnPage.goBack();
  await backToVillage.scrollIntoViewIfNeeded();
  await reachable(backToVillage);
  await backToVillage.tap();
  await expect(returnPage).toHaveURL(villageReturnRoute);

  const returned = returnPage.getByRole('dialog', { name: 'Today on the Mountain' });
  const returnedResult = returnPage.locator('dialog[data-room=result]');
  const returnedProgress = returned.locator('[data-today-comparison-progress]');
  const expectNoRide = async () => {
    expect(await returnPage.evaluate(() => {
      const { run, recording, ticks } = window.__ride;
      return { hasRun: run !== null, recording: recording(), ticks };
    })).toEqual({ hasRun: false, recording: null, ticks: 0 });
    await expect(returnedResult.locator('time')).toBeHidden();
  };
  await expect(returned.getByRole('heading', { name: 'The broken bridge', exact: true })).toBeVisible();
  await expect(returnedResult).toBeHidden();
  await expectNoRide();
  await expect(returnedProgress).toContainText(/Last clean exit:/);
  await expect(returnedProgress).toContainText(dirtReading);
  await expect(returnedProgress).not.toContainText(/Broken timber\s*·\s*\d+ km\/h/);
  await reachable(returned.getByRole('button', { name: 'Try Broken timber', exact: true }));
  await returnPage.screenshot({ path: info.outputPath('village-return-first-reading-320.png') });

  await usePhoneAction(returned, 'Close board');
  await expect(returned).toBeHidden();
  await expect(returnedResult).toBeHidden();
  const range = returnPage.locator('.range-ui');
  const sign = range.getByRole('button', { name: 'Read Today on the Mountain' });
  await reachable(sign); // At the physical sign, without rolling the rider or advancing the clock.
  await expectNoRide();
  await returnPage.screenshot({ path: info.outputPath('village-return-physical-sign-320.png') });
  await sign.tap();
  await expect(returnedProgress).toContainText(dirtReading);

  await returnPage.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await returnPage.setViewportSize(landscape);
  await idle(returnPage);
  await usePhoneAction(returned, 'Try Broken timber');
  await steerBridge(returnPage, await expectComparisonStart(returnPage, survey, section), true);
  const timber = await readExit(returnPage);
  expect(timber).toMatchObject({ finished: true, crashes: 0, line: 'Broken timber', missed: null });
  expect(timber.speed).toBeGreaterThan(0);
  await expect(returnedResult.locator('.comparison-speeds dd')).toHaveText([`${dirt.speed} km/h`, `${timber.speed} km/h`]);
  await expect(returnedResult.locator('time')).toHaveCount(0);
  await expect(returnedResult.getByRole('button', { name: 'Ride the old section', exact: true })).toBeHidden();
  await reachable(returnedResult.getByRole('button', { name: 'Retry the bridge', exact: true }));
  await returnPage.screenshot({ path: info.outputPath('bridge-two-exits-landscape.png') });
  expect(await rankedRecords(returnPage)).toEqual(ranked);

  await usePhoneAction(returnedResult, 'Your Mountain');
  await returnPage.locator('[data-featured="a-line-rush"]').tap();
  await returnPage.getByRole('button', { name: 'Drop in', exact: true }).tap();
  await idle(returnPage);
  const menu = returnPage.getByRole('navigation', { name: 'Ride menu' });
  await expect(menu.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: /Retry section:/ })).toBeHidden();
  await expect(returnedResult).toBeHidden();
  expect(await returnPage.evaluate(() => window.__ride.run!.practice)).toBe(false);

  await returnPage.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  await returnPage.setViewportSize(portrait);
  await returnPage.goto(villageReturnRoute);
  await expect(returnedProgress).toContainText(dirtReading);
  await expect(returnedProgress).toContainText(new RegExp(`Broken timber\\s*·\\s*${timber.speed} km/h`));
  await reachable(returned.getByRole('button', { name: 'Try the bridge', exact: true }));
  await returnPage.screenshot({ path: info.outputPath('village-return-both-readings-320.png') });
  await usePhoneAction(returned, 'Back to Lift Plaza');
  await expect(range).toHaveCount(0);
  await expect(returnedResult.getByRole('heading', { name: 'Lift Plaza', exact: true })).toBeVisible();
  await expect(returnedResult.getByText('Village return', { exact: true })).toBeVisible();
  await expectNoRide();
  await reachable(returnedResult.getByRole('button', { name: 'Take the lift to A-Line', exact: true }));
  await returnPage.screenshot({ path: info.outputPath('village-return-neutral-plaza-320.png') });
  const rolled = await rollToVillageBoard(returnPage, returnedResult.getByRole('button', { name: 'Roll into the Village', exact: true }));
  await usePhoneAction(rolled.board, 'Back to Lift Plaza');
  await usePhoneAction(returnedResult, 'Take the lift to A-Line');
  const chair = returnPage.getByRole('dialog', { name: 'Chair to Summit' });
  await expect(chair).toBeVisible();
  await runTicks(returnPage, 60, 2);
  await usePhoneAction(chair, 'Skip to Summit');
  const summit = returnPage.locator('dialog[data-room=drop]');
  await expect(summit.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
  await expect(summit.getByRole('button', { name: 'Drop in', exact: true })).toBeVisible();
  await expectNoRide();
  expect(await rankedRecords(returnPage)).toEqual(ranked);
});

test('offline report practice never returns a lap, and the next preview clears the old edition', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.route('https://api.github.com/**', route => route.abort());
  await installClock(page);
  await page.goto('/?user=squarepegg&report=repo&repo=trailhead');
  const report = page.locator('#mountain-report');
  const finish = page.locator('dialog[data-room=result] .featured-card');
  const course = livingCourse({ kind: 'living', trail: 'living', living: included });
  const options = { ...DEFAULT_RIDE, landing: true };
  const retry = { name: 'Retry section: Inside transfer', exact: true } as const;

  async function drill() {
    await report.getByRole('link', { name: 'Ride this trail', exact: true }).tap();
    await page.getByRole('button', { name: 'Drop in', exact: true }).tap();
    await rideTo(page, new Run(course), course.trail!.choice!.approach - 5, options);
    await idle(page);
    await page.getByRole('navigation', { name: 'Ride menu' }).getByRole('button', retry).tap();
    const start = await page.evaluate(() => ({ x: window.__ride.run!.bike.x, section: window.__ride.run!.section }));
    const practice = new Run(course, TUNING, start.x, 12, true, { ...options, practice: true, section: start.section });
    await rideTo(page, practice, practice.finishX, options);
    await expect(finish).toContainText('Section complete · Unranked');
    await expect(rideOut(page)).toBeHidden();
    await expect(finish.getByRole('button', { name: /Take the lift|Ride to Lift Plaza|Back to Lift Plaza/ })).toBeHidden();
  }

  await drill();
  const back = finish.getByRole('button', { name: 'Back to repo report', exact: true });
  await reachable(back);
  await back.tap();
  await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
  await expect(report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('trailhead.stamps.v1'))).toBeNull();

  await drill();
  await finish.getByRole('button', { name: 'Next trail: A-Line', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.has('edition')).toBe(false);
  expect(new URL(page.url()).searchParams.has('repo')).toBe(false);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your Mountain', exact: true })).toBeVisible();
});

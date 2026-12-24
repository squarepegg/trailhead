import { expect, test, type Locator, type Page } from '@playwright/test';
import { runIn } from '../src/agenda.ts';
import { shippedSurvey } from '../src/descent-pair.ts';
import { TUNING } from '../src/bike.ts';
import { CANYON_RETURN_START } from '../src/canyon-return.ts';
import { livingCourse, trailVersion } from '../src/living.ts';
import { DEFAULT_RIDE } from '../src/mountain.ts';
import { buildTrail } from '../src/park.ts';
import { A_LINE_RUSH } from '../src/rush.ts';
import { Run } from '../src/run.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';
import { rideTo } from './ride-keys.ts';

const included = shippedSurvey('squarepegg', 'trailhead')!;
const githubUrl = 'https://github.com/squarepegg/trailhead';
const root = '/repos/squarepegg/trailhead';
const freshMerge = 987;
const oldEdition = trailVersion(included);

test.skip(process.env.MOUNTAIN_BUILD !== '1', 'Uses the production dashboard and game on one origin');
test.skip(({ browserName }) => browserName === 'firefox', 'Phone-browser coverage');
test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });

async function reachable(control: Locator) {
  await expect(control).toBeInViewport({ ratio: .99 });
  const hit = await control.evaluate(el => {
    const { left, top, width, height } = el.getBoundingClientRect();
    return height >= 44 && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(hit, 'a fully visible, unobstructed touch target at least 44px tall').toBe(true);
}

async function rollToVillageBoard(page: Page, result: Locator, capture?: (name: string) => Promise<void>) {
  const roll = result.getByRole('button', { name: 'Roll into the Village', exact: true });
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

async function parkFinish(page: Page) {
  await page.goto('/ride/');
  await page.locator('[data-featured="a-line-rush"]').tap();
  await page.getByRole('button', { name: 'Drop in', exact: true }).tap();
  const ride = new Run(buildTrail(A_LINE_RUSH));
  await rideTo(page, ride, ride.finishX, DEFAULT_RIDE);
  await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
  return page.locator('dialog[data-room=result] .featured-card');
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
        finish: run!.finishX, ticks, addressEdition: new URL(location.href).searchParams.get('edition') };
    });
    return { ...run, edition: trailVersion(frozen), latestPR: frozen.prs?.at(-1)?.number };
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
    addressEdition: edition, edition, latestPR });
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
    addressEdition: edition, edition, latestPR });
  await rideTo(page, practice, practice.finishX, options);
  await expect(finish).toContainText('Section complete · Unranked');
  await idle(page); // The last riding frame may have still been inside the marked window.
  await expect(cue).toBeHidden();
  expect(new URL(page.url()).searchParams.get('edition')).toBe(edition);
  expect(await page.evaluate(storedStamps)).toEqual(saved); // The ranked time and its saved ghost survive the drill intact.
}

async function supplyGithub(page: Page, heldReport: Promise<void>) {
  const pushed = Date.now() - 60_000;
  const date = new Date(pushed).toISOString();
  const prs = Array.from({ length: 6 }, (_, i) => ({ number: freshMerge - 5 + i, merged: pushed - (5 - i) * 60_000 }));
  const source = {
    ...included, pushed, surveyed: Date.now(), commits: 1, merges: prs.length, contributors: ['squarepegg'],
    health: { pushedAt: pushed }, prs,
  };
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
      url.pathname === '/search/issues' ? {
        total_count: prs.length, incomplete_results: false,
        items: prs.map(pr => ({ number: pr.number, pull_request: { merged_at: new Date(pr.merged).toISOString() } })),
      } : [];
    await route.fulfill({ json }).catch(() => {}); // Navigation can cancel an outstanding survey.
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
    const finish = page.locator('dialog[data-room=result] .featured-card');
    await expect(finish.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
    await expect(finish.getByText('Lift Plaza', { exact: true }).first()).toBeVisible();
    await reachable(finish.getByRole('button', { name: 'Take the lift to A-Line', exact: true }));
    const time = (await finish.locator('time').innerText()).trim();
    expect(time).toMatch(/^\d+:\d\d\.\d\d$/);
    const back = page.getByRole('button', { name: 'Back to repo report', exact: true });
    await reachable(back);
    await page.screenshot({ path: info.outputPath('ride-finish.png') });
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
  const time = (await result.locator('time').innerText()).trim();
  const travel = result.getByRole('button', { name: 'Ride to Lift Plaza', exact: true });
  await reachable(travel);
  await travel.tap();
  expect(await page.evaluate(() => window.__ride.run!.bike.x)).toBe(CANYON_RETURN_START);
  // Let the return coast on the phone, without any input after the launch tap.
  await sync(page);
  await runTicks(page, 750);
  expect(await page.evaluate(() => window.__ride.run!.over)).toBe(false);
  await runTicks(page, 750);
  await expect(result.getByRole('heading', { name: 'Lift Plaza', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__ride.run!.crashes)).toBe(0);
  const receiptState = () => page.evaluate(() => ({ tape: window.__ride.recording()?.expect,
    stamps: localStorage.getItem('trailhead.stamps.v1'), edition: new URL(location.href).searchParams.get('edition') }));
  const saved = await receiptState();
  const { board, read, range } = await rollToVillageBoard(page, result,
    async name => { await page.screenshot({ path: info.outputPath(`${name}.png`) }); });
  await expect(board.getByRole('heading', { level: 3 })).toHaveText('The broken bridge');
  await expect(board).not.toContainText(/PR #/);
  await reachable(board.getByRole('button', { name: 'Ride this line', exact: true }));
  await reachable(board.getByRole('button', { name: 'See the repo change', exact: true }));
  await page.screenshot({ path: info.outputPath('offline-trail-board.png') });
  await runTicks(page, 240, 2); // The rider must still be next to the board after reading.
  await page.keyboard.press('Escape');
  await expect(board).toBeHidden();
  await reachable(read);
  await range.getByRole('button', { name: 'Back to Lift Plaza', exact: true }).tap();
  await expect(result.getByRole('button', { name: 'Take the lift to A-Line', exact: true })).toBeInViewport({ ratio: .99 });
  expect(await receiptState()).toEqual(saved);
  const back = result.getByRole('button', { name: 'Back to repo report', exact: true });
  await reachable(back);
  await back.tap();
  await expect(page).toHaveURL(url => url.searchParams.get('repo') === 'event-flow' && url.searchParams.get('edition') === trailVersion(survey));
  const receipt = report.getByRole('region', { name: 'Ride result' });
  await expect(receipt).toContainText(time);
  await expect(receipt).toContainText(/Personal best/i);

  // Reopen the board via the short park line after proving the original canyon receipt survived.
  const offline = await rollToVillageBoard(page, await parkFinish(page));
  const name = 'The broken bridge';
  await expect(offline.board.getByRole('heading', { level: 3 })).toHaveText(name);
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
    github.publish();
    const result = await parkFinish(page);
    await page.setViewportSize({ width: 844, height: 390 });
    const { board } = await rollToVillageBoard(page, result);
    const course = livingCourse({ kind: 'living', trail: 'living', living: github.source });
    const section = course.stretches[0]!.sections.findIndex(part => part.pullRequest === freshMerge);
    const label = course.stretches[0]!.sections[section]?.label;
    if (!label) throw new Error(`Missing jump label for PR #${freshMerge}`);
    expect(label).toMatch(new RegExp(`^PR #${freshMerge} · .+$`));
    await expect(board.getByRole('heading', { level: 3 })).toHaveText(label);
    await expect(board.locator('[data-today-source]')).toHaveText('Live GitHub survey');
    const target = board.getByRole('button', { name: next, exact: true });
    await reachable(target);
    await page.screenshot({ path: info.outputPath('live-board-landscape.png') });
    await target.tap();
    if (next === 'Ride this line') {
      await followBoardLine(page, github.source, section, label, async () => {
        await page.screenshot({ path: info.outputPath('merge-approach-landscape.png') });
      });
    } else {
      const report = page.locator('#mountain-report');
      await expect(report.getByRole('heading', { name: 'trailhead', exact: true })).toBeVisible();
      await expect(report.getByRole('region', { name: 'Ride result' })).toHaveCount(0);
      const pr = report.getByRole('link', { name: `View PR #${freshMerge}`, exact: true });
      await reachable(pr);
      await expect(pr).toHaveAttribute('href', `${githubUrl}/pull/${freshMerge}`);
      await expect(report.getByRole('link', { name: 'Ride this trail', exact: true }))
        .toHaveAttribute('href', new RegExp(`edition=${trailVersion(github.source)}&from=report$`));
    }
    expect(new URL(page.url()).searchParams.get('edition')).toBe(trailVersion(github.source));
  });
}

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

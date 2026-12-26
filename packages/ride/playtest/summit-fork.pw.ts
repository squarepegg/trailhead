import { expect, test, type JSHandle, type Locator, type Page } from '@playwright/test';
import { shippedSurvey } from '../src/descent-pair.ts';
import { MEADOW_RUN } from '../src/downhill.ts';
import { livingCourse, trailVersion } from '../src/living.ts';
import { buildTrail } from '../src/park.ts';
import { Run } from '../src/run.ts';
import { A_LINE_RUSH } from '../src/rush.ts';
import { FORK_HUT } from '../src/summit-fork-layout.ts';
import { idle, installClock, runTicks, sync } from './clock.ts';

const forkPose = '[data-fork-x][data-fork-z][data-fork-yaw][data-fork-speed]';
const included = shippedSurvey('squarepegg', 'trailhead')!;
const meadowFinish = new Run(buildTrail(MEADOW_RUN)).finishX;
const aLine = { x: -10, z: -3, action: 'Open A-Line gate', name: 'A-Line', shot: 'a-line',
  finish: new Run(buildTrail(A_LINE_RUSH)).finishX } as const;
const trailhead = { x: 10, z: -3, action: 'Open trailhead gate', name: 'trailhead', shot: 'trailhead',
  finish: new Run(livingCourse({ kind: 'living', trail: 'living', living: included })).finishX } as const;
type Gate = typeof aLine | typeof trailhead;

test.skip(process.env.MOUNTAIN_BUILD !== '1', 'Uses the production dashboard and game on one origin');
test.skip(({ browserName }) => browserName === 'firefox', 'Phone-browser coverage');
test.use({ hasTouch: true });

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });

async function touchTarget(control: Locator) {
  await expect(control).toBeInViewport({ ratio: .99 });
  const { x, y, width, height } = (await control.boundingBox())!;
  expect(height, 'touch target height').toBeGreaterThanOrEqual(44);
  const point = { x: x + width / 2, y: y + height / 2 };
  expect(await control.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), point), 'unobstructed touch target').toBe(true);
  return point;
}

async function tap(scope: Page | Locator, name: string) {
  const control = button(scope, name);
  await touchTarget(control);
  await control.tap();
}

type Point = { x: number; z: number };
type Pose = Point & { yaw: number; speed: number };
type Terrace = { dialog: Element; canvas: HTMLCanvasElement | null };

const pose = (fork: Locator): Promise<Pose> => fork.evaluate(el => ({
  x: Number(el.getAttribute('data-fork-x')),
  z: Number(el.getAttribute('data-fork-z')),
  yaw: Number(el.getAttribute('data-fork-yaw')),
  speed: Number(el.getAttribute('data-fork-speed')),
}));

type Pointer = { down(point: { x: number; y: number }): Promise<unknown>; up(): Promise<unknown> };
type Stop = { near: Point; radius: number } | { yaw: number } | 'rest';

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// Keep the finger physically down while the existing playtest clock advances. Observe only the
// pose shown by the game, rather than replaying a hard-coded sequence of physics frame counts.
async function holdUntil(pointer: Pointer, fork: Locator, name: string, stop: Stop) {
  const point = await touchTarget(button(fork, name));
  await pointer.down(point);
  try {
    const reached = await fork.evaluate((el, goal) => {
      const frame = goal !== 'rest' && 'near' in goal ? 6 : 2;
      for (let remaining = 840; remaining > 0; remaining -= frame) {
        window.__clock.run(frame, frame);
        if (goal === 'rest') {
          if (Number(el.getAttribute('data-fork-speed')) === 0) return true;
        } else if ('yaw' in goal) {
          const delta = goal.yaw - Number(el.getAttribute('data-fork-yaw'));
          if (Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) < .04) return true;
        } else {
          const x = Number(el.getAttribute('data-fork-x')), z = Number(el.getAttribute('data-fork-z'));
          if (Math.hypot(x - goal.near.x, z - goal.near.z) <= goal.radius) return true;
        }
      }
      return false;
    }, stop);
    expect(reached, `${name} should reach ${JSON.stringify(stop)} from the terrace`).toBe(true);
  } finally {
    await pointer.up();
  }
}

async function face(pointer: Pointer, fork: Locator, yaw: number) {
  const delta = yaw - (await pose(fork)).yaw;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  if (Math.abs(turn) >= .04) await holdUntil(pointer, fork, turn > 0 ? 'Left' : 'Right', { yaw });
}

const plazaPose = (plaza: Locator) => plaza.evaluate(el => ({
  x: Number(el.getAttribute('data-plaza-x')),
  d: Number(el.getAttribute('data-plaza-d')),
  yaw: Number(el.getAttribute('data-plaza-yaw')),
  speed: Number(el.getAttribute('data-plaza-speed')),
}));

async function holdPlaza(pointer: Pointer, plaza: Locator, name: string,
  goal: { yaw: number } | { x: number; d: number } | 'rest') {
  await pointer.down(await touchTarget(button(plaza, name)));
  try {
    const reached = await plaza.evaluate((el, target) => {
      const frame = 2;
      for (let ticks = 0; ticks < 600; ticks += frame) {
        window.__clock.run(frame, frame);
        if (target === 'rest') {
          if (Number(el.getAttribute('data-plaza-speed')) === 0) return true;
        } else if ('yaw' in target) {
          if (Math.abs(Number(el.getAttribute('data-plaza-yaw')) - target.yaw) < .04) return true;
        } else if (Math.hypot(Number(el.getAttribute('data-plaza-x')) - target.x,
          Number(el.getAttribute('data-plaza-d')) - target.d) < 2.5) return true;
      }
      return false;
    }, goal);
    expect(reached, `${name} should reach ${JSON.stringify(goal)} in Lift Plaza`).toBe(true);
  } finally {
    await pointer.up();
  }
}

async function watchMeadow(page: Page) {
  return page.evaluateHandle(() => {
    const ranked = /^trailhead\.(?:stamps\.v1|editions\.v1|comparison-ride\.v1|ride2\.best|downhill\.v1|workshop\.v1)(?:\.|$)/;
    const readRanked = () => Object.entries(localStorage).filter(([key]) => ranked.test(key)).sort();
    const writes: string[] = [];
    const { setItem, removeItem, clear } = Storage.prototype;
    // Detect same-value PB writes as well as changed values. Do not alter any stored data.
    Storage.prototype.setItem = function (this: Storage, key, value) {
      if (this === localStorage && ranked.test(key)) writes.push(`set ${key}`);
      return setItem.call(this, key, value);
    };
    Storage.prototype.removeItem = function (this: Storage, key) {
      if (this === localStorage && ranked.test(key)) writes.push(`remove ${key}`);
      return removeItem.call(this, key);
    };
    Storage.prototype.clear = function (this: Storage) {
      if (this === localStorage) writes.push('clear');
      return clear.call(this);
    };
    const { run, ticks, recording } = window.__ride;
    return { run, ticks, time: run!.bike.time, x: run!.bike.x, recording: JSON.stringify(recording()), ranked: JSON.stringify(readRanked()), readRanked, writes };
  });
}

for (const { viewport, arrival, plazaExit, drop } of [
  { viewport: { width: 320, height: 568 }, arrival: 'natural', plazaExit: 'village', drop: aLine },
  { viewport: { width: 844, height: 390 }, arrival: 'skip', plazaExit: 'chair', drop: trailhead },
] as const) {
  test(`Summit fork: scout both gates and drop into ${drop.name} by touch after ${arrival} arrival (${viewport.width}×${viewport.height})`, async ({ context, page }, info) => {
    await page.setViewportSize(viewport);
    await page.route('https://api.github.com/**', route => route.abort());
    await installClock(page);
    await page.goto('/ride/');
    await page.getByRole('button', { name: /First ride.*Meadow Run/i }).tap();
    await expect(page).toHaveURL('/ride/?trail=meadow-run');
    await sync(page);
    const approach = await page.evaluate(() => {
      const { run } = window.__ride;
      for (let frame = 0; frame < 660 && run!.bike.x < run!.finishX - 32 && !run!.over; frame++) window.__clock.run(11);
      return { x: run!.bike.x, over: run!.over };
    });
    expect(approach.over).toBe(false);
    expect(approach.x).toBeGreaterThanOrEqual(meadowFinish - 32);
    const capture = (state: string) => page.screenshot({ path: info.outputPath(`${state}-${viewport.width}x${viewport.height}.png`) });
    const gameCanvas = page.locator('canvas#c');
    const game = await page.evaluateHandle(() => [...document.querySelectorAll('body > canvas')]);
    const expectCanvas = async () => {
      await expect(gameCanvas).toBeInViewport();
      expect(await page.evaluate(before => {
        const current = [...document.querySelectorAll('body > canvas')];
        return current.length === before.length && current.every((canvas, index) => canvas === before[index]);
      }, game), 'the same visible ride canvases stay mounted').toBe(true);
    };
    await capture('plaza-before-finish');
    const finished = await page.evaluate(() => {
      const { run } = window.__ride;
      for (let frame = 0; frame < 600 && !run!.over; frame++) window.__clock.run(1);
      return { trail: run!.course.trail?.id, over: run!.over, dead: run!.dead, crashes: run!.crashes,
        x: run!.bike.x, d: run!.rush!.offset, yaw: run!.rush!.heading };
    });
    expect(finished).toMatchObject({ trail: 'meadow-run', over: true, dead: false, crashes: 0 });
    expect(finished.x).toBeGreaterThanOrEqual(meadowFinish);
    await page.evaluate(async () => { if (document.fullscreenElement) await document.exitFullscreen(); });
    const plaza = page.locator('.lift-plaza-rideout');
    await expect(page.getByRole('region', { name: 'Lift Plaza', exact: true })).toBeVisible();
    await expect(page.locator('#thumbs')).toBeHidden();
    await expect(plaza.getByRole('heading', { name: 'Meadow Run', exact: true })).toBeVisible();
    const time = plaza.locator('[data-plaza-time]');
    await expect(time).toHaveText(/^\d+:\d\d\.\d\d$/);
    const finishTime = await time.innerText();
    await expectCanvas();
    const crossing = await plazaPose(plaza);
    expect(crossing.x, 'no camera-position reset at the finish').toBeCloseTo(finished.x);
    expect(crossing.d, 'carry the actual rider line into the ride-out').toBeCloseTo(finished.d);
    expect(crossing.yaw, 'carry the actual heading into the ride-out').toBeCloseTo(finished.yaw);
    await capture('plaza-finish');
    const original = await watchMeadow(page);
    expect(await original.evaluate(before => before.readRanked().filter(([key]) => /^trailhead\.downhill\.v1\.physics\d+\.meadow-run\./.test(key)))).toHaveLength(1);
    const expectOriginal = async () => {
      expect(await original.evaluate(before => ({
        sameRun: window.__ride.run === before.run,
        sameFinish: window.__ride.ticks === before.ticks && window.__ride.run?.bike.time === before.time
          && window.__ride.run?.bike.x === before.x,
        sameRecording: JSON.stringify(window.__ride.recording()) === before.recording,
        sameRankedData: JSON.stringify(before.readRanked()) === before.ranked,
        writes: before.writes,
      }))).toEqual({ sameRun: true, sameFinish: true, sameRecording: true, sameRankedData: true, writes: [] });
    };

    const cdp = context.browser()?.browserType().name() === 'chromium' ? await context.newCDPSession(page) : undefined;
    const pointer: Pointer = cdp ? {
      down: point => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] }),
      up: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
    } : {
      async down({ x, y }) { await page.mouse.move(x, y); await page.mouse.down(); },
      up: () => page.mouse.up(),
    };

    const chairAction = 'Board the chair';
    const villageAction = 'Enter Main Street';
    const noDock = async () => {
      await expect(button(plaza, chairAction)).toBeHidden();
      await expect(button(plaza, villageAction)).toBeHidden();
    };
    await noDock();
    await runTicks(page, 36, 4);
    const coasting = await plazaPose(plaza);
    expect(coasting.x).toBeGreaterThan(crossing.x);
    expect(coasting.x).toBeLessThan(meadowFinish + 10);
    await expectOriginal();
    await runTicks(page, 324, 4);
    const arrived = await plazaPose(plaza);
    expect(arrived.x).toBeCloseTo(meadowFinish + 10, 1);
    expect(arrived).toMatchObject({ d: 0, yaw: 0, speed: 0 });
    await expect(time).toHaveText(finishTime);
    await expectOriginal();
    await expectCanvas();
    await noDock();
    await capture('plaza-arrival');

    const village = plazaExit === 'village';
    const destination = { x: meadowFinish + 22, d: village ? -5.8 : 5.8 };
    await holdPlaza(pointer, plaza, village ? 'Left' : 'Right',
      { yaw: Math.atan2(destination.d - arrived.d, destination.x - arrived.x) });
    await holdPlaza(pointer, plaza, 'Ride', destination);
    const moving = await plazaPose(plaza);
    expect(moving.speed).toBeGreaterThan(1);
    expect(Math.hypot(moving.x - destination.x, moving.d - destination.d)).toBeLessThan(2.5);
    await noDock();
    await expectOriginal();
    await expectCanvas();
    await capture('plaza-dock-approach');
    await holdPlaza(pointer, plaza, 'Brake', 'rest');
    const docked = await plazaPose(plaza);
    expect(docked.speed).toBe(0);
    await expect(button(plaza, village ? chairAction : villageAction)).toBeHidden();
    await expect(time).toHaveText(finishTime);
    await expectOriginal();
    await capture('plaza-docked');

    const chair = page.getByRole('dialog', { name: 'Chair to Summit', exact: true });
    const ordinary = page.locator('dialog[data-room=drop]');
    const fork = page.locator(forkPose);
    const canvas = fork.locator('canvas');
    const preview = fork.getByRole('region', { name: 'Start gate preview', exact: true });
    const noGateOrDrop = async () => {
      await expect(button(fork, aLine.action)).toBeHidden();
      await expect(button(fork, trailhead.action)).toBeHidden();
      await expect(preview).toBeHidden();
      await expect(ordinary).toBeHidden();
    };
    const expectShortcuts = async () => {
      await expect(ordinary.getByRole('heading', { name: 'A-Line', exact: true })).toBeVisible();
      await expect(ordinary).toContainText('Summit · From Lift Plaza');
      await touchTarget(button(ordinary, 'Drop in'));
      await touchTarget(button(ordinary, 'Switch to trailhead'));
      await expectOriginal();
    };

    if (village) {
      await tap(plaza, villageAction);
      const street = page.locator('.range-ui');
      await expect(street).toBeVisible();
      await expect(plaza).toBeHidden();
      await tap(street, 'Back to Lift Plaza');
      expect(await plazaPose(plaza)).toEqual(docked);
      await expectOriginal();
      await expectCanvas();
      await tap(plaza, 'Take the lift to A-Line');
    } else {
      await tap(plaza, chairAction);
    }
    await game.dispose();
    await expect(chair).toBeVisible();
    if (arrival === 'natural') {
      await runTicks(page, 1194);
      await expect(chair).toBeVisible();
      await expect(fork).toBeHidden();
      await runTicks(page, 12);
    } else {
      await runTicks(page, 48);
      await tap(chair, 'Skip to Summit');
      await expectShortcuts();
      await expect(fork).toBeHidden();
      await runTicks(page, 48);
      await tap(ordinary, 'Ride the Summit fork');
    }
    await expect(chair).toBeHidden();
    await expect(fork).toBeVisible();
    await idle(page);
    await expect(canvas).toBeInViewport();
    const signs = fork.getByRole('group', { name: 'Downhill directions' });
    for (const landmark of ['Merge Flags', 'Big Table']) {
      await expect(signs.getByText(landmark, { exact: true })).toBeInViewport({ ratio: .99 });
    }
    const spawn = { x: 0, z: -25, yaw: 0, speed: 0 };
    expect(await pose(fork)).toEqual(spawn);
    await runTicks(page, 120, 4);
    expect(await pose(fork), 'no downhill roll before input').toEqual(spawn);
    await noGateOrDrop();
    await expectOriginal();
    await capture('fork-arrival');

    // A released brake must wake the paused fork even while Ride remains held.
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyS');
    try {
      await runTicks(page, 30, 2);
      expect(await pose(fork)).toEqual(spawn);
      await page.keyboard.up('KeyS');
      await runTicks(page, 30, 2);
      expect((await pose(fork)).z).toBeGreaterThan(spawn.z);
      await runTicks(page, 600, 8);
      const stoppedByHut = await pose(fork);
      const hutFront = FORK_HUT.z - FORK_HUT.halfDepth;
      expect(stoppedByHut.z).toBeLessThanOrEqual(hutFront);
      expect(stoppedByHut.z).toBeGreaterThan(hutFront - .5);
      expect(stoppedByHut.speed).toBe(0);
    } finally {
      await page.keyboard.up('KeyW');
      await page.keyboard.up('KeyS');
    }
    await expectOriginal();
    await tap(fork, 'Trail shortcuts');
    await expect(fork).toBeHidden();
    await expectShortcuts();
    await capture('fork-trail-shortcuts');
    await runTicks(page, 48);
    await tap(ordinary, 'Ride the Summit fork');
    await expect(fork).toBeVisible();
    expect(await pose(fork)).toEqual(spawn);
    const rideToGate = async (gate: Gate) => {
      const from = await pose(fork);
      await face(pointer, fork, Math.atan2(gate.x - from.x, gate.z - from.z));
      await holdUntil(pointer, fork, 'Ride', { near: gate, radius: 2.6 });
      const moving = await pose(fork);
      expect(distance(moving, gate)).toBeLessThanOrEqual(2.6);
      expect(moving.speed).toBeGreaterThan(1);
      await noGateOrDrop(); // Crossing into range without stopping must not start or preview a ranked lap.
      await expectOriginal();
      await holdUntil(pointer, fork, 'Brake', 'rest');
      const stopped = await pose(fork);
      expect(stopped.speed).toBe(0);
      expect(distance(stopped, gate)).toBeLessThan(3.3);
      await expect(preview).toBeHidden();
      return stopped;
    };

    const keepTerrace = () => fork.evaluateHandle((el): Terrace => ({ dialog: el, canvas: el.querySelector('canvas') }));
    const expectTerrace = async (before: JSHandle<Terrace>) => {
      expect(await fork.evaluate((el, prior) => el === prior.dialog && el.querySelector('canvas') === prior.canvas, before),
        'the same terrace dialog and live canvas stay mounted').toBe(true);
    };
    const expectGate = async (gate: Gate, stopped: Pose) => {
      await expect(fork).toBeVisible();
      await expect(ordinary).toBeHidden();
      await expect(preview.getByRole('heading', { name: gate.name, exact: true })).toBeVisible();
      await expect(preview).toContainText('Summit · Start gate');
      if (gate === trailhead) await expect(preview).toContainText('Edition seen from the chair');
      await expect(canvas).toBeInViewport({ ratio: .99 });
      await expect(preview).toBeInViewport({ ratio: .99 });
      const panel = (await preview.boundingBox())!;
      const view = (await canvas.boundingBox())!;
      expect(panel.width * panel.height / (view.width * view.height), 'the gate panel leaves most of the vista open').toBeLessThan(.45);
      expect(await canvas.evaluate((el, { x, y }) => document.elementFromPoint(x, y) === el,
        { x: view.x + view.width / 2, y: view.y + view.height * .4 }), 'clear sightline through the middle of the terrace').toBe(true);
      await touchTarget(button(preview, 'Drop in'));
      await touchTarget(button(preview, 'Turn around'));
      await touchTarget(button(preview, 'Back to Summit fork'));
      await touchTarget(button(fork, 'Trail shortcuts'));
      expect(await pose(fork), 'opening a gate does not move the stopped rider').toEqual(stopped);
      await expectOriginal();
    };

    // Look left downhill toward the flags, then steer right toward the table sign.
    await face(pointer, fork, Math.atan2(trailhead.x - spawn.x, trailhead.z - spawn.z));
    expect(await pose(fork)).toMatchObject({ x: spawn.x, z: spawn.z, speed: 0 });
    const atALine = await rideToGate(aLine);
    await expect(button(fork, trailhead.action)).toBeHidden();
    const aLineTerrace = await keepTerrace();
    await touchTarget(button(fork, aLine.action));
    await capture('fork-a-line-gate');
    await tap(fork, aLine.action);
    await expectGate(aLine, atALine);
    await expectTerrace(aLineTerrace);
    await capture('fork-a-line-preview');
    await runTicks(page, 120, 4);
    const back = await touchTarget(button(preview, 'Back to Summit fork'));
    await page.touchscreen.tap(back.x, back.y);
    await page.touchscreen.tap(back.x, back.y);
    await expect(preview).toBeHidden();
    await expect(ordinary).toBeHidden();
    await expectTerrace(aLineTerrace);
    expect(await pose(fork), 'return to the stopped gate pose rather than the chair').toEqual(atALine);
    await expectOriginal();

    await runTicks(page, 48);
    await tap(fork, aLine.action);
    await page.keyboard.press('Escape');
    await expect(preview).toBeHidden();
    await expect(fork.getByRole('heading', { name: 'Summit fork' })).toBeFocused();
    await expectTerrace(aLineTerrace);
    await runTicks(page, 48);
    await tap(fork, aLine.action);
    await runTicks(page, 48);
    await tap(preview, 'Turn around');
    const turned = await pose(fork);
    expect(turned).toMatchObject({ x: atALine.x, z: atALine.z, speed: 0 });
    expect(Math.cos(turned.yaw - atALine.yaw), 'face the opposite direction without rolling').toBeCloseTo(-1);
    await expect(button(fork, aLine.action)).toBeVisible();
    await expect(preview).toBeHidden();
    await expectTerrace(aLineTerrace);
    await aLineTerrace.dispose();

    await runTicks(page, 48);
    await tap(fork, aLine.action);
    await runTicks(page, 48);
    await tap(preview, 'Try Upper table');
    await expect(preview).toBeHidden();
    await expect(ordinary.getByRole('heading', { name: 'Upper table', exact: true })).toBeVisible();
    await expect(ordinary).toContainText(/unranked/i);
    await touchTarget(button(ordinary, 'Stay low'));
    await touchTarget(button(ordinary, 'Pop for air'));
    await capture('fork-upper-table');
    await expectOriginal();
    await tap(ordinary, 'Back to Summit');
    await expectGate(aLine, turned);
    await runTicks(page, 48);
    await tap(preview, 'Back to Summit fork');
    await expect(preview).toBeHidden();
    expect(await pose(fork)).toEqual(turned);

    const atTrailhead = await rideToGate(trailhead);
    await expect(button(fork, aLine.action)).toBeHidden();
    const trailheadTerrace = await keepTerrace();
    await touchTarget(button(fork, trailhead.action));
    await capture('fork-trailhead-gate');
    await tap(fork, trailhead.action);
    await expectGate(trailhead, atTrailhead);
    await expectTerrace(trailheadTerrace);
    await capture('fork-trailhead-preview');
    await runTicks(page, 120, 4);
    await expectOriginal();

    if (drop === aLine) {
      await tap(preview, 'Back to Summit fork');
      await expect(preview).toBeHidden();
      await expectTerrace(trailheadTerrace);
      expect(await pose(fork)).toEqual(atTrailhead);
      const returned = await rideToGate(aLine);
      await tap(fork, aLine.action);
      await expectGate(aLine, returned);
      await runTicks(page, 48);
    }
    await trailheadTerrace.dispose();
    await expectOriginal();

    await tap(preview, 'Drop in');
    await expect(fork).toBeHidden();
    await expect(ordinary).toBeHidden();
    if (drop === aLine) {
      await expect(page).toHaveURL(`/ride/?trail=${A_LINE_RUSH.id}`);
    } else {
      await expect(page).toHaveURL(url => url.searchParams.get('user') === included.owner &&
        url.searchParams.get('repo') === included.repo && url.searchParams.get('edition') === trailVersion(included));
    }
    const start = await original.evaluate(before => {
      const { run, ticks } = window.__ride;
      return { fresh: run !== before.run, trail: run?.course.trail?.id, survey: run?.activity?.living, x: run?.bike.x,
        speed: run?.startSpeed, time: run?.bike.time, finish: run?.finishX, practice: run?.practice, section: run?.section, ticks };
    });
    expect(start).toEqual({ fresh: true, trail: drop === aLine ? A_LINE_RUSH.id : 'living',
      survey: drop === trailhead ? included : undefined, x: 2, speed: 12, time: 0, finish: drop.finish,
      practice: false, section: undefined, ticks: 0 });
    await original.dispose();
    await sync(page);
    await runTicks(page, 2, 2);
    await capture(`fork-${drop.shot}-ranked-opening`);
    await runTicks(page, 22, 2);
    const running = await page.evaluate(() => ({ ticks: window.__ride.ticks, time: window.__ride.run!.bike.time }));
    expect(running.ticks).toBe(24);
    expect(running.time).toBeGreaterThan(0);
  });
}

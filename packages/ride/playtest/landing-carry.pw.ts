import { expect, test, type Page } from '@playwright/test';
import { replay } from '../src/replay.ts';
import { installClock, runTicks, sync } from './clock.ts';

const SEND = 'BIG SEND';
const FLAT = 'LANDED FLAT · SPEED LOST';
const CONTACT = 1507;
const GRADE = 1556;
type Hold = readonly [key: string, from: number, to: number];

// A-Line's stock start, through the first switchback and up the first jump.
// Both lines release the same pop; only the timing of the pitch correction changes.
const approach: readonly Hold[] = [
  ['ArrowDown', 441, 562], ['KeyD', 456, 462], ['KeyD', 488, 497],
  ['KeyA', 613, 638], ['KeyA', 642, 812], ['Space', 653, 844],
  ['KeyA', 827, 833], ['KeyA', 853, 854], ['KeyD', 989, 1011],
  ['KeyA', 1105, 1119], ['Space', 1118, 1223],
];

type Ink = { text: string; left: number; top: number; right: number; bottom: number; fits: boolean };
declare global {
  interface Window { landingInk: Ink[]; }
}

async function observeHud(page: Page) {
  // Observe the actual HUD draw calls, without changing game state or the canvas output.
  await page.addInitScript(([send, flat]) => {
    const hud: Ink[] = window.landingInk = [];
    const proto = CanvasRenderingContext2D.prototype;
    const { clearRect, fillText } = proto;
    proto.clearRect = function (this: CanvasRenderingContext2D, ...args) {
      clearRect.apply(this, args);
      if (this.canvas.id === 'c') hud.length = 0;
    };
    proto.fillText = function (this: CanvasRenderingContext2D, text, x, y, maxWidth) {
      if (maxWidth === undefined) fillText.call(this, text, x, y);
      else fillText.call(this, text, x, y, maxWidth);
      if (this.canvas.id === 'c' && (text === send || text === flat || text === 'BOTTOM OUT')) {
        const m = this.measureText(text);
        hud.push({ text, left: x - m.actualBoundingBoxLeft, top: y - m.actualBoundingBoxAscent,
          right: x + m.actualBoundingBoxRight, bottom: y + m.actualBoundingBoxDescent,
          fits: maxWidth === undefined || m.width <= maxWidth });
      }
    };
  }, [SEND, FLAT]);
}

const sample = (page: Page) => page.evaluate(() => {
  const { run, ticks, toasts } = window.__ride;
  const b = run!.bike;
  const ink = window.landingInk;
  return { ticks, toasts, x: b.x, speed: b.speed, pitch: b.touchdownPitch, impact: b.impact,
    pending: b.landingPending, clean: b.last?.clean, points: b.last?.points, crashes: run!.crashes,
    ink: ink.filter(mark => mark.text !== 'BOTTOM OUT'), cue: ink.find(mark => mark.text === 'BOTTOM OUT') };
});

for (const [width, height] of [[320, 568], [640, 320]] as const) {
  test.describe(`${width}×${height}`, () => {
    test.use({ hasTouch: true, viewport: { width, height } });

    test('the same long jump shows BIG SEND only when it carries speed', async ({ page }, info) => {
      await installClock(page);
      await observeHud(page);
      const contacts: { x: number; pitch: number; impact: number }[] = [];
      for (const [headline, pitch] of [[SEND, ['ArrowRight', 1490, 1506]], [FLAT, ['ArrowRight', 1456, 1468]]] as const) {
        await page.goto('/?trail=a-line-rush&at=2');
        await page.waitForFunction(() => !!window.__ride?.run, undefined, { polling: 50 });
        await page.keyboard.press('Enter');
        await sync(page);
        const edges = [...approach, pitch].flatMap(([key, start, end]) => [
          { at: start, key, down: true }, { at: end, key, down: false },
        ]).sort((a, b) => a.at - b.at);
        let t = 0;
        for (const { at, key, down } of edges) {
          await runTicks(page, at - t);
          if (down) await page.keyboard.down(key);
          else await page.keyboard.up(key);
          t = at;
        }
        await runTicks(page, CONTACT - t, 2);
        const contact = await sample(page);
        contacts.push(contact);
        expect(contact, 'the first table landed past its 19 m landing mark').toMatchObject({ ticks: CONTACT, pending: true, crashes: 0, ink: [] });
        expect(contact.x).toBeGreaterThan(165.6);

        await runTicks(page, GRADE - CONTACT - 1, 2);
        const before = await sample(page);
        expect(before.ink, 'no definitive headline while the landing is pending').toEqual([]);
        await runTicks(page, 1);
        const settled = await sample(page);
        expect(settled, 'the bike stayed up and the result graded this tick').toMatchObject({ ticks: GRADE, pending: false, clean: headline === SEND, crashes: 0 });
        const keep = settled.speed / before.speed;
        if (headline === SEND) {
          expect(keep).toBeGreaterThan(0.98);
          expect(settled.points).toBeGreaterThan(0);
          expect(settled.toasts.some(text => /(?:HIGH LINE|DRIVE|CLEAN) \+\d+/.test(text))).toBe(true);
        } else expect(keep).toBeLessThan(0.92);

        expect(settled.ink.map(ink => ink.text), 'the actual HUD headline on the grading frame').toEqual([headline]);
        const [ink] = settled.ink;
        expect(ink!.fits).toBe(true);
        expect(ink!.left).toBeGreaterThan(0);
        expect(ink!.top).toBeGreaterThan(0);
        expect(ink!.top).toBeLessThan(height * 0.42);
        expect(ink!.right).toBeLessThan(width);
        expect(ink!.bottom).toBeLessThan(height);
        const controls = page.locator('#thumbs .thumb-pad, #thumbs button:not([hidden])');
        await expect(page.getByRole('group', { name: 'Steer and pitch' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Brake', exact: true })).toBeVisible();
        if (headline === SEND) expect(settled.cue, 'a clean send does not also warn of a bottom-out').toBeUndefined();
        else expect(settled.cue, 'hard-hit suspension feedback stays visible').toBeDefined();
        const covered = await controls.evaluateAll((buttons, boxes) => buttons.some(button => {
          const { left, right, top, bottom } = button.getBoundingClientRect();
          return boxes.some(box => left < box.right && right > box.left && top < box.bottom && bottom > box.top);
        }), settled.cue ? [ink!, settled.cue] : [ink!]);
        expect(covered, 'the headline and cue remain clear of the thumbs').toBe(false);
        const file = headline === SEND ? 'big-send.png' : 'landed-flat.png';
        await info.attach(file, { body: await page.screenshot({ path: info.outputPath(file) }), contentType: 'image/png' });

        const rec = (await page.evaluate(() => window.__ride.recording()))!;
        expect(replay(rec).outcome).toEqual(rec.expect);
        await runTicks(page, 140);
        expect((await sample(page)).ink, 'the landing headline clears').toEqual([]);
      }
      const [soft, hard] = contacts;
      expect(Math.abs(soft!.x - hard!.x)).toBeLessThan(0.25);
      expect(Math.abs(soft!.pitch - hard!.pitch)).toBeLessThan(0.1);
      expect(hard!.impact - soft!.impact).toBeGreaterThan(0.5);
    });
  });
}

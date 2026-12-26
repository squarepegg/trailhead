import type { Activity, Desk } from './activity.ts';
import { careerPanel, clubhousePanel } from './career.ts';
import { editorPanel, galleryPanel } from './editor.ts';
import { festivalsPanel } from './festivals.ts';
import { closeStudio, studioPanel } from './studio.ts';
import { freeridePanel } from './traverse.ts';
import { repairPanel, shopPanel } from './workshop.ts';
import type { Recording } from './replay.ts';
import { analysisPanel, closeAnalysis } from './analysis.ts';
import { leaguePanel } from './league.ts';
import { livingPanel } from './living.ts';
import { journeyPanel, journeyWelcome } from './journey.ts';
import { pressPanel } from './press.ts';
import { pubPanel } from './pub.ts';
import { schoolPanel } from './school.ts';
import { signaturesPanel } from './signature.ts';
import { stylePanel } from './style-book.ts';
import { leaveRoom, roomsPanel } from './rooms.ts';
import { openRange, type PlazaVisit } from './open-range.ts';
import { openSummitFork, type SummitForkVisit } from './summit-fork.ts';
import './analysis-panel.css';
import './room-ui.css';
import './village.css';
import './career.css';
import './editor.css';
import './workshop.css';

const rooms = [
  ['journey', 'Rider journal', 'Choose a name, find your next milestone and challenge a local.', journeyPanel],
  ['living', 'GitHub mountain', 'Ride a project, race a release or revisit a past edition.', livingPanel],
  ['signature', 'Signature trails', 'Six destinations, from treetops to mine tunnels.', signaturesPanel],
  ['school', 'Riding school', 'Watch a local, then try the same line.', schoolPanel],
  ['rooms', 'Ride together', 'Invite friends, race or build a trail together.', roomsPanel],
  ['league', 'Race series', 'Mass starts, head-to-head heats and teams.', leaguePanel],
  ['festivals', 'Freestyle', 'Best Trick, Slopestyle, Style Jam and BIKE.', festivalsPanel],
  ['career', 'Race office', 'Weekly stages, seasons and one-life descents.', careerPanel],
  ['freeride', 'Marked routes', 'Follow the forks with pins and rewind.', freeridePanel],
  ['clubhouse', 'Clubhouse', 'Locals, rivalries, sponsors and your passport.', clubhousePanel],
  ['pub', 'Last Lap Pub', 'Pull pints for the locals and catch your replay.', pubPanel],
  ['shop', 'Bike shop', 'Pick a frame and dial in its handling.', shopPanel],
  ['repair', 'Repair stand', 'Inspect your ride and service worn parts.', repairPanel],
  ['style', 'Trick book', 'Name the combinations you land.', stylePanel],
  ['editor', 'Trail builder', 'Sculpt, test and share your own track.', editorPanel],
  ['gallery', 'Community trails', 'Ride the gallery or open a trail link.', galleryPanel],
  ['analysis', 'Line analysis', 'Compare paths, inputs and lost time.', analysisPanel],
  ['studio', 'Photo & film', 'See your shots and cut a clip of your last lap.', studioPanel],
  ['press', 'Newsstand', 'Magazine covers and photo finishes.', pressPanel],
] as const;

function hub(desk: Desk): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `<div class="welcome"><small>Trailhead / Open mountain</small><h2>Mountain village</h2>
    <p>Choose your own way down. No marked boundaries, no clock.</p>
    <button class="primary" data-explore="summit">Ride from summit</button>
    <button data-explore="base">Explore the village</button></div>
    <div class="grid directory"></div>`;
  for (const start of ['base', 'summit'] as const) {
    root.querySelector<HTMLButtonElement>(`[data-explore="${start}"]`)!.onclick = () => desk.explore!(start);
  }
  const greeting = journeyWelcome();
  if (greeting) root.querySelector('.welcome p')!.textContent = greeting;
  const grid = root.querySelector('.directory')!;
  for (const [page, title, tagline] of rooms) {
    const button = document.createElement('button');
    button.innerHTML = `<strong>${title}</strong><small>${tagline}</small>`;
    button.dataset.room = page;
    button.onclick = () => desk.show(page);
    grid.append(button);
  }
  return root;
}

/** Separate modal from the quick-drop dialog: typing a trail name or trimming
 * a film must never start a ride or leak a key into gameplay. */
export class Village implements Desk {
  readonly #root = document.createElement('dialog');
  readonly #body: HTMLElement;
  readonly #board: () => void;
  readonly #launch: (activity: Activity) => void;
  readonly latest: () => Recording | undefined;
  readonly highlight: () => Recording | undefined;
  readonly watch: (rec: Recording, returnTo: string) => void;
  #range?: { host: HTMLElement; fullscreen: boolean; dispose?: () => void };
  #feature?: AbortController;

  constructor(board: () => void, launch: (activity: Activity) => void,
    latest: () => Recording | undefined, highlight: () => Recording | undefined, watch: (rec: Recording, returnTo: string) => void) {
    this.latest = latest;
    this.highlight = highlight;
    this.watch = watch;
    this.#board = board;
    this.#launch = launch;
    this.#root.className = 'desk';
    this.#root.setAttribute('aria-label', 'Mountain village');
    this.#root.innerHTML = `<header><button data-back>Village</button><button data-board>Trail board</button></header><main tabindex="-1"></main>`;
    this.#body = this.#root.querySelector('main')!;
    this.#root.querySelector<HTMLButtonElement>('[data-board]')!.onclick = () => this.village();
    this.#root.querySelector<HTMLButtonElement>('[data-back]')!.onclick = () => this.show('hub');
    this.#root.oncancel = e => {
      e.preventDefault();
      if (this.#root.dataset.room === 'hub' || this.#feature) this.village();
      else this.show('hub');
    };
    document.body.append(this.#root);
  }

  get visible() { return this.#root.open || !!this.#range; }
  get exploring() { return this.#range?.fullscreen === true; }

  explore(start: 'base' | 'summit', visit?: PlazaVisit) {
    this.#mountRange('open-range', true, host => openRange(host, start, this, visit), error => {
      const actions: [string, () => void][] = [['Try again', () => this.explore(start, visit)]];
      if (visit) actions.push(['Back to Lift Plaza', visit.back]);
      this.message('Mountain unavailable', String(error), actions);
    });
  }

  plazaRideOut(mount: (host: HTMLElement) => () => void, unavailable: () => void): void {
    this.#mountRange('lift-plaza-rideout-host', false, mount, error => {
      console.warn('Lift Plaza ride-out unavailable', error);
      unavailable();
    });
  }

  summitFork(visit: SummitForkVisit, unavailable: () => void): void {
    this.#mountRange('summit-fork-host', false, host => openSummitFork(host, visit), error => {
      console.warn('Summit fork unavailable', error);
      unavailable();
    });
  }

  #mountRange(className: string, fullscreen: boolean, mount: (host: HTMLElement) => () => void, failed: (error: unknown) => void) {
    this.hide();
    leaveRoom();
    const host = document.createElement('div');
    host.className = className;
    document.body.append(host);
    const range = this.#range = { host, fullscreen, dispose: undefined as (() => void) | undefined };
    try {
      range.dispose = mount(host);
    } catch (error) {
      if (this.#range === range) failed(error);
    }
  }

  #clear() {
    this.#feature?.abort();
    this.#feature = undefined;
    const range = this.#range;
    this.#range = undefined;
    range?.dispose?.();
    range?.host.remove();
    closeStudio();
    closeAnalysis();
  }

  hide() {
    if (!this.visible) return;
    this.#clear();
    this.#root.close();
    this.#body.replaceChildren();
  }
  village() {
    this.hide();
    leaveRoom();
    this.#board();
  }
  ride(a: Activity) {
    this.hide();
    if (a.kind !== 'room') leaveRoom();
    this.#launch(a);
  }
  show(page: string) {
    const build = rooms.find(([name]) => name === page)?.[3] ?? hub;
    this.#open(page, () => build(this));
  }
  #open(page: string, content: () => HTMLElement, featured = false) {
    this.#clear();
    if (page !== 'rooms') leaveRoom();
    this.#root.dataset.room = page;
    this.#root.querySelector<HTMLButtonElement>('[data-back]')!.hidden = featured || page === 'hub';
    this.#root.querySelector<HTMLButtonElement>('[data-board]')!.textContent = featured ? 'Your Mountain' : 'Trail board';
    if (!this.visible) this.#root.showModal();
    this.#body.replaceChildren(content());
    this.#body.scrollTop = 0;
    this.#body.focus({ preventScroll: true });
  }
  /** One lifetime for a preview and its optional survey refresh. */
  feature(page: 'drop' | 'result', panel: HTMLElement): AbortSignal {
    this.#open(page, () => panel, true);
    this.#feature = new AbortController();
    return this.#feature.signal;
  }

  station() {
    const panel = document.createElement('section');
    panel.className = 'receipt';
    this.#open('station', () => panel);
    return panel;
  }
  message(title: string, text: string, actions: [string, () => void][]) {
    this.#open('result', () => {
      const panel = document.createElement('section');
      panel.className = 'receipt';
      const h = document.createElement('h2'), p = document.createElement('p');
      h.textContent = title;
      p.textContent = text;
      panel.append(h, p);
      for (const [label, action] of actions) {
        const button = document.createElement('button');
        if (!panel.querySelector('button')) button.className = 'primary';
        button.textContent = label;
        button.onclick = action;
        panel.append(button);
      }
      return panel;
    });
  }
}

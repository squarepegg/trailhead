import { liftMap } from '@viz/core';
import { CONDITIONS, DEFAULT_RIDE, DIFFICULTIES, raceClock, SKY, type Condition, type Difficulty, type Finish, type Gear, type LodgeActions, type LodgeState, type RideOptions, type TrailCard } from './mountain.ts';
import { KITS } from './rider-kit.ts';
import { needsHomeScreen } from './game-mode.ts';
import { rideQuality, setRideQuality } from './ride-quality.ts';
import { markRoute, panorama } from './lodge-art.ts';
import './lodge.css';
import { garageMarkup, choosePart } from './garage.ts';
import './garage.css';
import { ticket } from './agenda.ts';
import { CREW } from './rivals.ts';
import { localName } from './locals.ts';
import { featuredTitle, type FeaturedId } from './featured-flow.ts';

type HomePage = 'mountain' | 'trails';
type Page = HomePage | 'conditions' | 'setup' | 'kit' | 'garage' | 'today' | 'goals' | 'lift' | 'summit' | 'finish' | 'display';
const qualityChoices = { auto: 'Automatic', low: 'Low power', high: 'Full detail' } as const;
const grades = { green: 'Green', blue: 'Blue', black: 'Black diamond', 'double-black': 'Double black', pro: 'Pro line' };
const weather: Record<Condition, string> = {
  bluebird: 'Bright sun · fast hardpack', golden: 'Low sun · long shadows', overcast: 'Low cloud · grippy dirt',
  rain: 'Wet roots · slippery corners', dusk: 'Fading light · valley mist', night: 'Handlebar lights · limited sight',
};
const modes: Record<Difficulty, { name: string; tip: string; mountain: string }> = {
  casual: { name: 'Casual', tip: 'Strong corner help · widest skinnies', mountain: 'Strong corner help · forgiving on loose dirt' },
  sport: { name: 'Sport', tip: 'Gentler steering · light corner help', mountain: 'Gentler steering · light corner help' },
  simulation: { name: 'Simulation', tip: 'Original steering · narrow skinnies', mountain: 'Direct steering · no corner help' },
};
const ranges = { long: 'Long rides', mountain: 'Mountain singletrack', short: 'Short laps' };
const switches = {
  practice: ['Practice mode', 'No rivals. Unlimited instant retries. Backspace rewinds 3 seconds.'],
  party: ['Party lap', 'Ride with the crew. They regroup with you. No ranks or life limit.'],
  line: ['Line assist', 'Light steering correction'], brake: ['Brake assist', 'Slow down into corners'],
  landing: ['Landing assist', 'Match the pitch of the landing'], ghost: ['PB ghost', 'Chase your personal best when available'],
} as const;
const rewards: Record<Gear, string> = {
  local: 'Park issue', night: 'Park issue', pine: 'First medal', sunset: 'Silver or better on 2 trails', glacier: 'Gold on 3 trails',
};
const icons = {
  goals: 'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2v2q0 5 5 5m11-7h4v2q0 5-5 5m-5 3v5m-5 1h10',
  setup: 'M3 6h4m4 0h10M3 12h11m4 0h3M3 18h6m4 0h8M7 4h4v4H7zm7 6h4v4h-4zm-5 6h4v4H9z',
  conditions: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  lift: 'M1 9L23 2M11 6v3l-6 4v5q0 3 3 3h9q3 0 3-3v-3M4 16h12',
  drop: 'M3 5l8 7-8 7m10-14 8 7-8 7', back: 'M21 12H3m8-8-8 8 8 8', home: 'M2 11 12 2l10 9M5 10v11h5v-6h4v6h5V10',
  lock: 'M5 10h14v11H5zm3 0V7a4 4 0 1 1 8 0v3m-4 4v3', check: 'M3 12l6 6L21 5', replay: 'M5 3v18l16-9z',
  flag: 'M5 22V3q3-2 7 0t8 0v11q-4 2-8 0t-7 0', retry: 'M5 9a8 8 0 1 1 0 7M4 3v7h7',
};
function icon(name: keyof typeof icons) {
  return `<svg class="symbol" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}
function jersey(id: Gear) {
  const k = KITS[id];
  return `<svg viewBox="0 0 50 48" class="jersey" aria-hidden="true" stroke="#152e33" stroke-width="2" stroke-linejoin="round">
    <path fill="${k.jersey}" d="M2 12 16 3q9 8 18 0l14 9-5 11-7-4v25H14V19l-7 4z"/>
    <path fill="${k.pants}" d="M16 3q9 16 18 0-9 5-18 0zM14 39h22v5H14z"/>
    <path stroke="${k.stripe}" stroke-width="4" d="M15 19l10 6 10-6"/><path stroke="${k.frame}" stroke-width="3" d="M15 25l10 6 10-6"/>
  </svg>`;
}
function rating(t: TrailCard) {
  return `<span class="grade ${t.grade}" role="img" aria-label="${grades[t.grade]}" title="${grades[t.grade]}"></span>`;
}
function delta(seconds: number) {
  return `<span class="${seconds < 0 ? 'ahead' : 'behind'}">${seconds < 0 ? '−' : '+'}${Math.abs(seconds).toFixed(2)} s</span>`;
}
function setupName(o: RideOptions) {
  const race = o.practice ? 'Practice' : o.party ? 'Party lap' : o.event ? 'Crew event' : o.daily ? 'Daily trail' : 'Race';
  return o.line || o.brake || o.landing ? `${race} + assists` : race;
}
function modePicker(trail: TrailCard, o: RideOptions) {
  if (!trail.wild) return '';
  const selected = o.difficulty ?? DEFAULT_RIDE.difficulty!;
  const tip = trail.range === 'mountain' ? 'mountain' : 'tip';
  return `<div class="modes" role="group" aria-label="Long ride difficulty">
    ${DIFFICULTIES.map(id => `<button data-difficulty="${id}" aria-pressed="${id === selected}" title="${modes[id][tip]}"
      ${id === selected ? 'aria-describedby="mode-tip"' : ''}>${id === selected ? icon('check') : ''}${modes[id].name}</button>`).join('')}
    <small id="mode-tip">${modes[selected][tip]}</small>
  </div>`;
}
function controls(trail: TrailCard, o: RideOptions) {
  const brakeTurns = trail.range === 'mountain' || (trail.range === 'long' && o.difficulty !== 'simulation');
  return `<h3>Riding guide</h3>
    <dl class="guide">
      <dt>A / D</dt><dd>Steer left / right. Pick a gap between trees or take the dirt around a skinny. Off-trail ground is rougher.</dd>
      <dt>Shift</dt><dd>Hold either Shift or the Sprint button to pedal harder on a straight. Release or tuck to recover stamina. Building Flow restores some too.</dd>
      <dt>S / ↓</dt><dd>Use both brakes early for the slow line. Ease off to steer.${trail.range === 'mountain' ? ' Aim for about 23 km/h before the tightest hairpins.' : ''}</dd>
      ${brakeTurns ? '<dt>Brake turn</dt><dd>Hold B (rear brake) and steer with A / D at turn-in to flick the rear out. Release B and steer through. Countersteer with a tap the other way to catch a slide.</dd>' : ''}
      <dt>← / →</dt><dd>Pitch nose up / down</dd><dt>Space</dt><dd>${trail.id === 'rock-lab' ? 'Hold to load up. Let go to pop. You ride low without it.' : 'Hold to crouch and cut drag. Release in a dip to pump, up a ramp to jump, or on flat dirt to hop. Hold over the crest to scrub.'}</dd>
      <dt>Phone</dt><dd>Drag the left stick sideways to steer. A small drag makes a small turn. Drag up or down to raise or lower the nose. In the air, Sprint and Brake turn into tricks: tap Barspin, push left or right to make it a Whip, or hold Table and release before landing. POV switches to first person. Rotate your phone if you prefer a wider view.</dd>
      <dt>W / ↑</dt><dd>Same as Space on dirt</dd>
      <dt>U / N</dt><dd>Shift weight forward / back. H and J move left / right without steering.</dd>
      <dt>G</dt><dd>Power stroke. Watch for pedal strikes on rough ground.</dd>
      <dt>Gamepad</dt><dd>Left stick steers and pitches, right stick moves your body. Press and hold the right stick (R3) to sprint. LT / RT brake front / rear. A crouches, B brakes, LB spins and RB whips. X / Y barspin and kick.</dd>
      <dt>Berms</dt><dd>${trail.id === 'rock-lab' ? 'Speed carries you up the bank. Hold Space through the turn and release past the apex for extra drive.' : 'Set up wide. Hold Space as you lean into the turn, then release past the apex to drive out.'}</dd>
      <dt>Flow</dt><dd>Link five pumps, berm exits, scrubs or clean landings. A bad landing breaks your rhythm.</dd>
      <dt>E / B</dt><dd>Front / rear brake. Lean forward to stoppie or back to manual. Feather B to balance. In air, tip the bike beneath you.</dd>
      <dt>Recover</dt><dd>Countersteer and compress to dab a foot. Pull back on a nose touch to bonk. Lean forward and release before a crest to pre-jump.</dd>
      <dt>Z / X / C</dt><dd>Whip / barspin / can-can. Hold Z with A/D and steer back to catch. C with A/D picks a foot, S lifts both.</dd>
      <dt>W / T / Y</dt><dd>Hold a no-hander, table or superman. Tweak with A/D, release early. Mix moves for originality.</dd>
      <dt>Q</dt><dd>Spin 180° to fakie. Tap twice for a 360°. Steer to balance on rails and skinnies.</dd>
      <dt>Combos</dt><dd>Move straight between holds. Bank into a spin for a cork. Manual between jumps to link them. Save landed combos in the Trick book.</dd>
      ${o.practice ? '<dt>Backspace</dt><dd>Rewind 3 seconds</dd>' : ''}
      <dt>F / M / V</dt><dd>Camera / mute / kit</dd><dt>I</dt><dd>Freeze for a photo outside live rooms</dd>
      <dt>R / Esc</dt><dd>Restart / village</dd>
    </dl>`;
}
const meadow = `<button class="dispatch learn" data-meadow><span><small>First ride · green trail</small><strong>Quick drop · Meadow Run</strong>Steer gently. Hold Shift or Sprint to pedal harder. Crouch, then release downhill to pump.</span>${icon('drop')}</button>`;
const routeOrder: readonly FeaturedId[] = ['a-line-rush', 'streaming-ops', 'trailhead', 'event-flow'];
function mountainBoard(cards: LodgeState['mountain']) {
  return `<div class="mountain-title"><h1>Your Mountain</h1><p>Start green, learn the park benchmark, or pick a GitHub descent.</p></div>
    <div class="mountain-lanes">${meadow}</div>
    <div class="mountain-rides" role="group" aria-label="Featured rides">
      ${routeOrder.map(id => {
        const i = cards.findIndex(card => card.id === id);
        const { best, quiet } = cards[i]!;
        const [kicker, description] = id === 'a-line-rush' ? ['Park benchmark', 'Same line every lap. Learn the tables and chase your time.'] :
          id === 'streaming-ops' ? ['Blue bench · GitHub descent', 'Roll the Bypass channel or commit to the Service catwalk.'] :
          id === 'event-flow' ? ['Canyon · GitHub descent', quiet ? 'Choose a bridge line and ride out to Canyon Outpost.' : 'Ride the groomed descent down to Canyon Outpost.'] :
          ['Jump line · GitHub descent', quiet ? 'A weathered descent with a dirt line around the timber.' : 'Ride the merge jumps, then choose a line into the finish.'];
        return `<button class="mountain-ride" ${id === 'a-line-rush' ? 'data-featured' : 'data-repo'}="${id}" aria-keyshortcuts="${i + 1}">
          <span><small class="mountain-kicker">${kicker}</small><strong>${featuredTitle(id)}</strong></span>${icon('drop')}
          <span class="mountain-description">${description}</span>
          <span class="mountain-meta"><small class="mountain-status"></small>${best === undefined ? '' : `<time>PB ${raceClock(best)}</time>`}</span>
        </button>`;
      }).join('')}
    </div>
    <div class="mountain-lanes">
      <div class="mountain-links">
        <button data-page="trails">${icon('flag')} More trails</button>
        <button data-desk="hub">${icon('lift')} Village</button>
      </div>
    </div>
    ${liftMap()}`;
}
function trailBoard(s: LodgeState, selected: TrailCard, rows: TrailCard[]) {
  return `<div class="board-title"><h2>Trail board</h2>
      <button data-page="goals" aria-label="Medals and goals" title="Medals and goals">${icon('goals')} Goals ${s.trails.filter(t => t.medal).length}/${s.trails.length}</button></div>
    ${meadow}
    <button class="bulletin" data-desk="hub">${icon('lift')} Mountain village <small>Explore · Race · Play online</small>${icon('drop')}</button>
    <button class="bulletin" data-page="mountain">${icon('home')} Your Mountain ${icon('drop')}</button>
    <button class="bulletin" data-page="today">${icon('flag')} Today at the park <small>${Number(s.dailyDone) + Number(s.eventDone)}/2</small>${icon('drop')}</button>
    <div class="ranges" role="group" aria-label="Trail group">
      ${Object.entries(ranges).map(([range, name]) => `<button data-range="${range}" aria-pressed="${selected.range === range}">${name}</button>`).join('')}
    </div>
    ${modePicker(selected, s.options)}
    <div class="trails" role="group" aria-label="Choose a trail">
      ${rows.map((t, i) => `<button data-trail="${t.id}" aria-pressed="${s.selected === t.id}">
        <small>${i + 1}</small>${rating(t)}<span>${t.name}${t.wild ? `<small>${t.wild.minutes} min · ${t.wild.style}</small>` : ''}</span>${t.best === undefined ? '' : `<time title="Personal best">${raceClock(t.best)}</time>`}
        ${t.crown ? `<i title="Trail crown" aria-label="Trail crown">${icon('goals')}</i>` : ''}${t.medal ? `<i class="medal ${t.medal}" role="img" aria-label="${t.medal} medal"></i>` : ''}</button>`).join('')}
    </div>
    <div class="settings"><button data-page="conditions">${icon('conditions')}<span><small>Conditions</small>${SKY[s.options.condition]}</span></button>
      <button data-page="setup">${icon('setup')}<span><small>Ride setup</small>${setupName(s.options)}</span></button></div>`;
}
function settings(page: 'conditions' | 'setup' | 'goals' | 'kit' | 'garage' | 'today' | 'display', s: LodgeState, trail: TrailCard) {
  switch (page) {
    case 'display': return `<h2>Display</h2><p>Low power reduces scenery detail and effects. Routes, signs and timing stay the same.</p>
      ${needsHomeScreen ? '<p class="note">For full-screen play, use Share → Add to Home Screen, then open Trailhead from there.</p>' : ''}
      ${Object.entries(qualityChoices).map(([id, label]) => `<button class="choice" data-quality="${id}" aria-pressed="${rideQuality() === id}"><span>${label}</span>${icon('check')}</button>`).join('')}`;
    case 'garage': return garageMarkup();
    case 'today': return `<h2>Today at the park</h2><p>${new Date(s.date).toISOString().slice(0, 10)} · Resets at midnight UTC</p>
      ${(['daily', 'event'] as const).map(kind => {
        const pass = ticket(kind, s.date);
        const done = kind === 'daily' ? s.dailyDone : s.eventDone;
        return `<button class="dispatch" data-special="${kind}"><span><small>${kind === 'daily' ? 'Daily trail' : 'Trail crew · unranked'}${done ? ' · Completed' : ''}</small>
          <strong>${pass.trail.name}</strong>${SKY[pass.condition]}${pass.event ? ` · ${pass.title}` : ''}<b>${pass.goal}</b></span>${icon(done ? 'check' : 'drop')}</button>`;
      }).join('')}
      <p class="note">Same trails and conditions for everyone. Both rides are unranked, without assists. Your setup returns when you leave.</p>
      <h3>Meet the crew</h3>${CREW.map(c => `<p class="bio"><i style="background:hsl(${c.hue} 75% 48%)"></i><b>${localName(c.name)} · ${c.name}</b> · ${c.bio}</p>`).join('')}`;
    case 'conditions': return `<h2>Conditions</h2>${CONDITIONS.map(id => `<button class="choice" data-sky="${id}" aria-pressed="${s.options.condition === id}"><i class="forecast"></i><span>${SKY[id]}<small>${weather[id]}</small></span>${icon('check')}</button>`).join('')}`;
    case 'setup': return `<h2>Ride setup</h2>${modePicker(trail, s.options)}
      ${(Object.keys(switches) as (keyof typeof switches)[]).map(key => `<button class="choice" data-switch="${key}" aria-pressed="${!!s.options[key]}"><span>${switches[key][0]}<small>${switches[key][1]}</small></span><i class="toggle"></i></button>`).join('')}
      <p class="note">Practice and party laps are unranked. Assisted races have separate best times.</p>${controls(trail, s.options)}`;
    case 'goals': return `<h2>Medals & goals</h2><p>Earn a medal on each trail in race mode.</p>
      <ul class="goals"><li><i class="medal bronze"></i><b>Bronze</b> Finish the trail</li><li><i class="medal silver"></i><b>Silver</b> Finish without crashing</li><li><i class="medal gold"></i><b>Gold</b> Clean finish + challenge</li></ul>
      <h3>${trail.name}</h3><p>${trail.medal ? `Best medal: <b>${trail.medal}</b>` : 'No medal yet'}${trail.best === undefined ? '' : ` · PB ${raceClock(trail.best)}`}</p>
      <p><b>${trail.mastered ? 'Mastered' : 'Challenge'}</b> · ${trail.challenge}</p>${trail.secretHint ? `<p><b>${trail.secret ? 'Discovered' : 'Secret line'}</b> · ${trail.secretHint}</p>` : ''}
      <h3>Mountain progress</h3><p>${s.trails.filter(t => t.mastered).length} / ${s.trails.length} challenges mastered · ${s.trails.filter(t => t.secret).length} secrets found</p>
      <h3>${icon('goals')} King of the Mountain</h3>
      <p>${s.trails.filter(t => t.crown).length}/${s.trails.length} crowns · Win against all five riders on each trail without assists.</p>
      <p class="note">${s.trails.every(t => t.crown) ? 'All crowns earned · You rule the mountain!' : `Still to beat: ${s.trails.filter(t => !t.crown).map(t => t.name).join(', ')}`}</p>
      <button class="choice" data-page="kit">${jersey(s.gear)}<span>Rider kit<small>${s.kits.length} / ${Object.keys(KITS).length} unlocked</small></span>${icon('drop')}</button>`;
    case 'kit': return `<h2>Rider kit</h2><button data-page="garage" class="bulletin">${icon('setup')} Bike garage ${icon('drop')}</button><p>Jersey, helmet and bike. Same handling.</p>${(Object.keys(KITS) as Gear[]).map(id => {
      const locked = !s.kits.includes(id);
      return `<button class="choice" data-kit="${id}" aria-pressed="${id === s.gear}" ${locked ? 'disabled' : ''}>${jersey(id)}<span>${KITS[id].name}<small>${locked ? `Unlock: ${rewards[id]}` : id === s.gear ? 'Wearing' : 'Available'}</small></span>${icon(locked ? 'lock' : 'check')}</button>`;
    }).join('')}`;
  }
}
function result(f: Finish, review: boolean) {
  const focus = f.focus === undefined ? undefined : f.splits.find(s => s.index === f.focus);
  const drill = f.section !== undefined;
  const speed = focus?.speedDelta === undefined ? 0 : Math.round(focus.speedDelta * 36) / 10;
  return `<div class="podium">
    <h2>${f.dead ? 'Wiped out' : drill ? 'Section complete' : f.personalBest ? 'Personal best!' : 'Finish corral'}</h2>
    <div class="result-time">${raceClock(f.time)}<b>${f.dead ? 'DNF' : drill ? 'Practice' : f.exhibition ? 'Unranked' : `Place #${f.rank}`}</b></div>
    ${f.previous === undefined ? '' : `<p>${drill ? 'Race PB split' : 'Previous best'} ${raceClock(f.previous)} ${f.dead || focus?.partial && drill ? '' : delta(f.time - f.previous)}</p>`}
    ${f.medal ? `<h3><i class="medal ${f.medal}"></i>${f.medal} medal${f.crown ? ' · Trail crown earned' : ''}</h3>` : ''}
    </div>
    ${f.session ? '<p data-session></p>' : ''}
    <p>${f.clean} clean landings · ${f.crashes} ${f.crashes === 1 ? 'crash' : 'crashes'}${f.lineReport ? '<br><b data-lines></b>' : ''}</p>
    ${f.coaching ? `<div class="note next"><b>${icon('flag')} Next try</b><span data-coaching></span>${speed ? `<small>Exit: ${Math.abs(speed)} km/h ${speed < 0 ? 'slower' : 'faster'} than your PB.</small>` : ''}</div>` : ''}
    ${focus && !drill ? `<div class="sector-actions">${review ? `<button data-review="${f.focus}">${icon('replay')} Watch section</button>` : ''}<button data-drill="${f.focus}">Practice section <kbd>P</kbd></button></div>` : ''}
    ${drill ? '<button data-resume class="bulletin">Ride full trail from the start</button>' : ''}
    ${f.career ? '<p data-career class="note"></p>' : ''}
    ${f.exhibition ? '' : `<p><b>${f.mastered ? 'Challenge complete' : 'Challenge'}</b> · ${f.challenge}</p>`}
    ${f.secret ? '<p class="note">Secret line discovered</p>' : ''}
    ${f.unlocked.length ? `<p class="note">New kit: ${f.unlocked.map(id => KITS[id].name).join(', ')} · Equip in the village</p>` : ''}
    <details><summary>Splits & riding lines</summary>
    ${f.theoretical === undefined ? '' : `<p>Theoretical best <b>${raceClock(f.theoretical)}</b></p>`}
    ${f.splits.length ? `<table><thead><tr><th>Section</th><th>Time</th><th>vs PB</th><th>km/h</th></tr></thead><tbody>${f.splits.map(s => `<tr${s.index === f.focus ? ' class="target"' : ''}>
      <th>${s.index === undefined || f.section !== undefined ? s.name : `<button data-drill="${s.index}" aria-label="Practice ${s.name}">${s.name}</button>`}${s.partial ? ' (partial)' : ''}</th>
      <td>${raceClock(s.time)}</td><td>${s.delta === undefined ? '—' : delta(s.delta)}</td><td>${s.speed === undefined ? '—' : Math.round(s.speed * 3.6)}</td></tr>`).join('')}</tbody></table>
      ${f.section === undefined ? '<small>Choose a section to practise it. Speed is measured at the exit.</small>' : ''}` : ''}
    <button class="bulletin" data-desk="analysis">Compare riding lines</button></details>
    <details><summary>Film, photos & sharing</summary>
    ${f.share ? '<button class="bulletin" data-share>Copy ghost link</button>' : ''}
    ${f.press ? '<button class="bulletin" data-desk="press">See the front page</button>' : ''}
    <button class="bulletin" data-desk="studio">Photo & film studio</button>
    <p><small>Shift + P · Save recording</small></p></details>`;
}

const bikePark = `<button data-page="trails">${icon('back')} Bike Park</button>`;
const quick = `<button data-action="start">Quick drop <kbd>Space</kbd></button>`;
const crest = `<svg viewBox="0 0 72 66" aria-hidden="true"><path fill="#fffbed" d="M2 1h68v44L36 65 2 45z"/><path fill="#15363b" d="M6 5h60v38L36 60 6 43z"/><circle cx="45" cy="22" r="12" fill="#ff8338"/><path fill="#fffbed" d="M7 42l15-24 6 6 8-12 28 30-18-7-10-13-10 17-4-9z"/><path fill="#43c8a6" d="M17 42l35-4-19 5 12 2-15 7 6-5z"/></svg>`;

/** The dialog owns focus and keyboard input until it hands the ride back to the game. */
export class Lodge {
  readonly #actions: LodgeActions;
  readonly #root = document.createElement('dialog');
  readonly #board: HTMLElement;
  readonly #masthead: HTMLElement;
  readonly #caption: HTMLElement;
  readonly #nav: HTMLElement;
  #page: Page = 'mountain';
  #state!: LodgeState;
  // The same numbered choices drive the list, map and finish-card shortcuts.
  #rows!: TrailCard[];
  #lift?: number;

  constructor(actions: LodgeActions) {
    this.#actions = actions;
    const root = this.#root;
    root.className = 'lodge';
    root.setAttribute('aria-label', 'Trailhead Bike Park');
    root.innerHTML = `<header><div class="wordmark" tabindex="-1" autofocus>${crest}<span>Trailhead<small>Bike Park</small></span></div><nav></nav></header>
      <div class="scene"><div class="terrain"><div class="map">${panorama}<div class="markers" aria-hidden="true"></div></div></div>
        <section class="caption" aria-live="polite"></section></div>
      <section class="pass" tabindex="-1"></section>`;
    this.#board = root.querySelector('.pass')!;
    this.#masthead = root.querySelector('.wordmark')!;
    this.#caption = root.querySelector('.caption')!;
    this.#nav = root.querySelector('nav')!;
    root.addEventListener('keydown', e => this.#key(e));
    root.addEventListener('cancel', e => {
      e.preventDefault();
      if (this.#page === 'display') this.#open('mountain');
      else if (this.#page !== 'trails' && this.#page !== 'mountain') this.#open('trails');
    });
    root.addEventListener('click', e => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      const { page, action, route, trail, range, difficulty, sky, kit, repo, featured, switch: key } = button.dataset;
      if (button.dataset.desk) return this.#actions.desk(button.dataset.desk);
      if (button.dataset.share !== undefined) return this.#actions.share(button);
      if (button.dataset.drill !== undefined) return this.#actions.practice(Number(button.dataset.drill));
      if (button.dataset.review !== undefined && this.#actions.review) {
        this.hide();
        return this.#actions.review(Number(button.dataset.review));
      }
      if (button.dataset.meadow !== undefined) return this.#actions.firstRide();
      const ride = repo ?? featured;
      if (ride) return this.#actions.featured(ride as FeaturedId);
      if (button.dataset.resume !== undefined) {
        const board = this.#actions.board();
        this.#actions.select(this.#state.selected, board.options);
        return this.#leave('start');
      }
      if (button.dataset.special) return this.#actions.special(button.dataset.special as 'daily' | 'event');
      if (button.dataset.quality) {
        setRideQuality(button.dataset.quality as keyof typeof qualityChoices);
        return this.#draw(button, e.detail === 0);
      }
      if (button.dataset.part !== undefined) {
        choosePart(button as HTMLButtonElement);
        this.#actions.paint();
        return this.#draw(button, e.detail === 0);
      }
      if (action) return this.#leave(action as 'start' | 'classic' | 'replay' | 'retry');
      if (page) return this.#open(page as Page);
      const s = this.#state;
      if (kit) {
        this.#actions.wear(kit as Gear);
        this.#state = { ...s, gear: kit as Gear };
      } else {
        const options = { ...s.options };
        if (sky) options.condition = sky as Condition;
        if (difficulty) options.difficulty = difficulty as Difficulty;
        if (key) {
          const option = key as keyof typeof switches;
          options[option] = !options[option];
          if (key === 'practice') options.party = false;
          if (key === 'party') options.practice = false;
        }
        const id = range && button.getAttribute('aria-pressed') === 'false'
          ? s.trails.find(t => t.range === range)!.id : route ?? trail ?? s.selected;
        this.#state = this.#actions.select(id, options);
      }
      this.#draw(button, e.detail === 0);
    });
    document.body.append(root);
  }

  get visible() { return this.#root.open; }

  show(state: LodgeState, page: HomePage = 'mountain') {
    this.#state = state;
    if (!this.visible) this.#root.showModal();
    this.#open(state.finish ? 'finish' : page);
  }

  hide() {
    window.clearTimeout(this.#lift);
    this.#root.close();
  }

  #leave(action: 'start' | 'classic' | 'replay' | 'retry', spaceHeld = false) {
    this.hide();
    if (action === 'start') this.#actions.start(spaceHeld);
    else this.#actions[action]();
  }

  #key(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented) return;
    const activate = e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter';
    if (activate && (e.target as Element).closest('a,button,summary')) {
      if (e.repeat) e.preventDefault();
      return; // Native activation for tabbed controls.
    }
    const page = this.#page;
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (page === 'mountain') {
      if (digit) {
        const card = this.#board.querySelector<HTMLElement>(`[aria-keyshortcuts="${digit[1]}"]`);
        if (!card) return;
        e.preventDefault();
        if (!e.repeat) card.focus();
      }
      return; // Activate only the focused control on Your Mountain.
    }
    if (page === 'finish' && e.code === 'KeyP' && this.#state.finish?.focus !== undefined && this.#state.finish.section === undefined) {
      e.preventDefault();
      if (!e.repeat) this.#actions.practice(this.#state.finish.focus);
      return;
    }
    if (digit && (page === 'trails' || page === 'finish')) {
      e.preventDefault();
      if (e.repeat) return;
      const trail = this.#rows[Number(digit[1]) - 1];
      if (!trail) return;
      const s = page === 'finish' ? this.#actions.board() : this.#state;
      this.#state = this.#actions.select(trail.id, s.options);
      return this.#open('trails');
    }
    if (e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat && page !== 'trails') this.#open(page === 'display' ? 'mountain' : 'trails');
    } else if (page === 'finish' && (activate || e.code === 'KeyR')) {
      e.preventDefault();
      if (!e.repeat) this.#leave('retry');
    } else if (activate) {
      e.preventDefault();
      if (e.repeat) return;
      if (page === 'trails') return e.code === 'Space' ? this.#leave('start', true) : this.#open('lift');
      if (page === 'lift') return this.#open('summit');
      if (page === 'summit') return this.#leave('start', e.code === 'Space');
      this.#open('trails');
    }
  }

  #open(page: Page) {
    window.clearTimeout(this.#lift);
    if ((page === 'trails' && this.#state.finish) || page === 'today') this.#state = this.#actions.board();
    this.#page = page;
    this.#root.dataset.page = page;
    this.#root.scrollTop = 0;
    this.#draw();
    if (page === 'lift') this.#lift = window.setTimeout(() => this.#open('summit'), 4200);
  }

  #draw(changed?: HTMLButtonElement, keyboard = false) {
    const s = this.#state;
    const page = this.#page;
    this.#root.dataset.sky = s.options.condition;
    if (page === 'mountain') {
      this.#nav.innerHTML = `<button data-page="display">${icon('setup')} Display</button>`;
      this.#caption.replaceChildren();
      this.#board.innerHTML = mountainBoard(s.mountain);
      this.#board.querySelectorAll<HTMLElement>('.mountain-status').forEach((status, i) => {
        status.textContent = s.mountain.find(card => card.id === routeOrder[i])!.note;
      });
      this.#masthead.focus({ preventScroll: true });
      return;
    }
    const t = s.trails.find(t => t.id === s.selected)!;
    if (page === 'trails' || page === 'finish') this.#rows = s.trails.filter(row => row.range === t.range);
    const kit = KITS[s.gear];
    for (const c of ['jersey', 'helmet', 'frame', 'pants', 'stripe'] as const) this.#root.style.setProperty(`--${c}`, kit[c]);
    this.#nav.innerHTML = page === 'trails' ? `<button data-action="classic">Classic park</button><button data-page="kit">${jersey(s.gear)} Rider kit</button><a aria-label="Back to the mountain" title="Back to the mountain">${icon('home')}</a>` : bikePark;
    const home = this.#nav.querySelector('a');
    if (home) home.href = document.querySelector<HTMLAnchorElement>('#home')!.href;
    const riding = page === 'summit' || page === 'finish' || page === 'lift';
    const location = page === 'lift' ? 'On the lift' : page === 'summit' ? 'Summit' : 'Finish corral';
    const length = t.wild ? ` · ${t.wild.style} · <span style="white-space:nowrap">${t.wild.minutes} min</span>` : '';
    const mode = riding && t.wild ? `${modes[s.options.difficulty ?? DEFAULT_RIDE.difficulty!].name} · ` : '';
    const tip = t.range === 'mountain'
      ? 'Slow line: <b>S</b> early for both brakes. Brake turn: <b>B + A / D</b> to flick the rear. Release <b>B</b>, steer through and countersteer to catch a slide.'
      : t.wild
      ? 'Tap <b>A / D</b> to steer, then let go. Brake early with <b>S</b>. Hold <b>Space</b> and release to hop.'
      : 'Hold <b>Space</b> to crouch. Release low to pump or up the ramp to jump.';
    this.#caption.innerHTML = `<div class="eyebrow">${rating(t)}<span>${grades[t.grade]}${length}${riding ? ` · ${location}` : ''}</span></div><h1>${t.name}</h1>
      ${riding ? `<p>${SKY[s.options.condition]} · ${mode}${setupName(s.options)} · ${kit.name}</p>` : `<p>${t.about}</p>
        <p>${tip} Hold <b>Shift</b> to sprint on straights.</p>
        <div class="objective">${icon(t.mastered ? 'check' : 'flag')}<span><b>${t.mastered ? 'Mastered' : 'Challenge'}</b> ${t.challenge}</span></div>
        ${t.secretHint ? `<p class="hint">${t.secret ? 'Discovered' : 'Secret line'} · ${t.secretHint}</p>` : ''}`}`;
    let body: string;
    let footer: string;
    switch (page) {
      case 'trails':
        markRoute(this.#root, this.#rows, t);
        body = trailBoard(s, t, this.#rows);
        footer = `<button class="primary" data-page="lift">${icon('lift')} Ride lift <kbd>Enter</kbd></button>${quick}`;
        break;
      case 'lift':
        body = `<h2>Chairlift</h2><div class="ascent-bar"></div>`;
        footer = `<button class="primary" data-page="summit">Skip lift <kbd>Enter</kbd></button>${quick}`;
        break;
      case 'summit':
        body = `<h2>At the summit</h2><p>${t.about}</p><p class="note"><b>Challenge</b> · ${t.challenge}</p>${controls(t, s.options)}`;
        footer = `<button class="primary" data-action="start">${icon('drop')} Drop in <kbd>Space</kbd></button>`;
        break;
      case 'finish':
        body = result(s.finish!, !!this.#actions.review);
        footer = `<button class="primary" data-action="retry">${icon('retry')} ${s.finish!.section === undefined ? 'Restart now' : 'Retry section'} <kbd>R</kbd></button><div><button data-page="trails">${icon('back')} Trail board</button><button data-action="replay">${icon('replay')} Film replay</button></div>`;
        break;
      default:
        body = settings(page, s, t);
        footer = `<button class="primary" data-page="${page === 'display' ? 'mountain' : 'trails'}">${icon('check')} Done <kbd>Esc</kbd></button>`;
    }
    const scroll = changed ? this.#board.firstElementChild!.scrollTop : 0;
    this.#board.innerHTML = `<div class="sheet">${body}</div><footer>${footer}</footer>`;
    if (page === 'finish') {
      const f = s.finish!;
      for (const [key, text] of Object.entries({ career: f.career, lines: f.lineReport, coaching: f.coaching, session: f.session })) {
        if (text) this.#board.querySelector<HTMLElement>(`[data-${key}]`)!.textContent = text;
      }
    }
    this.#board.firstElementChild!.scrollTop = scroll;
    // Keep tab order on the actual option, not the first button with the same class.
    // Pointer picks instead return Space and Enter to the quick-start shortcuts.
    const key = keyboard && changed && Object.keys(changed.dataset)[0];
    const restored = key ? this.#board.querySelector<HTMLElement>(`[data-${key}="${changed!.dataset[key]}"]`) : null;
    (restored ?? this.#board).focus({ preventScroll: true });
  }
}

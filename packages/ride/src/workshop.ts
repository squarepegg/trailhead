import type { Desk } from './activity.ts';
import { TUNING, type Bike } from './bike.ts';
import { bikeHandling, bikeTuning, BIKES, factory, PARTS, validSetup, type Frame, type Part, type Setup } from './bikes.ts';
import type { Run } from './run.ts';
import { RUSH } from './rush.ts';
import { sponsorUnlocked, type Sponsor } from './sponsors.ts';

const KEY = 'trailhead.workshop.v1';
const parts = Object.keys(PARTS) as Part[];
const frames = Object.keys(BIKES) as Frame[];
const sponsors: Partial<Record<string, Sponsor>> = { claw: 'pine', launch: 'peak', surge: 'storm' };
const wear = ['treadWear', 'padWear', 'shockWear'] as const;
type Wear = typeof wear[number];
type Store = Pick<Storage, 'getItem' | 'setItem'>;
let session: string | undefined;

// Aim for the component's actual service setting, not the same dial position
// on every build. No time limit: keyboard and touch use identical tolerances.
function serviceJobs(s: Setup) {
  return {
    treadWear: { name: 'Fit tyres & inflate', effect: 'Grip', target: PARTS.tyres[s.tyres].psi, unit: 'psi', min: 15, max: 40 },
    padWear: { name: 'Replace pads & torque', effect: 'Brake bite', target: PARTS.brakes[s.brakes].torque, unit: 'Nm', min: 0, max: 12 },
    shockWear: { name: 'Service fork & set sag', effect: 'Landing margin', target: PARTS.suspension[s.suspension].sag, unit: '%', min: 10, max: 40 },
  };
}

/** Each frame retains its own settings and wear, even while on the rack. */
export class Workshop {
  readonly #store?: Store;
  readonly #builds: Partial<Record<Frame, Setup>> = {};
  #active?: Frame;

  constructor(store?: Store) {
    try {
      this.#store = store ?? globalThis.localStorage;
      const raw = session ?? this.#store?.getItem(KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      for (const id of frames) {
        const build = saved?.builds?.[id];
        if (!validSetup(build) || build.bike !== id) continue;
        for (const part of parts) {
          const sponsor = sponsors[build[part]];
          if (sponsor && !sponsorUnlocked(sponsor)) build[part] = 'stock';
        }
        this.#builds[id] = build;
        if (saved.active === id) this.#active = id;
      }
    } catch (e) {
      if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
    }
  }

  #save(): void {
    const data = JSON.stringify({ active: this.#active, builds: this.#builds });
    try {
      if (this.#store) this.#store.setItem(KEY, data);
      session = this.#store ? undefined : data;
    } catch (e) {
      if (!(e instanceof DOMException)) throw e;
      session = data;
    }
  }

  get equipped(): Setup | undefined {
    return this.#active && this.#builds[this.#active];
  }

  select(id?: Frame): void {
    this.#active = id;
    if (id) this.#builds[id] ??= factory(id);
    this.#save();
  }

  fit(part: Part, id: string): void {
    const s = this.equipped;
    if (!s) return;
    const next = { ...s, [part]: id };
    if (!validSetup(next)) return;
    const sponsor = sponsors[next[part]];
    if (sponsor && !sponsorUnlocked(sponsor)) return;
    this.#builds[s.bike] = next;
    this.#save();
  }

  /** Only finished live runs are charged, never a rewind or a replay. */
  afterRide(run: Pick<Run, 'setup' | 'practice' | 'crashes'> & { bike: Pick<Bike, 'x' | 'sketchy'> }): void {
    if (!run.setup || run.practice) return;
    const s = this.#builds[run.setup.bike];
    if (!s) return;
    const distance = Math.max(1, Math.ceil(run.bike.x / 150));
    this.#builds[s.bike] = { ...s,
      treadWear: Math.min(100, s.treadWear + distance + run.crashes * 3),
      padWear: Math.min(100, s.padWear + distance + run.crashes),
      shockWear: Math.min(100, s.shockWear + 1 + run.bike.sketchy * 2 + run.crashes * 4),
    };
    this.#save();
  }

  service(item: Wear, setting: number): boolean {
    const s = this.equipped;
    if (!s || setting !== serviceJobs(s)[item].target) return false;
    this.#builds[s.bike] = { ...s, [item]: 0 };
    this.#save();
    return true;
  }
}

export function readSetup(): Setup | undefined {
  return new Workshop().equipped;
}

export function wearBike(run: Run): void {
  if (run.setup && !run.practice) new Workshop().afterRide(run);
}

function spec(s?: Setup): string {
  const t = bikeTuning(TUNING, s);
  const h = bikeHandling(RUSH, s);
  const stats = [
    ['Wheelbase', `${Math.round(t.wheelbase * 1000)} mm`], ['Fork', `${Math.round(h.travel * 1000)} mm`],
    ['Spin', `${h.airSpin.toFixed(1)} rad/s`], ['Drive', `${Math.round(t.pedalTorque)} Nm`],
    ['Brake', `${Math.round(t.brakeTorque)} Nm`], ['Grip', `${Math.round(t.grip / TUNING.grip * 100)}%`],
    ['Landing limit', `${t.bailImpact.toFixed(1)} m/s`], ['Spring', `${(t.spring / 1000).toFixed(1)} kN/m`],
  ];
  return stats.map(([name, value]) => `<span><small>${name}</small><strong>${value}</strong></span>`).join('');
}

const labels: Record<Part, string> = { suspension: 'Suspension', tyres: 'Tyres', brakes: 'Brakes', geometry: 'Geometry' };

function silhouette(id?: Frame): string {
  const length = id ? BIKES[id].length : 1;
  const travel = id ? BIKES[id].travel : 1;
  const fork = 22 + 54 * length;
  const head = 30 - 14 * travel;
  const saddle = id === 'jumper' ? 22 : id === 'hardtail' ? 11 : 15;
  const coil = id === 'jumper' || id === 'hardtail' ? '' : '<path d="M36 26L50 20" stroke-width="6" stroke-dasharray="2 1"/>';
  return `<svg viewBox="0 0 102 58" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="22" cy="36" r="17"/><circle cx="${fork}" cy="36" r="17"/>
    <path d="M22 36L41 ${saddle + 5}L${fork - 11} ${head}L46 33ZM46 33L39 ${saddle}M34 ${saddle}h10M${fork} 36L${fork - 13} ${head - 6}h7"/>
    ${coil}
  </svg>`;
}

export function shopPanel(desk: Desk): HTMLElement {
  const panel = document.createElement('div');
  const shop = new Workshop();
  panel.className = 'workshop';
  panel.innerHTML = `<h2>Bike shop</h2><p>Choose a bike. Each frame remembers its own settings and wear.</p>
    <div class="ws-rack" role="group" aria-label="Bike category"></div>
    <section><h3></h3><p></p><div class="ws-spec" aria-live="polite"></div></section>
    <div class="grid ws-parts"></div>
    <p class="ws-care"></p>
    <button class="primary" data-trails>Take to trails</button> <button data-repair>Repair stand</button> <button data-sponsors>Sponsors</button>`;
  const rack = panel.querySelector<HTMLElement>('.ws-rack')!;
  const controls = panel.querySelector<HTMLElement>('.ws-parts')!;
  const refresh = () => {
    const s = shop.equipped;
    panel.querySelector('.ws-spec')!.innerHTML = spec(s);
    const care = s ? `Tyres ${100 - s.treadWear}% · Pads ${100 - s.padWear}% · Fork ${100 - s.shockWear}%` : 'Always serviced · Original race handling';
    panel.querySelector('.ws-care')!.textContent = care + (session ? ' · Session only: storage unavailable' : '');
  };
  const show = () => {
    const s = shop.equipped;
    for (const b of rack.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.value === (s?.bike ?? '')));
    panel.querySelector('h3')!.textContent = s ? BIKES[s.bike].name : 'Race loaner';
    panel.querySelector('section p')!.textContent = s ? BIKES[s.bike].use : 'Stock and ready to compete. Choose a frame above to tune it.';
    controls.replaceChildren();
    if (s) for (const part of parts) {
      const label = document.createElement('label');
      const select = document.createElement('select');
      const note = document.createElement('small');
      select.name = part;
      const options: Record<string, { name: string; note: string }> = PARTS[part];
      for (const [id, option] of Object.entries(options)) {
        const sponsor = sponsors[id];
        const locked = sponsor && !sponsorUnlocked(sponsor);
        const choice = new Option(option.name + (locked ? ` · Earn ${sponsor}` : ''), id);
        choice.disabled = !!locked;
        select.add(choice);
      }
      select.value = s[part];
      note.textContent = options[s[part]]!.note;
      select.onchange = () => {
        shop.fit(part, select.value);
        select.value = shop.equipped![part];
        note.textContent = options[select.value]!.note;
        refresh();
      };
      label.append(labels[part], select, note);
      controls.append(label);
    }
    refresh();
  };
  for (const id of [undefined, ...frames]) {
    const button = document.createElement('button');
    button.value = id ?? '';
    button.innerHTML = silhouette(id) + (id ? BIKES[id].name : 'Stock');
    button.onclick = () => { shop.select(id); show(); };
    rack.append(button);
  }
  panel.querySelector<HTMLButtonElement>('[data-trails]')!.onclick = () => desk.village();
  panel.querySelector<HTMLButtonElement>('[data-repair]')!.onclick = () => desk.show('repair');
  panel.querySelector<HTMLButtonElement>('[data-sponsors]')!.onclick = () => desk.show('clubhouse');
  show();
  return panel;
}

export function repairPanel(desk: Desk): HTMLElement {
  const shop = new Workshop();
  const panel = document.createElement('div');
  panel.className = 'workshop';
  panel.innerHTML = `<h2>Repair stand</h2><p></p><div class="grid ws-jobs"></div><p role="status"></p>
    <button data-shop>Bike shop</button> <button class="primary" data-trails>Take to trails</button>`;
  panel.querySelector<HTMLButtonElement>('[data-shop]')!.onclick = () => desk.show('shop');
  panel.querySelector<HTMLButtonElement>('[data-trails]')!.onclick = () => desk.village();
  const s = shop.equipped;
  panel.querySelector('p')!.textContent = s ? `${BIKES[s.bike].name} · Distance wears tyres and pads. Hard landings and crashes strain the fork. Match the marked settings to restore each part.` :
    'The race loaner is serviced by the crew. Practise on the stand here, or choose your own bike in the shop.';
  const jobs = serviceJobs(s ?? factory('downhill'));
  const status = panel.querySelector('[role=status]')!;
  for (const item of wear) {
    const { name, effect, min, max, target, unit } = jobs[item];
    const card = document.createElement('section');
    const loss = s?.[item] ?? 0;
    card.innerHTML = `<h3>${name}</h3><p>${effect} · ${100 - loss}% condition</p>
      <meter min="0" max="100" value="${100 - loss}" aria-label="${effect} condition"></meter>
      <label>Target ${target} ${unit}<input aria-label="${name} (${unit})" type="range" min="${min}" max="${max}" value="${min}"></label>
      <output></output><button>${loss ? 'Fit & test' : 'Check setting'}</button>`;
    const slider = card.querySelector('input')!;
    const button = card.querySelector('button')!;
    const show = () => {
      const n = slider.valueAsNumber;
      card.querySelector('output')!.textContent = `${n} ${unit} · ${n < target ? 'Too low' : n > target ? 'Too high' : 'On target'}`;
      button.disabled = n !== target;
    };
    slider.oninput = show;
    button.onclick = () => {
      if (s && !shop.service(item, slider.valueAsNumber)) return;
      card.querySelector('p')!.textContent = `${effect} · 100% condition`;
      card.querySelector('meter')!.value = 100;
      button.textContent = loss ? 'Repaired' : 'Checked';
      button.disabled = slider.disabled = true;
      status.textContent = (loss ? `${effect} restored.` : 'Calibration passed.') + (session ? ' Session only: storage unavailable.' : '');
    };
    show();
    panel.querySelector('.ws-jobs')!.append(card);
  }
  return panel;
}

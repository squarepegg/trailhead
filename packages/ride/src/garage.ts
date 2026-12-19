const KEY = 'trailhead.ride2.garage';
const paint = {
  Mint: '#31c7a9', Flame: '#ff6330', Gold: '#ffbd28', Berry: '#ed3267',
  Violet: '#9265ee', Ice: '#99edff', Graphite: '#344253',
};

// One print for the swatches, side elevation and 3D bike. 80 × 20 drawing coordinates.
const stickers = {
  None: null,
  Bolt: { base: '#192c40', ink: '#ffe339', path: 'M32 1H69L46 8H61L18 19L33 12H10Z' },
  Peaks: { base: '#12545c', ink: '#fffbed', path: 'M4 17L24 3L34 11L48 1L76 17L51 9L46 13L42 10L31 17L24 11Z' },
  Race: { base: '#fffbed', ink: '#182837', path: 'M0 0H10V10H0ZM20 0H30V10H20ZM40 0H50V10H40ZM60 0H70V10H60ZM10 10H20V20H10ZM30 10H40V20H30ZM50 10H60V20H50ZM70 10H80V20H70Z' },
  Flash: { base: '#ff425c', ink: '#fffbed', path: 'M18 0H29L14 20H3ZM42 0H53L38 20H27ZM66 0H77L62 20H51Z' },
};
export type Sticker = typeof stickers[keyof typeof stickers];
const parts = ['frame', 'fork', 'wheel', 'suspension'] as const;
type Part = typeof parts[number];
type Selection = Record<Part, keyof typeof paint> & { sticker: keyof typeof stickers };
const selected: Selection = { frame: 'Mint', fork: 'Flame', wheel: 'Graphite', suspension: 'Gold', sticker: 'None' };

function select(part: string, value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (part === 'sticker' && Object.hasOwn(stickers, value)) selected.sticker = value as Selection['sticker'];
  else if (parts.includes(part as Part) && Object.hasOwn(paint, value)) selected[part as Part] = value as Selection[Part];
  else return false;
  return true;
}

// The renderer is also imported by headless course tools without browser storage.
if (typeof window !== 'undefined') {
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try {
      const values = JSON.parse(saved);
      for (const part of [...parts, 'sticker']) select(part, values?.[part]);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
}

export function choosePart(button: HTMLButtonElement): void {
  const [part, value] = button.dataset.part!.split(':');
  if (!select(part!, value)) return;
  try { localStorage.setItem(KEY, JSON.stringify(selected)); }
  catch (error) {
    if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error;
    console.warn('Local storage full. Bike paint will only be saved for this session.');
  }
}

export function bikePaint() {
  return { frame: paint[selected.frame], fork: paint[selected.fork], wheel: paint[selected.wheel],
    suspension: paint[selected.suspension], sticker: stickers[selected.sticker] };
}

function stickerArt(sticker: Sticker) {
  return sticker ? `<rect width="80" height="20" fill="${sticker.base}"/><path fill="${sticker.ink}" d="${sticker.path}"/>` : '';
}

function bikePreview() {
  const { frame, fork, wheel, suspension, sticker } = bikePaint();
  const tyre = (x: number) => `<g transform="translate(${x} 116)" fill="none">
    <circle r="49" stroke="#142e36" stroke-width="14"/><circle r="56" stroke="#142e36" stroke-width="4" stroke-dasharray="7 4"/>
    <circle r="54" stroke="${wheel}" stroke-width="2.5"/>
    <circle r="41" stroke="${wheel}" stroke-width="6"/><path stroke="#465e60" stroke-width="1.5" d="M-38 0H38M0-38V38M-27-27L27 27M-27 27L27-27"/>
    <circle r="10" fill="#c2cccc" stroke="#142e36" stroke-width="3"/></g>`;
  return `<svg class="bike-preview" viewBox="0 0 320 184" role="img" aria-label="${selected.frame} frame, ${selected.fork} fork, ${selected.wheel} rims, ${selected.suspension} suspension, ${selected.sticker === 'None' ? 'no stickers' : selected.sticker + ' stickers'}">
    <circle cx="232" cy="52" r="35" fill="#fff5bc"/><path fill="#91cbbd" d="M-600 65L-88 22L0 85L60 26L93 53L147 10L239 81L285 48L320 76L389 15L920 70V184H-600Z"/>
    <path fill="#f7f9e7" d="M107 42L147 10L190 43L155 29L145 37L137 29Z"/><path fill="#67ac9c" d="M-600 115L0 128L69 100L175 133L320 86L920 116V184H-600Z"/>
    <ellipse cx="160" cy="173" rx="136" ry="6" fill="#37756f"/>
    ${tyre(70)}${tyre(250)}
    <g fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path d="M70 116L145 51L213 41L156 98ZM145 51L156 98M213 41L250 116" stroke="#162e33" stroke-width="15"/>
      <path d="M70 116L145 51L213 41L156 98ZM145 51L156 98" stroke="${frame}" stroke-width="10"/>
      <path d="M219 53L250 116" stroke="${suspension}" stroke-width="10"/><path d="M232 80L250 116" stroke="${fork}" stroke-width="14"/>
      <path d="M211 40L203 22H219M142 50L138 35M119 34L154 34" stroke="#182e35" stroke-width="8"/>
      <path d="M121 72L138 58" stroke="${suspension}" stroke-width="16" stroke-dasharray="2 4" stroke-linecap="butt"/>
      <circle cx="156" cy="98" r="10" fill="#fffbed" stroke="#182e35" stroke-width="5"/><path d="M156 98L172 117H185" stroke="#182e35" stroke-width="6"/>
    </g><g transform="translate(161.5 83.3) rotate(-45) scale(.65)">${stickerArt(sticker)}</g>
  </svg>`;
}

export function garageMarkup(): string {
  const rows = parts.map(part => {
    const label = part === 'wheel' ? 'Wheels' : part[0]!.toUpperCase() + part.slice(1);
    return `<div class="paint-label">${label}<small>${selected[part]}</small></div>
      <div class="paint-row">${Object.entries(paint).map(([name, color]) =>
        `<button data-part="${part}:${name}" aria-label="${label}: ${name}" title="${name}" aria-pressed="${selected[part] === name}"><span style="--paint:${color}"></span></button>`).join('')}</div>`;
  }).join('');
  return `<h2>Bike garage</h2>${bikePreview()}${rows}
    <div class="paint-label">Stickers</div><div class="sticker-row" role="group" aria-label="Stickers">${Object.entries(stickers).map(([name, sticker]) =>
      `<button data-part="sticker:${name}" aria-pressed="${selected.sticker === name}"><svg viewBox="0 0 80 20" aria-hidden="true">${sticker ? stickerArt(sticker) : '<path stroke="currentColor" stroke-width="4" d="M24 10H56"/>'}</svg>${name}</button>`).join('')}</div>
    <small class="paint-note">Downhill only · Paint doesn’t change handling.</small>`;
}

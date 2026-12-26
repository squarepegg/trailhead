export const LIFT_SUMMIT = 'Summit';
export const LIFT_PLAZA = 'Lift Plaza';
export const CANYON_OUTPOST = 'Canyon Outpost';
export const MOUNTAIN_VILLAGE = 'Village';
export const LIFT_ORANGE = '#ff893c';
const MEADOW_RUN_NAME = 'Meadow Run';
const MEADOW_RUN_COLOR = '#a1e975';
const BLUE_BENCH_COLOR = '#8acaff';
const EVENT_FLOW_COLOR = '#ffd787';
const CANYON_RETURN_COLOR = '#a3dedf';

export type LiftTrailId = 'trailhead' | 'a-line-rush';
export type LiftPlace = 'summit' | 'plaza' | 'outpost' | 'village';

export const LIFT_TRAIL_NAMES: Readonly<Record<LiftTrailId, string>> = {
  trailhead: 'trailhead',
  'a-line-rush': 'A-Line',
};

export const LIFT_LANDMARKS = {
  trailhead: { name: 'Merge Flags', color: '#a4ead7' },
  'a-line-rush': { name: 'Big Table', color: '#c9dbe7' },
} as const satisfies Record<LiftTrailId, { name: string; color: string }>;

export function liftDestination(id: string): LiftTrailId | undefined {
  if (id === 'trailhead') return 'a-line-rush';
  if (id === 'a-line-rush') return 'trailhead';
  return undefined;
}

export function liftMap(place?: LiftPlace, trail?: LiftTrailId | 'event-flow' | 'meadow-run' | 'streaming-ops'): string {
  const summit = place === 'summit', plaza = place === 'plaza', outpost = place === 'outpost', village = place === 'village';
  const trailhead = trail === 'trailhead', aLine = trail === 'a-line-rush';
  const meadow = trail === 'meadow-run', blueBench = trail === 'streaming-ops', eventFlow = trail === 'event-flow';
  const here = summit ? LIFT_SUMMIT : plaza ? LIFT_PLAZA : outpost ? CANYON_OUTPOST : village ? MOUNTAIN_VILLAGE : undefined;
  const selected = meadow ? MEADOW_RUN_NAME : blueBench || eventFlow ? trail : trail && LIFT_TRAIL_NAMES[trail];
  const repoName = LIFT_TRAIL_NAMES.trailhead, parkName = LIFT_TRAIL_NAMES['a-line-rush'];
  const flags = LIFT_LANDMARKS.trailhead, table = LIFT_LANDMARKS['a-line-rush'];
  return `<svg xmlns="http://www.w3.org/2000/svg" data-lift-map${place ? ` data-lift-place="${place}"` : ''}${trail ? ` data-lift-trail="${trail}"` : ''}
  width="320" height="191" viewBox="0 0 320 191" role="img" aria-label="${repoName} passes ${flags.name} and ${parkName} passes ${table.name}. Both trails descend from ${LIFT_SUMMIT} to ${LIFT_PLAZA}. ${MEADOW_RUN_NAME} is a green trail with its own start below ${LIFT_SUMMIT} and ends at ${LIFT_PLAZA}. Blue bench (streaming-ops) also starts below ${LIFT_SUMMIT}, is available from Your Mountain, and ends at ${LIFT_PLAZA}. The event-flow descent ends at ${CANYON_OUTPOST}. The untimed riverside return goes from ${CANYON_OUTPOST} to ${LIFT_PLAZA}. The ${MOUNTAIN_VILLAGE} branches off ${LIFT_PLAZA}. The lift returns from ${LIFT_PLAZA} to ${LIFT_SUMMIT}.${here ? ` You are at ${here}.` : ''}${selected ? ` Selected trail: ${selected}.` : ''}">
  <rect width="320" height="191" rx="8" fill="#15363b"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M281 55Q311 55 311 80V157Q311 183 289 183H31Q9 183 9 157V80Q9 55 39 55M225 179l-5 4 5 4" stroke="${LIFT_ORANGE}" stroke-width="2.5"/>
    <path d="M39 55C68 55 66 36 99 36H221C254 36 252 55 281 55M195 32l5 4-5 4" stroke="${flags.color}" stroke-width="${trailhead ? 4 : 2.5}"/>
    <path d="M39 55C68 55 66 64 99 64H221C254 64 252 55 281 55M195 60l5 4-5 4" stroke="${table.color}" stroke-width="${aLine ? 4 : 2.5}"/>
    <path d="M116 89H218C251 89 253 55 281 55M205 85l5 4-5 4" stroke="${MEADOW_RUN_COLOR}" stroke-width="${meadow ? 4 : 2.5}"/>
    <path d="M109 116H218C260 116 253 55 281 55M205 112l5 4-5 4" stroke="${BLUE_BENCH_COLOR}" stroke-width="${blueBench ? 4 : 2.5}"/>
    <path d="M28 135C47 135 51 154 69 154H95M74 150l5 4-5 4" stroke="${EVENT_FLOW_COLOR}" stroke-width="${eventFlow ? 4 : 2.5}"/>
    <path d="M95 154H205M223 154C271 154 253 55 281 55" stroke="${CANYON_RETURN_COLOR}" stroke-width="2.5" stroke-dasharray="0 6"/>
    <path d="m212 150 5 4-5 4" stroke="${CANYON_RETURN_COLOR}" stroke-width="2.5"/>
    <path d="M281 55Q302 76 290 120" stroke="#ffda91" stroke-width="2" stroke-dasharray="0 5"/>
  </g>
  <path d="M146 36h28M146 64h28" stroke="#15363b" stroke-width="5"/>
  <path d="M151 43V31l7 2.5-5.5 2.5v7zm10 0V31l8 2.5-6.5 2.5v7z" fill="${flags.color}"/>
  <path d="M149 68l6-9h10l6 9z" fill="${table.color}"/>
  <circle cx="39" cy="55" r="${summit ? 7 : 4}" fill="${summit ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <circle cx="281" cy="55" r="${plaza ? 7 : 4}" fill="${plaza ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <circle cx="290" cy="123" r="${village ? 7 : 3.5}" fill="${village ? LIFT_ORANGE : '#ffda91'}" stroke="#15363b" stroke-width="2"/>
  <circle cx="116" cy="89" r="3" fill="#15363b" stroke="${MEADOW_RUN_COLOR}" stroke-width="2"/>
  <circle cx="109" cy="116" r="3" fill="#15363b" stroke="${BLUE_BENCH_COLOR}" stroke-width="2"/>
  <circle cx="28" cy="135" r="3" fill="#15363b" stroke="${EVENT_FLOW_COLOR}" stroke-width="2"/>
  <circle cx="95" cy="154" r="${outpost ? 7 : 4}" fill="${outpost ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <g text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" font-weight="750">
    <text x="39" y="16" fill="${summit ? LIFT_ORANGE : '#fffbed'}">${LIFT_SUMMIT}</text>
    <text x="281" y="16" fill="${plaza ? LIFT_ORANGE : '#fffbed'}">${LIFT_PLAZA}</text>
    <text x="160" y="28" fill="${flags.color}" font-weight="${trailhead ? 900 : 650}">${repoName} · ${flags.name}</text>
    <text x="160" y="55" fill="${table.color}" font-weight="${aLine ? 900 : 650}">${parkName} · ${table.name}</text>
    <text x="88" y="82" text-anchor="start" fill="${MEADOW_RUN_COLOR}" font-size="13" font-weight="${meadow ? 900 : 650}">First ride · ${MEADOW_RUN_NAME}</text>
    <text x="68" y="109" text-anchor="start" fill="${BLUE_BENCH_COLOR}" font-size="13" font-weight="${blueBench ? 900 : 650}">Blue bench · streaming-ops</text>
    <text x="70" y="131" fill="${EVENT_FLOW_COLOR}" font-weight="${eventFlow ? 900 : 650}">event-flow</text>
    <text x="184" y="144" fill="${CANYON_RETURN_COLOR}" font-weight="650">Untimed return</text>
    <text x="95" y="176" fill="${outpost ? LIFT_ORANGE : '#fffbed'}">${CANYON_OUTPOST}</text>
    <text x="213" y="176" fill="${LIFT_ORANGE}">Lift</text>
    <text x="301" y="140" text-anchor="end" fill="${village ? LIFT_ORANGE : '#ffda91'}" font-size="13">${MOUNTAIN_VILLAGE}</text>
  </g>
</svg>`;
}

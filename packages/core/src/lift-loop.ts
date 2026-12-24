export const LIFT_SUMMIT = 'Summit';
export const LIFT_PLAZA = 'Lift Plaza';
export const LIFT_ORANGE = '#ff893c';

export type LiftTrailId = 'trailhead' | 'a-line-rush';
export type LiftPlace = 'summit' | 'plaza';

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

export function liftMap(place?: LiftPlace, trail?: LiftTrailId): string {
  const summit = place === 'summit', plaza = place === 'plaza';
  const trailhead = trail === 'trailhead', aLine = trail === 'a-line-rush';
  const here = summit ? LIFT_SUMMIT : plaza ? LIFT_PLAZA : undefined;
  const repoName = LIFT_TRAIL_NAMES.trailhead, parkName = LIFT_TRAIL_NAMES['a-line-rush'];
  const flags = LIFT_LANDMARKS.trailhead, table = LIFT_LANDMARKS['a-line-rush'];
  return `<svg xmlns="http://www.w3.org/2000/svg" data-lift-map${place ? ` data-lift-place="${place}"` : ''}${trail ? ` data-lift-trail="${trail}"` : ''}
  width="320" height="104" viewBox="0 0 320 104" role="img" aria-label="${repoName} passes ${flags.name} and ${parkName} passes ${table.name}. Both trails descend from ${LIFT_SUMMIT} to ${LIFT_PLAZA}. The lift returns to ${LIFT_SUMMIT}.${here ? ` You are at ${here}.` : ''}${trail ? ` Selected trail: ${LIFT_TRAIL_NAMES[trail]}.` : ''}">
  <rect width="320" height="104" rx="8" fill="#15363b"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M281 55C265 55 274 94 244 94H76C46 94 55 55 39 55M124 90l-5 4 5 4" stroke="${LIFT_ORANGE}" stroke-width="2.5"/>
    <path d="M39 55C68 55 66 36 99 36H221C254 36 252 55 281 55M195 32l5 4-5 4" stroke="${flags.color}" stroke-width="${trailhead ? 4 : 2.5}"/>
    <path d="M39 55C68 55 66 64 99 64H221C254 64 252 55 281 55M195 60l5 4-5 4" stroke="${table.color}" stroke-width="${aLine ? 4 : 2.5}"/>
  </g>
  <path d="M146 36h28M146 64h28" stroke="#15363b" stroke-width="5"/>
  <path d="M151 43V31l7 2.5-5.5 2.5v7zm10 0V31l8 2.5-6.5 2.5v7z" fill="${flags.color}"/>
  <path d="M149 68l6-9h10l6 9z" fill="${table.color}"/>
  <circle cx="39" cy="55" r="${summit ? 7 : 4}" fill="${summit ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <circle cx="281" cy="55" r="${plaza ? 7 : 4}" fill="${plaza ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <g text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" font-weight="750">
    <text x="39" y="16" fill="${summit ? LIFT_ORANGE : '#fffbed'}">${LIFT_SUMMIT}</text>
    <text x="281" y="16" fill="${plaza ? LIFT_ORANGE : '#fffbed'}">${LIFT_PLAZA}</text>
    <text x="160" y="28" fill="${flags.color}" font-weight="${trailhead ? 900 : 650}">${repoName} · ${flags.name}</text>
    <text x="160" y="55" fill="${table.color}" font-weight="${aLine ? 900 : 650}">${parkName} · ${table.name}</text>
    <text x="160" y="87" fill="${LIFT_ORANGE}">Lift</text>
  </g>
</svg>`;
}

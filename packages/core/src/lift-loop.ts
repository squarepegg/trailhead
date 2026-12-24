export const LIFT_SUMMIT = 'Summit';
export const LIFT_PLAZA = 'Lift Plaza';
export const LIFT_ORANGE = '#ff893c';

export type LiftTrailId = 'trailhead' | 'a-line-rush';
export type LiftPlace = 'summit' | 'plaza';

export function liftDestination(id: string): LiftTrailId | undefined {
  if (id === 'trailhead') return 'a-line-rush';
  if (id === 'a-line-rush') return 'trailhead';
  return undefined;
}

export function liftMap(place?: LiftPlace, trail?: LiftTrailId): string {
  const summit = place === 'summit', plaza = place === 'plaza';
  const trailhead = trail === 'trailhead', aLine = trail === 'a-line-rush';
  const here = summit ? LIFT_SUMMIT : plaza ? LIFT_PLAZA : undefined;
  const selected = trailhead ? 'trailhead' : aLine ? 'A-Line' : undefined;
  return `<svg xmlns="http://www.w3.org/2000/svg" data-lift-map${summit ? ' data-lift-place="summit"' : plaza ? ' data-lift-place="plaza"' : ''}${trailhead ? ' data-lift-trail="trailhead"' : aLine ? ' data-lift-trail="a-line-rush"' : ''}
  width="320" height="104" viewBox="0 0 320 104" role="img" aria-label="trailhead and A-Line descend from ${LIFT_SUMMIT} to ${LIFT_PLAZA}. The lift returns to ${LIFT_SUMMIT}.${here ? ` You are at ${here}.` : ''}${selected ? ` Selected trail: ${selected}.` : ''}">
  <rect width="320" height="104" rx="8" fill="#15363b"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M281 55C265 55 274 94 244 94H76C46 94 55 55 39 55M124 90l-5 4 5 4" stroke="${LIFT_ORANGE}" stroke-width="2.5"/>
    <path d="M39 55C68 55 66 36 99 36H221C254 36 252 55 281 55M195 32l5 4-5 4" stroke="#a4ead7" stroke-width="${trailhead ? 4 : 2.5}"/>
    <path d="M39 55C68 55 66 64 99 64H221C254 64 252 55 281 55M195 60l5 4-5 4" stroke="#c9dbe7" stroke-width="${aLine ? 4 : 2.5}"/>
  </g>
  <circle cx="39" cy="55" r="${summit ? 7 : 4}" fill="${summit ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <circle cx="281" cy="55" r="${plaza ? 7 : 4}" fill="${plaza ? LIFT_ORANGE : '#fffbed'}" stroke="#15363b" stroke-width="2"/>
  <g text-anchor="middle" font-family="system-ui, sans-serif" font-size="16" font-weight="750">
    <text x="39" y="35" fill="${summit ? LIFT_ORANGE : '#fffbed'}">${LIFT_SUMMIT}</text>
    <text x="281" y="35" fill="${plaza ? LIFT_ORANGE : '#fffbed'}">${LIFT_PLAZA}</text>
    <text x="160" y="29" fill="#a4ead7" font-weight="${trailhead ? 900 : 650}">trailhead</text>
    <text x="160" y="57" fill="#c9dbe7" font-weight="${aLine ? 900 : 650}">A-Line</text>
    <text x="160" y="87" fill="${LIFT_ORANGE}">Lift</text>
  </g>
</svg>`;
}

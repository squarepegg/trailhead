/** Rail height lost between pylons: zero with a level tangent at each support. */
export function chairSag(distance: number, span: number): number {
  const sag = Math.sin(Math.PI * distance / span);
  return .95 * sag * sag;
}

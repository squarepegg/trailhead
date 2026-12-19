import type { Course } from './course.ts';
import type { Run } from './run.ts';

/** The renderer, tree clearings and audio all use the same pockets of people. */
export function spectatorAreas({ ground, features, activity }: Course): readonly number[] {
  if (activity?.kind === 'freeride') return [];
  const finish = ground.length - 15;
  const areas = [finish];
  const add = (x: number) => {
    if (x > 51 && areas.every(other => Math.abs(other - x) > 27) &&
      !ground.pits.some(p => x - 9 < p.x1 && x + 9 > p.x0)) areas.push(x);
  };
  const first = features.find(f => f.lip !== undefined)?.lip;
  const last = features.findLast(f => f.lip !== undefined)?.lip;
  if (last !== undefined) add(last + 13);
  if (first !== undefined && first !== last) add(first + 13);
  // Rush's split takeoffs are stepdowns, not speed-rated jumps. Put the
  // extra crews on their far banks before filling in the fastest tables.
  const sends = features.filter(f => f.lip !== undefined &&
    (f.kind === 'stepdown' || f.kind === 'gap' || f.speed !== undefined))
    .sort((a, b) => (b.speed ?? b.x1 - b.lip!) - (a.speed ?? a.x1 - a.lip!));
  const limit = areas.length + 2;
  for (const f of sends) {
    if (areas.length === limit) break;
    const x = f.lip! + 13;
    const pit = ground.pits.find(p => x - 9 < p.x1 && x + 9 > p.x0);
    add(pit ? pit.x1 + 9 : x);
  }
  const turn = features.find(f => f.kind === 'berm');
  if (turn) add((turn.x0 + turn.x1) / 2);
  return areas;
}

/** Keep people off the shortcut. The finish corral has a second fence opposite. */
export function pressSide(course: Course, x: number): number {
  const secret = course.trail?.secret;
  if (secret && x + 10 > secret.x0 && x - 10 < secret.x1) return -secret.side;
  return course.plan.turn(x) > 0 ? 1 : -1;
}

/** Independent presentation observers for sound and picture. No callbacks into the sim.
 * Only a new, sustained flight in front of a photographer opens the shutter. */
export class Audience {
  readonly areas: readonly number[];
  #run?: Run;
  #time = 0;
  #snapped = false;
  #until = 0;
  flashAt: number | null = null;
  shutter = false;
  response = 0;
  proximity = 0;
  nearest = 0;

  constructor(course: Course) {
    this.areas = spectatorAreas(course);
  }

  update(run: Run): void {
    if (!this.areas.length) return;
    const b = run.bike;
    const crashed = !!run.rush?.wipeout || run.dead;
    const reset = this.#run !== run || b.time < this.#time || crashed;
    this.#run = run;
    this.#time = b.time;
    for (const x of this.areas) {
      if (!this.nearest || Math.abs(x - b.x) < Math.abs(this.nearest - b.x)) this.nearest = x;
    }
    const ahead = this.nearest - b.x;
    this.proximity = Math.max(0, 1 - Math.abs(ahead) / (ahead > 0 ? 74 : 34));
    const landing = b.last;
    const clean = landing?.clean && b.x >= landing.x && b.x < landing.x + 19;
    this.response = crashed ? 0 : Math.min(1, Math.max(0, (b.speed - 6) / 34) +
      Math.min(0.6, b.airTime * 1.6) + (clean ? 0.45 : 0) + 0.2 * b.flow);
    this.shutter = false;
    const inFrame = b.airTime >= 0.2 && ahead >= -2 && ahead <= 9;
    if (reset || b.time >= this.#until) this.flashAt = null;
    // Seeking straight into a shot isn't a new pass in front of the camera.
    if (reset) this.#snapped = inFrame;
    else if (!b.airTime) this.#snapped = false;
    if (!crashed && !this.#snapped && inFrame) {
      this.#snapped = this.shutter = true;
      this.flashAt = this.nearest;
      this.#until = b.time + 0.085;
    }
  }
}

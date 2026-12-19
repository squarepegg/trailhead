import type { Activity } from './activity.ts';
import type { Course } from './course.ts';
import { riderName, validHeat } from './league-grid.ts';
import { buildTrail, trailById, type Trail } from './park.ts';
import { CREW } from './rivals.ts';

export const halfWidth = 5.4;
/** Seed the front of the draw near the centre rather than against the tape. */
export function startOffset(seed: number, size: number): number {
  return (seed % 2 ? 1 : -1) * (1 + 2 * Math.floor(seed / 2)) * halfWidth / size;
}
export const gateRadius = 0.78;
export const gates = Array.from({ length: 8 }, (_, i) => ({ x: 44 + i * 38, d: i % 2 ? 1.6 : 3.6 }));
// The entire B-Line starts with six riders. Use four existing checkpoint lines
// on straight exits, leaving two riders to sprint to the stripe.
export const cuts = [103, 184, 306, 423];

const slalom: Trail = {
  id: 'twin-slalom', name: 'Twin Pines', grade: 'blue', downhill: true,
  about: 'Identical lanes on either side of the spine.', real: null, line: {}, brake: true, hue: 203,
  track: { width: halfWidth, shoulder: 0.6, swing: 0 },
  build(t) {
    t.section('drop-in', 'Blue & red', () => t.go(-0.12, 85));
    t.section('flow', 'The weave', () => t.go(-0.17, 110));
    t.section('flow', 'Last flags', () => t.go(-0.09, 94));
  },
};

const orchard: Trail = {
  id: 'orchard-link', name: 'Orchard link', grade: 'green', downhill: true,
  about: 'Untimed traverse to Crank It Up.', real: null, line: {}, brake: false, hue: 84,
  track: { width: 2, shoulder: 1, swing: 0.22 },
  build(t) {
    t.section('flow', 'Through the trees', () => {
      t.go(-0.065, 40);
      const x0 = t.p.x;
      t.go(-0.065, 36);
      t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
      t.go(0.01, 26);
    });
  },
};

const creek: Trail = {
  ...orchard, id: 'creek-link', name: 'Creek link', about: 'Follow the stream to B-Line.',
  build(t) {
    t.section('flow', 'Creek crossing', () => {
      t.go(-0.12, 18);
      for (let i = 0; i < 2; i++) {
        const x0 = t.p.x;
        t.go(-0.12, 38);
        t.p.features.push({ kind: 'berm', x0, x1: t.p.x });
        t.go(-0.12, 12);
      }
    });
  },
};

export function leagueTrail(id: string): Trail {
  return id === slalom.id ? slalom : id === orchard.id ? orchard : id === creek.id ? creek : trailById(id)!;
}

export function leagueCourse(a: Activity): Course {
  if (!validHeat(a)) throw new Error('Invalid league grid');
  const h = a.league!;
  const source = leagueTrail(a.trail);
  const c = buildTrail(h.format === 'enduro' ? source : {
    ...source, track: { ...source.track!, width: halfWidth }, secret: undefined,
  });
  c.activity = a;
  const starters = c.field!;
  c.field = h.grid.filter(id => id !== 0).map(id => {
    const base = starters[(id - 1) % CREW.length]!;
    return id <= CREW.length ? base : { ...base, name: riderName(id), hue: (id * 137) % 360 };
  });
  if (h.format === 'dual' || h.format === 'eliminator') {
    c.checkpoints = h.format === 'dual' ? [0, ...gates.filter((_, i) => i % 2).map(g => g.x + 2)] : [0, ...cuts];
    c.respawn = c.checkpoints.map(() => 12);
  }
  return c;
}

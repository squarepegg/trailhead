import { DAY_MS, hash32 } from '@viz/core';
import { drawPiece } from './blueprint.ts';
import { rollers } from './chunks.ts';
import { descentShape, descentTrack } from './descent.ts';
import { Digest } from './digest.ts';
import { log2 } from './fmath.ts';
import { TABLES, trailState, type LivingTrail } from './living-data.ts';
import { SUPPORTED_PHYSICS } from './mountain.ts';
import { buildTrail } from './park.ts';

const RIDGES = ['Copper', 'Cedar', 'Glacier', 'Fox', 'Fireweed', 'Echo', 'Timber', 'Raven'];
const PASSES = ['Spur', 'Basin', 'Gulch', 'Traverse', 'Hollow', 'Ridge', 'Pass', 'Fork'];
const TABLE_NAMES = ['Moonshot', 'Crow Flight', 'Summit', 'Rake Face', 'Skyline', 'Switch Lip', 'Pine Top', 'Snowcap'];

function identity(t: LivingTrail): string {
  return t.demo ? `/demo/${t.repo}` : `${t.owner}/${t.repo}`.toLowerCase();
}

/** A time belongs to this geometry and release event, not to a survey date,
 * CI badge or leaderboard refresh. Legacy widths really did depend on health. */
export function trailVersion(t: LivingTrail): string {
  if (t.descent) {
    const d = new Digest().str('descent').str(identity(t)).num(t.id).str(descentShape(t)).bool(t.race);
    if (t.race) d.num(t.release!.id).str(t.release!.tag);
    return `l2-${SUPPORTED_PHYSICS}-${d.hex()}`;
  }
  const d = new Digest().str(identity(t)).num(t.id).num(t.commits).num(t.merges).bool(t.race);
  if (t.race) d.num(t.release!.id).str(t.release!.tag);
  if (!t.health && !t.prs) {
    const state = trailState(t);
    d.str('legacy').bool(state === 'Overgrown').bool(state === 'Under construction');
  } else {
    d.str(t.edition);
    if (t.prs) for (const pr of t.prs) d.num(pr.number);
  }
  return `l2-${SUPPORTED_PHYSICS}-${d.hex()}`;
}

/** A permanent skyline and a risky packed bypass, then six fixed jump sites.
 * The commit ridge grows at the bottom, never through an existing feature. */
export function livingTrack(t: LivingTrail) {
  // Sport's light corner help, whatever the board says: a time is only comparable on the same handling.
  if (t.descent) {
    const course = buildTrail(descentTrack(t, identity(t)), undefined, 'sport');
    const choice = course.trail?.choice;
    // Signed offsets point into the turn on the cut; its outer bank stays open.
    if (choice?.line.kind === 'transfer' && course.plan.turn(choice.approach + 19) < 0) choice.line.d *= -1;
    return course;
  }
  const seed = hash32(identity(t));
  const ridge = `${RIDGES[seed % RIDGES.length]} ${PASSES[(seed >>> 8) % PASSES.length]}`;
  const side = seed & 16 ? 1 : -1;
  const secret = { name: `${ridge} cut`, x0: 48, x1: 61, side, offset: 1.35 };
  const pumps: number[] = [];
  const state = trailState(t);
  const story = t.restored ? 'Restored' : t.surveyed - t.created < 7 * DAY_MS ? 'New trail' : ridge;
  const source = t.demo ? 'Simulated demo' : t.edition ? 'Preview · history unknown' : `${t.commits} commits · ${t.merges} merged PRs`;
  const tables = t.demo ? 2 + seed % 3 : Math.min(TABLES, t.merges);
  return buildTrail({
    id: 'living', name: t.race ? `${t.repo} · ${t.release!.tag} Cup` : `${t.repo} · ${ridge}`,
    grade: tables ? 'blue' : 'green', hue: seed % 360, downhill: true, real: null,
    about: `${t.owner}/${t.repo} · ${state} · ${source} · ${ridge}`,
    line: {}, brake: true, secret,
    track: { width: 1.85 + (seed >>> 12) % 5 / 10, shoulder: 1.1, swing: .23 + seed % 10 / 100, rollers: pumps,
      blown: [{ x0: secret.x0, x1: secret.x1 }] },
    build(b) {
      const rhythm = (key: number) => {
        pumps.push(b.p.x);
        b.chunk(p => rollers(p, 2, 6, .13 + key % 6 / 100, 'swell'));
      };
      // Paired turns return to the entry bearing, so replacing one jump
      // doesn't turn the rest of the course or change the subsequent bends.
      const bank = (key: number, length: number) => {
        b.chunk(p => drawPiece(p, { kind: 'berm', length, side: key & 32 ? 1 : -1,
          grade: 12, sweep: 10 + (key >>> 8) % 7, apex: 46 + (key >>> 16) % 9, decor: [] }, []));
      };
      b.section('drop-in', `${state} · ${story}`, () => {
        b.go(-.12, 49);
        rhythm(seed);
        bank(seed, 50 + seed % 16);
      });
      b.section('flow', `${ridge} · Pump the backsides`, () => {
        b.go(-.14, 8 + (seed >>> 8) % 10);
        rhythm(seed >>> 8);
        bank(seed >>> 4, 49 + (seed >>> 16) % 12);
      });
      // PRs stay chronological in storage. A circular assignment in the park
      // replaces just the oldest site on merge seven, not all six jumps.
      for (let slot = 0; slot < tables; slot++) {
        const index = (slot + TABLES - (t.merges - tables) % TABLES) % TABLES;
        const pr = t.prs?.[index];
        const ordinal = t.merges - tables + index + 1;
        const key = hash32(`${seed}:${pr?.number ?? (t.demo ? slot : ordinal)}`);
        const label = t.demo ? 'Demo merge' : pr ? `PR #${pr.number}` : `Merge ${ordinal}`;
        b.section('send', `${label} · ${TABLE_NAMES[key % TABLE_NAMES.length]}`, () => {
          b.go(-.24, 14, 14);
          // Keep the knuckle at the same height even when the lip changes.
          const rise = 18 + (key >>> 12) % 6;
          b.chunk(p => drawPiece(p, { kind: 'table', ramp: 6, rise, span: 5, drop: rise - 16, grade: 24, decor: [] }, []));
          b.go(-.12, 8, 12);
          bank(key, 52);
        });
        if (pr) b.sections.at(-1)!.pullRequest = pr.number;
      }
      b.section('pump', t.edition ? 'Home stretch · Pump the rollers' : `Commit ridge · ${t.commits}`, () => {
        const extension = 12 * log2(1 + t.commits);
        rhythm(seed >>> 16);
        b.go(-.12, 12);
        // Grow straight to each threshold, then append a complete pair of
        // rollers and a corner. No existing metre is regraded at the boundary.
        for (let i = 0; i < Math.floor(extension / 48); i++) {
          b.go(-.12, 48);
          const key = hash32(`${seed}:pump:${i}`);
          rhythm(key);
          bank(key, 48);
        }
        if (extension % 48) b.go(-.12, extension % 48);
      });
      if (t.race) b.section('flow', `Release sprint · ${t.release!.tag}`, () => {
        b.go(-.2, 20);
        rhythm(seed);
        bank(seed, 54);
        b.go(-.18, 26);
      });
    },
  });
}

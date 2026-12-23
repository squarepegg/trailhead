import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { shippedSurvey } from '../src/descent-pair.ts';
import { differences, replay, type Recording } from '../src/replay.ts';
import { CRASH_TEXT } from '../src/run.ts';
import { Conversation } from './model.ts';
import { readDebrief, readMove, reply, report, type Beat, type Debrief, type Exit, type Facts, type Move, type Ride, type Session } from './notes.ts';
import { Phone, type Course } from './phone.ts';

/**
 * `pnpm --filter @viz/ride playtest:feel [trail...]`: a vision model plays on a phone screen and says how it felt. See TESTING.md.
 * A repo name rides its descent, `<repo>:before` the trail it had before, and anything else is a trail id from the board.
 */
const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: {
  model: { type: 'string' }, players: { type: 'string', default: '1' }, extra: { type: 'string', default: '1' }, shots: { type: 'boolean', default: false },
} });
const GOOD = 'a-line-rush', FLAT = 'event-flow:before';
const trails = [...new Set([...(positionals.length ? positionals : ['event-flow', 'trailhead']), GOOD, FLAT])];

const PLAYERS = [
  { name: 'Sam', who: 'You are Sam, a casual phone player on the bus. You do not know mountain-bike jargon and you rarely read instructions twice.' },
  { name: 'Robin', who: 'You are Robin, a mountain biker who notices when jumping and leaning feel satisfying or weightless.' },
  { name: 'Kit', who: 'You are Kit, a score chaser. You love a trick, a near miss, and beating your last run.' },
];
const players = Number(opt.players), extra = Number(opt.extra);
if (!Number.isInteger(players) || players < 1 || players > PLAYERS.length || !Number.isInteger(extra) || extra < 0 || extra > 3) {
  throw new Error('Use --players 1–3 and --extra 0–3');
}
if (trails.some(t => !/^[a-z0-9-]+(?::before)?$/.test(t)) || trails.length > 26) throw new Error('Supply up to 26 trail ids');

const RULES = `You are not a tester and you are not helping anybody. Nobody is waiting for praise. React the way this person would, including shrugging.
Most moments in most games are ordinary: say so with 0. Keep 3 for something you would nudge the person next to you about, and -3 for something that makes you want to close the game.`;
const RIDING = `You are riding a mountain bike down a trail in a phone game, held sideways. Each message shows the screen half a second ago and now.
The bike pedals itself. You steer with the left stick and have Crouch, Brake and Sprint; in the air two of them become tricks.
Your thumbs do the fine work. You decide what they do for the next few seconds. Give one line of JSON and nothing else:
{"aim": -1 to 1 (where across the trail to ride: -1 far left, 0 middle, 1 far right), "do": "cruise" | "jump" (hold Crouch, let go at the lip) | "tuck" (stay low) | "brake" | "sprint", "trick": null | "whip" | "table" | "barspin" (used in the next big air), "feel": -3 to 3 (how this second feels), "say": "" or up to 12 words, only if something made you feel it}`;
const DEBRIEF = `The ride is over. Answer as yourself, honestly and concretely, with one line of JSON and nothing else. Scores are 1 to 10, and 5 is an average phone game:
{"fun": n, "wow": n, "again": n (how much you want another go right now), "frustration": n, "best": "the best moment and why, or empty", "dull": "where your attention went, or empty", "unfair": "anything that felt unfair, or empty", "change": "the one thing you would change", "friend": "what you would tell a friend in one sentence"}`;

function courseOf(trail: string): Course {
  const [repo, before] = trail.split(':');
  const living = shippedSurvey('squarepegg', repo!);
  if (!living && before) throw new Error(`No old survey for ${repo}`);
  if (!living) return { trail };
  if (!before) return { living };
  const { descent: _, ...old } = living;
  return { living: old };
}

/** What happened, from the recording rather than from the player. */
function factsOf(rec: Recording): Facts {
  const airs: number[] = [], crashes: string[] = [];
  let air = 0, top = 0, seen = 0, time = 0, finished = false;
  const { outcome } = replay(rec, (_t, _hash, run) => {
    const b = run.bike;
    top = Math.max(top, b.speed);
    if (run.crashes > seen) {
      seen = run.crashes;
      const section = run.course.stretches[0]!.sections.find(s => b.x < s.x1);
      crashes.push(`${CRASH_TEXT[run.lastCrash!].toLowerCase()} at ${section?.label ?? 'the finish'}`);
    }
    if (b.airTime > air) air = b.airTime;
    else if (b.grounded && air) {
      if (air >= .5) airs.push(+air.toFixed(2));
      air = 0;
    }
    time = b.time;
    finished = run.over && !run.dead;
  });
  const mismatch = differences(outcome, rec);
  if (mismatch.length) throw new Error(`Touch recording did not replay: ${mismatch.join('; ')}`);
  return { time, finished, crashes, airs, topKmh: Math.round(top * 3.6) };
}

const when = new Date().toISOString();
const out = fileURLToPath(new URL(`./out/${when.replaceAll(':', '-')}/`, import.meta.url));
let model = opt.model ?? 'Codex';

async function ride(phone: Phone, who: string, memory: string[], trail: string, seed: number, frames?: string): Promise<{ beats: Beat[]; debrief: Debrief; facts: Facts }> {
  const talk = new Conversation(opt.model, `${who}\n\n${RULES}\n\n${RIDING}`);
  try {
    await phone.start(courseOf(trail), seed);
    const beats: Beat[] = [];
    let look = await phone.ride(24);
    for (let i = 0; !look.over && i < 80; i++) {
      const before = await phone.screenshot();
      look = await phone.ride(60);
      const now = await phone.screenshot();
      if (frames) writeFileSync(`${frames}-${String(i).padStart(3, '0')}.jpg`, now);
      if (look.over) break;
      const intro = i ? '' : memory.length ? `What you remember of the trails you have ridden today:\n${memory.join('\n')}\n\nNow this one. ` : 'First trail of the day. ';
      const question = `${intro}${look.t.toFixed(0)} s in.${look.crashes ? ` Crashes so far: ${look.crashes}.` : ''}`;
      const raw = await talk.ask(question, [before, now]);
      let move: Move;
      try { move = readMove(raw); }
      catch { move = readMove(await talk.ask('That was not valid JSON. Return only the move object.')); }
      beats.push({ t: look.t, section: look.label, ...move });
      phone.hands(move);
      // Time advances in the game only between decisions, not while waiting on the network.
      look = await phone.ride(600);
    }
    const rec = await phone.recording();
    if (!rec || phone.errors.length) throw new Error(`The game broke on ${trail}: ${phone.errors.join('; ') || 'no recording'}`);
    const facts = factsOf(rec);
    const outcome = facts.finished ? `You finished in ${facts.time.toFixed(1)} seconds` : look.dead ? 'You ran out of lives' : 'You did not finish in the time available';
    const debrief = readDebrief(await talk.ask(`${outcome} with ${facts.crashes.length} crashes.\n${DEBRIEF}`, [await phone.screenshot()]));
    model = talk.model || model;
    return { beats, debrief, facts };
  } finally {
    talk.close();
  }
}

async function player({ name, who }: typeof PLAYERS[number], n: number): Promise<{ rides: Ride[]; exit: Exit }> {
  const phone = await Phone.open();
  const rides: Ride[] = [], memory: string[] = [];
  // Counterbalance order across personas. Only the screen shows the trail names.
  const order = trails.map((_, i) => trails[(i * 3 + n) % trails.length]!);
  const menu = new Set(order).size === trails.length ? order : [...trails.slice(n % trails.length), ...trails.slice(0, n % trails.length)];
  const letter = (trail: string) => String.fromCharCode(65 + menu.indexOf(trail));
  const go = async (trail: string, chosen: boolean) => {
    const r: Ride = { player: name, trail, order: rides.length + 1, chosen,
      ...await ride(phone, who, memory, trail, 31 * n + rides.length + 1, opt.shots ? `${out}${name}-${rides.length + 1}-${trail.replace(':', '-')}` : undefined) };
    rides.push(r);
    writeFileSync(`${out}${name}-${r.order}.json`, JSON.stringify(r, null, 1));
    const { fun, again, best, dull } = r.debrief;
    memory.push(`Trail ${letter(trail)}: fun ${fun}/10, wanted another go ${again}/10. Best: ${best || 'nothing much'}. Dull: ${dull || 'nothing'}. ${r.facts.finished ? `${r.facts.time.toFixed(1)} s` : 'Did not finish'}, ${r.facts.crashes.length} crashes.`);
    console.log(`${name} ${letter(trail)} ${trail}${chosen ? ' (by choice)' : ''}: fun ${fun} wow ${r.debrief.wow} again ${again} · ${r.facts.time.toFixed(0)} s, ${r.facts.crashes.length} crashes · ${r.debrief.friend}`);
  };
  let reason = 'Ran out of time.', ranking: string[] = [];
  try {
    for (const trail of menu) await go(trail, false);
    const talk = new Conversation(opt.model, `${who}\n\n${RULES}`);
    try {
      for (let left = extra; ; left--) {
        const r = reply(await talk.ask(`You have ridden every trail once${rides.length > menu.length ? ' and gone back for more' : ''}. Your notes:\n${memory.join('\n')}\n
Your stop is ${left > 0 ? `${left * 2} minutes away` : 'here, so you have to stop'}. You could ride any trail again, open another app, or look out of the window. Doing something else is the normal choice.
One line of JSON and nothing else: {"next": ${menu.map(t => `"${letter(t)}"`).join(' | ')} | "stop", "why": "one sentence", "ranking": ["best letter first", ...]}`));
        const pick = menu.find(t => letter(t) === r.next);
        reason = typeof r.why === 'string' ? r.why : '';
        ranking = Array.isArray(r.ranking) ? r.ranking.map(l => menu.find(t => letter(t) === l) ?? '?') : [];
        if (!pick || left <= 0) break;
        await go(pick, true);
      }
    } finally {
      talk.close();
    }
  } finally {
    await phone.close();
  }
  return { rides, exit: { player: name, left: rides.length, reason, ranking } };
}

mkdirSync(out, { recursive: true });
const done = [];
for (const [i, persona] of PLAYERS.slice(0, players).entries()) done.push(await player(persona, i));
const session: Session = { model, when, good: GOOD, flat: FLAT, rides: done.flatMap(d => d.rides), exits: done.map(d => d.exit) };
const file = `${out}report`;
writeFileSync(`${file}.json`, JSON.stringify(session, null, 1));
writeFileSync(`${file}.md`, report(session));
console.log(`\n${report(session).split('\n## In their words')[0]}\n\n${file}.md`);

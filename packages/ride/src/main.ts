import { appBase, CANYON_OUTPOST, Demo, durable, hasVillageVisit, isFeaturedRepo, isMountainNoticeRoute, keepRideReceipt, keptNote, liftDestination, LIFT_PLAZA, LIFT_SUMMIT, loadGithub, buildViews, mountainNoticeReportQuery, readMountainNotice, repoReportQuery, sameRepos, type MountainNotice, type ProjectView, type RideReceipt, type StorageLike } from '@viz/core';
import { CANYON_RETURN_START, canyonReturnCourse } from './canyon-return.ts';
import { rideCue } from './coach.ts';
import { journeyName, rememberJourney } from './journey.ts';
import { featuredSurvey, frozenFeaturedSurvey, openTrail, refreshFeaturedSurvey, type FeaturedSurvey } from './living-panel.ts';
import { acceptRace, archiveTrail, invite, join, markFinish, personalGhost, raceGoal, trailUrl, type LineMatch } from './dispatch.ts';
import { FEATURED, featuredCard, featuredTitle, type FeaturedAction, type FeaturedId, type FeaturedReceiptId, type FeaturedRepo } from './featured-flow.ts';
import { MEADOW_RUN } from './downhill.ts';
import type { LivingTrail } from './living-data.ts';
import { mountTodayBoard, noticeRecommendation, type Recommendation, type TodayBoardVisit } from './today-board.ts';
import { openBoardReport } from './board-report.ts';
import { readBridgeMemory } from './bridge-memory.ts';
import { BRIDGE_LINES, comparisonAttempts, comparisonReceipt, type BridgeLine, type ComparisonSession, type ComparisonSide } from './comparison-ride.ts';
import { rememberComparisonRide } from './trail-comparison.ts';
import { rideChair } from './ride-chair.ts';
import type { ForkPose, SummitForkVisit } from './summit-fork.ts';
import { tableCue, tableReading, tableSample, tableTarget, type TableGoal, type TableTarget } from './table-practice.ts';
import { tableCard } from './table-card.ts';
import { BOARD_DIAMOND, boardLandmark, followBoardLandmark, type BoardLandmark } from './board-landmark.ts';
import { mountLiftPlazaRideOut } from './lift-plaza-rideout.ts';
import type { LiftPlazaPose } from './lift-plaza-layout.ts';
import { choiceRetryLabel, mountThumbs, touchWords } from './thumbs.ts';
import { Sound } from './audio.ts';
import { STEP, TUNING, type Controls } from './bike.ts';
import { assist, preferences } from './assist.ts';
import { Lodge } from './lodge.ts';
import { choiceSection, runIn, ticket, type Ticket } from './agenda.ts';
import { GATE_COUNT } from './lines.ts';
import { DEFAULT_RIDE, raceClock, type Finish, type LodgeState, type RideOptions } from './mountain.ts';
import { Lap, Passport, Ghost } from './passport.ts';
import { RacePressure } from './race-pressure.ts';
import { Village } from './village.ts';
import { rideInput, vibrateRide } from './gamepad.ts';
import { rememberRace } from './analysis.ts';
import { rememberStyle } from './style-book.ts';
import { leagueFinish, leagueHint } from './league.ts';
import { livingFinish, livingHint, trailVersion } from './living.ts';
import { isQuiet } from './descent.ts';
import { schoolFinish, schoolHint } from './school.ts';
import { capturePress, hasPress, pressFinish } from './press.ts';
import { openPhoto } from './lens-photo.ts';
import './lens-photo.css';
import { exitRoomRide, receiveRoom, roomFinish, roomFrame, roomHint, roomKey, roomSpectating } from './rooms.ts';
import { isContest, type Activity } from './activity.ts';
import { activityCourse } from './drop.ts';
import { challengeLink, MAX_GHOST_TICKS, readChallenge, type Challenge } from './challenge.ts';
import { customStart } from './blueprint.ts';
import { receiveTrail } from './editor.ts';
import { Festival } from './festivals.ts';
import { nextLeg, routeHint } from './traverse.ts';
import { careerFinish, careerHint } from './career.ts';
import { readSetup, wearBike } from './workshop.ts';
import { connectStudio, photograph } from './studio.ts';
import { Camera } from './camera.ts';
import { LINE } from './aline.ts';
import { PARK_LINE } from './parkline.ts';
import { ROLL, SHAPE } from './chunks.ts';
import { WALL } from './ground.ts';
import { buildCourse, DEMO_NOW, GRADE, gradeAt, type Course } from './course.ts';
import { FEEL } from './feel.ts';
import { Fx } from './fx.ts';
import { drawOverlay, type View } from './render.ts';
import { Scene3D } from './render3d.ts';
import { badge, KITS, type RiderId } from './rider-kit.ts';
import { CRASH_TEXT, Run } from './run.ts';
import { TRICK, TRICK_LABEL } from './tricks.ts';
import { MOVE_LABEL, MOVES } from './moves.ts';
import { mountTune } from './tune.ts';
import { FixedStep, Keys } from './input.ts';
import { check, differences, Playback, Recorder, type Recording } from './replay.ts';
import { buildTrail, HIGH_ROAD, RIDES, trailById, TRAILS, type Trail } from './park.ts';
import { A_LINE_RUSH, RUSH } from './rush.ts';
import { keyPlan } from './keyplan.ts';
import { changed, set, TUNABLES, type Overrides } from './tunables.ts';
import { StartupTrace, type TrailClass } from './startup-trace.ts';

const initialParams = new URLSearchParams(location.search);
const trace = initialParams.get('traceStart') === '1' ? new StartupTrace(__BUILD__) : undefined;
const initAt = trace?.mark();
// An invitation never launches a URL-supplied replay, repo fetch or tuning session.
const invited = location.hash.startsWith('#room=');
if (invited) history.replaceState(null, '', location.pathname + location.hash);
const params = invited ? new URLSearchParams() : initialParams;
// The link back to the dashboard, showing the same repos (the game is served under it at `ride/`).
const home = document.querySelector<HTMLAnchorElement>('#home')!;
const mountain = appBase('web', import.meta.env.DEV && import.meta.env.VITE_JOINED !== '1', location);
home.href = mountain + sameRepos(params);
const prefs = durable(storage());
let lineMatch: LineMatch | undefined;
let lineLink = '';
let journeyNote = '';
let reviewEnd: number | undefined;
const BEST_KEY = 'trailhead.ride2.best';
const MUTE_KEY = 'trailhead.ride2.mute';
const RIDER_KEY = 'trailhead.ride2.rider';
const OPTIONS_KEY = 'trailhead.ride2.options';
const passport = new Passport(prefs);
let options: RideOptions = { ...preferences(prefs.getItem(OPTIONS_KEY)), setup: readSetup() };
let friend: Challenge | undefined;
let festival: Festival | undefined;
let stopped = false;
let pin: { ride: NonNullable<typeof recording>; built: Built; ticks: number } | undefined;
let boardTrail = RIDES[0]!;
let activityResult = '';
/** Report context belongs to the exact snapshot dropped into, not to the repo name or a playback. */
let reportTrail: LivingTrail | undefined;
let reportRecord: Extract<RideReceipt, { outcome: 'finish' }>['record'] = 'unranked';
let lap: Lap | undefined;
let ghost: Ghost | undefined;
const racePressure = new RacePressure();
let result: Finish | undefined;
let tape: Recording | undefined;
let highlight: Recording | undefined;
// One-off entries never overwrite the rider's saved weather, assists or mode.
let entry: Ticket | undefined;
let drill: number | undefined;
let normalOptions = options;
let slow = false;
let cleanFilm = false;
const HELMET_KEY = 'trailhead.ride2.helmet';
let helmet = prefs.getItem(HELMET_KEY) === '1';
/** A finished run's card ignores key presses for this long so a mashed key does not skip it. */
const CARD_LOCK_MS = 350;
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const ctx = canvas.getContext('2d')!;

/** A course and everything it was built from, so a recording can build it again: the repo views, the clock, the tunables changed. */
interface Built {
  course: Course;
  views: ProjectView[];
  now: number;
  tune: Recording['course']['tune'];
  why: string;
  /** Explicit start point (m) for a recording or activity, overriding the page's `?at=`. */
  at?: number;
  speed?: number;
  initialRuts?: number[];
  /** The bike park trail it is, if it is one. */
  trail?: string;
}

let pending: Built | null = null;
let status = '';
let run: Run | null = null;
let canyonReturn: { origin: Run; course: Course; ticks: number } | undefined;
type PlazaArrival = { origin: Run } & (
  { id: Exclude<FeaturedReceiptId, 'event-flow'> } | { id: 'event-flow'; approach: Run }
);
let plazaRideOut: {
  controls: ReturnType<typeof mountLiftPlazaRideOut>;
  visual: Run;
  fx: Fx;
  settle: number;
  height: number;
  cameraRest: number;
} | undefined;
const parkedPlaza = new WeakMap<Run, { arrival: PlazaArrival; pose: LiftPlazaPose; tap?: FeaturedTap }>();
const retryReturns = new WeakMap<Run, () => void>();
type TableVisit = {
  course: Course; target: TableTarget; back: (event?: MouseEvent) => void;
  last?: NonNullable<ReturnType<typeof tableReading>>;
};
let tableTry: { visit: TableVisit; goal: TableGoal; ticks: number } | undefined;
let chairOpen = false;
let built: Built | null = null;
/** Builds the course again from the same repos: with `?tune`, R does this so grade changes take effect. */
let rebuild: (() => Built) | null = null;
let phase: View['phase'] = 'ready';
let best = Number(prefs.getItem(BEST_KEY) ?? 0);
const keys = new Keys();
const clock = new FixedStep();
/** Records the run in play, tick by tick; the last run that moved is kept so P can still save it after a new run is set up. */
let recording: { recorder: Recorder; run: Run } | null = null;
let recorded: { recorder: Recorder; run: Run } | null = null;
/** Watching a recording instead of riding: the run and course are the playback's own. */
let playback: { p: Playback; name: string; told: boolean; returnTo?: string; origin: Recording } | null = null;
let beforeHeat: Overrides | undefined;
let inPhoto = false;
let overAt = 0;
let seenLandings = 0;
let seenCrash = 0;
let seenImpact = 0;
let seenMoves = 0;
const camera = new Camera();
const sound = new Sound(prefs.getItem(MUTE_KEY) === '1');
const toasts: View['toasts'] = [];
const view: View = { ctx, W: 0, H: 0, run: null as unknown as Run, best, status, toasts, phase, shakeX: 0, shakeY: 0, time: 0, fx: null as unknown as Fx };
const landmarkCue = document.createElement('div');
landmarkCue.dataset.boardLandmark = '';
landmarkCue.hidden = true;
document.body.append(landmarkCue);

const tunableName = new Map<object, string>(Object.entries(TUNABLES).map(([name, t]) => [t, name]));
if (params.has('tune')) {
  mountTune(
    { TUNING, FEEL, RUSH, 'GRADE (fall line of a run; rebuild)': GRADE, 'SHAPE (step-ups, step-downs, rock rolls, walls, manual pads, forks; rebuild)': SHAPE, 'ROLL (rollers on steep runs; rebuild)': ROLL, 'LINE (every run: fall line, roll-in, lips, landings, berms, rollers; rebuild)': LINE, 'PARK_LINE (the bike park trails: jumps, landings, berms; rebuild)': PARK_LINE, 'WALL (stick)': WALL, 'MOVES (points)': MOVES },
    { 'rebuild course (R)': restart },
    // A slider moved mid-run changes the sim from the next tick: the recording logs it so a replay does the same.
    (section, key, value) => {
      if (!playback && !canyonReturn && phase === 'run') recording?.recorder.tune(tunableName.get(section) ?? '?', key, value);
    },
  );
}

/** The game is drawn in the 2.5D hand-drawn ink view (three.js) with the HUD on the 2D canvas over it. */
function startScene(): Scene3D {
  const measure = trace?.mark();
  try {
    const s = new Scene3D(document.body);
    trace?.surfaces(s.canvas, canvas);
    s.setInk(true);
    return s;
  } catch (e) {
    // No WebGL (blocked, or no GPU and no software fallback): say so instead of leaving a blank page.
    const msg = document.createElement('div');
    msg.textContent = 'The ride needs WebGL for its 3D view, and this browser could not start it. Try another browser, or turn on hardware acceleration.';
    msg.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:600 18px system-ui,sans-serif;color:#222;background:#dbe6ea';
    document.body.append(msg);
    throw e;
  } finally {
    trace?.stage('scene.init', measure);
  }
}
const scene3d = startScene();

function trailClass(course: Course): TrailClass {
  const kind = course.activity?.kind;
  if (kind === 'living') return 'repo';
  if (kind === 'custom' || kind === 'room') return kind;
  if (kind) return 'activity';
  return course.trail ? course.trail.downhill ? 'park' : 'classic' : 'repo';
}

function loadScene(course: Course): void {
  trace?.ensureSceneWindow(trailClass(course));
  const measure = trace?.mark();
  try {
    scene3d.load(course);
  } finally {
    trace?.stage('scene.load', measure);
  }
}

function renderScene(): void {
  const measure = trace?.mark();
  try {
    scene3d.render(view);
  } finally {
    trace?.stage('scene.render', measure);
  }
}
function latestRide() {
  const live = recording?.recorder.ticks ? recording : recorded;
  return live?.recorder.recording(live.run);
}
connectStudio(scene3d, latestRide);
const desk = new Village(village, a => {
  festival = isContest(a.kind) ? new Festival(a.kind) : undefined;
  launch(a);
}, latestRide, () => highlight, (rec, page) => {
  sound.unlock();
  play(rec, page === 'school' ? 'local demonstration' : 'village screening', page);
});

const BACK_TO_REPORT = 'Back to repo report';

function backToRepo(trail: Pick<LivingTrail, 'owner' | 'repo'>, r?: Run): void {
  let version: string | undefined;
  const survey = r?.activity?.living;
  if (r?.over && r.section === undefined && r === run && !playback && phase === 'over' && survey === trail) {
    version = trailVersion(survey);
    const key = { url: trailUrl(survey), version };
    const receipt: RideReceipt = r.dead ? { ...key, outcome: 'dnf' } :
      { ...key, outcome: 'finish', time: r.bike.time, record: reportRecord };
    let store: StorageLike | undefined;
    try { store = sessionStorage; } catch { /* Navigation still works without storage. */ }
    keepRideReceipt(store, receipt);
  }
  const notice = readMountainNotice(new URLSearchParams(location.search));
  const pinned = notice?.trail.owner === trail.owner && notice.trail.repo === trail.repo &&
    (!version || version === trailVersion(notice.trail));
  location.assign(mountain + (pinned ? mountainNoticeReportQuery(notice) : repoReportQuery(trail, version)));
}

function leaveRepoReport(): void {
  reportTrail = undefined;
  const url = new URL(location.href);
  if (params.get('from') === 'report') {
    params.delete('from');
    url.searchParams.delete('from');
  }
  url.searchParams.delete('notice');
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function launch(a: Activity, speed = 12, section?: number) {
  trace?.begin('ride', a.kind === 'living' ? 'repo' : a.kind === 'custom' || a.kind === 'room' ? a.kind : 'activity');
  const prepAt = trace?.mark();
  sound.unlock();
  lodge.hide();
  entry = friend = undefined;
  drill = section;
  if (lineMatch && a.living !== lineMatch.trail) lineMatch = undefined;
  lineLink = journeyNote = '';
  const t = a.living;
  if (!reportTrail || reportTrail !== t) leaveRepoReport();
  home.href = mountain + (t ? t.demo ? '?demo' : `?user=${encodeURIComponent(t.owner)}` : sameRepos(params));
  const casual = a.kind === 'custom' || a.kind === 'freeride';
  const stock = a.kind === 'weekly' || a.kind === 'season' || a.kind === 'league' || a.kind === 'school' || a.kind === 'room' || a.kind === 'living';
  options = { ...DEFAULT_RIDE, practice: section !== undefined, ghost: false, condition: a.condition ?? (stock ? 'bluebird' : normalOptions.condition),
    line: casual && normalOptions.line, brake: casual && normalOptions.brake, landing: casual ? normalOptions.landing : !!t?.descent,
    setup: stock ? undefined : readSetup() };
  if (a.kind === 'room' && params.has('tune')) {
    beforeHeat = changed();
    document.getElementById('tune')!.inert = true;
    set();
  }
  // Retrying a frozen repo edition needs a new run, not a new mountain.
  const saved = t && built?.course.activity === a ? built.course : undefined;
  const buildAt = saved ? undefined : trace?.mark();
  const course = saved ?? activityCourse(a);
  trace?.stage('course.build', buildAt);
  pending = rebuild = null;
  built = { course, at: a.kind === 'custom' ? customStart(course) : 2, speed, views: [], now: DEMO_NOW, tune: changed(),
    trail: course.trail!.id, why: course.trail!.name };
  status = built.why;
  trace?.stage('ride.prepare', prepAt);
  start(true);
}

function openDesk(page: string) {
  lodge.hide();
  keys.clear();
  sound.update(null, 0, false);
  desk.show(page);
}

function activityPage(a: Activity): string {
  switch (a.kind) {
    case 'school': case 'signature': case 'league': case 'living': case 'freeride': return a.kind;
    case 'custom': return 'editor';
    case 'room': return 'rooms';
    default: return isContest(a.kind) ? 'festivals' : 'career';
  }
}

function activityHint(r: Run, a: Activity): string | undefined {
  switch (a.kind) {
    case 'room': return playback ? undefined : roomHint(r);
    case 'league': return leagueHint(r);
    case 'school': return schoolHint(r);
    case 'living': return lineMatch ? `Chase ${lineMatch.name} · ${livingHint(r)}` : livingHint(r);
    case 'signature': return undefined; // The starting arch already names the trail.
    case 'freeride': return routeHint(r);
    case 'custom': return 'Backspace rewind · Esc edit';
    default: return isContest(a.kind) ? festival?.objective : careerHint(a);
  }
}

function leaveHeat() {
  exitRoomRide();
  if (beforeHeat) {
    set(beforeHeat);
    beforeHeat = undefined;
    document.getElementById('tune')!.inert = false;
  }
  phase = 'ready';
  openDesk('rooms');
}

function retrySection(a: Activity, section: number): void {
  desk.hide();
  keys.clear();
  launch(a, 12, section);
}

function activityReceipt(a: Activity) {
  const featured = featuredRide(run!);
  if (featured) return featuredReceipt(featured);
  const buttons: [string, () => void][] = [];
  if (a.kind === 'freeride') {
    buttons.push(['Take the chair', () => desk.ride({ kind: 'freeride', trail: 'summit' })]);
    if (pin) buttons.push(['Return to pin', () => { desk.hide(); phase = 'run'; restart(); }]);
  }
  else if (a.kind === 'custom') buttons.push(['Revise trail', () => desk.show('editor')], ['Ride again', () => desk.ride(a)]);
  else if (a.kind === 'school') buttons.push(['Try again', () => desk.ride(a)], ['Riding school', () => desk.show('school')]);
  else if (a.kind === 'signature') buttons.push(['Ride again', () => desk.ride(a)], ['Signature trails', () => desk.show('signature')]);
  else if (a.kind === 'league') buttons.push(['Race series', () => desk.show('league')]);
  else if (a.kind === 'living') {
    const r = run!;
    const choice = r.course.trail?.choice;
    const section = choiceSection(r.course);
    if (choice && section !== undefined) buttons.push([choiceRetryLabel(choice.line.name), () => retrySection(a, section)]);
    buttons.push([r.practice ? 'Full trail' : 'Ride again', () => desk.ride(a)]);
    if (r.practice) {
      const previous = r.section;
      if (previous !== undefined && section === undefined) buttons.push(['Retry section', () => retrySection(a, previous)]);
    } else {
      const focus = lap?.report(r, null).focus;
      if (focus !== undefined) {
        if (section === undefined) buttons.push(['Practice section', () => retrySection(a, focus)]);
        buttons.push(['Watch section', () => review(focus)]);
      }
      if (lineLink) buttons.push(['Share challenge', () => shareLine(a)]);
    }
    buttons.push(['GitHub mountain', () => desk.show('living')], ['Back to the mountain', () => location.assign(home.href)]);
  }
  else if (festival) {
    if (!festival.done) buttons.push(['Next attempt', () => { desk.hide(); launch(a); }]);
    else buttons.push(['Play again', () => desk.ride(a)]);
    buttons.push(['Freestyle', () => desk.show('festivals')]);
  } else buttons.push(['Race office', () => desk.show('career')]);
  if (tape?.ticks) buttons.push(['Film replay', () => play(tape!, 'last lap')], ['Line analysis', () => desk.show('analysis')]);
  if (run!.freestyle.total) buttons.push(['Trick book', () => desk.show('style')]);
  if (run!.over && run!.rivals.length && hasPress()) buttons.push(['Photo finish', () => desk.show('press')]);
  buttons.push(['Photo & film studio', () => desk.show('studio')]);
  if (journeyNote) buttons.push(['Rider journal', () => desk.show('journey')]);
  desk.message(a.kind === 'freeride' ? 'Back at the village' : run!.course.trail!.name, [activityResult, journeyNote].filter(Boolean).join('\n'), buttons);
}

function finishActivity(r: Run, rec: Recording, a: Activity) {
  const eligible = !rec.tuneEvents?.length && !Object.keys(rec.run.tune).length && !Object.keys(rec.course.tune).length;
  journeyNote = eligible && !lineMatch && !(a.kind === 'living' && r.practice) ? rememberJourney(r, rec, rider) : '';
  const next = nextLeg(r);
  if (next) {
    const mark = pin;
    launch(next, Math.min(22, Math.max(8, r.bike.speed)));
    pin = mark;
    return;
  }
  keys.clear();
  sound.update(null, 0, false);
  if (festival) activityResult = festival.finish(r);
  else if (a.kind === 'signature') activityResult = `${r.dead ? 'DNF' : r.bike.time.toFixed(2) + ' s'} · ${r.bike.clean} clean landings · ${r.freestyle.total} style`;
  else if (a.kind === 'custom') activityResult = 'Test ride finished. Change the line or take another lap.';
  else if (a.kind === 'freeride') activityResult = 'The chair is running. Take a different fork on the next descent.';
  else {
    const report = !eligible ? 'Modified physics · unranked' :
      a.kind === 'league' ? leagueFinish(r) : a.kind === 'school' ? schoolFinish(r) :
      a.kind === 'living' ? livingFinish(r) : careerFinish(r, options);
    activityResult = a.kind === 'league' || a.kind === 'living' ? report :
      `${r.dead ? 'DNF' : `${r.bike.time.toFixed(2)} s`} · ${r.crashes} crashes\n${report}`;
  }
  if (a.kind === 'living' && eligible) {
    if (r.practice) {
      activityResult = `Practice · ${raceClock(r.bike.time)} · Unranked`;
      const choice = r.course.trail?.choice;
      if (choice && r.section === choiceSection(r.course)) {
        if (r.rush?.completedLine === choice.line.name) activityResult += `\n${choice.line.name} · Clean landing`;
        else if (r.dead) activityResult += '\nDid not finish';
        else if (r.rush?.failedLine === choice.line.name) activityResult += `\n${choice.line.name} · Not cleared`;
        else activityResult += `\n${choice.safe}`;
      }
    } else {
      const feedback = lap?.report(r, null).coaching;
      if (feedback) activityResult += `\n${touchWords(feedback)}`;
      if (!r.dead && r.over) {
        const opponent = lineMatch ?? personalGhost(storage(), a.living!);
        if (opponent) {
          const delta = (rec.ticks - opponent.ticks) * STEP;
          activityResult += `\n${lineMatch?.name ?? 'Previous best'} · ${delta === 0 ? 'Dead heat' : `${Math.abs(delta).toFixed(2)} s ${delta < 0 ? 'ahead' : 'behind'}`}`;
        }
        try {
          if (lineMatch) {
            lineLink = invite(rec, journeyName());
            activityResult += '\nShared course · reply with your ghost · unranked';
          } else {
            const store = storage();
            const mark = markFinish(store, rec, journeyName());
            if (mark.result !== 'unsaved') rememberComparisonRide(store, mark.stamp);
            reportRecord = mark.result === 'unsaved' ? 'unavailable' : mark.result;
            lineLink = mark.stamp.challenge;
            activityResult += `\n${mark.result === 'best' ? 'Personal best · ghost saved on the mountain' : mark.result === 'held' ? 'Best time stands' : 'Storage unavailable · result not saved'}`;
          }
        } catch (error) {
          reportRecord = 'unavailable';
          activityResult += `\nNot saved · ${error instanceof Error ? error.message : 'Incompatible run'}`;
        }
      }
    }
  }
  const featured = featuredRide(r);
  if (fullFeaturedFinish(r) && (featured === 'trailhead' || featured === 'streaming-ops')) plazaArrival({ id: featured, origin: r });
  else activityReceipt(a);
}

function fullFeaturedFinish(r: Run): boolean {
  return r.over && !r.dead && !r.practice && tape?.run.at === 2;
}

/** The guided routes share mountain receipts; challenge links, Cups and events keep their own results. */
function featuredRide(r: Run): FeaturedReceiptId | undefined {
  const t = r.activity?.living;
  if (t?.descent && !t.race && !lineMatch && t.owner.toLowerCase() === 'squarepegg') {
    const name = t.repo.toLowerCase();
    if (name === 'event-flow' || name === 'trailhead' || name === 'streaming-ops') return name;
  }
  if (r.activity || entry || friend || r.party || params.has('tune')) return;
  if (r.course.trail?.id === A_LINE_RUSH.id) return 'a-line-rush';
  if (r.course.trail?.id === MEADOW_RUN.id && !r.practice && tape?.run.at === 2) return 'meadow-run';
}

function featuredReceipt(id: FeaturedReceiptId) {
  const r = run!, a = r.activity, park = a ? undefined : result;
  const parked = parkedPlaza.get(r);
  const plazaBack = parked ? (event?: MouseEvent) => {
    if (!event || confirmFeaturedTap(parked.tap, event)) plazaArrival(parked.arrival, parked.pose, event && featuredTap(event));
  } : undefined;
  const retryTarget = featuredRetry(r, park);
  const { index: section, target, landmark } = retryTarget;
  const fullLap = fullFeaturedFinish(r);
  const meadow = id === 'meadow-run';
  const lift = fullLap ? plazaLift(id) : undefined;
  const outpost = fullLap && id === 'event-flow';
  const resume = retryReturns.get(r);
  const retry = () => startFeaturedRetry(r, section, resume);
  const again = () => {
    if (a) desk.ride(a);
    else {
      desk.hide();
      if (r.section !== undefined) {
        drill = undefined;
        options = { ...options, practice: false };
      }
      dropIn();
    }
  };
  const sectionAction: FeaturedAction = [retryTarget.label, retry];
  const lapAction: FeaturedAction = [r.section !== undefined ? 'Full trail' : 'Ride again', again, r.section === undefined];
  const actions = r.section !== undefined ? [sectionAction, lapAction] : target ? [lapAction, sectionAction] : [lapAction];
  if (outpost) actions.unshift(['Ride to Lift Plaza', () => startCanyonReturn(r)]);
  else if (lift) {
    const chair: FeaturedAction = [`Take the lift to ${featuredTitle(lift)}`, event => takeChair(lift, r, event)];
    const village = villageRoll(() => featuredReceipt(id));
    if (meadow) actions.unshift(chair, village);
    else actions.push(chair, village);
  } else if (!meadow) {
    const next = FEATURED[(FEATURED.indexOf(id) + 1) % FEATURED.length]!;
    actions.push([`Next trail: ${featuredTitle(next)}`, () => openFeatured(next)]);
  }
  if (plazaBack) actions.unshift(['Back to Lift Plaza', plazaBack]);
  else if (resume) actions.push(['Back to Lift Plaza', resume]);
  const more: FeaturedAction[] = [];
  if (tape?.ticks) more.push(['Film replay', () => play(tape!, 'last lap')]);
  if (tape?.ticks && target && r.section === undefined) more.push(['Watch section', () => review(section)]);
  if (a && lineLink) more.push(['Share challenge', () => shareLine(a)]);
  else if (park?.share) more.push(['Share challenge', () => shareFeaturedPark(id)]);
  more.push(['Line analysis', () => desk.show('analysis')], ['Photo & film studio', () => desk.show('studio')]);
  if (a ? hasPress() && r.rivals.length > 0 : park?.press) more.push(['Photo finish', () => desk.show('press')]);
  if (journeyNote || park?.career) more.push(['Rider journal', () => desk.show('journey')]);

  const repoDetail = a ? activityResult.split('\n') : [];
  if (a && !repoDetail[0]?.startsWith('Modified physics')) repoDetail.shift();
  const gap = park?.previous === undefined || r.practice || r.dead ? undefined : park.time - park.previous;
  const detail = a ? repoDetail : [
    `${park!.clean} clean landings · ${r.crashes} ${r.crashes === 1 ? 'crash' : 'crashes'}`,
    gap === undefined ? '' : gap === 0 ? 'Matched your best time' : `${Math.abs(gap).toFixed(2)} s ${gap < 0 ? 'faster' : 'slower'} than your previous best`,
    park!.lineReport ?? '',
    park!.coaching ? touchWords(park!.coaching) : '',
    park!.medal ? `${park!.medal[0]!.toUpperCase()}${park!.medal.slice(1)} medal${park!.mastered ? ' · Challenge complete' : ''}` : '',
  ];
  if (target && retryTarget.note && !detail.includes(retryTarget.note)) detail.unshift(retryTarget.note);
  if (r.dead) detail.unshift(r.lastCrash ? CRASH_TEXT[r.lastCrash] : 'Try the approach again.');
  if (landmark && target && r.bike.x >= target.x1) detail.unshift(`${BOARD_DIAMOND} ${landmark.name} · Landmark passed`);
  if (outpost) detail.unshift('Lap complete. The riverside return is untimed.');
  const trail = a?.living;
  const card = featuredCard({ id, heading: outpost ? CANYON_OUTPOST : lift ? LIFT_PLAZA : 'Finish corral',
    place: outpost ? 'outpost' : lift ? 'plaza' : undefined,
    state: r.dead ? 'Did not finish' : r.practice ? 'Section complete · Unranked' :
      park?.personalBest ? 'Personal best!' : park?.exhibition || repoDetail[0]?.startsWith('Modified physics') ? 'Unranked lap' : 'Trail complete',
    time: r.dead ? undefined : park?.time ?? r.bike.time,
    timeLabel: r.section !== undefined ? 'Section time' : 'Lap time',
    detail,
  }, actions, more, undefined, trail && (trail === reportTrail || outpost || lift) ?
    { action: [BACK_TO_REPORT, () => backToRepo(trail, r)], prominent: true } : undefined).root;
  const signal = desk.feature('result', card);
  if (plazaBack) card.closest('dialog')!.addEventListener('cancel', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    plazaBack();
  }, { capture: true, signal });
}

function plazaLift(id: FeaturedReceiptId) {
  return id === 'event-flow' ? undefined : liftDestination(id) ?? 'a-line-rush';
}

function featuredRetry(origin: Run, finish?: Finish) {
  const landmark = boardLandmark(origin.activity);
  const choice = origin.course.trail?.choice;
  const fork = choiceSection(origin.course);
  const coaching = finish ?? lap?.report(origin, null);
  const sections = origin.course.stretches[0]!.sections;
  const index = origin.section ?? landmark?.section ?? fork ?? coaching?.focus ?? sections.findIndex(s => s.kind === 'send');
  const target = sections[index];
  const onFork = choice && fork === index;
  const name = landmark?.section === index ? landmark.name
    : onFork && origin.activity?.living?.descent !== 'spillway' ? choice.line.name : target?.label;
  const exit = coaching?.splits.find(split => split.index === index && !split.partial)?.speed;
  const rush = origin.rush;
  const passed = !!target && !origin.dead && !origin.crashes && origin.bike.x >= target.x1;
  const measured = passed && exit !== undefined ? ` · ${Math.round(exit * 3.6)} km/h at the exit` : '';
  const note = onFork
    ? rush?.completedLine === choice.line.name && passed
      ? `${choice.line.name} cleared${measured}. Try ${choice.safe} from the same start.`
      : rush?.failedLine === choice.line.name
        ? `${choice.line.name} not cleared. Try ${choice.safe} from the same start.`
        : passed && !rush?.activeLine ? `${choice.safe}${measured}. Try ${choice.line.name} from the same start.`
          : `Same start: choose ${choice.safe} or ${choice.line.name}.`
    : coaching?.focus === index && coaching.coaching ? touchWords(coaching.coaching)
      : landmark?.section === index ? 'Retry the marked approach without changing your saved lap.' : '';
  const label = landmark?.section === index ? `Retry ${landmark.name}`
    : name && origin.activity?.living?.descent === 'spillway' ? `Retry ${name}` : name ? choiceRetryLabel(name) : 'Retry section';
  return { index, target, landmark, label, note };
}

function startFeaturedRetry(origin: Run, index: number, back?: () => void): void {
  if (origin.activity) retrySection(origin.activity, index);
  else practiceParkSection(index);
  if (back && run && run !== origin) retryReturns.set(run, back);
}

function plazaArrival(arrival: PlazaArrival, saved?: LiftPlazaPose, tap?: FeaturedTap): void {
  const { origin, id } = arrival;
  if (run !== origin) return;
  const approach = arrival.id === 'event-flow' ? arrival.approach : origin;
  const lift = plazaLift(id) ?? 'a-line-rush';
  const time = origin.activity ? origin.bike.time : result!.time;
  const personalBest = origin.activity ? reportRecord === 'best' : result!.personalBest;
  keys.clear();
  thumbs.show(false, false, helmet, false, undefined, false);
  parkedPlaza.delete(origin);
  const { bike: b, rush } = approach;
  const pose = saved ?? { x: b.x, d: rush!.offset, yaw: rush!.heading, speed: b.speed };
  desk.plazaRideOut(host => {
    // The active run is the ranked receipt, even when the arrival came through the untimed canyon connector.
    const visual = new Run(approach.course, TUNING, pose.x, pose.speed, false, {
      condition: approach.condition, setup: approach.setup,
    });
    const bike = visual.bike;
    bike.time = b.time;
    bike.spinFront = b.spinFront;
    bike.spinRear = b.spinRear;
    bike.frontOn = bike.rearOn = true;
    visual.over = true;
    if (scene3d.course !== visual.course) loadScene(visual.course);
    const height = b.y - scene3d.plazaHeight(pose.x, pose.d) - bike.tuning.wheelRadius - bike.tuning.wheelDrop - .05;
    const next = featuredRetry(origin, result);
    const controls = mountLiftPlazaRideOut(host, {
      pose,
      finishX: approach.finishX,
      title: featuredTitle(id),
      chairTrail: featuredTitle(lift),
      source: id === 'event-flow' ? `From ${CANYON_OUTPOST}` : undefined,
      time: raceClock(time),
      personalBest,
      retry: next.target && next.target.kind !== 'finish' && next.note ? {
        label: next.label, note: next.note, action: () => {
          const parked = { ...controls.pose, speed: 0 };
          const restore = keepPlaza();
          startFeaturedRetry(origin, next.index, () => { restore(); plazaArrival(arrival, parked); });
        },
      } : undefined,
      resume: saved ? true : undefined,
      paused: () => chairOpen,
      guard: event => confirmFeaturedTap(tap, event),
      chair: event => takeChair(lift, origin, event),
      village: () => {
        const parked = { ...controls.pose, speed: 0 };
        enterVillage(() => plazaArrival(arrival, parked));
      },
      again: () => {
        if (origin.activity) desk.ride(origin.activity);
        else { desk.hide(); dropIn(); }
      },
      details: (parked, event) => {
        parkedPlaza.set(origin, { arrival, pose: { ...parked, speed: 0 }, tap: event && featuredTap(event) });
        featuredReceipt(id);
      },
    });
    const inMotion = !saved && controls.pose.speed > 0;
    if (inMotion) bike.angle = b.angle;
    plazaRideOut = { controls, visual, fx: new Fx(bike, visual.rush), settle: inMotion ? 0 : 1, height, cameraRest: 0 };
    scene3d.plazaView(approach, visual);
    return () => {
      controls.dispose();
      plazaRideOut = undefined;
    };
  }, () => featuredReceipt(id));
}

function drawPlazaRideOut(dt: number): void {
  const plaza = plazaRideOut!;
  if (chairOpen || document.hidden) return;
  const changed = plaza.controls.tick(dt);
  const resizing = view.W !== innerWidth || view.H !== innerHeight;
  if (changed || resizing) plaza.cameraRest = .27;
  else if (plaza.cameraRest <= 0) return;
  else plaza.cameraRest -= dt;
  const { pose } = plaza.controls, { visual } = plaza;
  const { bike, rush } = visual;
  plaza.settle = Math.min(1, plaza.settle + 3 * dt);
  const carry = (1 - plaza.settle) ** 2;
  const ground = visual.course.ground;
  const grade = Math.atan(ground.slope(pose.x));
  bike.x = pose.x;
  bike.y = scene3d.plazaHeight(pose.x, pose.d) + bike.tuning.wheelRadius + bike.tuning.wheelDrop + .05 + plaza.height * carry;
  bike.angle += (grade - bike.angle) * Math.min(1, 8 * dt);
  bike.vx = pose.speed * Math.cos(grade);
  bike.vy = pose.speed * Math.sin(grade);
  bike.spinFront += pose.speed * dt / bike.tuning.wheelRadius;
  bike.spinRear += pose.speed * dt / bike.tuning.wheelRadius;
  rush!.offset = pose.d;
  rush!.heading = pose.yaw;
  view.W = innerWidth;
  view.H = innerHeight;
  view.time += dt;
  view.shakeX = view.shakeY = 0;
  view.ghost = undefined;
  view.run = visual;
  const fx = view.fx;
  view.fx = plaza.fx;
  renderScene();
  view.fx = fx;
  view.run = run!;
}

function startCanyonReturn(origin: Run): void {
  canyonReturn ??= { origin, course: canyonReturnCourse(), ticks: 0 };
  canyonReturn.ticks = 0;
  desk.hide();
  sound.unlock();
  view.ghost = undefined;
  keys.clear();
  keys.forget();
  clock.reset();
  run = new Run(canyonReturn.course, TUNING, CANYON_RETURN_START, 12, false, { practice: true });
  watch(run);
  phase = 'run';
}

function restoreCanyonResult(): Run | undefined {
  if (!canyonReturn) return;
  const origin = canyonReturn.origin;
  canyonReturn = undefined;
  run = origin;
  phase = 'over';
  keys.clear();
  view.ghost = ghost?.run;
  watch(origin);
  sound.update(null, 0, false);
  return origin;
}

function canyonArrival(approach: Run): void {
  const origin = restoreCanyonResult()!;
  if (approach.dead) featuredReceipt('event-flow');
  else plazaArrival({ id: 'event-flow', origin, approach });
}

function rideComparison(session: ComparisonSession, side: ComparisonSide, goal?: BridgeLine): void {
  const { offer } = session;
  const variant = side === 'current' ? offer.current : offer.kind === 'edition' ? offer.previous : undefined;
  if (!variant) return;
  const activity: Activity = { kind: 'living', trail: 'living', living: variant.survey.trail };
  followBoardLandmark(activity, variant.landmark);
  comparisonAttempts.set(activity, { session, side, goal });
  retrySection(activity, variant.landmark.section);
}

/** Comparison replaces the active run, not the plaza receipt it was entered from. */
function keepPlaza() {
  const finish = {
    run, phase, built, rebuild, canyonReturn, options, tape, result, lap, ghost, recording, recorded, reportTrail,
    reportRecord, activityResult, lineLink, journeyNote, drill, status, from: params.get('from'), href: location.href,
    homeHref: home.href,
  };
  return () => {
    ({ run, phase, built, rebuild, canyonReturn, options, tape, result, lap, ghost, recording, recorded, reportTrail,
      reportRecord, activityResult, lineLink, journeyNote, drill, status } = finish);
    if (finish.from !== null) params.set('from', finish.from);
    if (location.href !== finish.href) history.replaceState(null, '', finish.href);
    home.href = finish.homeHref;
    pending = null;
    keys.clear();
    view.ghost = ghost?.run;
    if (finish.run) watch(finish.run);
    sound.update(null, 0, false);
  };
}

function showTableCard(page: 'drop' | 'result', card: HTMLElement, visit: TableVisit): void {
  const signal = desk.feature(page, card);
  card.closest('dialog')!.addEventListener('cancel', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    visit.back();
  }, { capture: true, signal });
}

function openTablePractice(back: (tap?: FeaturedTap) => void): void {
  const course = buildTrail(A_LINE_RUSH);
  const target = tableTarget(course);
  const restore = keepPlaza();
  const visit: TableVisit = {
    course, target,
    back(event) {
      tableTry = undefined;
      restore();
      back(event && featuredTap(event));
    },
  };
  showTableCard('drop', tableCard(goal => startTablePractice(visit, goal), visit.back), visit);
}

function startTablePractice(visit: TableVisit, goal: TableGoal): void {
  const { course, target } = visit;
  tableTry = { visit, goal, ticks: 0 };
  desk.hide();
  sound.unlock();
  keys.clear();
  keys.forget();
  clock.reset();
  stopped = false;
  options = { ...DEFAULT_RIDE, practice: true, ghost: false, landing: true };
  view.ghost = undefined;
  run = new Run(course, TUNING, target.start, target.speed, false, { ...options, section: target.section });
  watch(run);
  phase = 'run';
}

function finishTablePractice(r: Run, attempt: NonNullable<typeof tableTry>): void {
  const { visit, goal } = attempt;
  const reading = tableReading(r, visit.target);
  const previous = visit.last;
  if (reading) visit.last = reading;
  keys.clear();
  sound.update(null, 0, false);
  showTableCard('result', tableCard(next => startTablePractice(visit, next), visit.back, {
    goal, reading, previous, failure: r.lastCrash ? CRASH_TEXT[r.lastCrash] : undefined,
  }), visit);
}

function bridgeStorage(): StorageLike | undefined {
  // The edition identifies stock physics, not developer tuning overrides.
  return params.has('tune') ? undefined : storage();
}

function enterVillage(back: () => void, returning = false, current?: Recommendation): void {
  const notice = readMountainNotice(new URLSearchParams(location.search));
  current ??= notice && noticeRecommendation(notice, storage());
  const visit: TodayBoardVisit = current ? { current, frozen: true } : {};
  const enter = (atBoard: boolean) => desk.explore('base', {
    back, atBoard,
    board: signal => mountTodayBoard(visit, signal, {
      ride({ repo, survey, landmark, notice }, event) {
        restoreCanyonResult();
        openFeatured(repo, { via: 'board', survey, landmark, notice, tap: featuredTap(event) });
      },
      report({ repo, survey, landmark, notice }) {
        const url = new URL(mountain + mountainNoticeReportQuery(notice), location.href);
        url.searchParams.set('from', 'board');
        url.searchParams.set('embed', 'village');
        openBoardReport(url, signal, () => {
          restoreCanyonResult();
          openFeatured(repo, { via: 'board', survey, landmark, notice });
        });
      },
      compare(offer, side, goal, exits) {
        if (!visit.comparison) {
          const restore = keepPlaza();
          visit.comparison = {
            offer, tried: new Set(), exits: { ...exits },
            backToBoard() { restore(); enter(true); },
          };
        }
        restoreCanyonResult();
        leaveRepoReport();
        rideComparison(visit.comparison, side, goal);
      },
    }, bridgeStorage()),
  });
  enter(returning);
}

function villageRoll(back: () => void): FeaturedAction {
  return ['Roll into the Village', () => enterVillage(back)];
}

function villageReturnPlaza(): void {
  desk.feature('result', featuredCard({
    title: LIFT_PLAZA, heading: 'Village return', place: 'plaza',
    state: 'Chair to Summit', detail: [],
  }, [
    ['Take the lift to A-Line', event => takeChair('a-line-rush', null, event)],
    villageRoll(villageReturnPlaza),
  ]).root);
}

function exitCanyonReturn(): boolean {
  if (!restoreCanyonResult()) return false;
  featuredReceipt('event-flow');
  return true;
}

function shareFeaturedPark(id: FeaturedReceiptId) {
  if (!tape) return;
  const back = () => featuredReceipt(id);
  let url: string;
  try { url = challengeLink(tape, options, location.href); }
  catch (error) {
    desk.message('Challenge unavailable', String(error), [['Back to results', back]]);
    return;
  }
  shareReceipt(url, back, false);
}

function shareLine(a: Activity) {
  shareReceipt(location.origin + location.pathname + lineLink, () => activityReceipt(a), true);
}

function shareReceipt(url: string, back: () => void, repo: boolean) {
  const panel = desk.station();
  panel.innerHTML = `<h2>Challenge a friend</h2><p>Share your ${repo ? 'rider name, public survey and controls' : 'run and controls'}. The link plays this exact edition; no account needed.</p>
    <label>Race link<input readonly></label><button class="primary">Copy link</button><button>Back to results</button>`;
  const input = panel.querySelector('input')!;
  input.value = url;
  const copy = panel.querySelector('button')!;
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(input.value); copy.textContent = 'Copied'; }
    catch { input.select(); copy.textContent = 'Select & copy the link'; }
  };
  panel.querySelectorAll('button')[1]!.onclick = back;
}

async function share(button: HTMLButtonElement) {
  if (!tape) return;
  let url: string;
  try {
    url = challengeLink(tape, options, location.href);
  } catch (error) {
    button.textContent = String(error);
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'Ghost link copied';
  } catch {
    const box = document.createElement('input');
    box.readOnly = true;
    box.value = url;
    box.setAttribute('aria-label', 'Ghost link');
    button.replaceWith(box);
    box.select();
  }
}

function sharedRide() {
  const hash = location.hash;
  if (!hash.startsWith('#ghost=') && !hash.startsWith('#trail=') && !hash.startsWith('#room=')) return false;
  history.replaceState(null, '', location.pathname + location.search);
  if (receiveRoom(hash)) {
    openDesk('rooms');
    return true;
  }
  if (receiveTrail(hash)) {
    openDesk('gallery');
    return true;
  }
  try {
    const match = readChallenge(hash);
    const difficulty = match.trail.wild ? ` · ${match.options.difficulty}` : '';
    desk.message(`Race a friend · ${match.trail.name}`, `${raceClock(match.ticks * STEP)} · ${match.options.condition}${difficulty}. Same bike and assists. Follow the cyan rider.`, [
      ['Race ghost', () => {
        desk.hide();
        friend = match;
        options = { ...match.options, friend: true };
        params.delete('at');
        pickTrail(match.trail);
        dropIn();
      }],
    ]);
  } catch {
    desk.message('Ghost unavailable', 'This link is incomplete or from another physics version.', []);
  }
  return true;
}

// A kit belongs to this browser, not the run or its recording.
const picker = document.querySelector<HTMLElement>('#riders')!;
const previousRider = prefs.getItem(RIDER_KEY);
let rider: RiderId = passport.kits().find(id => id === previousRider) ?? 'local';
scene3d.rider.wear(rider);
scene3d.rider.repaint();
const riderButtons = new Map<RiderId, HTMLButtonElement>();
function chooseRider(id: RiderId): void {
  if (id === rider) return;
  rider = id;
  scene3d.rider.wear(id);
  for (const [key, button] of riderButtons) button.setAttribute('aria-pressed', String(key === id));
  prefs.setItem(RIDER_KEY, id);
}

function addRiderButton(id: RiderId): void {
  const button = document.createElement('button');
  const icon = document.createElement('canvas');
  icon.width = icon.height = 64;
  const brush = icon.getContext('2d')!;
  brush.translate(32, 32);
  brush.scale(0.64, 0.64);
  badge(brush, id);
  button.append(icon, KITS[id].name);
  button.setAttribute('aria-pressed', String(rider === id));
  button.onclick = () => {
    chooseRider(id);
    button.blur(); // Space should pump, not press the button again.
  };
  picker.append(button);
  riderButtons.set(id, button);
}
for (const id of passport.kits()) addRiderButton(id);

function featuredParkOptions(): RideOptions {
  return { ...DEFAULT_RIDE, setup: readSetup() };
}

function lodgeState(): LodgeState {
  const date = Date.now();
  const day = new Date(date).toISOString().slice(0, 10);
  return { trails: passport.cards(options), selected: built!.trail!, options, kits: passport.kits(), gear: rider, finish: result,
    date, dailyDone: prefs.getItem('trailhead.daily') === day, eventDone: prefs.getItem('trailhead.event') === day,
    mountain: FEATURED.map(id => {
      if (id === 'a-line-rush') return { id, note: 'The park benchmark · same line every lap', best: passport.bestTime(id, featuredParkOptions()) };
      const { trail, note, comparison, best } = featuredSurvey(id, storage());
      return { id, note: comparison ?? note, best, quiet: isQuiet(trail) };
    }),
  };
}

function dropIn(spaceHeld = false): void {
  trace?.begin('ride');
  const prepAt = trace?.mark();
  sound.unlock();
  if (!friend && !entry) options = { ...options, setup: readSetup() };
  lodge.hide();
  // The lodge consumed the keydown. Carry the hold, not a tap, into the run.
  if (spaceHeld) keys.down('Space');
  trace?.stage('ride.prepare', prepAt);
  start(true);
}

function firstRide(): void {
  if (params.has('first')) {
    params.delete('first');
    showMountainAddress();
  }
  params.delete('at');
  options = { ...normalOptions, practice: false, party: false, friend: false };
  drill = undefined;
  if (built?.trail !== MEADOW_RUN.id || needsDifficultyChange()) pickTrail(MEADOW_RUN);
  dropIn();
}

type FeaturedTap = { x: number; y: number; until: number };
type LiftArrival = {
  via: 'lift'; survey: FeaturedSurvey; courses: SummitForkVisit['courses'];
  pose?: ForkPose; unavailable?: true; tap?: FeaturedTap;
};
type FeaturedArrival = { via: 'report'; frozen?: FeaturedSurvey; landmark?: BoardLandmark; notice?: MountainNotice } |
  { via: 'board'; survey: FeaturedSurvey; landmark: BoardLandmark; notice?: MountainNotice; tap?: FeaturedTap } |
  LiftArrival | { via: 'summit'; tap?: FeaturedTap };

function featuredTap(event: MouseEvent): FeaturedTap | undefined {
  if (event.detail) return { x: event.clientX, y: event.clientY, until: performance.now() + CARD_LOCK_MS };
}

function confirmFeaturedTap(tap: FeaturedTap | undefined, event: MouseEvent): boolean {
  return !tap || !event.detail || performance.now() >= tap.until ||
    Math.hypot(event.clientX - tap.x, event.clientY - tap.y) >= 24;
}

function exploreSummit(destination: 'trailhead' | 'a-line-rush', arrival: LiftArrival, preview?: 'trailhead' | 'a-line-rush'): void {
  desk.summitFork({
    courses: arrival.courses,
    pose: arrival.pose,
    preview,
    accept: event => confirmFeaturedTap(arrival.tap, event),
    guard(event) {
      const tap = featuredTap(event);
      return next => confirmFeaturedTap(tap, next);
    },
    gate(id, pose) {
      return {
        note: id === 'a-line-rush' ? 'Groomed jump line' : 'Edition seen from the chair',
        drop() {
          if (id === 'a-line-rush') dropFeaturedALine();
          else dropFeaturedRepo(arrival.survey.trail);
          if (run) scene3d.openSummitGate(run);
        },
        practice: id === 'a-line-rush' ? () => {
          openTablePractice(tap => exploreSummit(destination, { ...arrival, pose, tap }, id));
        } : undefined,
      };
    },
    shortcuts(event) {
      openFeatured(destination, { ...arrival, pose: undefined, tap: event && featuredTap(event) });
    },
  }, () => openFeatured(destination, { ...arrival, pose: undefined, unavailable: true }));
}

function takeChair(destination: 'trailhead' | 'a-line-rush', origin: Run | null, event: MouseEvent): void {
  if (chairOpen || run !== origin) return;
  chairOpen = true;
  keys.clear();
  const store = storage();
  const ridden = origin?.activity?.living;
  const fromTrailhead = ridden?.repo.toLowerCase() === 'trailhead';
  const kept = fromTrailhead ? frozenFeaturedSurvey(ridden.owner, ridden.repo, trailVersion(ridden), store) : undefined;
  const survey = kept ?? featuredSurvey('trailhead', store);
  const tap = featuredTap(event);
  let mountedCourses: ReturnType<SummitForkVisit['courses']> | undefined;
  const courses = () => mountedCourses ??= {
    trailhead: kept && origin ? origin.course : activityCourse({ kind: 'living', trail: 'living', living: survey.trail }),
    aLine: origin?.course.trail?.id === A_LINE_RUSH.id ? origin.course : buildTrail(A_LINE_RUSH),
  };
  rideChair(courses, () => {
    chairOpen = false;
    keys.clear();
  }, skip => {
    restoreCanyonResult();
    const arrival: LiftArrival = { via: 'lift', survey, courses, tap: skip && featuredTap(skip) };
    if (skip) openFeatured(destination, arrival);
    else exploreSummit(destination, arrival);
  }, click => confirmFeaturedTap(tap, click));
}

function dropFeaturedALine(): void {
  desk.hide();
  home.href = mountain;
  entry = friend = festival = undefined;
  drill = undefined;
  pending = null;
  params.delete('at');
  options = featuredParkOptions();
  phase = 'ready';
  pickTrail(A_LINE_RUSH);
  dropIn();
}

function dropFeaturedRepo(survey: LivingTrail, report?: Extract<FeaturedArrival, { via: 'report' }>, landmark?: BoardLandmark, notice?: MountainNotice): void {
  trace?.begin('ride', 'repo');
  const prepAt = trace?.mark();
  const { saved } = archiveTrail(storage(), survey);
  const url = new URL(location.href);
  for (const key of ['trail', 'demo', 'at', 'replay', 'challenge']) url.searchParams.delete(key);
  if (!report?.frozen) url.searchParams.delete('edition');
  url.searchParams.set('user', survey.owner);
  url.searchParams.set('repo', survey.repo);
  if (notice) {
    url.searchParams.delete('edition');
    url.searchParams.delete('from');
    url.searchParams.set('notice', notice.token);
  } else if (saved) url.searchParams.set('edition', trailVersion(survey));
  history.replaceState(null, '', url);
  reportTrail = report || notice ? survey : undefined;
  const activity: Activity = { kind: 'living', trail: 'living', living: survey };
  if (landmark) followBoardLandmark(activity, landmark);
  trace?.stage('ride.prepare', prepAt);
  desk.ride(activity);
}

function openFeatured(id: FeaturedId, arrival?: FeaturedArrival): void {
  const report = arrival?.via === 'report' ? arrival : undefined;
  if (!report) {
    leaveRepoReport();
    showMountainAddress();
  }
  lodge.hide();
  keys.clear();
  sound.update(null, 0, false);
  const otherRoute = liftDestination(id);
  const place = otherRoute ? 'summit' as const : undefined;
  const fromLift = arrival?.via === 'lift';
  const tap = arrival?.via === 'report' ? undefined : arrival?.tap;
  // A second tap at the old button position must neither drop in nor switch routes.
  const confirmChoice = (event: MouseEvent) => confirmFeaturedTap(tap, event);
  const summitActions = (drop: FeaturedAction[1]): FeaturedAction[] => {
    const actions: FeaturedAction[] = [['Drop in', event => { if (confirmChoice(event)) drop(event); }]];
    if (otherRoute) {
      actions.push([`Switch to ${featuredTitle(otherRoute)}`, event => {
        if (confirmChoice(event)) openFeatured(otherRoute, fromLift
          ? { ...arrival, tap: featuredTap(event) } : { via: 'summit', tap: featuredTap(event) });
      }]);
      if (fromLift && (id === 'a-line-rush' || id === 'trailhead') && !arrival.unavailable) actions.push(['Ride the Summit fork', event => {
        if (confirmChoice(event)) exploreSummit(id, { ...arrival, tap: featuredTap(event) });
      }]);
    }
    return actions;
  };
  const heading = (kind: string) => fromLift
    ? `${LIFT_SUMMIT} · ${arrival.unavailable ? 'Use trail shortcuts' : `From ${LIFT_PLAZA}`}`
    : place ? `${LIFT_SUMMIT} · ${kind}` : kind;
  const controls = matchMedia('(any-pointer: coarse)').matches
    ? 'Steer with the stick. Hold Crouch, then release up the ramp to jump.'
    : 'Steer with A / D. Hold Space, then release up the ramp to jump.';
  if (id === 'a-line-rush') {
    const actions = summitActions(dropFeaturedALine);
    if (fromLift) actions.push(['Try Upper table', event => {
      if (confirmChoice(event)) openTablePractice(tap => openFeatured(id, { ...arrival, tap }));
    }]);
    const card = featuredCard({ id, heading: heading('Bike park benchmark'), place, state: 'Groomed jump line',
      time: passport.bestTime(id, featuredParkOptions()), timeLabel: 'Personal best',
      summitExits: fromLift,
      detail: ['The same line every lap. Learn the tables, then chase your time.', controls],
    }, actions);
    card.root.classList.toggle('table-offer', fromLift && actions.length === 3);
    desk.feature('drop', card.root);
    return;
  }
  const store = storage();
  const surveyedOnBoard = arrival?.via === 'board' ? arrival.survey : undefined;
  const landmark = arrival?.via === 'board' || arrival?.via === 'report' ? arrival.landmark : undefined;
  const pinnedNotice = arrival?.via === 'board' || arrival?.via === 'report' ? arrival.notice : undefined;
  const recommendation = pinnedNotice && noticeRecommendation(pinnedNotice, store);
  let selected = surveyedOnBoard ?? (fromLift ? arrival.survey : undefined) ?? report?.frozen ?? featuredSurvey(id, store);
  const describe = (value: FeaturedSurvey, notice: string) => {
    const quiet = isQuiet(value.trail);
    const spillway = value.trail.descent === 'spillway';
    const goal = !spillway && !quiet && value.trail.prs?.length ? 'Land every merge clean' : raceGoal(value.trail).label;
    return {
      id, heading: heading('GitHub descent'), place, state: spillway ? 'Blue bench · spillway' : quiet ? 'Abandoned backcountry' : 'Groomed jump line',
      time: value.best, timeLabel: 'PB · this edition',
      waypoint: landmark ? `${BOARD_DIAMOND} ${landmark.name} · Look for the gold diamond on the approach.` : undefined,
      summitExits: fromLift,
      detail: [value.note, value.comparison ?? '', goal, controls], notice,
    };
  };
  const source = () => selected.source === 'included' ? 'Included survey' : selected.source === 'saved' ? 'Saved survey' : 'Live survey';
  const notice = surveyedOnBoard ? `${source()} · Edition from the village board` :
    fromLift ? 'Edition seen from the chair' : report?.frozen ? landmark ? 'Edition from Today on the Mountain' : 'Frozen edition · Not live' : `${source()} · Checking GitHub…`;
  const actions = summitActions(() => dropFeaturedRepo(selected.trail, report, landmark, pinnedNotice));
  const extras: FeaturedAction[] = [['Surveys & past editions', () => { leaveRepoReport(); desk.show('living'); }]];
  if (recommendation) {
    const preview = () => openFeatured(id, arrival);
    extras.push(['Village board', () => enterVillage(preview, true, recommendation)]);
    if (recommendation.notice.kind === 'bridge') {
      const memory = readBridgeMemory(bridgeStorage(), trailVersion(selected.trail));
      if (memory) {
        const other = memory.last === 'dirt' ? 'timber' : 'dirt';
        if (memory.exits[other] === undefined) {
          actions.push([`Try ${BRIDGE_LINES[other]}`, () => {
            const session: ComparisonSession = {
              offer: { kind: 'bridge', current: recommendation }, tried: new Set(), exits: { ...memory.exits },
              backLabel: 'Back to the mountain notice', backToBoard: preview,
            };
            reportTrail = selected.trail;
            rideComparison(session, 'current', other);
          }]);
        }
      }
    }
  }
  const card = featuredCard(describe(selected, notice), actions, extras, 'Trail details',
    report || pinnedNotice ? { action: [BACK_TO_REPORT, () => {
      if (pinnedNotice) location.assign(mountain + mountainNoticeReportQuery(pinnedNotice));
      else backToRepo(selected.trail);
    }] } : undefined);
  const signal = desk.feature('drop', card.root);
  if (surveyedOnBoard || fromLift || report?.frozen) return;
  void refreshFeaturedSurvey(selected.trail, store, AbortSignal.any([signal, AbortSignal.timeout(6000)])).then(latest => {
    if (signal.aborted) return;
    selected = latest;
    card.update(describe(latest, source()));
  }, () => {
    if (!signal.aborted) card.update(describe(selected, `${source()} · Not live`));
  });
}

function practiceParkSection(index: number) {
  desk.hide();
  keys.clear();
  drill = index;
  entry = friend = undefined;
  options = { ...options, practice: true, party: false, friend: false };
  dropIn();
}

const lodge = new Lodge({
  desk: openDesk,
  featured: openFeatured,
  firstRide,
  share,
  select(id, settings) {
    result = tape = undefined;
    normalOptions = options = settings;
    prefs.setItem(OPTIONS_KEY, JSON.stringify(settings));
    if (id !== built?.trail || needsDifficultyChange()) pickTrail(trailById(id)!);
    return lodgeState();
  },
  wear: chooseRider,
  paint: () => scene3d.rider.repaint(),
  board: resetEntry,
  review,
  practice: practiceParkSection,
  special(kind) {
    const pass = ticket(kind, Date.now());
    entry = pass;
    drill = undefined;
    options = { ...DEFAULT_RIDE, condition: pass.condition, event: pass.event, daily: kind === 'daily', ghost: false };
    params.delete('at');
    pickTrail(pass.trail);
    dropIn();
  },
  start: dropIn,
  retry: dropIn,
  replay() {
    if (!tape) return;
    sound.unlock();
    play(tape, 'last lap');
  },
  classic() {
    lodge.hide();
    pickTrail(trailById('a-line')!);
  },
});
trace?.mountMenus();

function needsDifficultyChange(): boolean {
  const wild = built?.course.trail?.wild;
  return !!wild && (wild.difficulty ?? 'simulation') !== options.difficulty;
}

function resetEntry(): LodgeState {
  tableTry = undefined;
  leaveRepoReport();
  if (drill !== undefined) params.delete('at');
  lineMatch = undefined;
  drill = entry = result = tape = festival = friend = undefined;
  pin = undefined;
  stopped = false;
  options = normalOptions = { ...normalOptions, setup: readSetup() };
  if (!built?.course.trail?.downhill || built.course.activity || built.course.event || needsDifficultyChange()) pickTrail(boardTrail);
  return lodgeState();
}

/** A park preview isn't a link back to whatever ride was open before it. Keep display settings. */
function showMountainAddress(): void {
  const url = new URL(location.href);
  for (const key of ['trail', 'repo', 'user', 'demo', 'edition', 'at', 'replay', 'challenge', 'first', 'return', 'notice']) url.searchParams.delete(key);
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function village(page: 'mountain' | 'trails' = 'mountain'): void {
  restoreCanyonResult();
  phase = 'ready';
  result = tape = undefined;
  keys.clear();
  sound.update(null, 0, false);
  const board = resetEntry();
  if (page === 'mountain') showMountainAddress();
  lodge.show(board, page);
}

function resetGhost(r: Run, at: number): void {
  racePressure.reset();
  ghost = !r.activity && r.rush && !r.party && !r.event && r.section === undefined && at === 2 && !params.has('tune')
    ? friend ? new Ghost(r.course, { inputs: friend.inputs, setup: friend.options.setup }, friend.options) : passport.ghost(r.course, options)
    : undefined;
  if (r.activity?.kind === 'living' && !r.practice && !params.has('tune')) {
    const match = lineMatch ?? personalGhost(storage(), r.activity.living!);
    if (match) ghost = new Ghost(r.course, { inputs: match.inputs }, options);
  }
  view.ghost = ghost?.run;
}

function rewind(ticks = Math.round(3 / STEP)): void {
  if (!recording || playback || phase !== 'run' || !recording.run.practice) return;
  const at = startAt(built!);
  lap = new Lap(recording.run.course, at);
  const before = recording.recorder.ticks;
  recording = recording.recorder.rewind(recording.run, ticks, r => lap!.tick(r));
  run = recording.run;
  watch(run);
  resetGhost(run, at);
  if (ghost) for (let i = 0; i < recording.recorder.ticks; i++) ghost.step();
  clock.reset();
  keys.forget();
  toasts.push({ text: `REWIND  −${((before - recording.recorder.ticks) * STEP).toFixed(1)} s`, age: 0, color: '#2a6a9a' });
}

function startAt(b: Built): number {
  return drill !== undefined ? runIn(b.course, drill) : b.at ?? Number(params.get('at') ?? 2);
}

/** A fresh run: camera, effects, event counters and its recorder start from it. */
function newRun(b: Built): Run {
  const measure = trace?.mark();
  const at = startAt(b);
  stopped = false;
  pin = undefined;
  const r = new Run(b.course, TUNING, at, b.speed, true, { ...options, initialRuts: b.initialRuts, section: drill });
  result = tape = undefined;
  reportRecord = 'unranked';
  lap = r.rush ? new Lap(r.course, at) : undefined;
  resetGhost(r, at);
  if (recording && recording.recorder.ticks > 0) recorded = recording;
  const course: Recording['course'] = { now: b.now, views: b.views, tune: b.tune };
  if (b.trail) course.trail = b.trail;
  recording = { run: r, recorder: new Recorder({ build: __BUILD__, rider: navigator.userAgent, source: b.why, course, at }) };
  clock.reset();
  keys.forget();
  watch(r);
  trace?.stage('run.create', measure);
  return r;
}

/** Point the camera, effects and event counters at `r`. */
function watch(r: Run): void {
  sound.watch(r);
  keys.steering = !!r.rush;
  picker.style.display = r.rush ? 'none' : '';
  picker.classList.toggle('low', r.course.trail === HIGH_ROAD);
  camera.snap();
  toasts.length = 0;
  view.fx = new Fx(r.bike, r.rush);
  seenLandings = r.bike.landings;
  seenCrash = r.crashSeq;
  seenMoves = r.moves.seq;
  seenImpact = r.bike.impactSeq;
}

function apply(b: Built): void {
  if (phase === 'run' || playback || canyonReturn || chairOpen) {
    pending = b;
    return;
  }
  built = b;
  status = b.why;
  run = newRun(b);
  phase = 'ready';
}

/** Build a course from repo views at one clock reading, noting what it was built from. */
function make(views: ProjectView[], now: number, why: string): Built {
  trace?.begin('course', 'repo');
  const measure = trace?.mark();
  try {
    return { course: buildCourse(views, now), views, now, tune: changed(), why };
  } finally {
    trace?.stage('course.build', measure);
  }
}


/** A bike park trail, built from its recipe (and the tunables changed now). */
function makeTrail(t: Trail): Built {
  trace?.begin('course', t.downhill ? 'park' : 'classic');
  const measure = trace?.mark();
  try {
    return { course: buildTrail(t, options.event, options.difficulty), views: [], now: DEMO_NOW, tune: changed(), why: `bike park · ${t.name} · ?trail=${t.id}`, trail: t.id };
  } finally {
    trace?.stage('course.build', measure);
  }
}

/** Ride a park trail: what the number keys do on the start and end cards. Keeps the page's address in step so a reload rides it again. */
function pickTrail(t: Trail): void {
  leaveRepoReport();
  if (t.downhill && !entry && !friend) boardTrail = t;
  rebuild = () => makeTrail(t);
  view.park = { trails: TRAILS, current: t.id };
  const url = new URL(location.href);
  url.searchParams.set('trail', t.id);
  for (const key of ['repo', 'user', 'demo', 'edition']) url.searchParams.delete(key);
  if (built && built.trail !== t.id) {
    params.delete('at');
    url.searchParams.delete('at');
  }
  history.replaceState(null, '', url);
  if (phase === 'over') phase = 'ready';
  apply(rebuild());
}

async function load(): Promise<void> {
  if (isMountainNoticeRoute(params)) {
    const conflict = location.hash || ['challenge', 'race', 'replay', 'trail', 'at', 'tune', 'edition'].some(key => params.has(key));
    const notice = conflict ? undefined : readMountainNotice(params);
    if (notice) {
      const pinned = noticeRecommendation(notice, storage());
      openFeatured(pinned.repo, { via: 'report', frozen: pinned.survey, landmark: pinned.landmark, notice });
    } else {
      const owner = params.get('user') || 'squarepegg', repo = params.get('repo')!;
      desk.message('Mountain notice unavailable', 'This link no longer identifies a rideable survey and landmark.', [
        [BACK_TO_REPORT, () => location.assign(mountain + repoReportQuery({ owner, repo }))],
      ]);
    }
    return;
  }
  if (location.hash.startsWith('#line=')) {
    const hash = location.hash;
    history.replaceState(null, '', location.pathname);
    try {
      const match = join(hash);
      desk.message(`Race ${match.name} · ${match.trail.repo}`, `Shared course · ${raceClock(match.ticks * STEP)}. The cyan ghost is a replay, not a verified identity. GitHub data in this link is supplied by the sender.`, [
        ['Race ghost', () => {
          lineMatch = match;
          const saved = acceptRace(storage(), match);
          desk.ride({ kind: 'living', trail: 'living', living: match.trail });
          if (!saved) toasts.push({ text: 'Race not saved · storage unavailable', age: 0, color: '#b36b00' });
        }],
      ]);
    } catch {
      desk.message('Challenge unavailable', 'The link is incomplete, incompatible, or does not ride to the finish.', []);
    }
    return;
  }
  if (params.has('repo') && !params.has('replay')) {
    const store = storage();
    const owner = params.get('user') ?? '', repo = params.get('repo')!;
    const fromReport = params.get('from') === 'report' && isFeaturedRepo(owner, repo) && !location.hash &&
      !['challenge', 'race', 'trail', 'demo', 'at', 'tune'].some(key => params.has(key));
    if (!fromReport) {
      await openTrail(params, desk, desk.station(), store);
      return;
    }
    const id = repo.toLowerCase() as FeaturedRepo;
    const version = params.get('edition');
    const frozen = version === null ? undefined : frozenFeaturedSurvey(owner, repo, version, store);
    if (version === null || frozen) openFeatured(id, { via: 'report', frozen });
    else await openTrail(params, desk, desk.station(), store, [BACK_TO_REPORT, () => backToRepo({ owner, repo })]);
    return;
  }
  // A direct trail link keeps its selection. Repos and classic park links
  // bypass the lodge, as do tuning and jump-to-distance tools.
  if (!params.has('demo') && !params.has('user') && !params.has('repo')) {
    if (params.get('first') === 'meadow' && !['at', 'tune', 'replay', 'challenge'].some(key => params.has(key))) {
      firstRide();
      return;
    }
    if (params.get('return') === 'village' && !['first', 'trail', 'at', 'tune', 'replay', 'challenge'].some(key => params.has(key)) &&
        !location.hash && hasVillageVisit(storage())) {
      enterVillage(villageReturnPlaza, true);
      return;
    }
    const trail = trailById(params.get('trail')) ?? boardTrail;
    pickTrail(trail);
    if (sharedRide()) return;
    const url = params.get('replay');
    if (url) await loadReplay(url);
    else if (trail.downhill && !params.has('tune') && !params.has('at')) village(params.has('trail') ? 'trails' : 'mountain');
    return;
  }
  const demo = () => {
    // The simulated repos on a fixed clock: the same demo course on every load.
    const views = new Demo(DEMO_NOW).snapshot(DEMO_NOW);
    rebuild = () => make(views, DEMO_NOW, 'simulated repos');
    apply(rebuild());
  };
  if (params.has('demo')) demo();
  else {
    const user = params.get('user') ?? 'squarepegg';
    try {
      // One clock reading for the views and the course (and every rebuild), so the course is a function of what a recording stores.
      const now = Date.now();
      // With each repo's health for its trail's condition: the dashboard's cache when it is fresh (same site), else checked within the
      // same GitHub budget. Decoration only, so the course is the same either way.
      // When GitHub refuses, the last good list (from the dashboard or an earlier visit) rather than the simulated repos.
      const loaded = await loadGithub(user, { storage: storage(), clock: () => now });
      const views: ProjectView[] = buildViews(loaded.inputs, now);
      const source = loaded.keptAt === undefined ? 'live' : keptNote(loaded.keptAt, now);
      rebuild = () => make(views, now, `${source} · github.com/${user}`);
      apply(rebuild());
    } catch {
      demo();
      const repo = params.get('repo');
      if (!pending) status = `github unavailable, showing simulated repos${repo ? ` · ${repo} not loaded` : ''}`;
    }
  }
  const url = params.get('replay');
  if (url) await loadReplay(url);
}

async function loadReplay(url: string): Promise<void> {
  const target = run;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (run === target && !desk.visible && !lodge.visible && phase === 'ready') play(json, url.split('/').pop() ?? url);
  } catch (e) {
    status = `could not load the replay ${url}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** The controls the next tick will see, without using up taps: for sound and effects between ticks. */
function nextControls(): Controls {
  return playback ? playback.p.next : keys.peek();
}

/** Save the run in play (or the last one that moved) as a JSON file: what P does. */
function save(): void {
  const live = recording && recording.recorder.ticks > 0 ? recording : recorded;
  if (!live) {
    toasts.push({ text: 'NOTHING TO SAVE YET', age: 0, color: '#b36b00' });
    return;
  }
  const rec = live.recorder.recording(live.run);
  const stamp = rec.recordedAt.replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(rec)], { type: 'application/json' }));
  a.download = `ride-${stamp}-${rec.expect!.score}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toasts.push({ text: `SAVED ${(rec.ticks / 120).toFixed(1)} s RECORDING`, age: 0, color: '#2a6a9a' });
}

function review(index: number) {
  if (!tape) return;
  const section = run!.course.stretches[0]!.sections[index];
  if (!section) return;
  play(tape, 'section replay');
  if (!playback) return;
  const p = playback.p;
  const approach = choiceSection(p.course) === index ? runIn(p.course, index) : section.x0 - 22;
  while (p.run.bike.x < approach && p.step()) { /* Seek with the original inputs, including respawns. */ }
  reviewEnd = section.x1 + 6;
  camera.snap();
}

/** Watch a recording: its course, its tunables, its controls. Esc goes back to riding. */
function play(json: unknown, name: string, returnTo?: string): void {
  if (canyonReturn || inPhoto || (!playback && phase === 'run' && run?.activity?.kind === 'room')) return;
  trace?.begin('playback');
  // Replacing or restarting a film must not change where Esc or the final frame takes us.
  const origin = playback?.origin;
  returnTo ??= playback?.returnTo;
  // Put the rider's tunables back first: a new playback keeps what it finds as the values to restore when it closes.
  playback?.p.close();
  desk.hide();
  let p: Playback;
  const measure = trace?.mark();
  try {
    p = new Playback(check(json));
  } catch (e) {
    stopPlayback();
    status = `${name}: ${e instanceof Error ? e.message : String(e)}`;
    if (!origin && returnTo) {
      const page = returnTo;
      desk.message('Recording unavailable', status, [['Go back', () => desk.show(page)]]);
    }
    return;
  } finally {
    trace?.stage('run.create', measure);
  }
  stopped = false;
  reviewEnd = undefined;
  playback = { p, name, told: false, returnTo, origin: origin ?? p.rec };
  view.film = p.run.rush && !(returnTo === 'school' && p.rec === playback.origin) ? 'auto' : undefined;
  home.hidden = !!view.film;
  slow = cleanFilm = false;
  keys.clear();
  lodge.hide();
  view.ghost = undefined;
  ghost = undefined;
  racePressure.reset();
  run = p.run;
  watch(run);
  clock.reset();
  phase = 'run';
  if (p.unknown.length) console.warn(`${name}: this build has no tunable ${p.unknown.join(', ')}; skipped`);
}

/** Stop watching and go back to the course you were riding. */
function stopPlayback(): void {
  if (!playback) return;
  const returning = playback.origin === tape;
  const { returnTo, origin } = playback;
  playback.p.close();
  playback = null;
  view.film = undefined;
  home.hidden = false;
  if (returnTo) {
    phase = 'ready';
    run = recording?.run ?? null;
    if (run) watch(run);
    sound.update(null, 0, false);
    const demo = origin.run.activity;
    if (returnTo === 'school' && demo?.kind === 'school') {
      desk.message('Your turn', 'Try the same line with the same bike.', [
        ['Try it now', () => desk.ride(demo)], ['Watch again', () => desk.watch(origin, returnTo)],
        ['Riding school', () => desk.show(returnTo)],
      ]);
    } else desk.show(returnTo);
    return;
  }
  if (returning && (result || recording?.run.activity)) {
    phase = 'over';
    run = recording!.run;
    watch(run);
    sound.update(null, 0, false);
    if (run.activity) activityReceipt(run.activity);
    else {
      const featured = featuredRide(run);
      if (featured) featuredReceipt(featured);
      else lodge.show(lodgeState());
    }
    return;
  }
  if (pending) {
    built = pending;
    pending = null;
  }
  phase = 'ready';
  if (built) {
    status = built.why;
    run = newRun(built);
    if (run.rush) village();
  }
}

/** Where a playback is, and once it ends, whether it came out as recorded. */
function playbackStatus(): string {
  const { p, name } = playback!;
  const head = `REPLAY ${name} · ${raceClock(p.tick * STEP)} / ${raceClock(p.rec.ticks * STEP)} · R restart · Esc back to riding`;
  if (!p.done) return head;
  const diff = differences(p.outcome(), p.rec);
  if (!playback!.told) {
    playback!.told = true;
    if (diff.length) console.warn(`${name} did not replay as recorded:\n${diff.join('\n')}`);
  }
  return `${head} · ${!p.rec.expect ? 'ended' : diff.length ? `DIFFERS from the recording (${diff[0]})` : 'matches the recording bit for bit'}`;
}

function openFile(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = () => {
    const f = input.files?.[0];
    if (f) void readRecording(f);
  };
  input.click();
}

async function readRecording(f: File): Promise<void> {
  const target = run;
  try {
    const text = await f.text();
    if (run === target && !desk.visible) play(JSON.parse(text), f.name);
  } catch (e) {
    status = `${f.name}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** All restart gestures obey the same entry rules, including the tuning panel. */
function restart(): void {
  if (tableTry) return startTablePractice(tableTry.visit, tableTry.goal);
  if (canyonReturn) return startCanyonReturn(canyonReturn.origin);
  const a = !playback && phase === 'run' ? run?.activity : undefined;
  if (inPhoto || a?.kind === 'hardcore' || a?.kind === 'room' || a?.kind === 'league') return;
  if (a && festival) {
    phase = 'over';
    tape = recording!.recorder.recording(run!);
    if (tape.ticks) rememberRace(tape, ghost);
    rememberStyle(run!);
    finishActivity(run!, tape, a);
    return;
  }
  if (a?.kind === 'custom' || a?.kind === 'freeride') {
    stopped = false;
    if (pin) {
      built = pin.built;
      status = built.why;
      recording = pin.ride;
      tape = undefined;
      rewind(recording.recorder.ticks - pin.ticks);
      return;
    }
    built!.initialRuts = run!.rush!.handling.ruts.snapshot();
  }
  const resume = phase === 'run' && !playback && run ? retryReturns.get(run) : undefined;
  start(true);
  if (resume && run?.section !== undefined) retryReturns.set(run, resume);
}

/** Start a run; `force` (the R key) also abandons one in progress. In a playback, R plays it again from the start. */
function start(force = false): void {
  if (canyonReturn) return;
  if (playback) {
    if (force) play(playback.p.rec, playback.name, playback.returnTo);
    return;
  }
  if (phase === 'run' && !force) return;
  if (phase === 'over' && !force && performance.now() - overAt < CARD_LOCK_MS) return;
  if (pending) {
    built = pending;
    status = pending.why;
    pending = null;
  }
  if (!built) return;
  trace?.begin('ride', trailClass(built.course));
  const measure = trace?.mark();
  if (force && params.has('tune') && rebuild) {
    // A slider can set values no course can be built from (a line the reference rider cannot ride): keep the old course and say so.
    try {
      built = rebuild();
    } catch (e) {
      status = `rebuild failed, kept the last course: ${e instanceof Error ? e.message : String(e)}`;
      console.error(e);
    }
  }
  run = newRun(built);
  phase = 'run';
  trace?.stage('ride.start', measure);
}

const GAME_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyM', 'Enter', 'KeyZ', 'KeyX', 'KeyC', 'KeyE', 'KeyB', 'KeyQ', 'KeyT', 'KeyY', 'KeyU', 'KeyH', 'KeyN', 'KeyJ', 'KeyG'];
addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  if (inPhoto || chairOpen) return;
  if (desk.visible) {
    if (tableTry && (e.code === 'KeyR' || e.code === 'Escape')) {
      e.preventDefault();
      if (!e.repeat) {
        if (e.code === 'Escape') tableTry.visit.back();
        else restart();
      }
      return;
    }
    if (e.code === 'KeyR' && !e.repeat && phase === 'over' && !playback) {
      if (canyonReturn) {
        e.preventDefault();
        restart();
        return;
      }
      const row = document.querySelector('dialog[open][data-room=result] .featured-actions');
      const retry = row?.querySelector<HTMLButtonElement>('[data-retry]') ?? row?.querySelector<HTMLButtonElement>('.primary');
      if (retry) {
        e.preventDefault();
        retry.click();
        return;
      }
    }
    if (e.code === 'KeyR' && !e.repeat && !playback && phase === 'over' && run?.activity?.kind === 'living' &&
        document.querySelector('dialog[open][data-room=result]')) {
      e.preventDefault();
      if (run.practice && run.section !== undefined) retrySection(run.activity, run.section);
      else desk.ride(run.activity);
      return;
    }
    return;
  }
  if (phase === 'run' && !playback && run?.activity?.kind === 'room') {
    if (e.code === 'Escape') {
      e.preventDefault();
      return leaveHeat();
    }
    if (roomKey(e) || e.code === 'KeyO' || e.code === 'KeyP' || e.code === 'KeyI') {
      e.preventDefault();
      return;
    }
  }
  if (phase === 'run' && !playback && run?.activity) {
    const a = run.activity;
    if (a.kind === 'custom' || a.kind === 'freeride') {
      if (e.code === 'Enter' || e.code === 'KeyK') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.code === 'Enter') {
          stopped = !stopped;
          if (stopped) sound.update(null, 0, false);
          keys.clear();
          keys.forget();
        } else {
          pin = e.shiftKey ? undefined : { ride: recording!, built: built!, ticks: recording!.recorder.ticks };
          toasts.push({ text: pin ? 'PIN SET · R TO RETURN' : 'PIN CLEARED', age: 0, color: '#2a7a3b' });
        }
        return;
      }
    }
  }
  if ((canyonReturn || tableTry) && ['KeyP', 'KeyO', 'KeyI', 'Backspace'].includes(e.code)) return;
  if (e.code === 'KeyP' && !e.repeat && !playback) return save();
  if (e.code === 'KeyO' && !e.repeat) return openFile();
  if (lodge.visible) return;
  if (playback && view.film && ['KeyF', 'KeyS', 'KeyH'].includes(e.code)) {
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'KeyS') slow = !slow;
    else if (e.code === 'KeyH') cleanFilm = !cleanFilm;
    else view.film = view.film === 'auto' ? 'trackside' : view.film === 'trackside' ? 'chase' : 'auto';
    return;
  }
  if (e.code === 'Backspace' && run?.practice && !playback) {
    e.preventDefault();
    if (!e.repeat) rewind();
    return;
  }
  // Keys on the slider panel and the link back to the dashboard (Tab, then Enter follows it) are theirs, not the game's.
  if ((e.target as Element).closest?.('#tune, #home')) return;
  if ((e.target as Element).closest?.('#riders') && (e.code === 'Space' || e.code === 'Enter')) return;
  if (e.code === 'KeyI' && !playback && phase === 'run' && run?.rush && view.run === run && !e.repeat) {
    e.preventDefault();
    keys.clear();
    sound.update(null, 0, false);
    keys.forget();
    inPhoto = true;
    openPhoto(scene3d, view, () => {
      inPhoto = false;
      keys.clear();
      last = performance.now();
    });
    return;
  }
  if (e.code === 'KeyF' && run?.rush && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (!e.repeat) switchView();
    return;
  }
  if (e.code === 'KeyV' && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (!e.repeat) {
      const kits = [...riderButtons.keys()];
      chooseRider(kits[(kits.indexOf(rider) + 1) % kits.length]!);
    }
    return;
  }
  if (e.code === 'Escape') {
    // Don't let the same key cancel the results dialog we just restored.
    e.preventDefault();
    if (playback) stopPlayback();
    else if (tableTry) tableTry.visit.back();
    else if (exitCanyonReturn()) return;
    else if (reportTrail && run?.activity?.living === reportTrail) backToRepo(reportTrail);
    else if (run && featuredRide(run)) village();
    else if (run?.activity) {
      phase = 'ready';
      openDesk(activityPage(run.activity));
    } else if (run?.rush) village();
    return;
  }
  if ((e.code === 'KeyH' || e.code === 'Digit0') && view.park && !playback && phase !== 'run') {
    pickTrail(e.code === 'Digit0' ? A_LINE_RUSH : HIGH_ROAD);
    if (e.code === 'Digit0') village();
    return;
  }
  // In the park, a number picks a trail on the start or end card.
  const n = /^Digit([1-9])$/.exec(e.code);
  if (n && view.park && !playback && phase !== 'run') {
    const t = view.park.trails[Number(n[1]) - 1];
    if (t) {
      e.preventDefault();
      pickTrail(t);
    }
    return;
  }
  const sprint = run?.rush && (e.code === 'ShiftLeft' || e.code === 'ShiftRight');
  if (!sprint && !GAME_KEYS.includes(e.code)) return;
  e.preventDefault();
  if (!playback) keys.down(e.code);
  sound.unlock();
  if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    prefs.setItem(MUTE_KEY, sound.muted ? '1' : '0');
  } else if (e.code === 'KeyR') {
    if (!e.repeat) restart();
  }
  else if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space' || e.code === 'Enter') start();
});
addEventListener('keyup', (e) => keys.up(e.code));
addEventListener('blur', () => keys.clear());
// Drop a recording on the page to watch it.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (desk.visible || inPhoto || tableTry || (run?.activity?.kind === 'room' && !playback)) return;
  const f = e.dataTransfer?.files[0];
  if (f) void readRecording(f);
});

function resize(): void {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

function switchView(): void {
  helmet = !helmet;
  prefs.setItem(HELMET_KEY, helmet ? '1' : '0');
}

function riding(): boolean {
  return !!run?.rush && !playback && !inPhoto && !desk.visible && !lodge.visible && phase === 'run';
}

let last = performance.now();
function frame(now: number): void {
  trace?.frame();
  // A queued frame can predate initialization or the return from photo mode.
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  const active = riding();
  const attempt = !playback && run?.activity ? comparisonAttempts.get(run.activity) : undefined;
  const table = !playback ? tableTry : undefined;
  const guided = active && !stopped && !view.film ? boardLandmark(run!.activity) : undefined;
  const target = guided && run!.course.stretches[0]!.sections[guided.section];
  const choice = active ? run!.course.trail?.choice : undefined;
  const approach = target && choice && target.x0 <= choice.line.lip && choice.line.lip < target.x1 ? choice.approach : target?.x0;
  const visibleCue = !!target && approach !== undefined && run!.bike.x >= approach - 60 && run!.bike.x <= target.x1;
  landmarkCue.hidden = !visibleCue;
  if (visibleCue && guided) {
    const goal = attempt?.goal;
    const label = `${BOARD_DIAMOND} ${goal ? `Aim for ${BRIDGE_LINES[goal]}` : guided.name}`;
    if (landmarkCue.textContent !== label) landmarkCue.textContent = label;
  }
  view.boardCue = visibleCue;
  view.comparing = !!attempt || !!table;
  const ownSection = active ? run!.section : undefined;
  const practisingChoice = !!choice && ownSection !== undefined && ownSection === choiceSection(run!.course);
  const retryChoice = choice && (practisingChoice || (ownSection === undefined &&
    run!.bike.x >= choice.approach - 20 && run!.bike.x <= choice.line.x1 + 12)) ? choice.line.name : undefined;
  thumbs.show(active, !!run && !run.bike.grounded && run.bike.airTime >= TRICK.minAir, helmet,
    !!run?.course.trail?.track?.natural?.relief, retryChoice, practisingChoice);
  if (plazaRideOut) {
    drawPlazaRideOut(dt);
    requestAnimationFrame(frame);
    return;
  }
  if (run && !inPhoto && !lodge.visible && !desk.visible) {
    const { bike: b, rush } = run;
    const liveRoom = !playback && run.activity?.kind === 'room' && phase === 'run';
    const spectator = liveRoom && roomSpectating(run);
    let finishCard = false;
    let finishReturn = false;
    const slowWhip = view.film === 'auto' && rush && !b.grounded && (Math.abs(rush.whip) > 0.32 || b.jumpTricks.pose);
    const pace = stopped ? 0 : liveRoom ? 1 : view.film ? (slow || slowWhip ? 0.35 : 1) : phase === 'run' ? view.fx.pace(dt) : 1;
    const elapsed = dt * pace;
    let brake = false;
    if (spectator && !roomFrame(run)) {
      leaveHeat();
      requestAnimationFrame(frame);
      return;
    }
    if (phase === 'run' && !spectator) {
      // Fixed-step sim: however the frames fall, each tick is one STEP with that tick's controls, recorded as it goes.
      const ticks = clock.ticks(elapsed);
      for (let i = 0; i < ticks && !run.over; i++) {
        if (playback) {
          if (!playback.p.step()) break;
          if (reviewEnd !== undefined && b.x >= reviewEnd) {
            stopPlayback();
            requestAnimationFrame(frame);
            return;
          }
        } else if (canyonReturn || table) {
          run.step(assist(run, rideInput(thumbs.apply(keys.take())), options));
          if (table) {
            table.ticks++;
            if (run.crashes) break;
            tableSample(run, table.visit.target);
          } else canyonReturn!.ticks++;
        } else {
          const discovered = rush?.secret;
          const line = rush?.completedLine;
          const miss = rush?.failedLine;
          const gates = rush?.gates;
          const input = keys.take();
          recording!.recorder.step(run, assist(run, rush ? rideInput(thumbs.apply(input)) : input, options));
          lap?.tick(run);
          ghost?.step();
          if (rush) racePressure.tick(run, ghost?.run);
          if (rush?.completedLine && line !== rush.completedLine) toasts.push({ text: rush.completedLine.toUpperCase(), age: 0, color: '#2a7a3b' });
          if (rush?.failedLine && miss !== rush.failedLine) toasts.push({ text: `${rush.failedLine.toUpperCase()} · MISSED`, age: 0, color: '#b36b00' });
          if (rush && gates !== rush.gates) toasts.push({ text: `GATE ${rush.gates} / ${GATE_COUNT}`, age: 0, color: '#2a7a3b' });
          if (rush?.secret && !discovered) toasts.push({ text: `${run.course.trail!.secret!.name.toUpperCase()} · FOUND`, age: 0, color: '#2a7a3b' });
        }
      }
      if (liveRoom && !roomFrame(run)) {
        leaveHeat();
        requestAnimationFrame(frame);
        return;
      }
      if (ticks && rush && !playback) vibrateRide(run);
      if (playback) status = playbackStatus();
      brake = !rush && nextControls().brake;
      view.fx.update(elapsed, b, brake, FEEL, run.rivals);
      if (b.impactSeq !== seenImpact) {
        seenImpact = b.impactSeq;
        if (!rush?.wipeout && b.impact >= FEEL.landMin) {
          sound.thud(b.impact, b.surface, !!rush);
          camera.kick(b.impact * FEEL.shakeLanding);
        }
      }
      if (b.landings !== seenLandings && b.last) {
        seenLandings = b.landings;
        const l = b.last;
        if (l.clean && !rush) sound.chime(b.combo);
        const result = rush?.lastSkip ? 'HIGH LINE' : rush?.chain ? 'DRIVE' : 'CLEAN';
        const miss = rush ? rush.lastMiss ?? 'SKETCHY · SPEED LOST' : l.cased ? 'CASED IT' : 'SKETCHY';
        if (miss === 'LANDED FLAT · SPEED LOST') toasts.push({ text: miss, age: 0, color: '#b36b00', landing: 'flat' });
        else toasts.push(l.clean ? { text: `${l.tricks.map((t) => TRICK_LABEL[t]).join(' + ')}${l.tricks.length ? ' · ' : ''}${l.flips ? `${l.flips} FLIP${l.flips > 1 ? 'S' : ''} · ` : ''}${result} +${l.points}`, age: 0, color: '#2a7a3b' } : { text: miss, age: 0, color: '#b36b00' });
        if (rush?.lastBigSend) toasts.push({ text: 'BIG SEND', age: 0, color: '#2a7a3b', landing: 'send' });
      }
      if (run.moves.seq !== seenMoves && run.moves.last) {
        seenMoves = run.moves.seq;
        toasts.push({ text: `${MOVE_LABEL[run.moves.last]} +${MOVES[run.moves.last]}`, age: 0, color: '#2a6a9a' });
      }
      if (run.crashSeq !== seenCrash) {
        seenCrash = run.crashSeq;
        if (rush) {
          toasts.length = 0;
          if (run.practice) toasts.push({ text: `${CRASH_TEXT[run.lastCrash!]} · RETRY`, age: 0, color: '#c33' });
        }
        else toasts.push({ text: `${CRASH_TEXT[run.lastCrash ?? 'head']} · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left`, age: 0, color: '#c33' });
        sound.crash(!!rush);
        camera.kick(FEEL.shakeCrash);
      }
      if (run.over || (table && run.crashes) || playback?.p.done) {
        phase = 'over';
        landmarkCue.hidden = true;
        view.boardCue = false;
        // A finish dialog can skip drawOverlay, leaving the prior frame's HUD behind it.
        if (rush) ctx.clearRect(0, 0, innerWidth, innerHeight);
        overAt = performance.now();
        if (canyonReturn) finishReturn = true;
        else if (!playback && rush) {
          if (liveRoom) {
            roomFinish(run);
            leaveHeat();
            requestAnimationFrame(frame);
            return;
          }
          if (table) {
            finishTablePractice(run, table);
            requestAnimationFrame(frame);
            return;
          }
          if (attempt) {
            keys.clear();
            sound.update(null, 0, false);
            desk.feature('result', comparisonReceipt(run, attempt, (side, goal) => rideComparison(attempt.session, side, goal), bridgeStorage()));
            requestAnimationFrame(frame);
            return;
          }
          tape = recording!.recorder.recording(run);
          rememberRace(tape, ghost);
          rememberStyle(run);
          if (!friend) wearBike(run);
          finishCard = true;
          if (!run.activity) {
            result = passport.finish(run, lap!, tape, options);
            if (result.personalBest) highlight = tape;
            if (!result.exhibition) {
              result.share = !run.dead && tape.ticks <= MAX_GHOST_TICKS;
              result.career = [careerFinish(run, options), rememberJourney(run, tape, rider)].filter(Boolean).join(' · ');
            }
            if (friend) {
              const gap = (tape.ticks - friend.ticks) * STEP;
              result.session = run.dead ? 'Friend challenge · DNF' : `Friend challenge · ${gap === 0 ? 'Dead heat' : `${Math.abs(gap).toFixed(2)} s ${gap < 0 ? 'ahead' : 'behind'}`}`;
            }
            if (entry) {
              const passed = !run.dead && !tape.tuneEvents?.length && !Object.keys(tape.run.tune).length &&
                !Object.keys(tape.course.tune).length && tape.run.at === 2 && entry.passed(run);
              if (passed) prefs.setItem(`trailhead.${entry.kind}`, entry.day);
              const gates = run.event === 'race' ? ` · ${rush.gates}/${GATE_COUNT} gates` : '';
              result.session = `${entry.title} · ${passed ? 'Complete' : entry.goal}${gates}`;
            } else if (drill !== undefined) result.session = `Section practice · ${run.course.stretches[0]!.sections[drill]!.label}`;
            else if (run.party) result.session = 'Party lap · Crew back at the village';
            for (const id of result.unlocked) addRiderButton(id);
            keys.clear();
          }
        } else if (playback && (playback.returnTo || playback.origin === tape)) {
          stopPlayback();
          requestAnimationFrame(frame);
          return;
        }
        if (!playback && !run.rush && run.score > best) {
          best = run.score;
          prefs.setItem(BEST_KEY, String(best));
        }
      }
    }
    const speed = b.speed;
    if (phase === 'run' && !stopped && !spectator) sound.update(run, speed, brake,
      rush && scene3d.course === run.course ? scene3d.rushTrees : undefined, view.film ? undefined : view.fx, view.ghost);
    else sound.update(null, 0, false);
    camera.follow(dt);
    // Keep landing trauma, but lose the ground buzz as soon as the tyres lift.
    const buzz = !rush ? speed : b.grounded && !rush.wipeout && phase === 'run' ? speed * (1 + rush.rough + 0.6 * rush.slip) : 0;
    const shake = camera.shake(buzz);
    view.shakeX = shake.x;
    view.shakeY = shake.y;
    view.time += elapsed;
    for (const t of toasts) t.age += dt;
    while (toasts.length && toasts[0]!.age > 1.6) toasts.shift();
    view.W = innerWidth;
    view.H = innerHeight;
    view.run = run;
    view.best = best;
    view.status = status;
    view.phase = phase;
    view.spectator = spectator;
    view.helmet = !!rush && helmet && !view.film && !spectator;
    view.slow = pace < 1;
    view.cleanFilm = cleanFilm;
    view.objective = stopped ? 'Stopped · K pin here · Shift+K clear · R return · Enter resume' :
      run.activity ? activityHint(run, run.activity) :
      friend ? `Friend ghost · ${raceClock(friend.ticks * STEP)}` : entry?.goal;
    if (!playback && phase === 'run' && (!view.objective || run.activity?.kind === 'living')) {
      const cue = table ? tableCue(run, table.visit.target, table.goal) : rideCue(run, ghost?.run);
      if (cue) view.objective = touchWords(cue);
    }
    view.replay = !!playback;
    view.racePressure = racePressure;
    view.untimed = !!canyonReturn;
    view.assisted = !playback && !run?.activity?.living?.descent && (options.line || options.brake || options.landing);
    if (scene3d.course !== run.course) loadScene(run.course);
    renderScene();
    if (finishReturn) {
      canyonArrival(run);
      requestAnimationFrame(frame);
      return;
    }
    if (finishCard) {
      capturePress(scene3d, view);
      pressFinish(run, !!result?.personalBest);
      if (run.activity) finishActivity(run, tape!, run.activity);
      else {
        result!.press = hasPress();
        const featured = featuredRide(run);
        if ((featured === 'meadow-run' || featured === 'a-line-rush') && fullFeaturedFinish(run)) {
          plazaArrival({ id: featured, origin: run });
        } else if (featured) featuredReceipt(featured);
        else lodge.show(lodgeState());
      }
      requestAnimationFrame(frame);
      return;
    }
    if (!playback && !liveRoom && !canyonReturn && !table && !stopped && phase === 'run' && rush) photograph(run);
    drawOverlay(view);
    // The trail chooser fills the start and end cards: no names floating over it.
    if (!spectator && !view.film && (!view.park || phase === 'run')) scene3d.drawLabels(ctx);
  }
  requestAnimationFrame(frame);
}

// Read-only handle for headless checks.
// Headless checks: the run, the 3D scene, the recording so far, and a way to watch a recording.
Object.assign(window, {
  __ride: {
    get run() { return run; },
    get scene3d() { return scene3d; },
    get playback() { return playback?.p ?? null; },
    recording: () => {
      const r = recording && recording.recorder.ticks > 0 ? recording : recorded;
      return r ? r.recorder.recording(r.run) : null;
    },
    play: (rec: unknown, name = 'recording') => play(rec, name),
    /** What the game is saying on screen right now (crashes, landings, saves), newest last. */
    get toasts() { return toasts.map((t) => t.text); },
    /** Physics ticks in the run in play; the untimed return is not recorded. */
    get ticks() { return tableTry?.ticks ?? canyonReturn?.ticks ?? recording?.recorder.ticks ?? 0; },
    /** Ride a recording's course from its start point, on the keyboard: the playtest presses the recording's keys. */
    ride: (json: unknown) => {
      const rec = check(json);
      const plan = keyPlan(rec);
      if ('reason' in plan) throw new Error(`cannot ride this recording from the keyboard: ${plan.reason}`);
      stopPlayback();
      leaveRepoReport();
      lodge.hide();
      entry = undefined;
      drill = rec.run.section;
      desk.hide();
      festival = friend = undefined;
      options = { ...DEFAULT_RIDE, difficulty: rec.course.difficulty ?? 'simulation', condition: rec.run.condition ?? 'bluebird',
        practice: rec.run.practice ?? false, party: rec.run.party, event: rec.run.event, setup: rec.run.setup };
      pending = null;
      // A park trail's recording names its trail (`check` has made sure it is one); anything else rides the repos it was built from.
      const t = trailById(rec.course.trail);
      const ride = rec.run.activity ? { course: activityCourse(rec.run.activity), ...rec.course, why: rec.source } : t ? makeTrail(t) : make(rec.course.views, rec.course.now, rec.source);
      built = { ...ride, at: rec.run.at, speed: rec.run.speed, initialRuts: rec.run.initialRuts };
      rebuild = null;
      status = built.why;
      run = newRun(built);
      phase = 'ready';
    },
  },
});
const thumbs = mountThumbs(keys, restart, () => {
  if (tableTry) return tableTry.visit.back();
  if (exitCanyonReturn()) return;
  if (run?.activity?.kind === 'room') return leaveHeat();
  if (!playback && reportTrail && run?.activity?.living === reportTrail) return backToRepo(reportTrail);
  if (run && featuredRide(run)) return village();
  if (run?.activity) { phase = 'ready'; openDesk(activityPage(run.activity)); }
  else village();
}, switchView, () => {
  if (!riding() || run?.activity?.kind !== 'living') return;
  const section = choiceSection(run.course);
  if (section !== undefined) retrySection(run.activity, section);
});
trace?.stage('app.init', initAt);
const initialLoadAt = trace?.mark();
void load();
trace?.stage('app.load.sync', initialLoadAt);
requestAnimationFrame(frame);

/** `localStorage` where the browser allows it: GitHub's call count and the trail conditions' cache, shared with the dashboard. */
function storage(): StorageLike | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

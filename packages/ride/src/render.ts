import { RATING_NAME, sectionAt, signText, stretchAt, type Stretch } from './course.ts';
import { stretchConditionText } from './trail-condition.ts';
import { lineStrength, type Fx } from './fx.ts';
import type { TrickId } from './tricks.ts';
import { CRASH_TEXT, type Run } from './run.ts';
import type { Trail } from './park.ts';
import { drawEffects } from './effects.ts';
import { localName } from './locals.ts';
import { isContest } from './activity.ts';
import { raceClock } from './mountain.ts';
import { isHairpin } from './plan.ts';
import { hasRideTouch, touchWords } from './thumbs.ts';
import type { RacePressure } from './race-pressure.ts';

export interface View {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  run: Run;
  best: number;
  status: string;
  toasts: { text: string; age: number; color: string; landing?: 'flat' | 'send' }[];
  phase: 'ready' | 'run' | 'over';
  /** Screen shake offset (px) and a clock (s), both presentation only. */
  shakeX: number;
  shakeY: number;
  time: number;
  fx: Fx;
  helmet?: boolean;
  ghost?: Run | null;
  racePressure?: RacePressure;
  replay?: boolean;
  film?: 'auto' | 'trackside' | 'chase';
  slow?: boolean;
  cleanFilm?: boolean;
  objective?: string;
  boardCue?: boolean;
  comparing?: boolean;
  spectator?: boolean;
  assisted?: boolean;
  untimed?: boolean;
  /** In the bike park: the trails the number keys pick on the start and end cards, and the one being ridden. */
  park?: { trails: readonly Trail[]; current: string } | null;
}

/** A trail rating's colour: green circle, blue square, black diamond, double black diamond, orange pro line. */
export const RATING_COLOR: Record<Stretch['rating'], string> = { green: '#2a9a4b', blue: '#2a6ad0', black: '#111', 'double-black': '#111', pro: '#e0701a' };

/** Draw a rating's mark centred at (cx, cy), `r` its half size. */
export function ratingMark(ctx: CanvasRenderingContext2D, rating: Stretch['rating'], cx: number, cy: number, r: number): void {
  ctx.fillStyle = RATING_COLOR[rating];
  ctx.beginPath();
  const diamond = (x: number) => {
    ctx.moveTo(x, cy - r * 1.3);
    ctx.lineTo(x + r * 1.3, cy);
    ctx.lineTo(x, cy + r * 1.3);
    ctx.lineTo(x - r * 1.3, cy);
    ctx.closePath();
  };
  if (rating === 'green') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (rating === 'blue') ctx.rect(cx - r, cy - r, 2 * r, 2 * r);
  else if (rating === 'black') diamond(cx);
  else if (rating === 'double-black') {
    diamond(cx - r * 0.75);
    diamond(cx + r * 1.95);
  } else ctx.ellipse(cx + r * 0.6, cy, r * 1.6, r, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** HUD only, on a cleared canvas, for a renderer that draws the world itself (the 3D view). */
export function drawOverlay(v: View): void {
  v.ctx.clearRect(0, 0, v.W, v.H);
  if (v.spectator) {
    const { ctx, W, H } = v;
    ctx.fillStyle = '#101c27db';
    ctx.fillRect(0, H - 45, W, 45);
    ctx.textAlign = 'center';
    ctx.font = 'bold 14px system-ui';
    ctx.fillStyle = '#fffbed';
    ctx.fillText(v.objective ?? 'Trackside · Esc back to room', W / 2, H - 17, W - 24);
    return;
  }
  if (v.run.rush && !v.film) drawEffects(v);
  if (v.run.rush) {
    drawRush(v);
    return;
  }
  const trail = v.run.course.stretches[0]?.trail;
  if (trail && !trail.real) {
    drawHighRoad(v);
    return;
  }
  drawAirHint(v);
  drawHud(v);
}

const quiet = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)');

/** Brush flicks travel out from the vanishing point, leaving the central
 * half of the image clear. Compression briefly broadens them into a burst. */
function kineticInk({ ctx, W, H, run, fx, helmet }: View, speed: number): void {
  if (quiet && quiet.matches) return;
  const rush = run.rush!;
  const pace = Math.min(1, lineStrength(speed) * (1 + .3 * fx.pressure + .45 * fx.surge) + .38 * rush.sprint);
  const hit = Math.min(1, Math.max(0, (fx.squash - .045) * 4));
  if (!pace && !hit) return;
  const focus = W * (.5 - .08 * rush.carve);
  const horizon = H * (helmet ? .49 : .42);
  const frame = Math.floor(run.bike.time * 12);
  const power = Math.max(pace, hit);
  ctx.save();
  ctx.globalAlpha = .22 * pace + .64 * hit;
  for (let layer = 0; layer < 2; layer++) {
    ctx.fillStyle = layer === 0 ? '#151c30' : hit > .35 ? '#ffcd63' : '#fff6d9';
    ctx.beginPath();
    for (let i = layer; i < 42; i += 2) {
      const right = (i & 2) !== 0;
      const y = H * ((.618034 * i + frame * .011) % 1);
      const t = (i * .371 + frame * .17) % 1;
      const length = (.07 + .26 * t) * power + .12 * hit;
      const start = 1.08 - (1 - t) * .2;
      const dx = right ? W - focus : -focus;
      const dy = y - horizon;
      const width = (.6 + 2.4 * t + 7 * hit) * Math.min(1.4, H / 660);
      ctx.moveTo(focus + dx * start, horizon + dy * start - width);
      ctx.lineTo(focus + dx * (start - length), horizon + dy * (start - length));
      ctx.lineTo(focus + dx * start, horizon + dy * start + width);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.restore();
}

/** Cut the outside corners square with the screen, slash the inside edge. */
function racePanel(ctx: CanvasRenderingContext2D, left: number, right: number, slant: number) {
  ctx.beginPath();
  ctx.moveTo(left, 12);
  ctx.lineTo(right, 12);
  ctx.lineTo(right - Math.max(0, slant), 81);
  ctx.lineTo(left - Math.min(0, slant), 81);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#ffab43';
  ctx.fillRect(left, 12, right - left, 3);
  ctx.fillStyle = '#fff4dd24';
  for (let x = slant > 0 ? right - 34 : left; x < (slant > 0 ? right : left + 34); x += 6) {
    ctx.fillRect(x, 76, 3, 5);
  }
  ctx.restore();
}

/** Read the survey at the current position, including after rewinding or starting a section. */
function drawHairpin({ ctx, W, run, boardCue }: View, banner: boolean): number | undefined {
  const { turns } = run.course.plan;
  const x = run.bike.x;
  let lo = 0, hi = turns.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (turns[mid]!.x1 <= x) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < turns.length; i++) {
    const turn = turns[i]!;
    const distance = turn.x0 - x;
    if (distance > 45 || turn.x0 >= run.finishX) return;
    if (!isHairpin(turn)) continue;
    // Never call for braking into the next switchback while still carving this one.
    if (distance <= 0) return;
    const right = turn.to > turn.from;
    const width = Math.min(312, W - 24);
    const left = (W - width) / 2;
    const top = left >= 188 ? 26 : (banner ? 121 : 89) + (boardCue ? 26 : 0);
    ctx.save();
    ctx.fillStyle = '#151c30';
    ctx.fillRect(left, top, width, 40);
    ctx.fillStyle = '#ffab43';
    ctx.fillRect(left, top, 40, 40);
    ctx.fillRect(left + width - 80, top, 80, 40);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fffdf4';
    ctx.font = 'italic 900 16px system-ui';
    ctx.fillText(`${right ? 'RIGHT' : 'LEFT'} HAIRPIN · ${Math.ceil(distance)} m`, W / 2 - 20, top + 26, width - 132);
    ctx.fillStyle = '#151c30';
    ctx.font = '900 14px system-ui';
    ctx.fillText(touchWords('S BRAKE'), left + width - 40, top + 25);
    // Mirror the same hairpin sign for either hand.
    ctx.translate(left + 20, top + 20);
    ctx.scale(right ? 1 : -1, 1);
    ctx.beginPath();
    ctx.moveTo(-10, 12);
    ctx.lineTo(-10, -2);
    ctx.arc(0, -2, 10, Math.PI, 2 * Math.PI);
    ctx.lineTo(10, 4);
    ctx.lineTo(15, 4);
    ctx.lineTo(8, 13);
    ctx.lineTo(1, 4);
    ctx.lineTo(6, 4);
    ctx.arc(0, -2, 6, 0, Math.PI, true);
    ctx.lineTo(-6, 12);
    ctx.fill();
    ctx.restore();
    return top + 40;
  }
}

function drawRush(v: View): void {
  const { ctx, W, H, run, phase } = v;
  const rush = run.rush!;
  const b = run.bike;
  const field = run.rivals.length + 1;
  const ink = '#151c30';
  const orange = '#ffab43';
  const speed = rush.wipeout || run.dead ? 0 : b.speed;
  if (v.film && phase === 'run') {
    if (v.cleanFilm) return;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#101c27db';
    ctx.fillRect(0, 0, W, 36);
    ctx.fillRect(0, H - 36, W, 36);
    ctx.fillStyle = '#fffdf4';
    ctx.font = 'italic 900 14px system-ui';
    ctx.fillText(`FILM   /   ${v.film.toUpperCase()}   /   ${v.slow ? '0.35×' : '1×'}   /   ${raceClock(b.time)}`, W / 2, 23, W - 20);
    ctx.font = 'bold 12px system-ui';
    ctx.fillText('F Camera    S Slow motion    H Hide    R Restart    Esc Exit', W / 2, H - 14, W - 20);
    return;
  }
  if (v.untimed) {
    const toast = v.toasts.at(-1);
    const cue = toast?.text.endsWith(' · RETRY') ? toast.text : v.objective ?? 'Follow the river to the orange chair';
    ctx.fillStyle = ink;
    ctx.fillRect(W / 2 - 143, 12, 286, 56);
    ctx.textAlign = 'center';
    ctx.font = 'italic 900 16px system-ui';
    ctx.fillStyle = orange;
    ctx.fillText('RIVERSIDE RETURN · UNTIMED', W / 2, 34, Math.min(W - 30, 266));
    ctx.font = 'bold 13px system-ui';
    ctx.fillStyle = '#fffdf4';
    ctx.fillText(cue, W / 2, 54, Math.min(W - 30, 266));
    return;
  }
  if (phase === 'run') kineticInk(v, speed);
  const cut = Math.max(0, Math.min(14, (W - 329) / 2));
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  racePanel(ctx, 12, 166 + cut, cut);
  ctx.fillStyle = '#fffdf4';
  ctx.font = 'italic 900 23px system-ui';
  ctx.fillText(String(Math.round(speed * 3.6)), 22, 40, 43);
  ctx.font = 'bold 12px system-ui';
  ctx.fillText('km/h', 67, 39);
  ctx.fillStyle = orange;
  ctx.font = 'bold 13px system-ui';
  const kind = run.activity?.kind;
  const demo = v.replay && kind === 'school';
  ctx.fillText(demo ? 'COACH' : v.replay ? 'REPLAY' : kind === 'room' ? 'LIVE' : run.party ? 'CREW' : field === 1 ? 'SOLO' : `${run.rank} / ${field}`, 114, 39, 44);
  ctx.font = 'bold 11px system-ui';
  ctx.fillText(run.flow.links >= 5 ? `×${run.flow.links} ${run.flow.last}` : 'FLOW', 22, 54, 51);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < run.flow.links ? (run.flow.level === 1 ? '#4af7ff' : orange) : '#456068';
    ctx.fillRect(76 + i * 16, 46, 13, 8);
  }
  ctx.fillStyle = rush.sprint ? '#fffdf4' : orange;
  ctx.fillText('SPRINT', 22, 69);
  ctx.fillStyle = '#456068';
  ctx.fillRect(76, 61, 77, 8);
  ctx.fillStyle = rush.sprint ? '#ffdc73' : orange;
  ctx.fillRect(76, 61, 77 * rush.stamina, 8);
  if (b.ext < 0 && !rush.wipeout) {
    ctx.fillStyle = '#4af7ff';
    ctx.fillRect(22, 74, 132 * -b.ext / b.tuning.pumpDepth, 4);
  }
  ctx.fillStyle = ink;
  racePanel(ctx, W - 155 - cut, W - 12, -cut);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#fffdf4';
  ctx.font = 'bold 17px system-ui';
  const style = kind && isContest(kind);
  const free = kind === 'freeride' || kind === 'custom';
  const heat = run.activity?.league;
  const transfer = heat?.format === 'enduro' && heat.round % 2 === 1;
  ctx.fillText(v.comparing ? 'SECTION' : transfer ? 'TRANSFER' : free ? kind === 'custom' ? 'TEST RIDE' : 'FREERIDE' :
    style ? `${run.freestyle.total} style` : raceClock(b.time), W - 22, 36, 124);
  ctx.font = 'bold 12px system-ui';
  ctx.fillText(free ? 'Enter · stop / ride' : style ? 'Mix tricks · ride out' : run.practice ? 'Practice · ∞ retries' : run.party ? 'Party lap · ∞ retries' :
    `${run.score} ${run.score === 1 ? 'pt' : 'pts'} · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'}`, W - 22, 54, 124);
  ctx.fillStyle = orange;
  const distance = `${Math.max(0, Math.round(run.finishX - b.x))} m`;
  ctx.fillText(demo ? 'ESC · YOUR TURN' : v.replay ? 'ESC · EXIT REPLAY' : free ? 'K PIN · R RETRY' :
    run.practice ? v.comparing || run.course.trail?.choice ? `UNRANKED · ${distance}` : 'BACKSPACE · −3 s' :
    `${v.assisted ? 'ASSIST · ' : ''}${rush.skips ? `${rush.skips} HIGH · ` : ''}${distance}`, W - 22, 71, 124);

  const section = run.section === undefined ? undefined : run.course.stretches[0]!.sections[run.section];
  const banner = section && !run.course.trail?.choice && !v.boardCue && !(v.comparing && v.objective)
    ? `${b.x < section.x0 ? 'Run-in' : 'Practice'} · ${section.label} · ${distance}`
    : v.objective;
  const bannerTop = v.boardCue ? 115 : 89;
  if (banner) {
    ctx.textAlign = 'center';
    const width = Math.min(W - 30, ctx.measureText(banner).width + 24);
    ctx.fillStyle = ink;
    ctx.fillRect((W - width) / 2, bannerTop, width, 24);
    ctx.fillStyle = '#fffdf4';
    ctx.fillText(banner, W / 2, bannerTop + 16, width - 12);
  }
  const hairpin = phase === 'run' && run.course.trail?.track?.natural && !rush.wipeout && !run.dead
    ? drawHairpin(v, !!banner) : undefined;
  const scale = (W - 48) / run.course.ground.length;
  ctx.fillStyle = ink;
  ctx.fillRect(24, H - 40, W - 48, 6);
  ctx.fillStyle = orange;
  for (const f of run.course.features) if (f.kind === 'whoops') ctx.fillRect(24 + f.x0 * scale, H - 40, (f.x1 - f.x0) * scale, 6);
  if (section) {
    ctx.fillStyle = '#4af7ff';
    ctx.fillRect(24 + section.x0 * scale, H - 40, (run.finishX - section.x0) * scale, 6);
  }
  let nearest: Run['rivals'][number] | undefined;
  for (const r of run.rivals) {
    ctx.fillStyle = `hsl(${r.hue} 80% 65%)`;
    ctx.fillRect(22 + r.x * scale, H - 45, 4, 16);
    if (!r.run.over && r.x > b.x && (!nearest || r.x < nearest.x)) nearest = r;
  }
  // Share the existing bottom timing strip, below all riding and braking cues.
  const pressure = phase === 'run' && !v.replay && !v.spectator && !rush.wipeout &&
    v.racePressure?.run === run && v.racePressure.ghost === (v.ghost ?? undefined) ? v.racePressure : undefined;
  const leftWidth = Math.min(140, Math.floor((W - 32) * .43));
  const shared = pressure?.cue && pressure.result && !pressure.pass;
  if (pressure && (shared || pressure.lead)) {
    ctx.font = 'bold 12px system-ui';
    ctx.fillStyle = ink;
    ctx.fillRect(12, H - 26, leftWidth, 22);
    ctx.fillStyle = (shared ? (pressure.sector ?? pressure.split ?? 0) > 0 : pressure.pass < 0) ? orange : '#4af7ff';
    ctx.textAlign = 'left';
    ctx.fillText(shared ? pressure.result : pressure.lead, 18, H - 11, leftWidth - 12);
  } else if (nearest && phase === 'run') {
    ctx.font = 'bold 12px system-ui';
    ctx.fillStyle = ink;
    const width = pressure ? leftWidth : 140;
    ctx.fillRect(22, H - 26, width, 22);
    ctx.fillStyle = `hsl(${nearest.hue} 95% 80%)`;
    ctx.textAlign = 'left';
    ctx.fillText(`${localName(nearest.name)}  +${(nearest.x - b.x).toFixed(1)} m`, 30, H - 11, width - 16);
  }
  if (pressure && (pressure.cue || pressure.result)) {
    // Leave room for the dashboard link (icon only on compact screens).
    const right = W - (W <= 640 ? 56 : 184);
    const width = Math.min(244, right - (nearest || shared || pressure.lead ? leftWidth + 28 : 12));
    ctx.fillStyle = ink;
    ctx.fillRect(right - width, H - 26, width, 22);
    ctx.font = 'bold 12px system-ui';
    ctx.textAlign = 'right';
    ctx.fillStyle = pressure.cue || (pressure.sector ?? pressure.split ?? 0) > 0 ? orange : '#4af7ff';
    ctx.fillText(pressure.cue || pressure.result, right - 6, H - 11, width - 12);
  }
  if (v.ghost) {
    ctx.fillStyle = '#4af7ff';
    ctx.fillRect(21 + v.ghost.bike.x * scale, H - 49, 6, 15);
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(20 + b.x * scale, H - 48, 8, 22);
  const x = W / 2;
  ctx.textAlign = 'center';
  if (phase === 'run') {
    const landing = rush.wipeout ? undefined : v.toasts.findLast(t => t.landing && t.age < 1.1);
    const landingTop = Math.max(bannerTop + (banner ? 30 : 0), (hairpin ?? 0) + 6);
    const touchControls = !v.replay && hasRideTouch();
    const compact = touchControls && W < 540;
    // Stack cues above the riding area on narrow screens; on wider touch
    // screens the bottom cue fits between the two control clusters.
    const cueTop = compact ? landingTop + (landing ? 34 : 0) : H - 86;
    if (landing) {
      ctx.font = 'italic 900 16px system-ui';
      const width = Math.min(W - 24, ctx.measureText(landing.text).width + 24);
      ctx.fillStyle = landing.landing === 'flat' ? '#b73126' : ink;
      ctx.fillRect(x - width / 2, landingTop, width, 28);
      ctx.fillStyle = landing.landing === 'flat' ? '#fffdf4' : orange;
      ctx.fillText(landing.text, x, landingTop + 19, width - 16);
    }
    const toast = v.toasts.findLast(t => !t.landing);
    const action = b.landingPending ? null : rush.takeoff;
    const sliding = b.grounded && rush.slip > 0.2;
    const brakeTurn = rush.brakeTurn;
    const handling = rush.handling.label;
    const handlingCue = landing?.landing === 'send' && handling === 'BOTTOM OUT' ? null : handling;
    let text = run.freestyle.hud || handlingCue || action || (toast && toast.age < 1.1 ? toast.text : null);
    if (b.manualing || rush.handling.balance) {
      const balance = rush.handling.balance;
      ctx.fillStyle = ink;
      const balanceTop = cueTop + (compact ? 40 : -20);
      ctx.fillRect(x - 58, balanceTop, 116, 8);
      ctx.fillStyle = Math.abs(balance) > .8 ? '#ff754c' : '#4af7ff';
      ctx.fillRect(x + 54 * balance - 3, balanceTop - 3, 6, 14);
    }
    if (!text && Math.abs(rush.drive) > 0.35) text = rush.drive < 0 ? 'BUCKED' : 'PUMP';
    if (!text && b.manualing && rush.weight < -0.5) text = 'MANUAL';
    if (!text && rush.activeLine) text = rush.activeLine.toUpperCase();
    if (rush.wipeout) {
      const cause = CRASH_TEXT[run.lastCrash!];
      text = run.lives ? `${cause}  /  REJOIN IN ${rush.wipeout.toFixed(1)} s` : cause;
    } else if (brakeTurn) {
      text = brakeTurn;
    } else if (sliding) {
      text = Math.abs(rush.drift) > 0.12 ? (rush.drift > 0 ? 'REAR SLIDING RIGHT' : 'REAR SLIDING LEFT') : 'LOSING GRIP';
    }
    if (text) {
      text = touchWords(text);
      ctx.font = 'italic 900 16px system-ui';
      const width = Math.min(W - (touchControls && !compact ? 328 : 32), ctx.measureText(text).width + 24);
      const warning = sliding || rush.wipeout > 0 || text === 'BUCKED';
      const success = action ? action !== 'ROLL' : toast?.color === '#2a7a3b';
      const left = x - width / 2, right = x + width / 2, top = cueTop;
      ctx.fillStyle = ink;
      ctx.fillRect(left - 3, top + 4, width + 6, 29);
      ctx.fillStyle = brakeTurn ? '#4af7ff' : warning ? '#b73126' : success ? orange : ink;
      ctx.beginPath();
      ctx.moveTo(left + 1, top);
      ctx.lineTo(right + 9, top);
      ctx.lineTo(right - 1, top + 30);
      ctx.lineTo(left - 9, top + 30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = brakeTurn || (!warning && success) ? ink : '#fff';
      ctx.fillText(text, x, top + 22, width - 16);
      if (sliding && !rush.wipeout) {
        ctx.fillStyle = orange;
        ctx.fillRect(x - width / 2, top + 27, width * rush.slip, 3);
      }
    }
    return;
  }
  const ready = phase === 'ready';
  const width = Math.min(474, W - 28);
  const y = Math.max(88, H * 0.24 - 50);
  ctx.fillStyle = ink;
  ctx.fillRect(x - width / 2, y, width, 178);
  ctx.fillStyle = orange;
  ctx.fillRect(x - width / 2, y, width, 4);
  ctx.font = 'italic 900 26px system-ui';
  ctx.fillText(v.replay ? 'REPLAY ENDED' : ready ? run.course.trail!.name.toUpperCase() : run.dead ? 'WIPED OUT' : run.rank === 1 ? 'YOU WON' : `FINISHED ${run.rank} / ${field}`, x, y + 38, width - 24);
  ctx.fillStyle = '#fffdf4';
  ctx.font = 'bold 15px system-ui';
  ctx.fillText(ready ? 'A/D steer   ·   Hold Shift to sprint   ·   S brake' : `${raceClock(b.time)} · ${rush.skips} high lines · ${run.score} pts`, x, y + 65, width - 24);
  ctx.font = '14px system-ui';
  ctx.fillText(ready ? 'Hold Space to tuck and recover. Release on gold to pump.' : `${b.clean} clean · ${b.sketchy} sketchy · ${run.crashes} crashes`, x, y + 87, width - 24);
  ctx.fillText(ready ? 'Release up the ramp to jump. Hold over the crest to scrub.' : run.dead ? CRASH_TEXT[run.lastCrash!] : `${b.flips} flips · ${run.lives} ${run.lives === 1 ? 'life' : 'lives'} left`, x, y + 107, width - 24);
  ctx.fillText(`← manual / nose up   ·   → nose down   ·   F ${v.helmet ? 'chase' : 'helmet'} cam`, x, y + 127, width - 24);
  ctx.fillStyle = orange;
  ctx.font = 'bold 14px system-ui';
  ctx.fillText(v.replay ? 'R replay again   /   Esc back to riding' : 'Space to ride   /   Esc bike park', x, y + 158, width - 24);
}

function drawHighRoad(v: View): void {
  const { ctx, W, H, run, phase } = v;
  const b = run.bike;
  const count = run.moves.count.highline;
  const x = W / 2;
  const w = Math.min(510, W - 16);
  const riding = phase === 'run';
  const y = riding ? 16 : 32;
  ctx.fillStyle = '#fffdf4ef';
  ctx.fillRect(x - w / 2, y, w, 98);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#203934';
  ctx.font = 'bold 15px system-ui';
  ctx.fillText(`HIGH ROAD    /    ${count} of 3 clean    /    ${b.time.toFixed(2)} s`, x, y + 23, w - 16);
  let title = 'Hop onto all three decks';
  let hint = 'Space to start · Hold to load, release to hop · R retries';
  if (riding) {
    const fork = run.course.features.find(f => f.kind === 'fork' && f.x1 > b.x);
    const z = fork?.zone;
    title = 'Ride to the finish';
    hint = 'R to retry';
    if (z) {
      const d = z.x0 - b.x;
      const lead = d / Math.max(1, b.speed);
      if (d > 0) {
        title = lead > 1.2 ? 'Deck ahead' : lead > 0.24 ? 'Hold Space' : 'Release now!';
        hint = `${Math.ceil(d)} m to deck · release just before the edge`;
        ctx.fillStyle = '#ddd9c9';
        ctx.fillRect(x - w / 2, y + 94, w, 4);
        ctx.fillStyle = lead <= 0.24 ? '#c34b1d' : '#197651';
        ctx.fillRect(x - w / 2, y + 94, w * Math.max(0, 1 - lead / 1.2), 4);
      } else {
        title = b.surface === 'wood' ? 'High line!' : b.x >= z.x1 ? 'Land clean' : 'Ride it out';
        hint = 'Stay on the deck and stick the drop';
        if (b.x > z.x0 + 8 && b.x < z.x1 && b.grounded && b.surface !== 'wood') {
          title = 'Low line';
          hint = 'Try releasing closer to the edge · R to retry';
        }
      }
    }
    const toast = v.toasts.at(-1);
    if (toast && toast.age < 1 && (toast.text.startsWith('HIGH LINE') || toast.text.includes('left'))) title = toast.text;
  } else {
    if (phase === 'over') {
      title = run.dead ? 'Wipeout' : count === 3 ? 'All three clean!' : `${3 - count} missed · try again`;
      hint = 'R to retry · 1–9 to switch trails';
    }
    if (v.park) drawTrailChooser(v, v.park, Math.max(146, H * 0.32));
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#203934';
  ctx.font = 'bold 23px system-ui';
  ctx.fillText(title, x, y + 55, w - 16);
  ctx.font = '14px system-ui';
  ctx.fillText(hint, x, y + 81, w - 16);
}

export const LABEL: Partial<Record<string, [string, string]>> = {
  kicker: ['JUMP', '#e8a33d'],
  drop: ['DROP', '#7a4bd1'],
  bigdrop: ['BIG DROP', '#7a4bd1'],
  gap: ['GAP', '#d33'],
  double: ['DOUBLE', '#d33'],
  berm: ['BERM', '#2a7a3b'],
  skinny: ['SKINNY', '#a0622c'],
  bridge: ['BRIDGE', '#a0622c'],
  logs: ['LOGS', '#6b4a2a'],
  whoops: ['WHOOPS', '#2a6a9a'],
  steep: ['DROP IN', '#7a4bd1'],
  slab: ['SLAB', '#5d5d66'],
  table: ['TABLE', '#e8a33d'],
  stepup: ['STEP-UP', '#e8a33d'],
  stepdown: ['STEP-DOWN', '#7a4bd1'],
  rockroll: ['ROCK ROLL', '#5d5d66'],
  wallride: ['WALLRIDE', '#a0622c'],
  manual: ['MANUAL', '#2a6a9a'],
  fork: ['FORK: HOP HIGH', '#d33'],
};

/** In the air: what to press, and a warning when a trick must be finished or released now. */
function drawAirHint(v: View): void {
  const b = v.run.bike;
  if (v.phase === 'over' || b.grounded || b.crashed) return;
  const { ctx, W, H } = v;
  ctx.textAlign = 'center';
  const ttl = b.timeToLand;
  if (b.jumpTricks.risky && ttl !== null && ttl < 0.7) {
    ctx.fillStyle = '#c33';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(b.jumpTricks.pose?.id && ['whip', 'barspin', 'kick'].includes(b.jumpTricks.pose.id) ? 'FINISH IT' : 'LET GO', W / 2, H * 0.78);
    return;
  }
  ctx.fillStyle = '#222a';
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('tricks: Z whip · X barspin · C can-can · ↑ no-hander · ↓ tabletop · Space superman · ← → flip · let go before you land', W / 2, H - 14);
}

function drawHud(v: View): void {
  const { ctx, W, H, run } = v;
  const b = run.bike;
  // A light panel under the score block: the 3D scene behind it can be dark green.
  ctx.fillStyle = '#ffffffc0';
  ctx.fillRect(8, 8, 232, 66);
  ctx.fillStyle = '#222';
  ctx.textAlign = 'left';
  ctx.font = '600 22px system-ui, sans-serif';
  ctx.fillText(String(run.score), 16, 32);
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillText(`${b.speed.toFixed(0)} m/s · x${b.multiplier.toFixed(1)} · best ${v.best}`, 16, 50);
  ctx.fillText(`${'♥'.repeat(run.lives)}${'♡'.repeat(Math.max(0, 3 - run.lives))} · flow ${Math.round(b.flow * 100)}% · rank ${run.rank}/${run.rivals.length + 1}`, 16, 66);
  ctx.strokeStyle = '#fffdf4dd';
  ctx.lineWidth = 3;
  ctx.strokeText(v.status, 16, H - 14);
  ctx.fillText(v.status, 16, H - 14);
  ctx.lineWidth = 1;

  // Dashboard: every repo as a rider, sorted by score. Each is a bot on its own bike; hotter repos ride better.
  const rows = [...run.rivals.map((r) => ({ name: r.name, score: r.run.score, hue: r.hue, heat: r.heat, me: false })), { name: 'you', score: run.score, hue: 0, heat: 0, me: true }].sort((p, q) => q.score - p.score);
  const me = rows.findIndex((r) => r.me);
  const from = Math.max(0, Math.min(rows.length - 9, me - 4));
  ctx.textAlign = 'right';
  const boardWidth = Math.min(220, Math.max(100, W - 264));
  ctx.fillStyle = '#fffdf4d9';
  ctx.fillRect(W - boardWidth - 8, 8, boardWidth, 17 * Math.min(9, rows.length) + 13);
  rows.slice(from, from + 9).forEach((r, i) => {
    const y = 30 + i * 17;
    ctx.fillStyle = r.me ? '#c33' : `hsl(${r.hue} 50% 25%)`;
    ctx.font = r.me ? '600 12px system-ui, sans-serif' : '12px system-ui, sans-serif';
    // Ties share a rank, the same rule as `Run.rank` (strictly higher scores ahead).
    const place = 1 + rows.filter((o) => o.score > r.score).length;
    ctx.fillText(`${place}. ${r.name} · ${r.score}${r.me ? '' : ` · heat ${r.heat.toFixed(1)}`}`, W - 16, y, boardWidth - 16);
  });

  // Minimap: the whole course, rivals as dots, you in red.
  const g = run.course.ground;
  const mx = 16;
  const mw = W - 32;
  const my = H - 70;
  const lo = Math.min(...g.ys);
  const hi = Math.max(...g.ys);
  ctx.strokeStyle = '#555a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= g.length; x += g.length / 200) {
    const px = mx + (x / g.length) * mw;
    const py = my + 40 - ((g.height(x) - lo) / (hi - lo)) * 40;
    if (x === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  for (const r of run.rivals) {
    ctx.fillStyle = `hsl(${r.hue} 60% 35%)`;
    ctx.fillRect(mx + (r.x / g.length) * mw - 2, my + 40 - ((r.run.bike.y - lo) / (hi - lo)) * 40 - 5, 4, 4);
  }
  ctx.fillStyle = '#d33';
  ctx.fillRect(mx + (b.x / g.length) * mw - 3, my + 40 - ((b.y - lo) / (hi - lo)) * 40 - 7, 6, 6);

  // Controls, always on screen: the ground moves, then the air tricks (taps finish before landing, holds let go 0.3 s before).
  const legend = [
    'GROUND   Space hold = load, let go = pump / hop   ↓ brake   ← manual',
    'AIR      ← → flip   Space superman (hold)',
    '         Z whip   X barspin   C can-can   (taps: finish before you land)',
    '         ↑ no-hander   ↓ tabletop   (holds: let go 0.3 s before you land)',
    'LINES    step-up: pop the lip, land on top   step-down: land deep, not flat',
    '         rock roll: no brake on the face   wallride: keep 10 m/s or slide off',
    '         manual: hold ← on the pad, let go for a blink before you loop out',
    '         fork: hop onto the deck for the fast high line, or roll the roots under it',
    'R restart   M sound',
  ];
  // Out of the way once riding: the first seconds of a run show it, and so do the cards, except where the trail chooser fills them.
  if (v.phase === 'run' ? b.time < 12 : !v.park) {
  ctx.font = '12px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'left';
  const lw = Math.max(...legend.map((l) => ctx.measureText(l).width)) + 20;
  const ly = my - 10 - (legend.length * 16 + 10);
  ctx.fillStyle = '#fffb';
  ctx.fillRect(10, ly, lw, legend.length * 16 + 10);
  ctx.fillStyle = '#222';
  legend.forEach((l, i) => ctx.fillText(l, 20, ly + 20 + i * 16));
  }

  const s = stretchAt(run.course, b.x);
  if (s?.trail && W >= 720) {
    const sec = sectionAt(s, b.x);
    const width = Math.min(W - 500, 680);
    ctx.fillStyle = '#fffdf4d9';
    ctx.fillRect((W - width) / 2, 8, width, 46);
    ctx.textAlign = 'center';
    ctx.font = '600 15px system-ui, sans-serif';
    const title = `${s.view.name} · ${RATING_NAME[s.rating]}`;
    const tw = Math.min(width - 48, ctx.measureText(title).width);
    ratingMark(ctx, s.rating, W / 2 - tw / 2 - 18, 23, 6);
    ctx.fillStyle = '#222';
    ctx.fillText(title, W / 2 + 6, 28, tw);
    ctx.font = '12px system-ui, sans-serif';
    const r = s.trail.real;
    const section = `${sec?.label ?? ''} ${Math.round((sec?.grade ?? s.grade) * 100)}%`;
    const game = `${Math.round(s.x1 - s.x0)} m, ${Math.round(s.grade * (s.x1 - s.x0))} m down, ${Math.round(s.grade * 100)}% avg`;
    const detail = r && width >= 590 ? ` · this trail ${game} · on the mountain ${r.length} m, ${r.drop} m down, ${Math.round(r.avg * 100)}% avg` : '';
    ctx.fillText(section + detail, W / 2, 46, width - 16);
  } else if (s && !s.trail) {
    const days = Math.max(0, s.view.lastTouched - s.view.firstSeen) / 86_400_000;
    ctx.fillStyle = '#222';
    ctx.textAlign = 'center';
    ctx.font = '600 14px system-ui, sans-serif';
    const condition = stretchConditionText(s);
    ctx.fillText(condition ? `${s.view.name} · ${condition}` : s.view.name, W / 2, 28);
    ctx.font = '12px system-ui, sans-serif';
    const sec = sectionAt(s, b.x);
    // The drop-in's face is the pitch; its section grade is the run grade it lands on.
    const where = sec?.kind === 'drop-in' ? `drop-in ${Math.round(s.pitch * 100)}% onto ${Math.round(sec.grade * 100)}%` : `${sec?.kind ?? ''} ${Math.round((sec?.grade ?? s.grade) * 100)}% grade`;
    ctx.fillText(`${s.style} · ${where} · ${s.view.events} events → ${s.kickers} jumps · active ${Math.round(days)} d → ${s.rolls} rollers · heat ${s.view.heat.toFixed(1)} → ${Math.round(s.pitch * 100)}% drop-in, pace`, W / 2, 46);
  }

  ctx.textAlign = 'center';
  v.toasts.forEach((t, i) => {
    ctx.globalAlpha = Math.max(0, 1 - t.age / 1.6);
    ctx.fillStyle = t.color;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(t.text, W * 0.5, H * 0.28 - t.age * 24 + i * 28);
  });
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#222';
  // Leave room for either the ready prompt or the 150 px results card, plus a gap.
  const chooserTop = Math.max(H * 0.2 + 40, H * 0.14 + 160);
  if (v.park && v.phase !== 'run') drawTrailChooser(v, v.park, chooserTop);
  if (v.phase === 'ready') {
    // Between the score block and the leaderboard, on a panel (the 3D scene behind can be dark).
    // On a narrow window there is no room between the two panels: take the full width, under the leaderboard.
    const narrow = W < 800;
    const w = narrow ? W - 16 : W - 540;
    const cx = W / 2;
    const height = 62;
    const top = narrow ? Math.min(200, chooserTop - height - 10) : H * 0.2 - 28;
    ctx.fillStyle = '#ffffffc0';
    ctx.fillRect(cx - w / 2, top, w, height);
    ctx.fillStyle = '#222';
    ctx.textAlign = 'center';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText('Space or ↑ to drop in · 3 lives · R restarts · M sound', cx, top + 28, w - 16);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('pedalling is automatic · ↓ brake · Space: hold to load, let go to pump or hop · in the air: ← → flip, Z X C ↑ ↓ Space tricks', cx, top + 50, w - 16);
  }
  if (v.phase === 'over') {
    const w = 360;
    ctx.fillStyle = '#fffe';
    ctx.fillRect(W / 2 - w / 2, H * 0.14, w, 150);
    ctx.fillStyle = '#222';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(run.dead ? 'Game over' : 'Finished', W / 2, H * 0.14 + 28);
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`${run.score} points${run.score >= v.best ? ' · new best' : ` · best ${v.best}`}`, W / 2, H * 0.14 + 54);
    ctx.fillText(`${b.clean} clean · ${b.sketchy} sketchy · ${b.flips} flips · ${run.crashes} crashes`, W / 2, H * 0.14 + 76);
    ctx.fillText(`rank ${run.rank}/${run.rivals.length + 1} by score`, W / 2, H * 0.14 + 98);
    ctx.fillText('Press ↑ / R to ride again', W / 2, H * 0.14 + 130);
  }
}

/** The park's trails on the start and end cards, each with its number key, rating and what it is like. */
function drawTrailChooser(v: View, park: NonNullable<View['park']>, y: number): void {
  const { ctx, W } = v;
  const rowH = 30;
  const w = Math.min(W - 40, 760);
  const h = park.trails.length * rowH + 34;
  const x = W / 2 - w / 2;
  ctx.fillStyle = '#fffe';
  ctx.fillRect(x, y, w, h);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#222';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText('1–9   BIKE PARK     /     0   A-LINE RUSH · race     /     H   HIGH ROAD · solo', x + 14, y + 20, w - 28);
  park.trails.forEach((t, i) => {
    const ry = y + 34 + i * rowH;
    if (t.id === park.current) {
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(x + 4, ry - 4, w - 8, rowH - 2);
    }
    ctx.fillStyle = '#222';
    ctx.font = '600 13px ui-monospace, Menlo, monospace';
    ctx.fillText(String(i + 1), x + 14, ry + 14);
    ratingMark(ctx, t.grade, x + 40, ry + 10, 6);
    ctx.fillStyle = '#222';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillText(t.name, x + 66, ry + 9);
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#444';
    ctx.fillText(`${RATING_NAME[t.grade]} · ${t.about}`, x + 66, ry + 22, w - 80);
  });
}

import type { Desk } from './activity.ts';
import { analyse, atDistance, diagnosis, splits, type GhostTape } from './analysis-data.ts';
import { riderPane } from './analysis-view.ts';
import { STEP } from './bike.ts';
import { sectionAt } from './course.ts';
import type { Ghost } from './passport.ts';
import type { Recording } from './replay.ts';

let race: { rec: Recording; ghost?: GhostTape } | undefined;
let animation = 0;

/** Keep only the last tapes, not the mutable runs or their scenes. The race
 * recorder and Passport replace input arrays rather than editing earlier ones. */
export function rememberRace(rec: Recording, ghost: Ghost | undefined): void {
  race = { rec, ghost: ghost && { inputs: ghost.inputs, setup: ghost.run.setup, condition: ghost.run.condition } };
}

export function closeAnalysis(): void {
  if (animation) cancelAnimationFrame(animation);
  animation = 0;
}

function difference(seconds: number): string {
  if (Math.abs(seconds) < 0.0005) return 'Even';
  return `${Math.abs(seconds).toFixed(3)} s ${seconds < 0 ? 'gained' : 'lost'}`;
}

export function analysisPanel(desk: Desk): HTMLElement {
  closeAnalysis();
  const root = document.createElement('div');
  root.className = 'tl-analysis';
  let data;
  try {
    if (race) data = analyse(race.rec, race.ghost);
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : 'Could not replay this ride.';
    return root;
  }
  if (!data) {
    root.innerHTML = `<h2>Line analysis</h2><p>Ride a downhill race, then come back to study your line. Race again with your ghost to compare both rides at the same point on the trail.</p><button class="primary">Trail board</button>`;
    root.querySelector('button')!.onclick = () => desk.village();
    return root;
  }
  const { course, ride, ghost } = data, { frames, incidents } = ride;
  const last = frames.length - 1;
  root.innerHTML = `<small class="tl-race"></small><h2>Line analysis</h2>
    <div class="tl-station"><strong></strong><span></span></div>
    <div class="tl-lines"></div>
    <small>Profile &amp; overhead · B brake · C compress · R release · positive offset is right</small>
    <div class="tl-transport">
      <button class="primary">Play</button><select aria-label="Replay speed"><option value="0.125">⅛×</option><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
      <input type="range" min="0" max="${last}" value="0" aria-label="Race timeline">
    </div>
    <div class="tl-cuts"></div><div class="tl-splits"></div>`;
  const total = frames[last]!;
  const reference = ghost ? ` · Ghost ${ghost.frames.at(-1)!.time.toFixed(3)} s${ghost.finished ? '' : ' DNF'} · synced by distance` : '';
  root.querySelector('.tl-race')!.textContent = `${course.trail!.name} · You ${total.time.toFixed(3)} s${ride.finished ? '' : ' DNF'}${reference}`;
  const place = root.querySelector('.tl-station strong')!, delta = root.querySelector('.tl-station span')!;
  const play = root.querySelector<HTMLButtonElement>('.tl-transport button')!, speed = root.querySelector<HTMLSelectElement>('.tl-transport select')!;
  const scrub = root.querySelector('input')!, cuts = root.querySelector('.tl-cuts')!, sectors = root.querySelector('.tl-splits')!;
  const lines = root.querySelector('.tl-lines')!;
  const rider = riderPane(course, ride, 'You', '#ff8635', m => seek(m.at.tick));
  lines.append(rider.pane);
  const rival = ghost && riderPane(course, ghost, 'Ghost', '#67e8f5', m => {
    const match = atDistance(ride, m.at.x);
    if (match) seek(match.tick);
    else delta.textContent = 'You did not reach this marker.';
  });
  if (rival) lines.append(rival.pane);
  else {
    const note = document.createElement('aside');
    const counts = { Brake: 0, Compress: 0, Release: 0 };
    for (const marker of ride.markers) counts[marker.action]++;
    note.innerHTML = `<strong>Solo pass</strong><p>${counts.Brake} braking points · ${counts.Compress} compressions · ${counts.Release} releases</p>
      <small>No ghost on this ride. Finish a full race, then race with your ghost under the same conditions to see where time changed.</small>`;
    lines.append(note);
  }

  let tick = 0;
  function draw(i: number) {
    tick = i;
    const frame = frames[i]!, other = ghost && atDistance(ghost, frame.x);
    scrub.value = String(i);
    scrub.setAttribute('aria-valuetext', `${frame.time.toFixed(2)} seconds, ${frame.x.toFixed(1)} metres`);
    const section = sectionAt(course.stretches[0]!, frame.x);
    place.textContent = `${frame.x.toFixed(1)} m · ${section?.label ?? section?.kind ?? course.trail!.name}`;
    delta.textContent = other ? `${difference(frame.time - other.time)} vs ghost` : '';
    rider.render(frame);
    rival?.render(other);
  }
  function pause() {
    closeAnalysis();
    play.textContent = 'Play';
  }
  function seek(i: number) {
    pause();
    draw(i);
  }
  function start(end: number) {
    play.textContent = 'Pause';
    let previous = performance.now(), position = tick;
    function advance(now: number) {
      position += Math.max(0, now - previous) * Number(speed.value) / (1000 * STEP);
      previous = now;
      const next = Math.min(end, Math.floor(position));
      if (next !== tick) draw(next);
      if (next === end) pause();
      else animation = requestAnimationFrame(advance);
    }
    animation = requestAnimationFrame(advance);
  }
  scrub.oninput = () => seek(scrub.valueAsNumber);
  play.onclick = () => {
    if (animation) return pause();
    if (tick === last) draw(0);
    start(last);
  };

  if (incidents.length) {
    const pick = document.createElement('select'), slow = document.createElement('button'), note = document.createElement('small');
    pick.setAttribute('aria-label', 'Landings and crashes');
    for (const { at, title } of incidents) pick.add(new Option(`${at.x.toFixed(1)} m · ${title}`));
    pick.selectedIndex = Math.max(0, incidents.findIndex(i => i.at.impact !== undefined));
    note.textContent = diagnosis(course, incidents[pick.selectedIndex]!);
    pick.onchange = () => {
      const selected = incidents[pick.selectedIndex]!;
      seek(selected.at.tick);
      note.textContent = diagnosis(course, selected);
    };
    slow.textContent = 'Slow motion · ¼×';
    slow.onclick = () => {
      const { at } = incidents[pick.selectedIndex]!;
      seek(Math.max(0, at.tick - Math.round(1.2 / STEP)));
      speed.value = '0.25';
      start(Math.min(last, at.tick + Math.round(0.45 / STEP)));
    };
    cuts.append(pick, slow, note);
  } else cuts.textContent = 'No sketchy landings or crashes on this ride.';

  if (ghost) {
    const parts = splits(ride, ghost);
    const pick = document.createElement('select');
    pick.setAttribute('aria-label', 'Time gained or lost by distance');
    pick.add(new Option('Compare 10 m splits…', ''));
    let gain: typeof parts[number] | undefined, loss: typeof gain;
    for (const part of parts) {
      pick.add(new Option(`${part.start.toFixed(1)}–${part.end.toFixed(1)} m · ${difference(part.change)}`));
      if (part.change < (gain?.change ?? -0.0005)) gain = part;
      if (part.change > (loss?.change ?? 0.0005)) loss = part;
    }
    pick.onchange = () => {
      if (pick.selectedIndex > 0) seek(parts[pick.selectedIndex - 1]!.tick);
    };
    if (parts.length) sectors.append(pick);
    for (const part of [gain, loss]) {
      if (!part) continue;
      const button = document.createElement('button');
      button.textContent = `${part.start.toFixed(1)}–${part.end.toFixed(1)} m · ${difference(part.change)}`;
      button.onclick = () => {
        pick.selectedIndex = parts.indexOf(part) + 1;
        seek(part.tick);
      };
      sectors.append(button);
    }
    const help = document.createElement('small');
    help.textContent = 'Splits use first crossings. Time spent remounting counts when you pass the crash site again.';
    sectors.append(help);
  }
  draw(0);
  return root;
}

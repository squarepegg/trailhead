import { bikeBoard } from '../rooms/rules.ts';
import type { Action, Config, Heat, Mode, RoomState } from '../rooms/wire.ts';
import type { Desk } from './activity.ts';
import { type Blueprint } from './blueprint.ts';
import { editorPanel } from './editor.ts';
import { REVIEWED, savedTrails } from './gallery.ts';
import { DOWNHILL } from './park.ts';
import { instructions, syncBoard, titles, weekendBoard } from './room-game.ts';

function text(parent: HTMLElement, tag: string, value: string) {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}

function courseName(trail: string) {
  return trail === 'bike' ? 'Show jump' : trail === 'custom' ? 'Crew trail' : DOWNHILL.find(t => t.id === trail)!.name;
}

export function doneRiding({ heat, members }: RoomState) {
  if (!heat) return true;
  const finished = (id: string) => heat.results.some(r => r.id === id) || !members.some(m => m.id === id);
  return heat.riders.every(r => finished(r.id)) || (heat.mode === 'bike' && finished(heat.leader) && !heat.tricks.some(t => t.id === heat.leader));
}

function results(parent: HTMLElement, heat: Heat, live: boolean) {
  text(parent, 'h3', `${live ? 'Live' : 'Results'} · ${titles[heat.mode]} · ${courseName(heat.trail)}`);
  const sync = heat.mode === 'sync' ? syncBoard(heat) : undefined;
  const bike = bikeBoard([heat]);
  const call = heat.tricks.find(t => t.id === heat.leader)?.move;
  const leader = heat.riders.find(r => r.id === heat.leader)!;
  if (heat.mode === 'bike') text(parent, 'small', `${leader.name} sets · ${call ?? (live ? 'Waiting for a clean landing' : 'No call')}`);
  const rows = new Map(heat.results.map(r => [r.id, r]));
  const rank = (id: string) => {
    const entry = rows.get(id);
    if (sync) return -(sync.get(id) ?? 0);
    if (heat.mode === 'bike') return bike.get(id)?.length ?? 0;
    if (!entry || entry.dead) return Infinity;
    return heat.mode === 'follow' ? -entry.follow : entry.time;
  };
  for (const { name, id } of [...heat.riders].sort((a, b) => rank(a.id) - rank(b.id))) {
    const e = rows.get(id);
    const mark = e && !e.dead ? `${e.time.toFixed(2)} s` : !e && live ? 'On course' : 'DNF';
    let detail = e ? `${e.crashes} crashes · ${e.score} style` : '';
    if (heat.mode === 'follow') detail = id === heat.leader ? 'Leader' : `${e?.follow ?? 0}% on line`;
    if (sync) detail = `${sync.get(id) ?? 0} sync · ${heat.tricks.filter(t => t.id === id).at(-1)?.move ?? 'No trick'}`;
    if (heat.mode === 'bike') detail = `${(bike.get(id) ?? '').padEnd(4, '–')} · ${heat.tricks.find(t => t.id === id)?.move ?? 'No trick'}`;
    text(parent, 'div', `${name} · ${mark}${detail ? ' · ' + detail : ''}`);
  }
  if (!live && heat.mode === 'bike' && [...bike.values()].filter(word => word !== 'BIKE').length === 1) {
    const winner = heat.riders.find(r => bike.get(r.id) !== 'BIKE');
    if (winner) text(parent, 'strong', `${winner.name} wins BIKE!`);
  }
}

/** Preserve the active form and unpublished sculpt across roster changes,
 * peer edits, and trips out to watch or take a lap. */
export class RoomLobby {
  readonly root = document.createElement('div');
  readonly notice: HTMLElement;
  readonly countdown: HTMLElement;
  #state!: RoomState;
  #id: string;
  #revision = -1;
  #publishing?: Blueprint;
  #get<T extends HTMLElement = HTMLElement>(name: string) { return this.root.querySelector<T>(`[data-${name}]`)!; }

  constructor(desk: Desk, url: string, id: string, send: (action: Action) => void, watch: () => void, leave: () => void) {
    this.#id = id;
    this.root.className = 'room-ui';
    this.root.innerHTML = `<div class="welcome"><small>Private room · up to eight</small><h2>Lift crew</h2></div>
      <div class="room-row"><input data-url readonly aria-label="Private invite"><button data-copy>Copy invite</button><button data-leave>Leave room</button></div>
      <small data-notice role="status"></small>
      <div class="grid"><section><h3>Roll call</h3><div data-roster></div>
        <div class="room-row"><button data-ride>Ride</button><button data-watch>Watch trackside</button></div></section>
        <section><h3 data-title></h3><div data-controls>
        <div class="room-row"><label>Mode<select data-mode></select></label><label>Trail<select data-trail></select></label></div>
        <div data-weekend class="room-row"><label>Weekend name<input data-name maxlength="48"></label><label>Meet on<input type="date" data-date></label></div></div>
        <p data-rules></p><strong data-countdown role="status"></strong>
        <div class="room-row"><button class="primary" data-start>Start heat</button><button data-end>End heat</button><button data-live>Watch live</button></div></section></div>
      <section data-results></section><section data-series></section>
      <details data-design><summary>Build together</summary>
        <p>Take turns publishing a revision. The host can choose the crew trail for the next heat.</p>
        <div class="room-row"><select data-source aria-label="Design to edit"></select><button data-load>Load design</button></div>
        <small data-version role="status"></small><div data-editor></div></details>
      <small>Host ends each heat. Friendly results use the riders’ own simulations. The room keeps the last 24 heats until everyone leaves.</small>`;
    this.notice = this.#get('notice');
    this.countdown = this.#get('countdown');
    const invite = this.#get<HTMLInputElement>('url');
    invite.value = url;
    invite.onclick = () => invite.select();
    this.#get('copy').onclick = async () => {
      try { await navigator.clipboard.writeText(url); this.notice.textContent = 'Invite copied. Share it only with your crew.'; }
      catch { invite.select(); this.notice.textContent = 'Copy the selected invite.'; }
    };
    this.#get('leave').onclick = leave;
    this.#get('live').onclick = watch;
    for (const role of ['ride', 'watch'] as const) this.#get(role).onclick = () => send({ type: 'role', role });
    const mode = this.#get<HTMLSelectElement>('mode');
    for (const [key, label] of Object.entries(titles)) mode.add(new Option(label, key));
    const trail = this.#get<HTMLSelectElement>('trail');
    for (const t of DOWNHILL) trail.add(new Option(t.name, t.id));
    trail.add(new Option('Show jump', 'bike'));
    const name = this.#get<HTMLInputElement>('name'), date = this.#get<HTMLInputElement>('date');
    const configure = () => {
      const config: Config = { mode: mode.value as Mode, trail: trail.value, weekend: name.value.trim(), date: date.value || undefined };
      send({ type: 'config', config });
    };
    mode.onchange = () => {
      if (mode.value === 'bike' || mode.value === 'sync') trail.value = 'bike';
      else if (trail.value === 'bike') trail.selectedIndex = 0;
      configure();
    };
    trail.onchange = name.onchange = date.onchange = configure;
    this.#get('start').onclick = () => send({ type: 'start' });
    this.#get('end').onclick = () => {
      if (this.#state.heat && (doneRiding(this.#state) || confirm('End now? Riders still on course will not finish.'))) {
        send({ type: 'end', heat: this.#state.heat.id });
      }
    };
    const source = this.#get<HTMLSelectElement>('source');
    const designs = [...REVIEWED];
    source.add(new Option('Latest crew revision', ''));
    const edit = () => {
      const blueprint = source.value ? designs[Number(source.value)]! : this.#state.blueprint ?? REVIEWED[0]!;
      this.#revision = this.#state.revision;
      this.#publishing = undefined;
      this.#get('editor').replaceChildren(editorPanel(desk, { blueprint, publish: b => {
        if (this.#revision !== this.#state.revision) return;
        this.#publishing = b;
        send({ type: 'edit', revision: this.#revision, blueprint: b });
      } }));
      this.#version();
    };
    this.#get('load').onclick = () => { if (confirm('Replace this working copy? Save any changes you want to keep first.')) edit(); };
    this.#get<HTMLDetailsElement>('design').ontoggle = () => {
      if (this.#revision >= 0 || !this.#get<HTMLDetailsElement>('design').open) return;
      try { designs.push(...savedTrails()); } catch { this.notice.textContent = 'Could not read local gallery.'; }
      designs.forEach((b, i) => source.add(new Option(b.name, String(i))));
      edit();
    };
  }

  #version() {
    const { revision, blueprint } = this.#state;
    if (this.#revision < 0) return;
    if (this.#publishing && revision === this.#revision + 1 && JSON.stringify(blueprint) === JSON.stringify(this.#publishing)) {
      this.#revision = revision;
      this.#publishing = undefined;
      this.notice.textContent = `Published revision ${revision}.`;
    }
    const stale = this.#revision !== revision;
    this.#get('version').textContent = stale ? `Revision ${revision} is available. Save your copy, then load the latest crew revision.` :
      revision ? `Editing from revision ${revision}.` : 'No shared design yet. Publish the first revision.';
    if (stale) this.#get<HTMLSelectElement>('source').value = '';
    this.#get('editor').querySelector<HTMLButtonElement>('button.primary')!.disabled = stale;
  }

  update(state: RoomState, waiting: boolean) {
    const { members, config, heat, history, blueprint } = state;
    const host = state.host === this.#id;
    this.#state = state;
    const list = this.#get('roster');
    list.replaceChildren();
    for (const m of members) {
      const me = m.id === this.#id;
      const role = heat ? (heat.riders.some(r => r.id === m.id) ? 'Racing' : 'Watching') : m.role === 'watch' ? 'Trackside' : 'Rider';
      text(list, me ? 'strong' : 'div', `${m.name}${me ? ' (you)' : ''} · ${m.id === state.host ? 'Host · ' : ''}${role}`);
      if (me) for (const key of ['ride', 'watch']) {
        this.#get(key).hidden = !!heat;
        this.#get(key).setAttribute('aria-pressed', String(m.role === key));
      }
    }
    const trail = this.#get<HTMLSelectElement>('trail');
    if (blueprint) {
      const option = trail.querySelector('option[value="custom"]') ?? trail.appendChild(new Option('', 'custom'));
      option.textContent = `${blueprint.name} · v${state.revision}`;
    }
    trail.value = config.trail;
    trail.disabled = config.mode === 'bike';
    this.#get<HTMLSelectElement>('mode').value = config.mode;
    if (document.activeElement !== this.#get('name')) this.#get<HTMLInputElement>('name').value = config.weekend;
    if (document.activeElement !== this.#get('date')) this.#get<HTMLInputElement>('date').value = config.date ?? '';
    this.#get('weekend').hidden = config.mode !== 'weekend';
    this.#get('controls').hidden = !host || !!heat;
    this.#get('title').textContent = host && !heat ? 'Host controls' : `${titles[config.mode]} · ${config.trail === 'custom' ? blueprint!.name : courseName(config.trail)}`;
    const needsPair = config.mode === 'follow' || config.mode === 'bike' || config.mode === 'sync';
    const enough = members.filter(m => m.role === 'ride').length >= (needsPair ? 2 : 1);
    const cue = heat && doneRiding(state) ? 'Everyone is back. The host can end the heat.' :
      !heat && !enough ? `Choose ${needsPair ? 'at least two riders' : 'a rider'} to start.` : '';
    this.#get('rules').textContent = [instructions[config.mode], cue].join(' ');
    this.#get('start').hidden = !host || !!heat;
    this.#get<HTMLButtonElement>('start').disabled = !enough;
    this.#get('end').hidden = !host || !heat;
    this.#get('live').hidden = waiting || doneRiding(state);
    this.#get('design').hidden = !!heat;
    this.#version();
    const latest = heat ?? history.at(-1);
    const board = this.#get('results');
    board.hidden = !latest;
    board.replaceChildren();
    if (latest) results(board, latest, !!heat);
    const series = this.#get('series');
    series.hidden = config.mode !== 'weekend';
    if (config.mode === 'weekend') {
      series.replaceChildren();
      const { stages, rows } = weekendBoard(history, config);
      text(series, 'h3', config.weekend + (config.date ? ` · ${config.date}` : ''));
      text(series, 'small', `Series standings · ${stages} completed ${stages === 1 ? 'stage' : 'stages'}`);
      for (const { name, points, wins, finishes } of rows) {
        text(series, 'div', `${name} · ${points} ${points === 1 ? 'pt' : 'pts'} · ${wins} ${wins === 1 ? 'win' : 'wins'} · ${finishes} ${finishes === 1 ? 'finish' : 'finishes'}`);
      }
    }
  }
}

import type { Heat, RoomState, ServerMessage } from '../rooms/wire.ts';
import type { Activity, Desk } from './activity.ts';
import type { Run } from './run.ts';
import { invitation, inviteLink, RoomClient } from './room-client.ts';
import { roomRide } from './room-course.ts';
import { Following, landedMove, syncBoard, titles } from './room-game.ts';
import { doneRiding, RoomLobby } from './room-lobby.ts';
import { Field, snapshot } from './room-riders.ts';

interface Live {
  activity: Activity;
  heat: Heat;
  watch: boolean;
  run?: Run;
  submitted: boolean;
  field: Field;
  following: Following;
  seq: number;
  nextPose: number;
  banks: number;
  sent: number;
  sync: number;
}

let incoming: string | null | undefined;
let session: Session | undefined;

/** Parsing a fragment never connects, changes a draft or drops the rider. */
export function receiveRoom(hash: string): boolean {
  if (!hash.startsWith('#room=')) return false;
  incoming = invitation(hash) ?? null;
  return true;
}

export function leaveRoom() {
  session?.close();
  session = undefined;
  incoming = undefined;
}

class Session {
  readonly client: RoomClient;
  readonly desk: Desk;
  lobby?: RoomLobby;
  state?: RoomState;
  live?: Live;
  id = '';
  error = '';
  #offered?: number;
  #timer?: number;
  #gate = 0;
  #answer = false;

  constructor(desk: Desk, name: string, room?: string) {
    this.desk = desk;
    this.client = new RoomClient(event => this.#receive(event), (message, disconnected) => {
      if (!disconnected && this.lobby) {
        this.lobby.notice.textContent = message;
        this.refresh();
        return;
      }
      this.error = message;
      this.close();
      if (!this.live) desk.show('rooms');
    });
    void this.client.join(name, room);
  }

  close() {
    clearTimeout(this.#timer);
    this.client.close();
  }

  #receive(event: ServerMessage) {
    if (event.type === 'ping') return;
    if (event.type === 'pose') {
      const live = this.live;
      if (live?.run && live.heat.id === event.heat) live.field.receive(live.heat, live.run.course, event.id, event.pose, performance.now());
      return;
    }
    const { state, now } = event;
    if (event.type === 'welcome') {
      this.id = event.id;
      incoming = event.room;
      // Joining mid-heat only offers a sideline view, never a head start.
      this.#offered = state.heat?.id;
      this.lobby = new RoomLobby(this.desk, inviteLink(location.href, event.room), this.id, action => {
        this.lobby!.notice.textContent = '';
        this.client.send(action);
      }, () => this.#drop(true), () => { leaveRoom(); this.desk.show('rooms'); });
    }
    const heat = state.heat;
    if (this.state?.heat?.id !== heat?.id) {
      this.#gate = performance.now() + (heat ? heat.startAt - now : 0);
      this.#answer = false;
      this.lobby!.notice.textContent = '';
    }
    this.state = state;
    if (heat && this.live?.heat.id === heat.id) {
      this.live.heat = heat;
      if (heat.mode === 'sync') this.live.sync = syncBoard(heat).get(this.id) ?? 0;
    }
    if (!this.live) this.refresh();
    if (event.type === 'welcome') this.desk.show('rooms');
  }

  refresh() {
    clearTimeout(this.#timer);
    const { state, lobby } = this;
    if (!state || !lobby || this.error || this.live) return;
    const heat = state.heat;
    const waiting = !!heat && this.#offered !== heat.id && !doneRiding(state);
    lobby.update(state, waiting);
    lobby.countdown.textContent = '';
    if (!heat || !waiting) return;
    const watch = !heat.riders.some(r => r.id === this.id);
    const follower = !watch && heat.leader !== this.id;
    let gate = this.#gate + (follower && heat.mode === 'follow' ? 1000 : 0);
    let cue = watch ? 'Trackside' : 'Drop in';
    if (heat.mode === 'bike' && follower) {
      const call = heat.tricks.find(t => t.id === heat.leader);
      if (!call) {
        lobby.countdown.textContent = 'Wait for the caller to land…';
        return;
      }
      if (!this.#answer) {
        this.#gate = performance.now() + 3000;
        this.#answer = true;
      }
      gate = this.#gate;
      cue = `Copy ${call.move}`;
    }
    const tick = () => {
      const left = gate - performance.now();
      if (left <= 0) return this.#drop(watch);
      lobby.countdown.textContent = `${cue} · ${Math.ceil(left / 1000)}`;
      this.#timer = window.setTimeout(tick, Math.min(left, 200));
    };
    tick();
  }

  #drop(watch: boolean) {
    const heat = this.state?.heat;
    if (!heat || this.live || this.error) return;
    clearTimeout(this.#timer);
    this.#offered = heat.id;
    const activity = roomRide(heat.trail, this.state!.blueprint);
    this.live = { activity, heat, watch, submitted: false, field: new Field(), following: new Following(),
      seq: 0, nextPose: 0, banks: 0, sent: 0, sync: 0 };
    this.desk.ride(activity);
  }

  finish(forfeit: boolean) {
    const live = this.live;
    if (!live || live.watch || live.submitted || this.error || this.state?.heat?.id !== live.heat.id) return '';
    live.submitted = true;
    const r = live.run;
    const finish = { dead: forfeit || !r || r.dead, time: r?.bike.time ?? 0, crashes: r?.crashes ?? 0,
      score: r?.freestyle.total ?? 0, follow: live.following.score };
    this.client.send({ type: 'finish', heat: live.heat.id, finish });
    const message = `${titles[live.heat.mode]} · ${finish.dead ? 'DNF' : finish.time.toFixed(2) + ' s'} · ${finish.score} style`;
    this.lobby!.notice.textContent = message;
    return message;
  }
}

export function roomsPanel(desk: Desk): HTMLElement {
  if (session?.lobby && !session.error) {
    session.refresh();
    return session.lobby.root;
  }
  const root = document.createElement('div');
  root.className = 'room-ui';
  root.innerHTML = `<div class="welcome"><small>Online · invite only</small><h2>Private laps</h2></div>
    <p>Start a party lap, follow a friend, match tricks, play BIKE or host a race weekend. Build a line together between heats.</p>
    <label>Rider name<input maxlength="24" placeholder="Choose a nickname" autocomplete="off"></label>
    <div class="grid"><section><h3>Host</h3><p>Invite up to seven friends. Whoever has the link can join.</p><button data-create>Create room</button></section>
    <section><h3>Join a crew</h3><label>Invite link<input maxlength="1024" placeholder="Paste a private invite" autocomplete="off"></label>
      <button data-join>Join room</button></section></div>
    <small role="status"></small><small>Use the same self-hosted room server as your friends. Only your nickname, live ride and designs you publish are shared. Leaving this screen disconnects you.</small>`;
  const name = root.querySelector('input')!;
  const link = root.querySelector<HTMLInputElement>('section input')!;
  const status = root.querySelector('[role=status]')!;
  const create = root.querySelector<HTMLButtonElement>('[data-create]')!, join = root.querySelector<HTMLButtonElement>('[data-join]')!;
  (incoming ? join : create).className = 'primary';
  if (incoming) link.value = inviteLink(location.href, incoming);
  const invalid = 'Invalid room invite. Ask the host for a fresh link.';
  status.textContent = session?.error || (incoming === null ? invalid : '');
  const connect = (host: boolean) => {
    const nickname = name.value.trim();
    if (!/^[\p{L}\p{N} _.'-]{1,24}$/u.test(nickname)) {
      status.textContent = 'Enter a nickname using letters, numbers, spaces or simple punctuation.';
      name.focus();
      return;
    }
    const room = host ? undefined : invitation(link.value.trim());
    if (!host && !room) { status.textContent = invalid; link.focus(); return; }
    create.disabled = join.disabled = true;
    status.textContent = 'Connecting…';
    session?.close();
    session = new Session(desk, nickname, room);
  };
  create.onclick = () => connect(true);
  join.onclick = () => connect(false);
  return root;
}

export function roomSpectating(r: Run): boolean {
  const live = session?.live;
  return !!live && live.activity === r.activity && live.watch;
}

const nobody: readonly { id: string; name: string; run: Run }[] = [];
export function remoteRiders(r: Run): typeof nobody {
  const live = session?.live;
  return live?.run === r ? live.field.visible : nobody;
}

export function roomFrame(r: Run): boolean {
  const s = session, live = s?.live;
  if (!s || !live || s.error || live.activity !== r.activity || s.state?.heat?.id !== live.heat.id) return false;
  live.run = r;
  const now = performance.now();
  const { heat, field } = live;
  field.update(now, live.watch ? r : undefined);
  if (live.watch) return !doneRiding(s.state);
  if (heat.mode === 'follow' && heat.leader !== s.id) live.following.track(r, field.visible.find(p => p.id === heat.leader)?.run);
  if (!r.over && now >= live.nextPose) {
    live.nextPose = now + 1000 / 12;
    s.client.send({ type: 'pose', heat: heat.id, seq: live.seq++, pose: snapshot(r) });
  }
  if (heat.mode === 'sync' || heat.mode === 'bike') {
    while (live.banks < r.freestyle.seq && live.sent < (heat.mode === 'bike' ? 1 : 24)) {
      const bank = r.freestyle.banks[live.banks++]!;
      const move = landedMove(r, bank);
      if (!move) continue;
      live.sent++;
      s.client.send({ type: 'trick', heat: heat.id, trick: { move, x: bank.x, time: r.bike.time } });
    }
  }
  return true;
}

export function roomHint(r: Run): string {
  const s = session, live = s?.live;
  if (!s || !live || live.activity !== r.activity) return 'Room replay';
  const { heat, field, following } = live;
  if (live.watch) return `Trackside · ${field.visible[0]?.name ?? 'Waiting for signal'} · ← → switch · Esc lobby`;
  if (heat.mode === 'bike') {
    const call = heat.tricks.find(t => t.id === heat.leader)?.move;
    return `BIKE · ${(heat.letters?.[s.id] ?? '').padEnd(4, '–')} · ${heat.leader === s.id ? 'Set a move · X barspin' : 'Copy ' + call}`;
  }
  if (heat.mode === 'sync') return `Sync · ${live.sync} pts · ${heat.tricks.at(-1)?.move ?? 'Land together · X barspin'}`;
  if (heat.mode === 'follow') {
    if (s.id === heat.leader) return 'Lead the crew · keep a steady pace';
    const gap = following.gap;
    const cue = gap === undefined ? 'Leader out of sight' : following.onLine ? 'On line' : gap < 0 ? 'Let them lead' : gap > 15 ? 'Close up' : 'Match their line';
    return `${cue} · ${following.score}%${gap === undefined ? '' : ` · ${Math.round(gap)} m`}`;
  }
  if (heat.mode === 'party') return `Party lap · ${field.visible.length + 1} in view · ${heat.results.length} back at the lift`;
  let rank = 1;
  for (const e of heat.results) if (!e.dead) rank++;
  for (const p of field.visible) if (p.run.bike.x > r.bike.x && !heat.results.some(e => e.id === p.id)) rank++;
  return `${heat.weekend} · ${rank}/${heat.riders.length} · ${r.bike.time.toFixed(2)} s`;
}

export function roomKey(e: KeyboardEvent): boolean {
  const live = session?.live;
  if (!live || e.code === 'Escape' || e.code === 'KeyM') return false;
  if (live.watch && !e.repeat && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) live.field.cycle(e.code === 'ArrowLeft' ? -1 : 1);
  return live.watch || e.code === 'KeyR' || e.code === 'KeyO';
}

export function roomFinish(r: Run): string {
  return session?.live?.run === r ? session.finish(false) : '';
}

export function exitRoomRide(): void {
  if (!session) return;
  session.finish(true);
  session.live = undefined;
}

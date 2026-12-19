import type { Action, ServerMessage } from '../rooms/wire.ts';

/** An invite is a capability for the server serving this game. It can never
 * select a server, claim a player identity or carry the host's query string. */
export function invitation(text: string): string | undefined {
  const fragment = text.slice(text.indexOf('#'));
  return /^#room=([a-zA-Z0-9_-]{22})$/.exec(fragment)?.[1];
}

export function inviteLink(page: string, room: string): string {
  const url = new URL(page);
  return `${url.origin}${url.pathname}#room=${room}`;
}

type Notice = (message: string, disconnected: boolean) => void;
const offline = 'Room server unavailable. Open the game on the self-hosted room server.';

/** A long-lived response owns membership. Cancelling it also covers leaving
 * while the join is in flight, before a player token has even been issued. */
export class RoomClient {
  readonly #stop = new AbortController();
  readonly #notice: Notice;
  readonly #receive: (event: ServerMessage) => void;
  #heartbeat?: number;
  #token?: string;
  #postingPose = false;
  #actions = Promise.resolve();

  constructor(receive: (event: ServerMessage) => void, notice: Notice) {
    this.#receive = receive;
    this.#notice = notice;
  }

  #post(endpoint: string, body: unknown, signal: AbortSignal) {
    return fetch('/rooms/' + endpoint, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      credentials: 'omit', mode: 'same-origin', redirect: 'error', referrerPolicy: 'origin', cache: 'no-store',
    });
  }

  #watch() {
    clearTimeout(this.#heartbeat);
    this.#heartbeat = window.setTimeout(() => this.#fail('Lost contact with the room server.'), 25_000);
  }

  #fail(message: string) {
    if (this.#stop.signal.aborted) return;
    this.close();
    this.#notice(message, true);
  }

  async join(name: string, room?: string) {
    this.#watch();
    try {
      const response = await this.#post('join', { name, room }, this.#stop.signal);
      if (!response.ok) return this.#fail(response.status === 404 && !room ? offline : (await response.text()).slice(0, 160) || offline);
      if (!response.body || !response.headers.get('content-type')?.startsWith('application/x-ndjson')) return this.#fail(offline);
      const input = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      while (!this.#stop.signal.aborted) {
        const { value, done } = await input.read();
        if (done) break;
        pending += value;
        let end: number;
        while ((end = pending.indexOf('\n')) >= 0 && !this.#stop.signal.aborted) {
          const event: ServerMessage = JSON.parse(pending.slice(0, end));
          pending = pending.slice(end + 1);
          if (!this.#token && event.type !== 'welcome') return this.#fail(offline);
          if (event.type === 'welcome') this.#token = event.token;
          if (event.type !== 'pose') this.#watch();
          this.#receive(event);
        }
      }
    } catch {
      // Fetch and the stream both reject on an intentional close as well.
    }
    this.#fail(this.#token ? 'Room connection closed.' : offline);
  }

  send(action: Action) {
    if (!this.#token || this.#stop.signal.aborted) return;
    if (action.type === 'pose') {
      // Ephemeral positions may be dropped on a slow link. Never let them
      // queue behind one another or delay a trick, finish or host decision.
      if (this.#postingPose) return;
      this.#postingPose = true;
      void this.#send(action).finally(() => { this.#postingPose = false; });
    } else this.#actions = this.#actions.then(() => this.#send(action));
  }

  async #send(action: Action) {
    if (this.#stop.signal.aborted) return;
    try {
      const signal = AbortSignal.any([this.#stop.signal, AbortSignal.timeout(10_000)]);
      const response = await this.#post('send', { token: this.#token, action }, signal);
      if (response.status === 204) return;
      const reason = (await response.text()).slice(0, 160);
      if (response.status === 401 || response.status >= 500) this.#fail(reason || offline);
      else if (!this.#stop.signal.aborted && action.type !== 'pose') this.#notice(reason || 'Room action rejected.', false);
    } catch { this.#fail('Lost contact with the room server.'); }
  }

  close() {
    clearTimeout(this.#heartbeat);
    this.#stop.abort();
  }
}

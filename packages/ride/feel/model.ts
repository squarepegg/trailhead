/// <reference lib="es2024.promise" />
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';

type Message = {
  id?: number | string;
  method?: string;
  error?: { message: string };
  result?: { thread?: { id: string; model: string } };
  params?: { threadId?: string; turn?: { status: string; error?: { message: string }; items: { type: string; text?: string }[] } };
};

/** Shares the existing Codex login, not the workspace. Each ride gets an ephemeral screenshot conversation. */
export class Conversation {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #ready: Promise<string>;
  #failure?: Error;
  #id = 0;
  #wait?: { id: number | string; resolve: (msg: Message) => void; reject: (e: Error) => void };
  #turn?: (msg: Message) => void;
  #stderr = '';
  model = '';

  constructor(model: string | undefined, system: string) {
    const child = this.#child = spawn('codex', ['app-server', '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'hooks', '--disable', 'plugins',
      '-c', 'mcp_servers={}'], { cwd: tmpdir() });
    child.on('error', e => this.#fail(new Error(`Could not start Codex: ${e.message}`)));
    child.on('exit', code => this.#fail(new Error(`Codex stopped (${code}). ${this.#stderr}`)));
    child.stdin.on('error', e => this.#fail(e));
    child.stderr.on('data', d => { this.#stderr = (this.#stderr + d).slice(-500); });
    createInterface({ input: child.stdout }).on('line', line => {
      if (!line.startsWith('{')) return;
      let msg: Message;
      try { msg = JSON.parse(line) as Message; }
      catch { this.#fail(new Error('Invalid JSON from Codex')); return; }
      const wait = this.#wait;
      if (wait && msg.id === wait.id && !msg.method) {
        this.#wait = undefined;
        if (msg.error) wait.reject(new Error(msg.error.message));
        else wait.resolve(msg);
      } else if (msg.id !== undefined && msg.method) {
        // Don't approve or serve any tool requests, even if the model asks.
        this.#write({ id: msg.id, error: { code: -32601, message: 'Tools are not available in a playtest' } });
      } else if (msg.method === 'turn/completed') this.#turn?.(msg);
    });
    this.#ready = this.#start(model, system);
    // Starting the game can take a moment before the first ask() awaits this.
    void this.#ready.catch(() => {});
  }

  async #start(model: string | undefined, system: string): Promise<string> {
    await this.#request('initialize', { clientInfo: { name: 'trailhead-feel', version: '1.0.0' } });
    this.#write({ method: 'initialized' });
    const { result } = await this.#request('thread/start', { cwd: tmpdir(), model, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never',
      baseInstructions: `${system}\nYou have only the supplied screenshots. Never use tools, inspect files, or run commands.` });
    if (!result?.thread) throw new Error('Codex did not start a thread');
    this.model = result.thread.model;
    return result.thread.id;
  }

  #fail(error: Error): void {
    this.#failure ??= error;
    this.#wait?.reject(error);
    this.#wait = undefined;
    this.#turn?.({ error: { message: error.message } });
  }

  #write(message: unknown): void {
    this.#child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  #request(method: string, params: unknown): Promise<Message> {
    if (this.#failure) return Promise.reject(this.#failure);
    const id = ++this.#id;
    const { promise, resolve, reject } = Promise.withResolvers<Message>();
    this.#wait = { id, resolve, reject };
    this.#write({ id, method, params });
    return promise;
  }

  async ask(text: string, images: readonly Buffer[] = []): Promise<string> {
    const timer = setTimeout(() => {
      this.#fail(new Error('No answer from Codex in 45 seconds'));
      this.close();
    }, 45_000);
    try {
      const threadId = await this.#ready;
      const { promise: outcome, resolve } = Promise.withResolvers<Message>();
      this.#turn = resolve;
      const input = [...images.map(b => ({ type: 'image', url: `data:image/jpeg;base64,${b.toString('base64')}` })), { type: 'text', text, text_elements: [] }];
      await this.#request('turn/start', { threadId, effort: 'low', input });
      const { params, error } = await outcome;
      const turn = params?.turn;
      if (turn?.status !== 'completed') throw new Error(turn?.error?.message ?? error?.message ?? 'Codex did not finish its turn');
      const answer = turn.items.filter(item => item.type === 'agentMessage').at(-1)?.text;
      if (!answer) throw new Error('Codex did not answer');
      return answer;
    } finally {
      clearTimeout(timer);
      this.#turn = undefined;
    }
  }

  close(): void {
    this.#child.stdin.end();
    this.#child.kill();
  }
}

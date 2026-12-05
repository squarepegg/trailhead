import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export interface PromptEvent {
  cwd: string;
  ts: number;
}

interface FileState {
  offset: number;
  events: PromptEvent[];
}

/** A genuine human prompt: not a tool result, not a meta/system injection. */
function isPrompt(line: Record<string, any>): boolean {
  if (line.type !== 'user' || line.isMeta || line.isSidechain) return false;
  const content = line.message?.content;
  if (typeof content === 'string') return true;
  return Array.isArray(content) && content.some((b) => b?.type === 'text');
}

/**
 * Incrementally reads `~/.claude/projects/*\/*.jsonl`. Each poll only reads
 * bytes appended since the last one, up to the last complete line.
 */
export class ClaudeTail {
  readonly #dir: string;
  readonly #windowMs: number;
  readonly #files = new Map<string, FileState>();

  constructor(dir: string, windowDays: number) {
    this.#dir = dir;
    this.#windowMs = windowDays * 86_400_000;
  }

  async poll(now: number): Promise<void> {
    let projectDirs: string[];
    try {
      projectDirs = await readdir(this.#dir);
    } catch {
      return;
    }
    const files: string[] = [];
    for (const d of projectDirs) {
      try {
        for (const f of await readdir(join(this.#dir, d))) if (f.endsWith('.jsonl')) files.push(join(this.#dir, d, f));
      } catch {
        // not a directory
      }
    }
    await Promise.all(files.map((f) => this.#pollFile(f, now)));
  }

  async #pollFile(file: string, now: number): Promise<void> {
    const info = await stat(file).catch(() => null);
    if (!info) return;
    let state = this.#files.get(file);
    if (!state) {
      if (now - info.mtimeMs > this.#windowMs) return;
      state = { offset: 0, events: [] };
      this.#files.set(file, state);
    }
    if (info.size < state.offset) state = { offset: 0, events: [] }; // truncated: start over
    if (info.size === state.offset) return;

    const handle = await open(file, 'r');
    try {
      const buf = Buffer.alloc(info.size - state.offset);
      await handle.read(buf, 0, buf.length, state.offset);
      const lastNl = buf.lastIndexOf(0x0a);
      if (lastNl < 0) return; // partial line; wait for the rest
      const events = [...state.events];
      for (const text of buf.subarray(0, lastNl).toString('utf8').split('\n')) {
        if (!text) continue;
        try {
          const line = JSON.parse(text);
          if (isPrompt(line) && typeof line.cwd === 'string') {
            const ts = Date.parse(line.timestamp);
            if (Number.isFinite(ts)) events.push({ cwd: line.cwd, ts });
          }
        } catch {
          // skip malformed line
        }
      }
      this.#files.set(file, { offset: state.offset + lastNl + 1, events });
    } finally {
      await handle.close();
    }
  }

  *events(): Iterable<PromptEvent> {
    for (const s of this.#files.values()) yield* s.events;
  }
}

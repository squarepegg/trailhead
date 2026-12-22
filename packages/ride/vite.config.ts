/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/** The commit being built (with `-dirty` for uncommitted changes): recordings are stamped with it. */
function build(): string {
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() !== '';
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return 'unknown';
  }
}

// Relative asset paths, so the build works under https://<user>.github.io/<repo>/. Two pages: the game, and `lines.html`, a
// prototype comparing two steering controls.
export default defineConfig({
  base: process.env.VITE_JOINED === '1' ? '/ride/' : './',
  define: { __BUILD__: JSON.stringify(build()) },
  server: { port: 5200, strictPort: true, host: process.env.VITE_JOINED === '1' ? '127.0.0.1' : undefined },
  build: { target: 'es2022', rollupOptions: { input: { main: 'index.html', lines: 'lines.html' } } },
  test: { setupFiles: ['src/test-setup.ts'] },
});

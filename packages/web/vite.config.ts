import { defineConfig } from 'vite';

// Relative asset paths, so the build works under https://<user>.github.io/<repo>/.
// The dev server keeps the port `@viz/core`'s `DEV_PORT` links to, or fails rather than take another.
export default defineConfig({
  base: './',
  preview: { proxy: {} },
  server: {
    port: 5173, strictPort: true,
    proxy: { '/ride/': { target: 'http://127.0.0.1:5200', ws: true } },
  },
  build: { target: 'es2022' },
});

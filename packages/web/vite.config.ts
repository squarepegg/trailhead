import { defineConfig } from 'vite';

// Relative asset paths, so the build works under https://<user>.github.io/<repo>/.
// The dev server keeps the port `@viz/core`'s `DEV_PORT` links to, or fails rather than take another.
export default defineConfig({ base: './', server: { port: 5173, strictPort: true }, build: { target: 'es2022' } });

import { defineConfig } from 'vite';

// Relative asset paths, so the build works under https://<user>.github.io/<repo>/. Two pages: the game and the pump-track sandbox.
export default defineConfig({
  base: './',
  build: { target: 'es2022', rollupOptions: { input: { main: 'index.html', sandbox: 'sandbox.html' } } },
});

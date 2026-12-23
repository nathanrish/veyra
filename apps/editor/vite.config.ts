import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // Relative addresses, so the built folder works from any path on any static host.
  oxc: { jsx: { runtime: 'automatic' } },
  build: { target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1500 },
});

import { defineConfig } from 'vite';

export default defineConfig({
  base: '/review/',
  oxc: { jsx: { runtime: 'automatic' } },
  build: { target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1500 },
});

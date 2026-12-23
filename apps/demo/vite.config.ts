import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const model = () => readFileSync(new URL('./public/assets/robot.glb', import.meta.url)).toString('base64');

export default defineConfig(({ mode }) => ({
  base: './', // Relative addresses, so the built folder works from any path on any static host.
  define: { __EMBEDDED_MODEL__: mode === 'embedded' ? JSON.stringify(model()) : 'null' },
  build: { target: 'es2022', modulePreload: { polyfill: false } },
}));

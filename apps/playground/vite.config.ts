import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  build: {
    target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 5000,
    assetsInlineLimit: (file) => file.endsWith('.jpg'), // The gallery's pictures are small, and each file is a request.
    rollupOptions: { input: { playground: page('index.html'), login: page('login/index.html'), admin: page('admin/index.html'), phone: page('phone/index.html'), visit: page('visit/index.html') } },
  },
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build, defineConfig, type Plugin } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Builds the player and hands it to the editor as text, so a published page carries its own copy. */
function playerAsText(): Plugin {
  const id = 'virtual:veyra-player';
  return {
    name: 'veyra-player-as-text',
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    async load(asked) {
      if (asked !== `\0${id}`) return;
      const result = [await build({
        root, configFile: false, logLevel: 'error',
        build: { write: false, target: 'es2022', lib: { entry: 'packages/player/src/boot.ts', formats: ['es'], fileName: 'veyra' } },
      })].flat()[0] as { output: { type: string; fileName: string; code?: string }[] };
      const files = Object.fromEntries(result.output.filter((f) => f.type === 'chunk').map((f) => [f.fileName, f.code]));
      return `export default ${JSON.stringify({ ...files, 'LICENSES.txt': licences(), 'physics-LICENSE.txt': read('node_modules/@dimforge/rapier3d-compat/LICENSE') })}`;
    },
  };
}

const read = (path: string) => readFileSync(root + path, 'utf8').trim();

function licences(): string {
  const meshopt = read('node_modules/three/examples/jsm/libs/meshopt_decoder.module.js').split('\n').filter((l) => l.startsWith('//')).slice(0, 4);
  return [
    `Veyra\n\n${read('LICENSE')}`,
    `three.js\n\n${read('node_modules/three/LICENSE')}`,
    `zod\n\n${read('node_modules/zod/LICENSE')}`,
    `meshoptimizer (MIT licence, the same terms as above)\n\n${meshopt.join('\n')}`,
  ].join('\n\n----------\n\n') + '\n';
}

export default defineConfig({
  base: './', // Relative addresses, so the built folder works from any path on any static host.
  plugins: [playerAsText()],
  oxc: { jsx: { runtime: 'automatic' } },
  worker: { format: 'es' },
  build: { target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1500, assetsInlineLimit: (file) => file.endsWith('.jpg') },
});

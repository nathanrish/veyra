// Fails when the player outgrows its budget. Counts what every visitor downloads, not parts loaded on demand.
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const BUDGET_KB = 250;
const { output } = [await build({
  configFile: false, logLevel: 'error',
  build: { write: false, target: 'es2022', lib: { fileName: 'veyra', entry: 'packages/player/src/boot.ts', formats: ['es'] } },
})].flat()[0];
const chunks = new Map(output.filter((c) => c.type === 'chunk').map((c) => [c.fileName, c]));
/** The entry and everything it always imports. */
const needed = new Set();
const need = (name) => { if (!needed.has(name)) { needed.add(name); chunks.get(name).imports.filter((i) => chunks.has(i)).forEach(need); } };
need([...chunks.values()].find((c) => c.isEntry).fileName);
let first = 0;
for (const [name, { code }] of chunks) {
  const kb = gzipSync(code, { level: 9 }).length / 1024;
  if (needed.has(name)) first += kb;
  console.log(`${name}: ${kb.toFixed(1)} KB compressed${needed.has(name) ? '' : ' (not in the first download)'}`);
}
console.log(`First download: ${first.toFixed(1)} KB`);
console.log(`Budget: ${BUDGET_KB} KB`);
if (first > BUDGET_KB) process.exit(1);

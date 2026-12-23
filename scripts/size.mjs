// Fails when the player outgrows its budget. Counts what every visitor downloads, not parts loaded on demand.
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const BUDGET_KB = 250;
const { output } = [await build({
  configFile: false, logLevel: 'error',
  build: { write: false, target: 'es2022', lib: { fileName: 'veyra', entry: 'packages/player/src/boot.ts', formats: ['es'] } },
})].flat()[0];
let first = 0;
for (const chunk of output.filter((c) => c.type === 'chunk')) {
  const kb = gzipSync(chunk.code, { level: 9 }).length / 1024;
  if (chunk.isEntry) first = kb;
  console.log(`${chunk.fileName}: ${kb.toFixed(1)} KB compressed${chunk.isEntry ? '' : ' (not in the first download)'}`);
}
console.log(`Budget: ${BUDGET_KB} KB`);
if (first > BUDGET_KB) process.exit(1);

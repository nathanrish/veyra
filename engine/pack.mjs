// Packs a finished build for the studio: every file compressed in a way that every browser can undo itself,
// with sizes and checksums, so that a page can show how far a download is and notice a damaged one.
//
//   node engine/pack.mjs <dist folder of the build> <folder to write to> <number of the version>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliDecompressSync, gzipSync } from 'node:zlib';

const [build, out, version] = process.argv.slice(2);
if (!version || !existsSync(path.join(build, 'blender.js'))) throw new Error('give the dist folder of a finished build, a folder to write to, and a version');
mkdirSync(out, { recursive: true });
const made = JSON.parse(readFileSync(path.join(build, 'manifest.json'), 'utf8'));
const files = {};
// Not named .gz: some servers would then say that the browser should unpack it, and its size would be wrong.
for (const name of ['blender.js', 'blender.wasm', 'blender.data']) {
  const file = path.join(build, name);
  const raw = existsSync(file) ? readFileSync(file) : brotliDecompressSync(readFileSync(`${file}.br`));
  const packed = gzipSync(raw, { level: 9 });
  writeFileSync(path.join(out, `${name}.packed`), packed);
  files[`${name}.packed`] = { bytes: packed.length, sha256: createHash('sha256').update(packed).digest('hex') };
}
copyFileSync(path.join(build, 'LICENSE'), path.join(out, 'LICENSE'));
// Whoever gets the engine can get exactly its source: this commit has the patches and names what they apply to.
const commit = execFileSync('git', ['log', '-1', '--format=%H', '--', 'engine/patches', 'engine/build.sh', 'engine/tools'], { encoding: 'utf8' }).trim();
writeFileSync(path.join(out, 'engine.json'), `${JSON.stringify({
  version, blender: made.blenderRevision, source: `https://github.com/nathanrish/veyra/tree/${commit}/engine`, files,
}, null, 2)}\n`);

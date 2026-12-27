// Puts the engine's files where the studio looks for them. They are too large to stand among the code, so they
// are taken from a branch of their own, and only if they are exactly the ones that engine/release.json names.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const { version, files } = JSON.parse(await readFile('engine/release.json', 'utf8'));
const kept = path.join('node_modules/.cache/veyra-engine', version), out = path.join('apps/editor/dist/engine', version);
const right = (bytes, { sha256 }) => createHash('sha256').update(bytes).digest('hex') === sha256;
await mkdir(kept, { recursive: true });
await mkdir(out, { recursive: true });
await Promise.all(Object.entries(files).map(async ([name, wanted]) => {
  const file = path.join(kept, name);
  if (!right(await readFile(file).catch(() => ''), wanted)) {
    const address = `https://raw.githubusercontent.com/nathanrish/veyra/engine-files/${version}/${name}`;
    const response = await fetch(address);
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!right(bytes, wanted)) throw new Error(`${address} is not the file that engine/release.json names`);
    await writeFile(`${file}.new`, bytes);
    await rename(`${file}.new`, file);
  }
  await copyFile(file, path.join(out, name));
}));
await copyFile('engine/release.json', path.join(out, 'engine.json'));
await copyFile('engine/LICENSE', path.join(out, 'LICENSE'));

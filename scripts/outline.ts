// Prints what recognition sees of a model file, for apps/editor/test/models.json.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { needsDecoder, readGlb } from '../apps/editor/src/recognise/glb.ts';
import { outlineOf } from '../apps/editor/src/recognise/outline.ts';

await MeshoptDecoder.ready;
for (const file of process.argv.slice(2)) {
  const glb = readGlb(new Uint8Array(readFileSync(file)).buffer);
  if (needsDecoder(glb)) glb.decode = (...ask) => MeshoptDecoder.decodeGltfBuffer(...ask);
  const outline = outlineOf(glb, basename(file).replace(/(-[0-9a-f]{6})?\.glb$/i, ''));
  console.log(JSON.stringify({ from: file, is: null, fresh: true, outline }, (_, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(4)) : v)));
}

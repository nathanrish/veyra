// Makes the review's sample project again in real Blender, and keeps what the add-on sent: BLENDER_PYTHON=... node scripts/review-samples.mjs
// It takes a few minutes, because one shot is rendered.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import { python, reviewed } from './review-blender.mjs';

const OUT = 'apps/review/public/sample';
const folder = await mkdtemp(join(tmpdir(), 'veyra-samples-'));
const { ask, project, line, files, db, close } = await reviewed('Samples');
try {
  // Blender does not open files that are packed for the web.
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const knight = await io.read('apps/editor/public/characters/knight.glb');
  await knight.transform(dequantize());
  for (const e of knight.getRoot().listExtensionsUsed()) if (/meshopt/.test(e.extensionName)) e.dispose();
  await io.write(join(folder, 'knight.glb'), knight);
  const { stdout } = await python('blender/samples.py', line, folder, join(folder, 'knight.glb')).catch((e) => { throw new Error(`${e.stdout.slice(-1500)}\n${e.stderr.slice(-3000)}`); });
  if (!stdout.includes('MADE')) throw new Error(stdout.slice(-3000));
  const { items } = await ask(`projects/${project}`);
  const pages = await Promise.all(items.map((i) => ask(`projects/${project}/items/${i.id}`)));
  const nameOf = new Map(items.map((i) => [i.id, i.name])), samples = [];
  await rm(OUT, { recursive: true, force: true }); await mkdir(OUT, { recursive: true });
  for (const { version, file, kind, name, sequence, note } of JSON.parse(await readFile(join(folder, 'sent.json'), 'utf8'))) {
    const { number, manifest } = pages.flatMap((p) => p.versions).find((v) => v.id === version);
    const [{ uses }] = (await db.query(`select uses from review_versions where id = '${version}'`)).rows;
    const called = `${name.toLowerCase()}-${number}.${file}`;
    await writeFile(join(OUT, called), files.held.get(`review/${project}/${version}/file.${file}`).body);
    samples.push({ file: called, kind, name, ...(sequence ? { sequence } : {}), note, manifest, uses: JSON.parse(uses).map(({ item, ...u }) => ({ ...u, name: nameOf.get(item) })) });
  }
  await writeFile(join(OUT, 'samples.json'), `${JSON.stringify(samples, null, 1)}\n`);
  await writeFile(join(OUT, 'LICENSE.txt'), 'The knight is from KayKit Adventurers by Kay Lousberg (www.kaylousberg.com), in the public domain (CC0).\nEverything else here was made for Veyra and is in the public domain too (CC0).\n');
  console.log(samples.map((s) => `${s.file} ${JSON.stringify(s.manifest)} ${JSON.stringify(s.uses)}`).join('\n'));
  if (process.env.KEEP) console.log(folder);
} finally { await close(); if (!process.env.KEEP) await rm(folder, { recursive: true, force: true }); }

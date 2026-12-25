// Makes the studio's realistic people from Microsoft Rocketbox's own files (MIT). The results are kept in the repository,
// so this only runs when somebody is added or changed in people.json:
//   git clone https://github.com/microsoft/Microsoft-Rocketbox <folder>
//   python -m pip install bpy
//   python scripts/people.py <folder> <made>
//   npm run people -- <folder> <made>
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const [rocketbox, made] = process.argv.slice(2);
if (!made) throw new Error('Say which folder holds Rocketbox, and which one people.py filled');
const to = 'apps/editor/public/characters/people';
const { people, clips } = JSON.parse(await readFile(new URL('people.json', import.meta.url), 'utf8'));

/** Their faces have bones too, which these animations only hold still. */
const FACE = /Lip|Mouth|Masse|Canin|Blink|Cheek|Brow|Nose|Tongue|Jaw|Eye/i;
/** Clips longer than this many seconds keep every second moment, or they would be most of the file. */
const LONG = 6;
/** Children's bones are called Bip02. */
const bone = (node) => node.getName().replace(/^Bip0\d/, 'Bip01');
const bonesOf = (root) => new Map(root.listNodes().map((n) => [bone(n), n]));
const legOf = (bones) => ['Calf', 'Foot'].reduce((sum, part) => sum + bones.get(`Bip01 L ${part}`).getTranslation()[0], 0);

await MeshoptEncoder.ready;
// It would say of each file that Blender's shine is left out.
const quiet = new Logger(Logger.Verbosity.ERROR);
const io = new NodeIO().setLogger(quiet).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await mkdir(to, { recursive: true });
const licence = (await readFile(join(rocketbox, 'LICENSE.md'), 'utf8')).trim();
const pictures = new Set(await readdir(made));

for (const [name, folder] of Object.entries(people)) {
  const model = await io.read(join(made, `${name}.glb`)), root = model.getRoot(), buffer = root.listBuffers()[0], bones = bonesOf(root);
  model.setLogger(quiet);
  // The licence asks to be in every copy, and people put these files into pages of their own.
  root.getAsset().copyright = `From Microsoft Rocketbox, changed for Veyra. ${licence}`;

  model.createExtension(EXTTextureWebP).setRequired(true);
  for (const material of root.listMaterials()) {
    const part = material.getName().split('_').at(-1);
    const picture = async (kind) => {
      const file = `${name}.${part}.${kind}.webp`;
      return pictures.has(file) ? model.createTexture(file).setImage(await readFile(join(made, file))).setMimeType('image/webp') : null;
    };
    const color = await picture('color');
    if (!color) throw new Error(`${name} has no picture for ${part}`);
    material.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(color).setNormalTexture(await picture('normal')).setMetallicFactor(0).setRoughnessFactor(part === 'head' ? 0.6 : 0.8);
    // Hair, lashes and glasses are drawn on flat pieces.
    if (part === 'opacity' || part === 'glasses') material.setAlphaMode('MASK').setAlphaCutoff(0.4).setDoubleSided(true);
  }

  for (const [called, file] of Object.entries(clips)) {
    const source = (await io.read(join(made, `${/^[fm]_/.test(file) ? file : `${/female/i.test(folder) ? 'f' : 'm'}_${file}`}.glb`))).getRoot(), from = source.listAnimations()[0];
    const size = legOf(bones) / legOf(bonesOf(source)), clip = model.createAnimation(called);
    const way = from.listChannels().find((c) => c.getTargetNode().getName() === 'MotionExtractionHelper' && c.getTargetPath() === 'translation')?.getSampler().getOutput().getArray();
    for (const channel of from.listChannels()) {
      const is = bone(channel.getTargetNode()), target = bones.get(is), path = channel.getTargetPath(), hips = is === 'Bip01';
      // Bones keep the length that this person's have. Only the hips move.
      if (!target || path === 'scale' || (path === 'translation' && !hips) || FACE.test(is)) continue;
      const times = channel.getSampler().getInput().getArray(), values = channel.getSampler().getOutput().getArray(), n = path === 'rotation' ? 4 : 3;
      const step = times.at(-1) - times[0] > LONG ? 2 : 1;
      const kept = [...times.keys()].filter((i) => i % step === 0 || i === times.length - 1);
      // On the spot: the game says where somebody goes. Rocketbox keeps the way walked beside the clip, to be taken off it.
      const value = (i, k) => path === 'rotation' ? values[i * n + k] : (values[i * n + k] - (k !== 1 && way ? way[i * n + k] : 0)) * size;
      const sampler = model.createAnimationSampler()
        .setInput(model.createAccessor().setType('SCALAR').setArray(Float32Array.from(kept, (i) => times[i] - times[0])).setBuffer(buffer))
        .setOutput(model.createAccessor().setType(n === 4 ? 'VEC4' : 'VEC3').setArray(Float32Array.from(kept.flatMap((i) => Array.from({ length: n }, (_, k) => value(i, k))))).setBuffer(buffer));
      clip.addSampler(sampler).addChannel(model.createAnimationChannel().setTargetNode(target).setTargetPath(path).setSampler(sampler));
      // They hold their arms out until something moves them. These just stand.
      if (called === 'Idle') { const first = sampler.getOutput().getElement(0, []); if (n === 4) target.setRotation(first); else target.setTranslation(first); }
    }
  }

  await model.transform(resample({ tolerance: 5e-4 }), dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder }));
  const bytes = await io.writeBinary(model);
  await writeFile(join(to, `${name}.glb`), bytes);
  console.log(`${name}.glb: ${Math.round(bytes.length / 1024)} KB, ${root.listSkins()[0].listJoints().length} joints, ${root.listAnimations().length} clips`);
}
await writeFile(join(to, 'LICENSE.txt'), `The people in this folder are from Microsoft Rocketbox, https://github.com/microsoft/Microsoft-Rocketbox\n\n${licence}\n\nChanged for Veyra by scripts/people.mjs: fewer animations with other names, and smaller pictures and files.\n`);

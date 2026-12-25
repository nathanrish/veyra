// Makes the studio's ready-made characters from KayKit's own files (CC0). The results are kept in the repository,
// so this only runs when a character is added or changed:
//   git clone https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0 <folder>/adventurers
//   git clone https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0 <folder>/skeletons
//   npm run characters -- <folder>
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

const from = process.argv[2];
if (!from) throw new Error('Say which folder holds "adventurers" and "skeletons"');
const to = 'apps/editor/public/characters';

/** What visitors and authors read, and what KayKit calls it. The first is how a character stands before anything moves. */
const CLIPS = {
  Idle: 'Idle', Walk: 'Walking_A', Run: 'Running_A', Jump: 'Jump_Full_Short', Cheer: 'Cheer', Interact: 'Interact', 'Pick up': 'PickUp', Throw: 'Throw',
  'Sit down': 'Sit_Chair_Down', Sit: 'Sit_Chair_Idle', 'Stand up': 'Sit_Chair_StandUp', Punch: 'Unarmed_Melee_Attack_Punch_A', Kick: 'Unarmed_Melee_Attack_Kick', 'Cast a spell': 'Spellcast_Shoot', 'Get hit': 'Hit_A', 'Fall down': 'Death_A',
};
const SKELETONS = { ...CLIPS, Walk: 'Walking_D_Skeletons', Rise: 'Skeletons_Awaken_Floor' };
const MADE = [
  ...['Knight', 'Barbarian', 'Mage', 'Rogue', 'Rogue_Hooded'].map((name) => ({ name, pack: 'adventurers/addons/kaykit_character_pack_adventures', clips: CLIPS })),
  ...['Minion', 'Warrior', 'Mage', 'Rogue'].map((name) => ({ name: `Skeleton_${name}`, pack: 'skeletons/addons/kaykit_character_pack_skeletons', clips: SKELETONS })),
];
/** What they come with in their hands, all of it at once. */
const HELD = /^handslot/;

await MeshoptEncoder.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await mkdir(to, { recursive: true });

for (const { name, pack, clips } of MADE) {
  const model = await io.read(join(from, pack, 'Characters/gltf', `${name}.glb`)), root = model.getRoot();
  model.setLogger(new Logger(Logger.Verbosity.WARN));

  for (const node of root.listNodes()) if (HELD.test(node.getName())) for (const held of node.listChildren()) held.dispose();

  const chosen = new Map(Object.entries(clips).map(([called, kaykit]) => [kaykit, called]));
  for (const clip of root.listAnimations()) {
    const called = chosen.get(clip.getName());
    if (called) { chosen.delete(clip.getName()); clip.setName(called); continue; }
    for (const sampler of clip.listSamplers()) sampler.dispose();
    clip.dispose();
  }
  if (chosen.size) throw new Error(`${name} has no ${[...chosen.keys()].join(', ')}`);

  // The skeleton that KayKit animates with has handles that no skin hangs on. They are of no use here.
  const skin = root.listSkins()[0], joints = skin.listJoints(), carries = new Set();
  const skinned = root.listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => p.getAttribute('JOINTS_0'));
  for (const part of skinned) {
    const which = part.getAttribute('JOINTS_0'), much = part.getAttribute('WEIGHTS_0');
    for (let i = 0; i < which.getCount(); i++) { const j = which.getElement(i, []), w = much.getElement(i, []); j.forEach((joint, k) => { if (w[k] > 0) carries.add(joints[joint]); }); }
  }
  const needed = (node) => carries.has(node) || node.getMesh() || HELD.test(node.getName()) || node.listChildren().some(needed);
  const kept = joints.filter(needed), places = joints.map((j) => Math.max(0, kept.indexOf(j)));
  for (const which of new Set(skinned.map((p) => p.getAttribute('JOINTS_0')))) which.setArray(which.getArray().map((j) => places[j]));
  const old = skin.getInverseBindMatrices(), bind = new Float32Array(kept.length * 16);
  kept.forEach((j, i) => bind.set(old.getElement(joints.indexOf(j), []), i * 16));
  old.setArray(bind);
  const spare = joints.filter((j) => !kept.includes(j));
  for (const clip of root.listAnimations()) for (const channel of clip.listChannels()) {
    if (spare.includes(channel.getTargetNode()) || HELD.test(channel.getTargetNode()?.getName() ?? '')) { channel.getSampler().dispose(); channel.dispose(); }
  }
  for (const j of spare) { skin.removeJoint(j); j.dispose(); }

  // KayKit's stand with their arms held out until something moves them. These just stand.
  for (const channel of root.listAnimations().find((c) => c.getName() === Object.keys(clips)[0]).listChannels()) {
    const node = channel.getTargetNode(), first = channel.getSampler().getOutput().getElement(0, []);
    ({ translation: () => node.setTranslation(first), rotation: () => node.setRotation(first), scale: () => node.setScale(first) })[channel.getTargetPath()]?.();
  }

  await model.transform(resample(), dedup(), prune({ keepLeaves: true }), meshopt({ encoder: MeshoptEncoder }));
  const file = `${name.toLowerCase().replace('_', '-')}.glb`, bytes = await io.writeBinary(model);
  await writeFile(join(to, file), bytes);
  console.log(`${file}: ${Math.round(bytes.length / 1024)} KB, ${kept.length} joints, ${root.listAnimations().length} clips`);
}
const licence = async (pack) => (await readFile(join(from, pack, 'LICENSE.txt'), 'utf8')).trim().split('This asset pack is here')[0].split('This characters here')[0].trim();
await writeFile(join(to, 'LICENSE.txt'), `${await licence('adventurers')}\n\n\n${await licence('skeletons')}\n\nChanged for Veyra by scripts/characters.mjs: fewer animations with other names, empty hands, and smaller files.\n`);

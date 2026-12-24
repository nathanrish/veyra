// A small figure with a skeleton, made from code: one bone for the body and one for a leg that swings.
import { Document, NodeIO } from '@gltf-transform/core';

/** With clips it stands ("Idle") and walks ("Walking_A"), and its walk leaves its place, as many do. */
export async function walker({ clips }) {
  const doc = new Document(), buffer = doc.createBuffer();
  const accessor = (array, type) => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
  // Two boxes: a body from 0.5 to 1.5 that follows the first bone, and a leg below it that follows the second.
  const position = [], joints = [], weights = [], index = [];
  for (const [bone, [w, low, high]] of [[0, [0.25, 0.5, 1.5]], [1, [0.1, 0, 0.5]]]) {
    const first = position.length / 3;
    for (let i = 0; i < 8; i++) { position.push(i & 1 ? w : -w, i & 2 ? high : low, i & 4 ? w : -w); joints.push(bone, 0, 0, 0); weights.push(1, 0, 0, 0); }
    for (const f of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) index.push(...[f[0], f[1], f[2], f[0], f[2], f[3]].map((k) => first + k));
  }
  const mesh = doc.createMesh('Figure').addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', accessor(new Float32Array(position), 'VEC3')).setAttribute('JOINTS_0', accessor(new Uint8Array(joints), 'VEC4')).setAttribute('WEIGHTS_0', accessor(new Float32Array(weights), 'VEC4'))
    .setIndices(accessor(new Uint16Array(index), 'SCALAR')).setMaterial(doc.createMaterial('Skin').setBaseColorFactor([0.9, 0.35, 0.2, 1])));
  const hips = doc.createNode('Hips').setTranslation([0, 0.5, 0]), leg = doc.createNode('Leg');
  hips.addChild(leg);
  const moved = (y) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, y, 0, 1];
  const skin = doc.createSkin('Bones').addJoint(hips).addJoint(leg).setSkeleton(hips).setInverseBindMatrices(accessor(new Float32Array([...moved(-0.5), ...moved(-0.5)]), 'MAT4'));
  doc.createScene('Scene').addChild(doc.createNode('Walker').addChild(hips).addChild(doc.createNode('Body').setMesh(mesh).setSkin(skin)));
  const clip = (name, times, tracks) => {
    const made = doc.createAnimation(name), at = accessor(new Float32Array(times), 'SCALAR');
    for (const [node, path, values, type] of tracks) {
      const sampler = doc.createAnimationSampler().setInput(at).setOutput(accessor(new Float32Array(values.flat()), type)).setInterpolation('LINEAR');
      made.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
    }
  };
  const swing = (degrees) => [Math.sin((degrees * Math.PI) / 360), 0, 0, Math.cos((degrees * Math.PI) / 360)];
  if (clips) {
    clip('Idle', [0, 1, 2], [[leg, 'rotation', [swing(0), swing(2), swing(0)], 'VEC4']]);
    clip('Walk_Backwards', [0, 1], [[leg, 'rotation', [swing(0), swing(0)], 'VEC4']]);
    clip('Walking_A', [0, 0.25, 0.75, 1], [[leg, 'rotation', [swing(0), swing(35), swing(-35), swing(0)], 'VEC4'], [hips, 'translation', [[0, 0.5, 0], [0, 0.5, 0.5], [0, 0.5, 1.5], [0, 0.5, 2]], 'VEC3']]);
  }
  return Buffer.from(await new NodeIO().writeBinary(doc));
}

// Builds the demo model from code, so the repository holds no artwork of unknown origin.
import { mkdir, writeFile } from 'node:fs/promises';
import { Document, NodeIO } from '@gltf-transform/core';
import { CapsuleGeometry, CylinderGeometry, SphereGeometry, TorusGeometry } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const doc = new Document();
const buffer = doc.createBuffer();
const linear = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const material = (name, hex, roughness, glow) => {
  const m = doc.createMaterial(name).setBaseColorFactor([...linear(hex), 1]).setMetallicFactor(0).setRoughnessFactor(roughness);
  return glow ? m.setEmissiveFactor(linear(glow)) : m;
};
const blue = material('Blue', '#2447e8', 0.38);
const white = material('White', '#fbf7ee', 0.45);
const dark = material('Dark', '#15172b', 0.25);
const red = material('Red', '#f0412e', 0.4);
const eye = material('Eye', '#ffffff', 0.3, '#bff3ff');

const accessor = (array, type) => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);
const mesh = (source, mat) => {
  source.deleteAttribute('uv');
  const geometry = mergeVertices(source);
  const { position, normal } = geometry.attributes;
  return doc.createMesh().addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', accessor(new Float32Array(position.array), 'VEC3'))
    .setAttribute('NORMAL', accessor(new Float32Array(normal.array), 'VEC3'))
    .setIndices(accessor(new Uint16Array(geometry.index.array), 'SCALAR'))
    .setMaterial(mat));
};
const node = (name, parent, at, geometry, mat, rotation) => {
  const n = doc.createNode(name).setTranslation(at);
  if (geometry) n.setMesh(mesh(geometry, mat));
  if (rotation) n.setRotation(rotation);
  parent?.addChild(n);
  return n;
};
const lying = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]; // A quarter turn about X.

const robot = node('Robot', null, [0, 0, 0]);
doc.createScene('Scene').addChild(robot);

const body = node('Body', robot, [0, 0.92, 0], new RoundedBoxGeometry(1.02, 0.96, 0.8, 5, 0.24), blue);
node('Belly', body, [0, -0.02, 0.37], new RoundedBoxGeometry(0.6, 0.5, 0.12, 4, 0.06), white);
node('Button', body, [0, 0.02, 0.43], new CylinderGeometry(0.1, 0.1, 0.06, 32), red, lying);
for (const [side, x] of [['Left', 0.27], ['Right', -0.27]]) {
  node(`${side}Leg`, robot, [x, 0.36, 0], new CylinderGeometry(0.12, 0.12, 0.36, 24), dark);
  node(`${side}Foot`, robot, [x, 0.13, 0.07], new RoundedBoxGeometry(0.38, 0.26, 0.54, 4, 0.12), white);
  // The arm's origin is its shoulder, so rotating it swings the arm.
  const arm = node(`${side}Arm`, robot, [x > 0 ? 0.6 : -0.6, 1.2, 0], new SphereGeometry(0.16, 24, 16), white);
  node(`${side}Forearm`, arm, [x > 0 ? 0.05 : -0.05, -0.33, 0], new CapsuleGeometry(0.095, 0.3, 6, 20), blue);
  node(`${side}Hand`, arm, [x > 0 ? 0.05 : -0.05, -0.6, 0], new SphereGeometry(0.155, 24, 16), red);
}
node('Neck', robot, [0, 1.45, 0], new CylinderGeometry(0.17, 0.2, 0.18, 24), dark);
const head = node('Head', robot, [0, 1.52, 0]);
node('Skull', head, [0, 0.46, 0], new RoundedBoxGeometry(1.36, 0.94, 0.94, 6, 0.3), white);
node('Face', head, [0, 0.45, 0.41], new RoundedBoxGeometry(1.06, 0.62, 0.16, 5, 0.08), dark);
const eyes = [['Left', 0.24], ['Right', -0.24]].map(([side, x]) =>
  node(`${side}Eye`, head, [x, 0.49, 0.49], new SphereGeometry(0.105, 24, 16), eye));
node('Smile', head, [0, 0.33, 0.49], new TorusGeometry(0.09, 0.02, 10, 24, Math.PI), eye, [0, 0, 1, 0]);
for (const x of [0.7, -0.7]) node('Ear', head, [x, 0.46, 0], new CylinderGeometry(0.17, 0.17, 0.14, 32), blue, [0, 0, Math.SQRT1_2, Math.SQRT1_2]);
node('Aerial', head, [0, 1.05, 0], new CylinderGeometry(0.028, 0.028, 0.3, 12), dark);
node('Bulb', head, [0, 1.24, 0], new SphereGeometry(0.115, 24, 16), red);

// One clip stored in the model itself, as an artist's tool would export it.
const blink = doc.createAnimation('Blink');
const times = accessor(new Float32Array([0, 0.07, 0.14, 0.3, 0.37, 0.44]), 'SCALAR');
const lids = accessor(new Float32Array([1, 0.08, 1, 1, 0.08, 1].flatMap((y) => [1, y, 1])), 'VEC3');
for (const e of eyes) {
  const sampler = doc.createAnimationSampler().setInput(times).setOutput(lids).setInterpolation('LINEAR');
  blink.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(e).setTargetPath('scale').setSampler(sampler));
}

const out = new URL('../apps/demo/public/assets/', import.meta.url);
await mkdir(out, { recursive: true });
const bytes = await new NodeIO().writeBinary(doc);
await writeFile(new URL('robot.glb', out), bytes);
console.log(`robot.glb: ${(bytes.length / 1024).toFixed(0)} KB`);

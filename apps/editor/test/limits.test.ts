import { expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { checkDetail, checkSize, LIMITS } from '../src/limits.ts';

const MB = 1024 * 1024;
const model = (triangles: number, texture = 0) => {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
  geometry.setIndex(new BufferAttribute(new Uint32Array(triangles * 3), 1));
  const map = new Texture();
  map.image = { width: 8, height: texture } as unknown as HTMLImageElement;
  const root = new Group().add(new Mesh(geometry, new MeshStandardMaterial(texture ? { map } : {})));
  return { root, clips: [] };
};

it('P5-20 refuses a model over a limit, and says which and by how much', () => {
  expect(() => checkSize('cat.glb', 9 * MB, 0)).not.toThrow();
  expect(() => checkSize('cat.glb', 12.5 * MB, 0)).toThrow('cat.glb is 12.5 MB. The most is 10 MB for one model.');
  expect(() => checkSize('cat.glb', 9 * MB, 35 * MB)).toThrow("to 44.0 MB. The most is 40 MB.");
  expect(() => checkDetail('cat.glb', model(LIMITS.triangles, 4096))).not.toThrow();
  expect(() => checkDetail('cat.glb', model(LIMITS.triangles + 1))).toThrow('has 500,001 triangles. The most is 500,000.');
  expect(() => checkDetail('cat.glb', model(1, 8192))).toThrow('has a texture 8192 pixels wide or high. The most is 4096.');
});

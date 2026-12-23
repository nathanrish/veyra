import { describe, expect, it } from 'vitest';
import { bevel, edgesOf, extrude, inset, meshFor, parseScene, volumeOf, type Mesh } from '@veyra/core';
import { Vector3 } from 'three';
import { geometryOf } from '../src/geometry.ts';

/** The volume the triangles enclose. It is right only if they cover every face once, the right way out. */
function volumeOfTriangles(mesh: Mesh): number {
  const p = geometryOf(mesh).getAttribute('position');
  const at = (i: number) => new Vector3().fromBufferAttribute(p, i);
  let sum = 0;
  for (let i = 0; i < p.count; i += 3) sum += at(i).dot(at(i + 1).cross(at(i + 2))) / 6;
  return sum;
}

describe('drawing edited shapes', () => {
  it('P6-08 the triangles enclose exactly the shape, hollows and all', () => {
    const cup = extrude(inset(meshFor('cylinder'), [24], 0.1).mesh, [24], -0.7).mesh;
    const cross = extrude(extrude(meshFor('box'), [2, 3], 1).mesh, [4, 5], 1).mesh;
    const round = bevel(meshFor('box'), edgesOf(meshFor('box')), 0.2, true).mesh;
    for (const mesh of [meshFor('box'), meshFor('sphere'), cup, cross, round]) expect(volumeOfTriangles(mesh)).toBeCloseTo(volumeOf(mesh), 4);
  });
  it('P6-08 a face that bends inwards is filled as it is outlined', () => {
    const corners = [[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [1, 1], [1, 3], [0, 3]].map(([x, y]) => [x, y, 0] as [number, number, number]);
    const geometry = geometryOf({ corners, faces: [corners.map((_, i) => i)] });
    const p = geometry.getAttribute('position');
    let area = 0;
    const at = (i: number) => new Vector3().fromBufferAttribute(p, i);
    for (let i = 0; i < p.count; i += 3) area += at(i + 1).sub(at(i)).cross(at(i + 2).sub(at(i))).z / 2;
    expect(area).toBeCloseTo(7);
    expect(geometry.userData.faceOf).toEqual(Array(6).fill(0));
  });
  it('P6-08 a scene keeps a shape exactly, and refuses a damaged one', () => {
    const mesh = bevel(meshFor('box'), ['6-7'], 0.123, true).mesh;
    const scene = (mesh: Mesh) => ({ formatVersion: 1, nodes: [{ id: 'a', shape: { type: 'box', mesh } }] });
    expect(parseScene(JSON.parse(JSON.stringify(scene(mesh)))).nodes[0]!.shape!.mesh).toEqual(mesh);
    expect(() => parseScene(scene({ ...mesh, faces: [...mesh.faces, mesh.faces[0]!] }))).toThrow('is damaged');
    expect(() => parseScene(scene({ ...mesh, corners: [] }))).toThrow('missing corner');
  });
});

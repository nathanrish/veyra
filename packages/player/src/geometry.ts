import { BufferGeometry, Color, Float32BufferAttribute, ShapeUtils, Vector2, Vector3 } from 'three';
import type { Mesh } from '@veyra/core';

/** Faces that meet more gently than this look like one curved surface. */
const GENTLE = Math.cos((35 * Math.PI) / 180);

/** Turns an edited shape into triangles. userData.faceOf tells which face each triangle came from. */
export function geometryOf({ corners, faces, paint }: Mesh): BufferGeometry {
  const points = corners.map((c) => new Vector3(...c));
  const areas = faces.map((ring) => {
    const sum = new Vector3(), a = new Vector3(), b = new Vector3();
    for (let i = 2; i < ring.length; i++) {
      sum.add(a.subVectors(points[ring[i - 1]!]!, points[ring[0]!]!).cross(b.subVectors(points[ring[i]!]!, points[ring[0]!]!)));
    }
    return sum;
  });
  const normals = areas.map((a) => a.clone().normalize());
  const around: number[][] = corners.map(() => []);
  faces.forEach((ring, f) => { for (const c of ring) around[c]!.push(f); });

  const position: number[] = [], normal: number[] = [], faceOf: number[] = [], paints: number[] = [];
  faces.forEach((ring, f) => {
    const flat = normals[f]!;
    const own = paint?.[f] ? [...new Color(paint[f]).toArray(), 1] : [0, 0, 0, 0];
    const smooth = ring.map((c) => {
      const sum = new Vector3();
      for (const g of around[c]!) if (normals[g]!.dot(flat) > GENTLE) sum.add(areas[g]!);
      return sum.lengthSq() ? sum.normalize() : flat;
    });
    for (const triangle of trianglesOf(ring.map((c) => points[c]!), flat)) {
      for (const i of triangle) { position.push(...points[ring[i]!]!); normal.push(...smooth[i]!); if (paint) paints.push(...own); }
      faceOf.push(f);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  if (paint) geometry.setAttribute('paint', new Float32BufferAttribute(paints, 4));
  geometry.userData.faceOf = faceOf;
  return geometry;
}

/** Cuts one face into triangles, by the places of its corners in the list. */
function trianglesOf(ring: Vector3[], normal: Vector3): number[][] {
  if (ring.length === 3) return [[0, 1, 2]];
  const across = new Vector3(), up = new Vector3();
  across.set(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0).cross(normal).normalize();
  up.crossVectors(normal, across);
  return ShapeUtils.triangulateShape(ring.map((p) => new Vector2(p.dot(across), p.dot(up))), []);
}

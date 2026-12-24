import type RAPIER from '@dimforge/rapier3d-compat';
import type { ColliderDesc } from '@dimforge/rapier3d-compat';
import { Box3, Mesh, Quaternion, Vector3, type BufferGeometry, type Matrix4, type Object3D } from 'three';

/** Measuring and placing objects in the world, whatever they are inside of. */

export const UP = new Vector3(0, 1, 0);

/** Splinters are a group of their own. The player and cars pass through them, so that nobody gets stuck on one. */
const SHARDS = 0x0002;
const EVERYTHING = 0xffff;
/** For whoever passes through splinters. */
export const PAST_SHARDS = ((EVERYTHING << 16) | (EVERYTHING & ~SHARDS)) >>> 0;
/** For the splinters themselves. */
export const AS_SHARDS = ((SHARDS << 16) | EVERYTHING) >>> 0;

/** The shorter way round from one heading to another. */
export const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Puts an object at a place in the world, whatever it is inside. */
export function place(object: Object3D, position: Vector3, rotation: Quaternion): void {
  const parent = object.parent!;
  parent.updateWorldMatrix(true, false);
  object.position.copy(parent.worldToLocal(position.clone()));
  object.quaternion.copy(parent.getWorldQuaternion(new Quaternion()).invert().multiply(rotation));
}

/** Everything drawn as part of an object, leaving out contents with a part of their own. */
export function meshesOf(root: Object3D, roles: ReadonlySet<string>): Mesh[] {
  const found: Mesh[] = [];
  const visit = (o: Object3D) => {
    if (o instanceof Mesh) found.push(o);
    for (const child of o.children) if (!roles.has(child.userData.veyraId as string)) visit(child);
  };
  root.updateWorldMatrix(true, true);
  visit(root);
  return found;
}

/** A mesh's corners in the world as it is posed now, or in another space. */
export function cornersOf(mesh: Mesh, to?: Matrix4): Float32Array {
  const count = (mesh.geometry as BufferGeometry).getAttribute('position').count;
  const corners = new Float32Array(count * 3);
  const corner = new Vector3();
  for (let i = 0; i < count; i++) {
    mesh.getVertexPosition(i, corner).applyMatrix4(mesh.matrixWorld);
    (to ? corner.applyMatrix4(to) : corner).toArray(corners, i * 3);
  }
  return corners;
}

/** The box around some meshes, in the world or in another space. */
export function boxOf(meshes: Mesh[], to?: Matrix4): Box3 {
  const box = new Box3();
  for (const mesh of meshes) box.union(new Box3().setFromArray(cornersOf(mesh, to)));
  return box;
}

/**
 * The tightest skin around some corners, or null when Rapier finds none: for corners in one line, and now and then
 * for something long and thin. Rapier itself says so only by failing once the shape is used.
 */
export function skinAround(rapier: typeof RAPIER, corners: Float32Array): ColliderDesc | null {
  const skin = rapier.ColliderDesc.convexHull(corners), made = skin?.shape.intoRaw() as { free(): void } | undefined;
  made?.free();
  return made ? skin : null;
}

import { cornersOf, inMode, middleIn, partsIn, type Mesh, type Mode, type Parts } from '@veyra/core';
import type { DetailedShape } from './engine/shape.ts';

export { cornersOf, inMode, meshOf, middleIn, moveParts, partsIn, type Mode, type Movement3, type Operation } from '@veyra/core';

/** Which kind of part is being chosen, and the chosen ones. */
export interface Shaping extends Parts { several: boolean }
export type Vec3 = [number, number, number];

/** What has to be known about a shape to choose parts of it, whether it is one of Veyra's own or a detailed one. */
export interface Editable {
  count(mode: Mode): number;
  parts(mode: Mode): string[];
  inMode(shaping: Shaping, mode: Mode): Shaping;
  /** How many corners the parts have, and the middle of them in the size people see. */
  corners(parts: Parts): number;
  middle(parts: Parts, scale: Vec3): Vec3;
  /** The colour that a face has of its own, or null. */
  colorOf(face: string): string | null;
}

export const ofMesh = (mesh: Mesh): Editable => ({
  count: (mode) => partsIn(mesh, mode).length,
  parts: (mode) => partsIn(mesh, mode),
  inMode: (shaping, mode) => inMode(mesh, shaping, mode),
  corners: (parts) => cornersOf(mesh, parts).size,
  middle: (parts, scale) => middleIn(mesh, scale, parts),
  colorOf: (face) => mesh.paint?.[Number(face)] ?? null,
});

const numbers = (parts: readonly string[]): number[] => parts.map(Number);
export const ofDetail = (shape: DetailedShape): Editable => ({
  count: (mode) => shape.count[mode],
  parts: (mode) => Array.from({ length: shape.count[mode] }, (_, i) => String(i)),
  inMode: (shaping, mode) => ({ ...shaping, mode, chosen: shape.inMode(shaping.mode, numbers(shaping.chosen), mode).map(String) }),
  corners: ({ mode, chosen }) => shape.cornersOf(mode, numbers(chosen)).size,
  middle: ({ mode, chosen }, scale) => shape.middleOf(mode, numbers(chosen)).map((v, i) => v * scale[i]!) as Vec3,
  colorOf: (face) => (shape.arrays.slots[Number(face)] ? shape.lookOf(Number(face)).color : null),
});

import {
  bevel, deleteFaces, edgeOf, edgesOf, endsOf, extrude, fillHoles, inset, inSize, meshFor, middleOf, moveCorners, type Made, type Mesh, type SceneNode,
} from '@veyra/core';

/** Which kind of part is being chosen, and the chosen ones: faces and corners by number, edges as "3-7". */
export interface Shaping { mode: Mode; chosen: readonly string[]; several: boolean }
export type Mode = 'face' | 'edge' | 'corner';
export type Vec3 = [number, number, number];

export const meshOf = (node: SceneNode): Mesh => node.shape!.mesh ?? meshFor(node.shape!.type);

export function partsIn(mesh: Mesh, mode: Mode): string[] {
  if (mode === 'edge') return edgesOf(mesh);
  return (mode === 'face' ? mesh.faces : mesh.corners).map((_, i) => String(i));
}

export function cornersOf(mesh: Mesh, { mode, chosen }: Shaping): Set<number> {
  return new Set(chosen.flatMap((part) => (mode === 'face' ? mesh.faces[Number(part)]! : mode === 'edge' ? endsOf(part) : [Number(part)])));
}

/** The same place on the shape, as parts of another kind. */
export function inMode(mesh: Mesh, shaping: Shaping, mode: Mode): Shaping {
  const corners = cornersOf(mesh, shaping);
  const inside = (part: string) => [...cornersOf(mesh, { ...shaping, mode, chosen: [part] })].every((c) => corners.has(c));
  return { ...shaping, mode, chosen: partsIn(mesh, mode).filter(inside) };
}

/** The edges an operation works on: the chosen ones, those of the chosen faces, or all of them. */
function edgesFor(mesh: Mesh, shaping: Shaping): string[] {
  if (!shaping.chosen.length) return edgesOf(mesh);
  if (shaping.mode === 'edge') return [...shaping.chosen];
  if (shaping.mode === 'corner') return [...inMode(mesh, shaping, 'edge').chosen];
  return [...new Set(shaping.chosen.flatMap((f) => { const ring = mesh.faces[Number(f)]!; return ring.map((c, i) => edgeOf(c, ring[(i + 1) % ring.length]!)); }))];
}

export type Operation = 'extrude' | 'inset' | 'bevel' | 'round' | 'delete' | 'fill';

export function operate(mesh: Mesh, scale: Vec3, shaping: Shaping, operation: Operation, amount: number): Made {
  const faces = (shaping.mode === 'face' ? shaping : inMode(mesh, shaping, 'face')).chosen.map(Number);
  const corners = cornersOf(mesh, shaping);
  return inSize(mesh, scale, (m) => {
    switch (operation) {
      case 'extrude': return extrude(m, faces, amount);
      case 'inset': return inset(m, faces, amount);
      case 'bevel': return bevel(m, edgesFor(m, shaping), amount);
      case 'round': return bevel(m, edgesFor(m, shaping), amount, true);
      case 'delete': return deleteFaces(m, faces);
      case 'fill': return fillHoles(m, corners);
    }
  });
}

/** The middle of the chosen parts, in the size people see. */
export function middleIn(mesh: Mesh, scale: Vec3, shaping: Shaping): Vec3 {
  return middleOf(mesh, cornersOf(mesh, shaping)).map((v, i) => v * scale[i]!) as Vec3;
}

/** Moves the chosen parts by a rule given in the size people see. */
export function moved(mesh: Mesh, scale: Vec3, shaping: Shaping, move: (corner: Vec3) => Vec3): Mesh {
  return moveCorners(mesh, cornersOf(mesh, shaping), (c) =>
    move(c.map((v, i) => v * scale[i]!) as Vec3).map((v, i) => (scale[i] ? v / scale[i]! : c[i]!)) as Vec3);
}

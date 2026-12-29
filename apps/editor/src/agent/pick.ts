import { edgesOf, endsOf, type Mesh } from '@veyra/core';
import type { DetailedShape } from '../engine/shape.ts';
import type { Vec3 } from '../shaping.ts';

/** Finds the faces and edges that words such as "top" mean, on Veyra's own shapes and on detailed ones. */

export const PLACES = ['all', 'top', 'bottom', 'left', 'right', 'front', 'back', 'sides', 'upright', 'outside', 'inside'] as const;
export type Place = (typeof PLACES)[number];
const WAYS: Partial<Record<Place, Vec3>> = { top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1] };

/** A face or an edge: its name, its corners, and in the size people see. */
interface Bit { name: string; ring: Vec3[] }

const sized = (scale: Vec3) => (c: Vec3): Vec3 => c.map((v, i) => v * (scale[i]! || 1)) as Vec3;
export const bitsOfMesh = (mesh: Mesh, kind: 'face' | 'edge', scale: Vec3): Bit[] => {
  const at = mesh.corners.map((c) => sized(scale)(c as Vec3));
  return kind === 'face' ? mesh.faces.map((ring, i) => ({ name: String(i), ring: ring.map((c) => at[c]!) }))
    : edgesOf(mesh).map((name) => ({ name, ring: [...endsOf(name)].map((c) => at[c]!) }));
};
export const bitsOfDetail = (shape: DetailedShape, kind: 'face' | 'edge', scale: Vec3): Bit[] => {
  const at = (c: number) => sized(scale)(shape.corner(c)), { edges } = shape.arrays;
  return Array.from({ length: shape.count[kind] }, (_, i) => ({ name: String(i), ring: (kind === 'face' ? shape.ringOf(i) : [edges[i * 2]!, edges[i * 2 + 1]!]).map(at) }));
};

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const long = (a: Vec3): number => Math.hypot(...a) || 1;
const middle = ({ ring }: Bit): Vec3 => [0, 1, 2].map((a) => ring.reduce((sum, c) => sum + c[a]!, 0) / ring.length) as Vec3;
/** The way a face looks, or the way an edge runs. */
function wayOf({ ring }: Bit): Vec3 {
  if (ring.length === 2) { const d = ring[1]!.map((v, i) => v - ring[0]![i]!) as Vec3, l = long(d); return d.map((v) => v / l) as Vec3; }
  const sum: Vec3 = [0, 0, 0];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    sum[0] += (a[1] - b[1]) * (a[2] + b[2]); sum[1] += (a[2] - b[2]) * (a[0] + b[0]); sum[2] += (a[0] - b[0]) * (a[1] + b[1]);
  });
  const l = long(sum);
  return sum.map((v) => v / l) as Vec3;
}

/** The names of what is meant. For a side it is only what lies outermost there, so "top" is not every face that looks up. */
export function pick(bits: readonly Bit[], place: Place, near?: Vec3): string[] {
  let found = [...bits];
  const way = WAYS[place];
  if (way) {
    const edges = bits[0]?.ring.length === 2, heights = bits.flatMap((b) => b.ring.map((c) => dot(c, way)));
    let most = -Infinity, least = Infinity;
    for (const h of heights) { most = Math.max(most, h); least = Math.min(least, h); }
    const slack = (most - least) * 0.01 + 1e-6;
    if (edges) found = found.filter((b) => b.ring.every((c) => dot(c, way) > most - slack));
    else {
      found = found.filter((b) => dot(wayOf(b), way) > 0.9);
      const out = Math.max(...found.map((b) => dot(middle(b), way)));
      found = found.filter((b) => dot(middle(b), way) > out - slack);
    }
  } else if (place === 'sides') found = found.filter((b) => Math.abs(wayOf(b)[1]) < 0.5);
  else if (place === 'upright') found = found.filter((b) => Math.abs(wayOf(b)[1]) > 0.9);
  else if (place === 'outside' || place === 'inside') {
    const all = bits.flatMap((b) => b.ring), low = [0, 1, 2].map((a) => all.reduce((m, c) => Math.min(m, c[a]!), Infinity)), high = [0, 1, 2].map((a) => all.reduce((m, c) => Math.max(m, c[a]!), -Infinity));
    const from = low.map((v, a) => (v + high[a]!) / 2) as Vec3;
    found = found.filter((b) => b.ring.length > 2 && (dot(wayOf(b), middle(b).map((v, i) => v - from[i]!) as Vec3) > 0) === (place === 'outside'));
  }
  if (near && found.length > 1) {
    const away = (b: Bit) => long(middle(b).map((v, i) => v - near[i]!) as Vec3);
    found = [found.reduce((best, b) => (away(b) < away(best) ? b : best))];
  }
  return found.map((b) => b.name);
}

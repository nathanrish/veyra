import type { Look, Mode, Spot } from '@veyra/core';
import { MOST_DESCRIBED } from '@veyra/core';
import type { Vec3 } from '../shaping.ts';

/** A shape as the engine writes it, see look() in engine/host/shape_work.py. A loop is one corner of one face. */
export interface Arrays {
  corners: Float32Array;
  /** The corner of each loop, and the way the surface looks there. */
  loops: Int32Array; normals: Float32Array; uvs?: Float32Array;
  /** Where the loops of each face begin, and which look it has. */
  starts: Int32Array; slots: Int32Array;
  /** Three loops for each triangle, and its face. */
  triangles: Int32Array; faces: Int32Array;
  /** Two corners each. */
  edges: Int32Array;
}

type Ray = { from: Vec3; along: Vec3 };
const exact = (v: number): number => Math.round(v * 1e5) / 1e5 || 0;

/** A detailed shape at one moment, for drawing and for choosing parts of it. Parts are numbers, which hold only for this moment. */
export class DetailedShape {
  readonly count: Record<Mode, number>;
  #edgesOfFace: { starts: Int32Array; edges: Int32Array } | null = null;

  constructor(readonly key: string, readonly arrays: Arrays, readonly looks: readonly Look[]) {
    this.count = { face: arrays.starts.length, edge: arrays.edges.length / 2, corner: arrays.corners.length / 3 };
  }

  get bytes(): number { return Object.values(this.arrays as unknown as Record<string, Float32Array>).reduce((sum, a) => sum + a.byteLength, 0); }
  get triangles(): number { return this.arrays.faces.length; }

  corner(c: number): Vec3 { const { corners } = this.arrays; return [corners[c * 3]!, corners[c * 3 + 1]!, corners[c * 3 + 2]!]; }
  #end(face: number): number { return this.arrays.starts[face + 1] ?? this.arrays.loops.length; }
  ringOf(face: number): number[] { return [...this.arrays.loops.subarray(this.arrays.starts[face]!, this.#end(face))]; }
  lookOf(face: number): Look { return this.looks[this.arrays.slots[face]!]!; }

  /** The corners that some parts have. */
  cornersOf(mode: Mode, parts: readonly number[]): Set<number> {
    const found = new Set<number>(), { edges, loops } = this.arrays;
    for (const p of parts) {
      if (mode === 'corner') found.add(p);
      else if (mode === 'edge') { found.add(edges[p * 2]!); found.add(edges[p * 2 + 1]!); }
      else for (let l = this.arrays.starts[p]!; l < this.#end(p); l++) found.add(loops[l]!);
    }
    return found;
  }

  /** The edges around each face, found once and only when they are asked for. */
  edgesAround(face: number): number[] {
    if (!this.#edgesOfFace) {
      const { edges, loops, starts } = this.arrays;
      // The edges that begin at each corner, as a chain: far quicker than a map when there are a hundred thousand.
      const first = new Int32Array(this.count.corner).fill(-1), next = new Int32Array(this.count.edge);
      for (let e = 0; e < next.length; e++) { const from = edges[e * 2]!; next[e] = first[from]!; first[from] = e; }
      const between = (a: number, b: number): number => { let e = first[a]!; while (e >= 0 && edges[e * 2 + 1] !== b) e = next[e]!; return e; };
      const found = new Int32Array(loops.length);
      for (let f = 0; f < starts.length; f++) for (let l = starts[f]!, end = this.#end(f); l < end; l++) {
        const a = loops[l]!, b = loops[l + 1 < end ? l + 1 : starts[f]!]!;
        const e = between(a, b);
        found[l] = e >= 0 ? e : between(b, a);
      }
      this.#edgesOfFace = { starts, edges: found };
    }
    return [...this.#edgesOfFace.edges.subarray(this.arrays.starts[face]!, this.#end(face))].filter((e) => e >= 0);
  }

  /** The same place on the shape, as parts of another kind. */
  inMode(from: Mode, parts: readonly number[], to: Mode): number[] {
    if (from === to) return [...parts];
    if (parts.length === this.count[from]) return Array.from({ length: this.count[to] }, (_, i) => i);
    const corners = this.cornersOf(from, parts), found: number[] = [];
    if (to === 'corner') return [...corners];
    const { edges, loops, starts } = this.arrays;
    if (to === 'edge') { for (let e = 0; e < this.count.edge; e++) if (corners.has(edges[e * 2]!) && corners.has(edges[e * 2 + 1]!)) found.push(e); return found; }
    face: for (let f = 0; f < starts.length; f++) {
      for (let l = starts[f]!, end = this.#end(f); l < end; l++) if (!corners.has(loops[l]!)) continue face;
      found.push(f);
    }
    return found;
  }

  middleOf(mode: Mode, parts: readonly number[]): Vec3 {
    const sum: Vec3 = [0, 0, 0], corners = this.cornersOf(mode, parts), { corners: at } = this.arrays;
    for (const c of corners) for (const a of [0, 1, 2] as const) sum[a] += at[c * 3 + a]!;
    return sum.map((v) => v / Math.max(corners.size, 1)) as Vec3;
  }

  /** The way a face looks, with the length of one. */
  outOf(face: number): Vec3 {
    const ring = this.ringOf(face).map((c) => this.corner(c)), sum: Vec3 = [0, 0, 0];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      sum[0] += (a[1] - b[1]) * (a[2] + b[2]); sum[1] += (a[2] - b[2]) * (a[0] + b[0]); sum[2] += (a[0] - b[0]) * (a[1] + b[1]);
    });
    const long = Math.hypot(...sum) || 1;
    return sum.map((v) => v / long) as Vec3;
  }

  /** Says which parts are meant without their numbers. Answers null when they are too many to describe. */
  describe(mode: Mode, parts: readonly number[]): Spot | null {
    if (!parts.length || parts.length === this.count[mode]) return { mode, all: true };
    if (parts.length > MOST_DESCRIBED) return null;
    return {
      mode, parts: parts.map((p) => {
        const at = this.middleOf(mode, [p]);
        if (mode === 'corner') return at.map(exact);
        if (mode === 'face') return [...at, ...this.outOf(p)].map(exact);
        const [a, b] = [this.corner(this.arrays.edges[p * 2]!), this.corner(this.arrays.edges[p * 2 + 1]!)];
        const way = b.map((v, i) => v - a[i]!), long = Math.hypot(...way) || 1;
        return [...at, ...way.map((v) => v / long)].map(exact);
      }),
    };
  }

  /** The nearest face that a line meets, both in the shape's own terms. Only sides that look at where it comes from count. */
  faceAlong({ from: [ox, oy, oz], along: [dx, dy, dz] }: Ray): { face: number; far: number } | null {
    const { corners, loops, triangles, faces } = this.arrays;
    let face = -1, best = Infinity;
    for (let t = 0, i = 0; t < faces.length; t++, i += 3) {
      const a = loops[triangles[i]!]! * 3, b = loops[triangles[i + 1]!]! * 3, c = loops[triangles[i + 2]!]! * 3;
      const ax = corners[a]!, ay = corners[a + 1]!, az = corners[a + 2]!;
      const ux = corners[b]! - ax, uy = corners[b + 1]! - ay, uz = corners[b + 2]! - az;
      const vx = corners[c]! - ax, vy = corners[c + 1]! - ay, vz = corners[c + 2]! - az;
      const px = dy * vz - dz * vy, py = dz * vx - dx * vz, pz = dx * vy - dy * vx;
      const side = ux * px + uy * py + uz * pz;
      if (side <= 1e-14) continue;
      const sx = ox - ax, sy = oy - ay, sz = oz - az;
      const u = sx * px + sy * py + sz * pz;
      if (u < 0 || u > side) continue;
      const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
      const v = dx * qx + dy * qy + dz * qz;
      if (v < 0 || u + v > side) continue;
      const far = (vx * qx + vy * qy + vz * qz) / side;
      if (far > 1e-9 && far < best) { best = far; face = faces[t]!; }
    }
    return face < 0 ? null : { face, far: best };
  }
}

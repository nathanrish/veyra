import type { SceneNode } from './format.ts';
import {
  bevel, deleteFaces, edgeOf, edgesOf, endsOf, extrude, fillHoles, inset, inSize, meshFor, middleOf, moveCorners, normalOf, shortened, type Made, type Mesh,
} from './mesh.ts';

/** Choosing parts of a shape, working on them, and describing them so that they are found again after the shape has changed. */

type Vec3 = [number, number, number];
export type Mode = 'face' | 'edge' | 'corner';
/** Faces and corners by number, edges as "3-7". */
export interface Parts { mode: Mode; chosen: readonly string[] }

const plain = new Map<string, Mesh>();
/** The shape of a node. Plain ones are shared, so that work done on them once can be used again. */
export function meshOf(node: SceneNode): Mesh {
  const { mesh, type } = node.shape!;
  if (mesh) return mesh;
  if (!plain.has(type)) plain.set(type, meshFor(type));
  return plain.get(type)!;
}

export function partsIn(mesh: Mesh, mode: Mode): string[] {
  if (mode === 'edge') return edgesOf(mesh);
  return (mode === 'face' ? mesh.faces : mesh.corners).map((_, i) => String(i));
}

export function cornersOf(mesh: Mesh, { mode, chosen }: Parts): Set<number> {
  return new Set(chosen.flatMap((part) => (mode === 'face' ? mesh.faces[Number(part)]! : mode === 'edge' ? endsOf(part) : [Number(part)])));
}

/** The same place on the shape, as parts of another kind. */
export function inMode<T extends Parts>(mesh: Mesh, parts: T, mode: Mode): T {
  const corners = cornersOf(mesh, parts);
  const inside = (part: string) => [...cornersOf(mesh, { mode, chosen: [part] })].every((c) => corners.has(c));
  return { ...parts, mode, chosen: partsIn(mesh, mode).filter(inside) };
}

const around = (ring: readonly number[]): string[] => ring.map((c, i) => edgeOf(c, ring[(i + 1) % ring.length]!));

/** The edges an operation works on: the chosen ones, those of the chosen faces, or all of them. */
function edgesFor(mesh: Mesh, parts: Parts): string[] {
  if (!parts.chosen.length) return edgesOf(mesh);
  if (parts.mode === 'edge') return [...parts.chosen];
  if (parts.mode === 'corner') return [...inMode(mesh, parts, 'edge').chosen];
  return [...new Set(parts.chosen.flatMap((f) => around(mesh.faces[Number(f)]!)))];
}

export type Operation = 'extrude' | 'inset' | 'bevel' | 'round' | 'delete' | 'fill';

export function operate(mesh: Mesh, scale: Vec3, parts: Parts, operation: Operation, amount: number): Made {
  const faces = (parts.mode === 'face' ? parts : inMode(mesh, parts, 'face')).chosen.map(Number);
  const corners = cornersOf(mesh, parts);
  return inSize(mesh, scale, (m) => {
    switch (operation) {
      case 'extrude': return extrude(m, faces, amount);
      case 'inset': return inset(m, faces, amount);
      case 'bevel': return bevel(m, edgesFor(m, parts), amount);
      case 'round': return bevel(m, edgesFor(m, parts), amount, true);
      case 'delete': return deleteFaces(m, faces);
      case 'fill': return fillHoles(m, corners);
    }
  });
}

/** The middle of the chosen parts, in the size people see. */
export function middleIn(mesh: Mesh, scale: Vec3, parts: Parts): Vec3 {
  return middleOf(mesh, cornersOf(mesh, parts)).map((v, i) => v * scale[i]!) as Vec3;
}

/** How parts are moved, in the size people see. Turning and resizing are around their middle. */
export interface Movement3 {
  by?: Vec3;
  turn?: { around: Vec3; degrees: number };
  /** Shares of the size along each axis, or along the axes after a turn (x, y, z, w). */
  size?: { by: Vec3; along?: [number, number, number, number] };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function turned(v: Vec3, axis: Vec3, degrees: number): Vec3 {
  const length = Math.hypot(...axis) || 1, k = axis.map((x) => x / length) as Vec3;
  const angle = (degrees * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
  const c = cross(k, v), along = dot(k, v) * (1 - cos);
  return v.map((x, i) => x * cos + c[i]! * sin + k[i]! * along) as Vec3;
}
const byQuaternion = (v: Vec3, [x, y, z, w]: readonly number[], back = false): Vec3 => {
  const q: Vec3 = back ? [-x!, -y!, -z!] : [x!, y!, z!];
  const t = cross(q, v).map((c) => 2 * c) as Vec3, u = cross(q, t);
  return v.map((c, i) => c + w! * t[i]! + u[i]!) as Vec3;
};

export function moveParts(mesh: Mesh, scale: Vec3, parts: Parts, { by = [0, 0, 0], turn, size }: Movement3): Mesh {
  const middle = middleIn(mesh, scale, parts);
  const move = (corner: Vec3): Vec3 => {
    let v = corner.map((c, i) => c - middle[i]!) as Vec3;
    if (turn) v = turned(v, turn.around, turn.degrees);
    if (size) {
      const { along } = size;
      if (along) v = byQuaternion(v, along, true);
      v = v.map((c, i) => c * size.by[i]!) as Vec3;
      if (along) v = byQuaternion(v, along);
    }
    return v.map((c, i) => c + middle[i]! + by[i]!) as Vec3;
  };
  return moveCorners(mesh, cornersOf(mesh, parts), (c) =>
    move(c.map((v, i) => v * scale[i]!) as Vec3).map((v, i) => (scale[i] ? v / scale[i]! : c[i]!)) as Vec3);
}

// Describing parts

/** The name of every face, by where it came from. They live beside a shape, not in it, so a scene never carries them. */
const known = new WeakMap<Mesh, string[]>();

export function namesOf(mesh: Mesh): string[] {
  if (!known.has(mesh)) known.set(mesh, mesh.faces.map((_, f) => `f${f}`));
  return known.get(mesh)!;
}
/** Two faces can come from the same place, such as two sides that meet the same neighbour. They get a number. */
export function setNames(mesh: Mesh, names: readonly string[]): void {
  const seen = new Map<string, number>();
  const total = new Map<string, number>();
  for (const n of names) total.set(n, (total.get(n) ?? 0) + 1);
  known.set(mesh, names.map((n) => {
    if (total.get(n) === 1) return n;
    seen.set(n, (seen.get(n) ?? 0) + 1);
    return `${n}~${seen.get(n)}`;
  }));
}
/** Carries out work on a shape, and names the faces it makes after the step. */
export function namedWork<T extends { mesh: Mesh }>(before: Mesh, step: string, work: (mesh: Mesh) => T): T {
  const done = work({ ...before, names: { step, of: namesOf(before) } });
  const { names, ...mesh } = done.mesh;
  setNames(mesh, names!.of);
  return { ...done, mesh };
}

interface FaceSign { name: string; out: Vec3; at: Vec3 }
/** Chosen parts by what they are, not by their number. An edge is where two faces meet, and a corner where several do. */
export interface Signs {
  mode: Mode;
  /** Every part, also those that an earlier change adds. */
  all?: boolean;
  /** Nothing was chosen, which to some work means everything. */
  none?: boolean;
  faces: FaceSign[];
  /** For edges and corners: which of the faces above meet there. */
  meet?: { of: number[]; at: Vec3 }[];
}

const short = (v: Vec3): Vec3 => v.map((x) => Math.round(x * 1e4) / 1e4 || 0) as Vec3;
const middle = (mesh: Mesh, parts: Parts) => middleOf(mesh, cornersOf(mesh, parts));
/** The middle of a face by area, which stays where it is when a side gets another corner. */
export function centreOf(mesh: Mesh, face: number): Vec3 {
  const ring = mesh.faces[face]!.map((c) => mesh.corners[c]!), out = normalOf(mesh, face), first = ring[0]!;
  let area = 0;
  const sum: Vec3 = [0, 0, 0];
  for (let i = 2; i < ring.length; i++) {
    const [b, c] = [ring[i - 1]!, ring[i]!];
    const part = dot(out, cross(b.map((v, a) => v - first[a]!) as Vec3, c.map((v, a) => v - first[a]!) as Vec3));
    area += part;
    for (const a of [0, 1, 2] as const) sum[a] += ((first[a] + b[a] + c[a]) / 3) * part;
  }
  return Math.abs(area) < 1e-10 ? middle(mesh, { mode: 'face', chosen: [String(face)] }) : sum.map((v) => v / area) as Vec3;
}

/** The faces that have each corner, and each edge. */
function meetings(mesh: Mesh, mode: 'edge' | 'corner'): Map<string, number[]> {
  const found = new Map<string, number[]>();
  mesh.faces.forEach((ring, f) => {
    for (const part of mode === 'edge' ? around(ring) : ring.map(String)) found.set(part, [...(found.get(part) ?? []), f]);
  });
  return found;
}

export function describe(mesh: Mesh, { mode, chosen }: Parts): Signs {
  if (!chosen.length) return { mode, all: true, none: true, faces: [] };
  if (chosen.length === partsIn(mesh, mode).length) return { mode, all: true, faces: [] };
  const names = namesOf(mesh);
  const numbers = new Map<number, number>();
  const faces: FaceSign[] = [];
  const sign = (f: number) => {
    if (!numbers.has(f)) {
      numbers.set(f, faces.length);
      faces.push({ name: names[f]!, out: short(normalOf(mesh, f)), at: short(centreOf(mesh, f)) });
    }
    return numbers.get(f)!;
  };
  if (mode === 'face') { for (const f of chosen) sign(Number(f)); return { mode, faces }; }
  const meet = meetings(mesh, mode);
  return { mode, meet: chosen.map((part) => ({ of: meet.get(part)!.map(sign), at: short(middle(mesh, { mode, chosen: [part] })) })), faces };
}

/** The description fits nothing any more, or several things equally well. */
export interface Lost { why: 'gone' | 'unclear'; maybe: string[] }

const far = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** The one that is clearly nearer than all others. */
function nearest<T>(from: readonly T[], away: (x: T) => number): T | null {
  const order = from.map((x) => ({ x, d: away(x) })).sort((a, b) => a.d - b.d);
  if (!order.length) return null;
  return order.length === 1 || order[0]!.d < order[1]!.d * 0.5 - 2e-4 ? order[0]!.x : null;
}

/** Finds described parts in a shape that may have changed. It never picks one of several that fit alike. */
export function find(mesh: Mesh, signs: Signs): string[] | Lost {
  if (signs.none) return [];
  if (signs.all) return partsIn(mesh, signs.mode);
  const names = namesOf(mesh);
  const byName = new Map(names.map((n, f) => [n, f]));
  const out = (f: number) => normalOf(mesh, f);
  const away = (sign: FaceSign) => (f: number) => far(centreOf(mesh, f), sign.at);
  const alike = (sign: FaceSign, f: number) => dot(sign.out, out(f)) > 0.9;
  const face = (sign: FaceSign): number | Lost => {
    const { name } = sign;
    const exact = byName.get(name);
    if (exact !== undefined && !name.includes('~')) return exact;
    // From the same step, doing the same there, and sharing at least one of the faces it came from.
    const [step, role, a, b] = name.replace(/~\d+$/, '').split('.');
    const family = role === undefined ? [] : names.flatMap((n, f) => {
      const [s, r, c, d] = n.replace(/~\d+$/, '').split('.');
      return s === step && r === role && ((a && (c === a || (role === 'strip' && d === a))) || (b && (d === b || (role === 'strip' && c === b)))) && alike(sign, f) ? [f] : [];
    });
    const closest = nearest(family, away(sign));
    if (closest !== null) return closest;
    if (family.length) return { why: 'unclear', maybe: family.map(String) };
    return { why: 'gone', maybe: mesh.faces.map((_, f) => f).filter((f) => alike(sign, f)).sort((p, q) => away(sign)(p) - away(sign)(q)).slice(0, 3).map(String) };
  };
  const faces = signs.faces.map(face);
  if (signs.mode === 'face') {
    const lost = faces.find((f) => typeof f !== 'number') as Lost | undefined;
    return lost ?? [...new Set(faces.map(String))];
  }
  const { mode } = signs;
  const meet = meetings(mesh, mode as 'edge' | 'corner');
  const found: string[] = [];
  for (const { of, at } of signs.meet ?? []) {
    const here = of.map((i) => faces[i]!);
    const place = (part: string) => far(middle(mesh, { mode, chosen: [part] }), at);
    const order = (parts: string[]) => parts.sort((p, q) => place(p) - place(q)).slice(0, 3);
    const some = here.filter((f) => typeof f === 'number');
    const near = [...meet].filter(([, all]) => some.some((f) => all.includes(f))).map(([part]) => part);
    if (some.length < here.length) return { why: (here.find((f) => typeof f !== 'number') as Lost).why, maybe: order(near.length ? near : [...meet.keys()]) };
    // Beside a hole an edge has one face, and stays the edge of a hole.
    const fits = near.filter((part) => { const all = meet.get(part)!; return some.every((f) => all.includes(f)) && (mode === 'corner' || all.length === some.length); });
    // A face put between the two, such as the frame of an inset, came from them and stands in for them, if the place is still the same.
    const stands = (all: number[], i: number) => all.some((f) => names[f] === signs.faces[i]!.name || names[f]!.includes(`.${shortened(signs.faces[i]!.name)}`));
    if (!fits.length) fits.push(...near.filter((part) => { const all = meet.get(part)!; return of.every((i) => stands(all, i)) && (mode === 'corner' || all.length === some.length) && place(part) < 0.05; }));
    const one = nearest(fits, place);
    if (one === null) return { why: fits.length ? 'unclear' : 'gone', maybe: order(fits.length ? fits : near) };
    found.push(one);
  }
  return [...new Set(found)];
}

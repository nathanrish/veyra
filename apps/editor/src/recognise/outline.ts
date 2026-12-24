import { isPacked, matrixOf, numbersOf, STRAIGHT, times, type Glb, type Matrix } from './glb.ts';

/**
 * What a model looks like in a few numbers: its things, their names, and the loose pieces they are made of.
 * This is all that the rules get to see, so that they can be tested without the models.
 */

export type Vec3 = [number, number, number];

export interface Lump {
  min: Vec3;
  max: Vec3;
  triangles: number;
  /** The furthest corner from its middle, seen along each axis, and seen from anywhere. */
  reach: Vec3;
  far: number;
}
/** A piece that hangs together. "First" is one of its triangles, counted through all of the mesh. */
export interface Piece extends Lump { first: number }

export interface Thing extends Lump {
  /** Its place in the file. */
  place: number;
  parent: number | null;
  /** Where it turns, which for a well-made door is its hinge. */
  at: Vec3;
  name: string;
  mesh: string;
  materials: { name: string; clear: boolean; glows: boolean }[];
  /** The largest ones first. Null when they could not be read. */
  pieces: Piece[] | null;
  /** How many there are, also those too small to be listed. */
  loose: number;
}

export interface Outline {
  /** The name of the file, less its ending. */
  file: string;
  /** Those with something to show. */
  things: Thing[];
  /** Empty groups that hold others. */
  groups: { place: number; parent: number | null; at: Vec3; name: string }[];
  clips: string[];
  /** Names of the bones, when it has a skeleton. */
  bones: string[];
  /** Why its loose pieces could not be read, if they could not. */
  packed: boolean;
}

/** Pieces beyond this many say nothing more about what something is. */
const MOST_PIECES = 160;

export function outlineOf(glb: Glb, file: string): Outline {
  const { json } = glb, nodes = json.nodes ?? [];
  const outline: Outline = { file, things: [], groups: [], clips: (json.animations ?? []).map((a) => a.name ?? ''), bones: (json.skins ?? []).flatMap((s) => s.joints.map((j) => nodes[j]?.name ?? '')), packed: false };
  const bones = new Set((json.skins ?? []).flatMap((s) => s.joints));
  const seen = new Set<number>();
  const walk = (place: number, parent: number | null, within: Matrix): void => {
    const node = nodes[place];
    if (!node || seen.has(place)) return;
    seen.add(place);
    const matrix = times(within, matrixOf(node)), mesh = node.mesh === undefined ? undefined : json.meshes?.[node.mesh];
    const at = [matrix[12]!, matrix[13]!, matrix[14]!].map(short) as Vec3;
    const read = mesh && lumpsOf(glb, node.mesh!, matrix);
    if (read) {
      if (!read.pieces) outline.packed = true;
      const materials = [...new Set(mesh.primitives.map((p) => p.material))].flatMap((m) => {
        const material = m === undefined ? undefined : json.materials?.[m];
        if (!material) return [];
        const clear = material.alphaMode === 'BLEND' || !!material.extensions?.['KHR_materials_transmission'];
        return [{ name: material.name ?? '', clear, glows: !!material.emissiveFactor?.some((v) => v > 0.05) }];
      });
      outline.things.push({ place, parent, at, name: node.name ?? '', mesh: mesh.name ?? '', materials, ...read });
    } else if (!bones.has(place)) outline.groups.push({ place, parent, at, name: node.name ?? '' });
    for (const child of node.children ?? []) walk(child, place, matrix);
  };
  for (const place of json.scenes?.[json.scene ?? 0]?.nodes ?? []) walk(place, null, STRAIGHT);
  return outline;
}

interface Read extends Lump { pieces: Piece[] | null; loose: number }

/** Every corner of a mesh, with the triangles between them. */
export interface Net { points: Float64Array; index: Uint32Array; /** The triangle that each primitive begins with. */ starts: number[] }

/** The corners and triangles of a mesh, or null when they are kept in a way that is not read here. */
export function netOf(glb: Glb, mesh: number): Net | null {
  const primitives = glb.json.meshes![mesh]!.primitives, all: { points: Float64Array; index: Float64Array | null }[] = [];
  for (const p of primitives) {
    if (p.mode !== undefined && p.mode !== 4) return null;
    if (isPacked(p) || p.attributes['POSITION'] === undefined) return null;
    const points = numbersOf(glb, p.attributes['POSITION']), index = p.indices === undefined ? null : numbersOf(glb, p.indices);
    if (!points || (p.indices !== undefined && !index)) return null;
    all.push({ points, index });
  }
  const points = new Float64Array(all.reduce((sum, a) => sum + a.points.length, 0));
  const index = new Uint32Array(all.reduce((sum, a) => sum + (a.index ? a.index.length : a.points.length / 3), 0));
  const starts: number[] = [];
  let p = 0, i = 0;
  for (const a of all) {
    starts.push(i / 3);
    points.set(a.points, p * 3);
    const corners = a.points.length / 3;
    if (a.index) for (const v of a.index) index[i++] = v < corners ? v + p : p; else for (let v = 0; v < corners; v++) index[i++] = v + p;
    p += corners;
  }
  return { points, index, starts };
}

/** For every triangle, the number of the piece that it belongs to. Corners at the same place hold together, whichever triangle they came with. */
export function piecesOf({ points, index }: Net): { of: Uint32Array; count: number } {
  const corners = points.length / 3, same = new Uint32Array(corners);
  let size = 0;
  for (let a = 0; a < 3; a++) { let low = Infinity, high = -Infinity; for (let i = a; i < points.length; i += 3) { if (points[i]! < low) low = points[i]!; if (points[i]! > high) high = points[i]!; } if (high > low) size = Math.max(size, high - low); }
  // Close enough to count as the same place.
  const grain = size / 20_000 || 1;
  const slots = 2 ** Math.ceil(Math.log2(Math.max(corners, 1) * 2)), table = new Int32Array(slots).fill(-1), grid = new Int32Array(corners * 3);
  for (let i = 0; i < corners * 3; i++) grid[i] = Math.round(points[i]! / grain);
  for (let i = 0; i < corners; i++) {
    const x = grid[i * 3]!, y = grid[i * 3 + 1]!, z = grid[i * 3 + 2]!;
    let slot = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (slots - 1);
    for (;; slot = (slot + 1) & (slots - 1)) {
      const at = table[slot]!;
      if (at < 0) { table[slot] = i; same[i] = i; break; }
      if (grid[at * 3] === x && grid[at * 3 + 1] === y && grid[at * 3 + 2] === z) { same[i] = at; break; }
    }
  }
  const up = same; // From here on, the way to the first corner of its piece.
  const top = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]!]!; i = up[i]!; } return i; };
  for (let t = 0; t < index.length; t += 3) {
    const a = top(index[t]!), b = top(index[t + 1]!);
    if (a !== b) up[Math.max(a, b)] = Math.min(a, b);
    const c = top(index[t + 2]!), d = Math.min(a, b);
    if (c !== d) up[Math.max(c, d)] = Math.min(c, d);
  }
  const numbers = new Map<number, number>(), of = new Uint32Array(index.length / 3);
  for (let t = 0; t < of.length; t++) {
    const root = top(index[t * 3]!);
    let n = numbers.get(root);
    if (n === undefined) numbers.set(root, n = numbers.size);
    of[t] = n;
  }
  return { of, count: numbers.size };
}

function lumpsOf(glb: Glb, mesh: number, matrix: Matrix): Read | null {
  const net = netOf(glb, mesh);
  if (!net) return boxOnly(glb, mesh, matrix);
  const { points, index } = net;
  if (!index.length) return null;
  const { of, count } = piecesOf(net);
  for (let i = 0; i < points.length; i += 3) {
    const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
    for (let a = 0; a < 3; a++) points[i + a] = matrix[a]! * x + matrix[4 + a]! * y + matrix[8 + a]! * z + matrix[12 + a]!;
  }
  // The whole mesh is the last one.
  const box = new Float64Array((count + 1) * 6), triangles = new Uint32Array(count + 1), first = new Uint32Array(count + 1).fill(0xffffffff), far = new Float64Array((count + 1) * 4);
  for (let n = 0; n <= count; n++) box.fill(Infinity, n * 6, n * 6 + 3).fill(-Infinity, n * 6 + 3, n * 6 + 6);
  for (let t = 0; t < of.length; t++) for (const n of [of[t]!, count]) {
    triangles[n]!++;
    if (first[n]! > t) first[n] = t;
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) {
      const v = points[index[t * 3 + c]! * 3 + a]!;
      if (v < box[n * 6 + a]!) box[n * 6 + a] = v;
      if (v > box[n * 6 + 3 + a]!) box[n * 6 + 3 + a] = v;
    }
  }
  for (let t = 0; t < of.length; t++) for (const n of [of[t]!, count]) for (let c = 0; c < 3; c++) {
    const at = index[t * 3 + c]! * 3, [x, y, z] = [0, 1, 2].map((a) => (points[at + a]! - (box[n * 6 + a]! + box[n * 6 + 3 + a]!) / 2) ** 2) as Vec3;
    const k = n * 4;
    if (y + z > far[k]!) far[k] = y + z;
    if (x + z > far[k + 1]!) far[k + 1] = x + z;
    if (x + y > far[k + 2]!) far[k + 2] = x + y;
    if (x + y + z > far[k + 3]!) far[k + 3] = x + y + z;
  }
  const three = (from: Float64Array, at: number): Vec3 => [short(from[at]!), short(from[at + 1]!), short(from[at + 2]!)];
  const lump = (n: number): Piece => ({
    min: three(box, n * 6), max: three(box, n * 6 + 3), triangles: triangles[n]!, reach: [0, 1, 2].map((a) => short(Math.sqrt(far[n * 4 + a]!))) as Vec3, far: short(Math.sqrt(far[n * 4 + 3]!)), first: first[n]!,
  });
  const large = (n: number) => far[n * 4 + 3]!;
  const order = Array.from({ length: count }, (_, n) => n).sort((a, b) => large(b) - large(a)).slice(0, MOST_PIECES);
  const { first: _, ...whole } = lump(count);
  return { ...whole, pieces: order.map(lump), loose: count };
}

/** From what the file says about its corners, when they cannot be read themselves. */
function boxOnly(glb: Glb, mesh: number, m: Matrix): Read | null {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const p of glb.json.meshes![mesh]!.primitives) {
    const at = glb.json.accessors?.[p.attributes['POSITION'] ?? -1];
    if (!at?.min || !at.max) continue;
    const most = at.normalized ? (at.componentType === 5122 ? 32767 : at.componentType === 5120 ? 127 : at.componentType === 5123 ? 65535 : 255) : 1;
    triangles += (p.indices === undefined ? at.count : glb.json.accessors![p.indices]?.count ?? 0) / 3;
    for (let c = 0; c < 8; c++) {
      const [x, y, z] = [0, 1, 2].map((a) => ((c >> a) & 1 ? at.max![a]! : at.min![a]!) / most) as Vec3;
      for (let a = 0; a < 3; a++) {
        const v = m[a]! * x + m[4 + a]! * y + m[8 + a]! * z + m[12 + a]!;
        min[a] = Math.min(min[a]!, v);
        max[a] = Math.max(max[a]!, v);
      }
    }
  }
  if (min[0] === Infinity) return null;
  const half = min.map((v, a) => (max[a]! - v) / 2) as Vec3, [x, y, z] = half;
  return { min: min.map(short) as Vec3, max: max.map(short) as Vec3, triangles, reach: [Math.hypot(y, z), Math.hypot(x, z), Math.hypot(x, y)].map(short) as Vec3, far: short(Math.hypot(...half)), pieces: null, loose: 0 };
}

const short = (v: number): number => Number(v.toPrecision(5));

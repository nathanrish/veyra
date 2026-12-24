/**
 * Editable shapes: corners, and faces with any number of sides. Every operation returns a new shape
 * and leaves the old one alone. Knows nothing about drawing, so all of it can be tested by itself.
 */

type Vec3 = [number, number, number];
/** Each face lists its corners anticlockwise as seen from outside. */
export interface Mesh {
  corners: Vec3[]; faces: number[][];
  /** The faces with a colour of their own. The others, marked null, have the colour of the whole shape. */
  paint?: (string | null)[];
  /** Where each face came from, while a step of a recipe is carried out. Never saved with a scene. See parts.ts. */
  names?: { step: string; of: string[] };
}
/** An edge by its two corners, the smaller number first, such as "3-7". */
export type Edge = string;

export const MOST_FACES = 2000;
export const MOST_SIDES = 200;

/** Why an operation cannot be done, in words for the person who asked for it. */
export class ShapeError extends Error { override name = 'ShapeError'; }

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: Vec3) => Math.hypot(...a);
const unit = (a: Vec3): Vec3 => { const l = size(a); return l > 1e-12 ? times(a, 1 / l) : [0, 0, 0]; };
const pairs = <T>(ring: readonly T[]): [T, T][] => ring.map((a, i) => [a, ring[(i + 1) % ring.length]!]);

export const edgeOf = (a: number, b: number): Edge => (a < b ? `${a}-${b}` : `${b}-${a}`);
export const endsOf = (edge: Edge): [number, number] => edge.split('-').map(Number) as [number, number];

/** The direction a face looks in. Its length is twice the face's area. */
function areaOf(ring: readonly Vec3[]): Vec3 {
  let sum: Vec3 = [0, 0, 0];
  for (const [a, b] of pairs(ring)) sum = add(sum, cross(sub(a, ring[0]!), sub(b, ring[0]!)));
  return sum;
}
const ringOf = (mesh: Mesh, face: number): Vec3[] => mesh.faces[face]!.map((c) => mesh.corners[c]!);
export const normalOf = (mesh: Mesh, face: number): Vec3 => unit(areaOf(ringOf(mesh, face)));

export function middleOf(mesh: Mesh, corners: Iterable<number>): Vec3 {
  const all = [...corners];
  return times(all.reduce<Vec3>((sum, c) => add(sum, mesh.corners[c]!), [0, 0, 0]), 1 / Math.max(all.length, 1));
}

/** Which face has each edge on its left, by the direction the face goes along it. */
function sides(mesh: Mesh): Map<string, number> {
  const found = new Map<string, number>();
  mesh.faces.forEach((ring, f) => { for (const [a, b] of pairs(ring)) found.set(`${a}>${b}`, f); });
  return found;
}

export function edgesOf(mesh: Mesh): Edge[] {
  return [...new Set(mesh.faces.flatMap((ring) => pairs(ring).map(([a, b]) => edgeOf(a, b))))];
}

/** Edges with a face on one side only: the rims of holes. */
export function rimOf(mesh: Mesh): Edge[] {
  // Numbers instead of texts, because every step of a recipe asks this.
  const size = mesh.corners.length, sides = new Set<number>();
  for (const ring of mesh.faces) ring.forEach((a, i) => sides.add(a * size + ring[(i + 1) % ring.length]!));
  const rim = new Set<Edge>();
  for (const side of sides) {
    const a = Math.floor(side / size), b = side % size;
    if (!sides.has(b * size + a)) rim.add(edgeOf(a, b));
  }
  return [...rim];
}

/** What is wrong with how the faces are joined, or null. Two faces meet at an edge, and go along it in opposite directions. */
export function faultOf({ corners, faces, paint }: Mesh): string | null {
  if (paint && paint.length !== faces.length) return 'its colours do not match its faces';
  const seen = new Set<number>();
  for (const [f, ring] of faces.entries()) {
    if (ring.length < 3) return `face ${f + 1} has fewer than three sides`;
    if (new Set(ring).size !== ring.length) return `face ${f + 1} meets itself`;
    if (ring.some((c) => !corners[c])) return `face ${f + 1} uses a missing corner`;
    for (const [a, b] of pairs(ring)) {
      if (seen.has(a * corners.length + b)) return `faces along the edge ${edgeOf(a, b)} do not agree on which side is outside`;
      seen.add(a * corners.length + b);
    }
  }
  return null;
}

/** How much is inside a closed shape. Negative when it is inside out. */
export function volumeOf(mesh: Mesh): number {
  return mesh.faces.reduce((sum, _, f) => {
    const ring = ringOf(mesh, f);
    let part = 0;
    for (let i = 2; i < ring.length; i++) part += dot(ring[0]!, cross(ring[i - 1]!, ring[i]!));
    return sum + part / 6;
  }, 0);
}

// Shapes to begin with, the same size as the plain ones.

const ROUND = 24;

export function meshFor(type: 'box' | 'sphere' | 'cylinder' | 'plane'): Mesh {
  const circle = (r: number, y: number): Vec3[] => Array.from({ length: ROUND }, (_, i) => {
    const turn = (i / ROUND) * 2 * Math.PI;
    return [Math.sin(turn) * r, y, Math.cos(turn) * r];
  });
  const around = Array.from({ length: ROUND }, (_, i) => i);
  switch (type) {
    case 'box': return {
      corners: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]],
      faces: [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]],
    };
    case 'plane': return { corners: [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]], faces: [[0, 1, 2, 3]] };
    case 'cylinder': return tidy({
      corners: [...circle(0.5, -0.5), ...circle(0.5, 0.5)],
      faces: [...pairs(around).map(([a, b]) => [a, b, b + ROUND, a + ROUND]), around.map((i) => i + ROUND), [...around].reverse()],
    });
    case 'sphere': {
      const levels = ROUND / 2 - 1;
      const corners: Vec3[] = [[0, -0.5, 0], [0, 0.5, 0]];
      const at = (level: number, i: number) => 2 + level * ROUND + i;
      for (let l = 0; l < levels; l++) {
        const up = ((l + 1) / (levels + 1)) * Math.PI;
        corners.push(...circle(Math.sin(up) * 0.5, -Math.cos(up) * 0.5));
      }
      const faces = pairs(around).flatMap(([a, b]) => [
        [0, at(0, b), at(0, a)], [1, at(levels - 1, a), at(levels - 1, b)],
        ...Array.from({ length: levels - 1 }, (_, l) => [at(l, a), at(l, b), at(l + 1, b), at(l + 1, a)]),
      ]);
      return tidy({ corners, faces });
    }
  }
}

/** A short stand-in for a text, the same everywhere. */
export function shortened(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** The name of a new face: the step that made it, its part in that step, and the faces it came from. */
const named = (names: NonNullable<Mesh['names']>, role: string, from: number, beside?: number): string =>
  `${names.step}.${role}.${shortened(names.of[from]!)}.${shortened(beside === undefined ? '' : names.of[beside]!)}`;
const copied = ({ names }: Mesh): Mesh['names'] => names && { step: names.step, of: [...names.of] };

/** Drops corners nothing uses and rounds the rest, so a saved scene stays small. Answers with the new number of each corner. */
function renumber(mesh: Mesh): { mesh: Mesh; now: Map<number, number> } {
  const now = new Map<number, number>();
  const corners: Vec3[] = [];
  const faces = mesh.faces.map((ring) => ring.map((c) => {
    if (!now.has(c)) { now.set(c, corners.length); corners.push(mesh.corners[c]!.map((v) => Math.round(v * 1e5) / 1e5 || 0) as Vec3); }
    return now.get(c)!;
  }));
  return { mesh: { ...painted({ corners, faces }, mesh.paint), ...(mesh.names ? { names: mesh.names } : {}) }, now };
}
/** One entry for each face, or none at all when no face has a colour of its own. */
function painted({ corners, faces }: Mesh, paint: Mesh['paint']): Mesh {
  return paint?.some((c, f) => c && f < faces.length) ? { corners, faces, paint: faces.map((_, f) => paint[f] ?? null) } : { corners, faces };
}
/** Gives faces a colour of their own, or takes it away again. */
export function paintFaces(mesh: Mesh, chosen: readonly number[], color: string | null): Mesh {
  const picked = new Set(chosen);
  return painted(mesh, mesh.faces.map((_, f) => (picked.has(f) ? color : mesh.paint?.[f] ?? null)));
}
const tidy = (mesh: Mesh): Mesh => renumber(mesh).mesh;

/** The last step of every operation. It never lets a damaged shape out. */
function finish(before: Mesh, after: Mesh): ReturnType<typeof renumber> {
  if (after.faces.length > MOST_FACES) throw new ShapeError(`That would make ${after.faces.length} faces. A shape can have up to ${MOST_FACES}.`);
  if (after.faces.some((ring) => ring.length > MOST_SIDES)) throw new ShapeError(`A face can have up to ${MOST_SIDES} sides.`);
  const done = renumber(after);
  const wasClosed = !rimOf(before).length;
  if (faultOf(done.mesh) || (wasClosed && (rimOf(done.mesh).length || volumeOf(done.mesh) <= 0))) {
    throw new ShapeError('That does not fit here without breaking the shape. Try a smaller amount.');
  }
  return done;
}

/** Works on a stretched shape as people see it, so a width is the same in every direction. */
export function inSize<T extends { mesh: Mesh }>(mesh: Mesh, scale: readonly number[], work: (mesh: Mesh) => T): T {
  const by = scale.map((s) => Math.abs(s) || 1) as Vec3;
  const stretch = (m: Mesh, f: (v: number, i: number) => number): Mesh => ({ ...m, corners: m.corners.map((c) => c.map(f) as Vec3) });
  const done = work(stretch(mesh, (v, i) => v * by[i]!));
  return { ...done, mesh: tidy(stretch(done.mesh, (v, i) => v / by[i]!)) };
}

// Operations

export function moveCorners(mesh: Mesh, corners: ReadonlySet<number>, move: (corner: Vec3) => Vec3): Mesh {
  return { ...mesh, corners: mesh.corners.map((c, i) => (corners.has(i) ? move(c).map((v) => Math.round(v * 1e5) / 1e5 || 0) as Vec3 : c)) };
}

/** What each operation answers with: the new shape, and the faces to work on next. */
export interface Made { mesh: Mesh; faces: number[] }

/** Pulls faces out, or pushes them in with a negative distance. Faces that touch stay together. */
export function extrude(mesh: Mesh, chosen: readonly number[], distance: number): Made {
  const picked = new Set(chosen);
  if (!picked.size) throw new ShapeError('Choose a face first.');
  const left = sides(mesh);
  const corners = [...mesh.corners];
  const faces = mesh.faces.map((ring) => [...ring]);
  const paint = mesh.paint && [...mesh.paint]; // New faces look like the ones they come from.
  const names = copied(mesh);
  const place = new Map<string, number>(); // The new corner of a face, by "face:corner".

  // Around each corner, chosen faces that share an edge share one new corner. Others part from each other.
  const across = (face: number, corner: number, forwards: boolean): number | undefined => {
    const ring = mesh.faces[face]!, at = ring.indexOf(corner);
    const other = ring[(at + (forwards ? 1 : ring.length - 1)) % ring.length]!;
    const next = left.get(forwards ? `${other}>${corner}` : `${corner}>${other}`);
    return next !== undefined && picked.has(next) ? next : undefined;
  };
  for (const face of picked) {
    for (const corner of mesh.faces[face]!) {
      if (place.has(`${face}:${corner}`)) continue;
      const fan = new Set([face]);
      for (const forwards of [true, false]) {
        for (let f = across(face, corner, forwards); f !== undefined && !fan.has(f); f = across(f, corner, forwards)) fan.add(f);
      }
      const normals = [...fan].map((f) => normalOf(mesh, f));
      const way = unit(normals.reduce(add));
      // Further out where faces meet at an angle, so that each of them moves the whole distance.
      const lean = normals.reduce((sum, n) => sum + dot(n, way), 0) / normals.length;
      corners.push(add(mesh.corners[corner]!, times(way, distance / Math.max(lean, 0.4))));
      for (const f of fan) place.set(`${f}:${corner}`, corners.length - 1);
    }
  }
  for (const face of picked) {
    const ring = mesh.faces[face]!;
    faces[face] = ring.map((c) => place.get(`${face}:${c}`)!);
    for (const [a, b] of pairs(ring)) {
      const other = left.get(`${b}>${a}`);
      if (other !== undefined && picked.has(other)) continue;
      faces.push([a, b, place.get(`${face}:${b}`)!, place.get(`${face}:${a}`)!]);
      paint?.push(paint[face]!);
      names?.of.push(named(mesh.names!, 'side', face, other));
    }
  }
  return { mesh: finish(mesh, { corners, faces, paint, names }).mesh, faces: [...picked] };
}

/** Where the corners of a face go when its sides move inwards. A side set to zero stays. */
function shrink(ring: readonly Vec3[], normal: Vec3, amount: number): Vec3[] {
  return ring.map((p, i) => {
    const before = unit(sub(p, ring[(i + ring.length - 1) % ring.length]!)), after = unit(sub(ring[(i + 1) % ring.length]!, p));
    const a = cross(normal, before), b = cross(normal, after); // Both point into the face.
    return add(p, times(add(a, b), amount / Math.max(1 + dot(a, b), 0.05)));
  });
}

/** Whether a changed outline still goes round the same way without crossing itself. */
function goesRound(ring: readonly Vec3[], normal: Vec3): boolean {
  if (dot(areaOf(ring), normal) <= 1e-10) return false;
  const across = unit(Math.abs(normal[1]) < 0.9 ? cross([0, 1, 0], normal) : cross([1, 0, 0], normal));
  const up = cross(normal, across);
  const flat = ring.map((p) => [dot(p, across), dot(p, up)] as const);
  const turn = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const lines = pairs(flat);
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 2; j < lines.length; j++) {
      if (i === 0 && j === lines.length - 1) continue;
      const [a, b] = lines[i]!, [c, d] = lines[j]!;
      if (turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0) return false;
    }
  }
  return true;
}

/** The wanted amount, or most of what fits when that is less. */
function largest(wanted: number, fits: (amount: number) => boolean): number {
  if (fits(wanted)) return wanted;
  let low = 0, high = wanted;
  for (let i = 0; i < 24; i++) { const half = (low + high) / 2; if (fits(half)) low = half; else high = half; }
  if (low < wanted * 1e-4) throw new ShapeError('There is no room for that here.');
  return low * 0.95;
}

/** Makes a smaller face inside each chosen one. */
export function inset(mesh: Mesh, chosen: readonly number[], amount: number): Made {
  if (!chosen.length) throw new ShapeError('Choose a face first.');
  const corners = [...mesh.corners];
  const faces = [...mesh.faces];
  const paint = mesh.paint && [...mesh.paint];
  const names = copied(mesh);
  const left = sides(mesh);
  for (const face of new Set(chosen)) {
    const ring = ringOf(mesh, face), normal = normalOf(mesh, face);
    const fits = (by: number) => {
      const inner = shrink(ring, normal, by);
      return goesRound(inner, normal) && inner.every((p, i) => {
        const j = (i + 1) % ring.length;
        return dot(sub(inner[j]!, p), sub(ring[j]!, ring[i]!)) > 0;
      });
    };
    const start = corners.length;
    corners.push(...shrink(ring, normal, largest(amount, fits)));
    const old = mesh.faces[face]!;
    faces[face] = old.map((_, i) => start + i);
    old.forEach((c, i) => {
      const j = (i + 1) % old.length;
      faces.push([c, old[j]!, start + j, start + i]);
      paint?.push(paint[face]!);
      names?.of.push(named(mesh.names!, 'rim', face, left.get(`${old[j]!}>${c}`)));
    });
  }
  return { mesh: finish(mesh, { corners, faces, paint, names }).mesh, faces: [...new Set(chosen)] };
}

/** Cuts edges off at a width, measured along the faces beside them, or rounds them. */
export function bevel(mesh: Mesh, chosen: readonly Edge[], width: number, round = false): Made {
  const rim = new Set(rimOf(mesh));
  const edges = new Set(chosen.filter((e) => !rim.has(e)));
  if (!edges.size) throw new ShapeError(chosen.length ? 'An edge beside a hole cannot be bevelled.' : 'Choose an edge first.');
  if (!round) { const { mesh: done, strips } = cut(mesh, edges, width); return { mesh: done, faces: strips }; }
  // Cutting the new edges off again comes close to an arc. These shares make the steps even.
  const first = cut(mesh, edges, width * 0.73);
  const second = cut(first.mesh, new Set(first.edges), width * 0.27);
  return { mesh: second.mesh, faces: second.strips };
}

function cut(mesh: Mesh, edges: ReadonlySet<Edge>, wanted: number): { mesh: Mesh; strips: number[]; edges: Edge[] } {
  const left = sides(mesh);
  const touched = new Set([...edges].flatMap(endsOf));
  const normals = mesh.faces.map((_, f) => normalOf(mesh, f));

  /** How far an edge that stays is shortened at one end, for each unit of width. */
  const slides = new Map<string, number>();
  mesh.faces.forEach((ring) => ring.forEach((v, i) => {
    if (!touched.has(v)) return;
    const before = ring[(i + ring.length - 1) % ring.length]!, after = ring[(i + 1) % ring.length]!;
    for (const [stays, goes] of [[before, after], [after, before]] as const) {
      if (edges.has(edgeOf(v, stays)) || !edges.has(edgeOf(v, goes))) continue;
      const at = mesh.corners[v]!;
      const sine = size(cross(unit(sub(mesh.corners[stays]!, at)), unit(sub(mesh.corners[goes]!, at))));
      const key = `${v}>${stays}`;
      slides.set(key, Math.max(slides.get(key) ?? 0, 1 / Math.max(sine, 0.2)));
    }
  }));

  /** What takes the place of a corner in one face, in the order the face goes. Shared corners have the same name. */
  const pieces = (f: number, i: number): string[] => {
    const ring = mesh.faces[f]!, v = ring[i]!;
    if (!touched.has(v)) return [`${v}`];
    const before = ring[(i + ring.length - 1) % ring.length]!, after = ring[(i + 1) % ring.length]!;
    const [a, b] = [edges.has(edgeOf(v, before)), edges.has(edgeOf(v, after))];
    if (a && b) return [`${f}:${i}`];
    const on = (other: number) => (slides.has(`${v}>${other}`) ? `${v}>${other}` : `${v}`);
    const [start, end] = [on(before), on(after)];
    return a ? [end] : b ? [start] : start === end ? [start] : [start, end];
  };
  const placeOf = (name: string, width: number): Vec3 => {
    if (name.includes(':')) {
      const [f, i] = name.split(':').map(Number) as [number, number];
      return shrink(ringOf(mesh, f), normals[f]!, width)[i]!;
    }
    const [v, other] = name.split('>').map(Number) as [number, number | undefined];
    const at = mesh.corners[v]!;
    return other === undefined ? at : add(at, times(unit(sub(mesh.corners[other]!, at)), width * slides.get(name)!));
  };

  const parts = mesh.faces.map((ring, f) => ring.map((_, i) => pieces(f, i)));
  const changed = parts.flatMap((corners, f) => (mesh.faces[f]!.some((v) => touched.has(v)) ? [f] : []));
  const fits = (width: number) => changed.every((f) => {
    const ring = ringOf(mesh, f);
    const places = parts[f]!.map((names) => names.map((n) => placeOf(n, width)));
    return goesRound(places.flat(), normals[f]!) && places.every((p, i) => {
      const j = (i + 1) % places.length;
      return dot(sub(places[j]![0]!, p.at(-1)!), sub(ring[j]!, ring[i]!)) > 0;
    });
  });
  const width = largest(wanted, fits);

  const corners = [...mesh.corners];
  const numbers = new Map<string, number>();
  const number = (name: string): number => {
    if (/^\d+$/.test(name)) return Number(name);
    if (!numbers.has(name)) { numbers.set(name, corners.length); corners.push(placeOf(name, width)); }
    return numbers.get(name)!;
  };
  /** Without repeats next to each other, all the way round. */
  const ringFrom = (names: string[]) => names.filter((n, i) => n !== names[(i + names.length - 1) % names.length]).map(number);

  const faces = parts.map((names) => ringFrom(names.flat()));
  const paint = mesh.paint && [...mesh.paint];
  const names = copied(mesh);
  const next: [number, number][] = [];
  const strips: number[] = [];
  for (const edge of edges) {
    const [a, b] = endsOf(edge);
    const f = left.get(`${a}>${b}`)!, g = left.get(`${b}>${a}`)!;
    const piece = (face: number, v: number, end: 0 | -1) => parts[face]![mesh.faces[face]!.indexOf(v)]!.at(end)!;
    const strip = ringFrom([piece(f, b, 0), piece(f, a, -1), piece(g, a, 0), piece(g, b, -1)]);
    if (strip.length < 3) continue;
    next.push([number(piece(f, a, -1)), number(piece(f, b, 0))], [number(piece(g, b, -1)), number(piece(g, a, 0))]);
    strips.push(faces.length);
    faces.push(strip);
    paint?.push(paint[f]!);
    // The two faces beside an edge are equals, so their order must not matter.
    names?.of.push(mesh.names!.of[f]! < mesh.names!.of[g]! ? named(mesh.names!, 'strip', f, g) : named(mesh.names!, 'strip', g, f));
  }
  // What is left open where cut edges meet.
  for (const v of touched) {
    const around: string[] = [];
    const beside: number[] = [];
    const begin = firstAround(mesh, left, v);
    for (let f: number | undefined = begin, turns = 0; f !== undefined && (turns === 0 || f !== begin); turns++) {
      const i = mesh.faces[f]!.indexOf(v);
      around.push(...parts[f]![i]!);
      beside.push(f);
      f = left.get(`${mesh.faces[f]![(i + 1) % mesh.faces[f]!.length]!}>${v}`);
    }
    for (const cap of loopsOf(ringFrom(around).reverse())) {
      next.push(...pairs(cap));
      faces.push(cap);
      paint?.push(paint[begin]!);
      if (names) names.of.push(`${names.step}.cap.${shortened(beside.map((f) => names.of[f]).sort().join())}.`);
    }
  }

  const { mesh: done, now } = finish(mesh, { corners, faces, paint, names });
  const stillThere = new Set(edgesOf(done));
  const rest = next.map(([a, b]) => edgeOf(now.get(a)!, now.get(b)!)).filter((e) => stillThere.has(e));
  return { mesh: done, strips, edges: [...new Set(rest)] };
}

/** Takes a ring apart where it meets itself, and leaves out what is too small to be a face. */
function loopsOf(ring: number[]): number[][] {
  const loops: number[][] = [];
  const path: number[] = [];
  for (const c of ring) {
    const met = path.indexOf(c);
    if (met >= 0) loops.push(path.splice(met));
    path.push(c);
  }
  return [...loops, path].filter((loop) => loop.length > 2);
}

/** A face to begin with when going round a corner: beside a hole if there is one, so that none is missed. */
function firstAround(mesh: Mesh, left: Map<string, number>, v: number): number {
  let first = -1;
  for (const [f, ring] of mesh.faces.entries()) {
    const i = ring.indexOf(v);
    if (i < 0) continue;
    first = f;
    if (!left.has(`${v}>${ring[(i + ring.length - 1) % ring.length]!}`)) return f;
  }
  return first;
}

export function deleteFaces(mesh: Mesh, chosen: readonly number[]): Made {
  const gone = new Set(chosen);
  if (!gone.size) throw new ShapeError('Choose a face first.');
  const faces = mesh.faces.filter((_, f) => !gone.has(f));
  if (!faces.length) throw new ShapeError('A shape needs at least one face. Delete the whole object instead.');
  return { mesh: tidy({ ...mesh, faces, paint: mesh.paint?.filter((_, f) => !gone.has(f)), names: mesh.names && { ...mesh.names, of: mesh.names.of.filter((_, f) => !gone.has(f)) } }), faces: [] };
}

/** Closes the holes that the chosen edges or corners lie on, or every hole when nothing is chosen. */
export function fillHoles(mesh: Mesh, corners: ReadonlySet<number>): Made {
  const left = sides(mesh);
  const ways = new Map<number, number[]>(); // Along the rim, against the direction of the faces beside it.
  for (const way of left.keys()) {
    const [a, b] = way.split('>').map(Number) as [number, number];
    if (!left.has(`${b}>${a}`)) ways.set(b, [...(ways.get(b) ?? []), a]);
  }
  const faces = [...mesh.faces];
  while (ways.size) {
    const ring = [ways.keys().next().value!];
    for (;;) {
      const at = ring.at(-1)!;
      const on = ways.get(at)?.pop();
      if (!ways.get(at)?.length) ways.delete(at);
      if (on === undefined) break;
      const met = ring.indexOf(on);
      if (met < 0) { ring.push(on); continue; }
      const hole = ring.splice(met + 1); // Back where it has been: the loop since then is one hole.
      hole.unshift(on);
      if (!corners.size || hole.some((c) => corners.has(c))) faces.push(hole);
      if (ring.length === 1 && !ways.has(on)) break;
    }
  }
  if (faces.length === mesh.faces.length) throw new ShapeError('There is no hole here to fill.');
  if (faces.slice(mesh.faces.length).some((ring) => ring.length < 3)) throw new ShapeError('There is no hole here to fill.');
  const made = faces.slice(mesh.faces.length).map((_, i) => mesh.faces.length + i);
  const names = copied(mesh);
  for (const f of made) names?.of.push(`${names.step}.fill.${shortened(pairs(faces[f]!).map(([a, b]) => mesh.names!.of[left.get(`${b}>${a}`)!]).sort().join())}.`);
  return { mesh: finish(mesh, { ...mesh, faces, names }).mesh, faces: made };
}

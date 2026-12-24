import { writeGlb, type Gltf } from '../src/recognise/glb.ts';

/** Small models made from code, for the tests here and in the browser. */

type Vec3 = [number, number, number];
export interface Lump { corners: Vec3[]; faces: Vec3[] }
export interface Part { name: string; lumps: Lump[]; color?: [number, number, number, number]; at?: Vec3 }

export function box(min: Vec3, max: Vec3): Lump {
  const corners = Array.from({ length: 8 }, (_, i): Vec3 => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
  return { corners, faces: [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].flatMap(([a, b, c, d]): Vec3[] => [[a!, b!, c!], [a!, c!, d!]]) };
}
/** Round to someone looking along the X axis, like the wheel of a car. */
export function wheel([x, y, z]: Vec3, radius: number, wide: number, sides = 24): Lump {
  const corners: Vec3[] = [], faces: Vec3[] = [];
  for (const side of [-1, 1]) for (let i = 0; i < sides; i++) corners.push([x + (side * wide) / 2, y + radius * Math.cos((i / sides) * 2 * Math.PI), z + radius * Math.sin((i / sides) * 2 * Math.PI)]);
  for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; faces.push([i, j, sides + i], [j, sides + j, sides + i]); }
  for (let i = 1; i < sides - 1; i++) faces.push([0, i + 1, i], [sides, sides + i, sides + i + 1]);
  return { corners, faces };
}
/** A gently waving sheet with very many triangles. */
export function sheet(across: number, down: number, [x, y, z]: Vec3, wide: number, long: number): Lump {
  const corners: Vec3[] = [], faces: Vec3[] = [];
  for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) corners.push([x + (i / across - 0.5) * wide, y + 0.01 * Math.sin(i / 9), z + (j / down - 0.5) * long]);
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = j * (across + 1) + i, b = a + across + 1; faces.push([a, b, a + 1], [a + 1, b, b + 1]); }
  return { corners, faces };
}

/** Every part is a thing of its own in the file. All lumps of one are loose pieces of one mesh. */
export function glbOf(parts: Part[]): ArrayBuffer {
  const json: Gltf & { scenes: unknown[]; scene: number } = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: parts.map((_, i) => i) }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [] } as never;
  const blocks: Uint8Array[] = [];
  let end = 0;
  const add = (data: Float32Array | Uint32Array, type: string, more: object) => {
    json.bufferViews!.push({ buffer: 0, byteOffset: end, byteLength: data.byteLength });
    json.accessors!.push({ bufferView: json.bufferViews!.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count: data.length / (type === 'VEC3' ? 3 : 1), type, ...more } as never);
    blocks.push(new Uint8Array(data.buffer));
    end += data.byteLength;
    return json.accessors!.length - 1;
  };
  for (const { name, lumps, color = [0.8, 0.5, 0.3, 1], at } of parts) {
    const count = lumps.reduce((n, l) => n + l.corners.length, 0), points = new Float32Array(count * 3), index: number[] = [];
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let first = 0;
    for (const { corners, faces } of lumps) {
      corners.forEach((c, i) => c.forEach((v, a) => { points[(first + i) * 3 + a] = v; const x = Math.fround(v); min[a] = Math.min(min[a]!, x); max[a] = Math.max(max[a]!, x); }));
      for (const f of faces) for (const v of f) index.push(first + v);
      first += corners.length;
    }
    json.materials!.push({ pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0 }, doubleSided: true, ...((color[3] ?? 1) < 1 ? { alphaMode: 'BLEND' } : {}) } as never);
    json.meshes!.push({ name, primitives: [{ attributes: { POSITION: add(points, 'VEC3', { min, max }) }, indices: add(new Uint32Array(index), 'SCALAR', {}), material: json.materials!.length - 1 }] });
    json.nodes!.push({ name, mesh: json.meshes!.length - 1, ...(at ? { translation: at } : {}) });
  }
  const bin = new Uint8Array(end);
  let to = 0;
  for (const b of blocks) { bin.set(b, to); to += b.length; }
  return writeGlb(json, bin);
}

/** A car in one mesh. Its wheels are loose, or joined to it by a corner that they share with the body. */
export function carInOneMesh(loose = true): Part {
  const body = box([-0.8, 0.35, -2], [0.8, 1.2, 2]), wheels = [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]].map(([x, z]) => wheel([x!, 0.35, z!], 0.35, 0.2));
  if (!loose) for (const w of wheels) w.corners[0] = body.corners[0]!;
  return { name: 'Hull', lumps: [body, ...wheels] };
}

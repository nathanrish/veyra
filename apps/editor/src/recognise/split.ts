import { writeGlb, type Glb, type Gltf, type GltfNode, type Primitive } from './glb.ts';
import { netOf, piecesOf } from './outline.ts';

const UNSIGNED_INT = 5125, INDICES = 34963;

/**
 * Takes loose pieces out of the meshes that they are in, each group into a thing of its own at the same place.
 * No corner is touched: the new things use the same ones, and everything else keeps its number in the file.
 * Answers with the new file and where each group is in it, or in words why it cannot be done.
 */
export function split(glb: Glb, groups: readonly { place: number; pieces: readonly number[] }[]): { bytes: ArrayBuffer; places: number[] } | string {
  const json: Gltf = structuredClone(glb.json), nodes = json.nodes!, places: number[] = [];
  const extra: Uint32Array[] = [];
  let end = Math.ceil(glb.bin.length / 4) * 4;
  const indices = (triangles: readonly number[], index: Uint32Array): number => {
    const list = new Uint32Array(triangles.length * 3);
    triangles.forEach((t, i) => { for (let c = 0; c < 3; c++) list[i * 3 + c] = index[t * 3 + c]!; });
    extra.push(list);
    json.bufferViews!.push({ buffer: 0, byteOffset: end, byteLength: list.byteLength, target: INDICES });
    json.accessors!.push({ bufferView: json.bufferViews!.length - 1, componentType: UNSIGNED_INT, count: list.length, type: 'SCALAR' });
    end += list.byteLength;
    return json.accessors!.length - 1;
  };
  for (const place of new Set(groups.map((g) => g.place))) {
    const node = nodes[place];
    if (node?.mesh === undefined) return 'It has nothing to split.';
    if (node.skin !== undefined) return 'Its shape bends with a skeleton, so it cannot be taken apart.';
    const net = netOf(glb, node.mesh);
    if (!net) return 'Its shape is packed in a way that Veyra cannot take apart.';
    const { of } = piecesOf(net), { primitives, ...mesh } = json.meshes![node.mesh]!;
    const own = groups.filter((g) => g.place === place), whose = new Map<number, number>();
    own.forEach((g, i) => { for (const first of g.pieces) if (first < of.length) whose.set(of[first]!, i); });
    // For what stays, and then for each group, the triangles of every primitive.
    const sorted = Array.from({ length: own.length + 1 }, () => primitives.map((): number[] => []));
    const starts = [...net.starts, of.length];
    primitives.forEach((_, p) => { for (let t = starts[p]!; t < starts[p + 1]!; t++) sorted[(whose.get(of[t]!) ?? -1) + 1]![p]!.push(t); });
    // Corners are counted through the whole mesh there, and through each primitive in the file.
    let before = 0;
    const local = primitives.map((p, i) => {
      const from = before;
      before += json.accessors![p.attributes['POSITION']!]!.count;
      return Uint32Array.from(net.index.subarray(starts[i]! * 3, starts[i + 1]! * 3), (v) => v - from);
    });
    const made = sorted.map((all, group) => {
      const used = all.flatMap((triangles, p): Primitive[] => (triangles.length ? [{ ...primitives[p]!, indices: indices(triangles.map((t) => t - starts[p]!), local[p]!) }] : []));
      if (!used.length) return undefined;
      json.meshes!.push({ ...mesh, ...(group ? { name: `${mesh.name ?? 'Part'} ${group}` } : {}), primitives: used });
      return json.meshes!.length - 1;
    });
    if (made.slice(1).some((m) => m === undefined)) return 'Its pieces could not be told apart.';
    const { mesh: _, weights, ...rest } = node;
    nodes[place] = { ...rest, ...(made[0] === undefined ? {} : { mesh: made[0], ...(weights ? { weights } : {}) }), children: [...(node.children ?? []), ...own.map((_, i) => nodes.length + i)] };
    own.forEach((g, i) => {
      places[groups.indexOf(g)] = nodes.length;
      nodes.push({ name: `Piece ${i + 1}`, mesh: made[i + 1], ...(weights ? { weights } : {}) } as GltfNode);
    });
  }
  const bin = new Uint8Array(end);
  bin.set(glb.bin);
  let at = Math.ceil(glb.bin.length / 4) * 4;
  for (const list of extra) { bin.set(new Uint8Array(list.buffer), at); at += list.byteLength; }
  return { bytes: writeGlb(json, bin), places };
}

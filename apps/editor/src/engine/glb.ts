import type { Look } from '@veyra/core';
import type { DetailedShape } from './shape.ts';

/** sRGB, as colours are written, to the amounts of light that a model file holds. */
const light = (color: string): number[] => [1, 3, 5].map((i) => {
  const c = parseInt(color.slice(i, i + 2), 16) / 255;
  return Number((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toPrecision(6));
});

function materialOf({ color, opacity, roughness, metalness, glow }: Look): object {
  const base = light(color);
  return {
    pbrMetallicRoughness: { baseColorFactor: [...base, opacity], roughnessFactor: roughness, metallicFactor: metalness },
    ...(opacity < 1 ? { alphaMode: 'BLEND' } : {}),
    ...(glow ? { emissiveFactor: base, extensions: { KHR_materials_emissive_strength: { emissiveStrength: glow } } } : {}),
  };
}

/** Writes a detailed shape as a model file. The look of the whole shape goes along, also when every face has another one. */
export function glbOf({ arrays: { corners, loops, normals, uvs, triangles, faces, slots }, looks }: DetailedShape): ArrayBuffer {
  // A corner that looks the same in several faces is written once.
  const next = new Int32Array(loops.length).fill(-1), first = new Int32Array(corners.length / 3).fill(-1), number = new Int32Array(loops.length);
  const small = new Int8Array(normals.length);
  for (let i = 0; i < normals.length; i++) small[i] = Math.round(normals[i]! * 127);
  const written: number[] = [];
  for (let l = 0; l < loops.length; l++) {
    let other = first[loops[l]!]!;
    while (other >= 0 && !(small[l * 3] === small[other * 3] && small[l * 3 + 1] === small[other * 3 + 1] && small[l * 3 + 2] === small[other * 3 + 2]
      && (!uvs || (uvs[l * 2] === uvs[other * 2] && uvs[l * 2 + 1] === uvs[other * 2 + 1])))) other = next[other]!;
    if (other >= 0) { number[l] = number[other]!; continue; }
    next[l] = first[loops[l]!]!;
    first[loops[l]!] = l;
    number[l] = written.length;
    written.push(l);
  }
  const many = written.length, wide = many > 65535;
  const counts = new Int32Array(looks.length);
  for (const f of faces) counts[slots[f]!]!++;

  const pieces: { bytes: number; target: number; stride?: number; put(out: DataView, at: number): void }[] = [
    { bytes: many * 12, target: 34962, put: (out, at) => written.forEach((l, i) => { for (let a = 0; a < 3; a++) out.setFloat32(at + i * 12 + a * 4, corners[loops[l]! * 3 + a]!, true); }) },
    { bytes: many * 4, target: 34962, stride: 4, put: (out, at) => written.forEach((l, i) => { for (let a = 0; a < 3; a++) out.setInt8(at + i * 4 + a, small[l * 3 + a]!); }) },
    ...(uvs ? [{ bytes: many * 8, target: 34962, put: (out: DataView, at: number) => written.forEach((l, i) => { out.setFloat32(at + i * 8, uvs[l * 2]!, true); out.setFloat32(at + i * 8 + 4, 1 - uvs[l * 2 + 1]!, true); }) }] : []),
    { bytes: triangles.length * (wide ? 4 : 2), target: 34963, put: (out, at) => {
      const place = new Int32Array(looks.length);
      for (let s = 1; s < looks.length; s++) place[s] = place[s - 1]! + counts[s - 1]! * 3;
      for (let t = 0; t < faces.length; t++) {
        const slot = slots[faces[t]!]!;
        for (let c = 0; c < 3; c++) {
          const to = place[slot]!++, value = number[triangles[t * 3 + c]!]!;
          if (wide) out.setUint32(at + to * 4, value, true); else out.setUint16(at + to * 2, value, true);
        }
      }
    } },
  ];
  let length = 0;
  const views = pieces.map(({ bytes, target, stride }) => {
    const view = { buffer: 0, byteOffset: length, byteLength: bytes, target, ...(stride ? { byteStride: stride } : {}) };
    length += Math.ceil(bytes / 4) * 4;
    return view;
  });
  const box = [0, 1, 2].map((a) => { let min = Infinity, max = -Infinity; for (let i = a; i < corners.length; i += 3) { min = Math.min(min, corners[i]!); max = Math.max(max, corners[i]!); } return [min, max] as const; });
  const attributes = { POSITION: 0, NORMAL: 1, ...(uvs ? { TEXCOORD_0: 2 } : {}) }, indices = views.length - 1;
  const used = looks.map((_, s) => s).filter((s) => counts[s]);
  let from = 0;
  const parts = used.map((slot, i) => {
    const part = { bufferView: indices, byteOffset: from * (wide ? 4 : 2), componentType: wide ? 5125 : 5123, count: counts[slot]! * 3, type: 'SCALAR' };
    from += counts[slot]! * 3;
    return { part, primitive: { attributes, indices: indices + i, material: i } };
  });
  const materials = used.map((s) => materialOf(looks[s]!));
  const extensions = ['KHR_mesh_quantization', ...(looks.some((l, s) => l.glow && counts[s]) ? ['KHR_materials_emissive_strength'] : [])];
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'Veyra' }, extensionsUsed: extensions, extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: [0], extras: { look: looks[0] } }], nodes: [{ mesh: 0 }], meshes: [{ primitives: parts.map((p) => p.primitive) }], materials,
    accessors: [
      { bufferView: 0, componentType: 5126, count: many, type: 'VEC3', min: box.map((b) => b[0]), max: box.map((b) => b[1]) },
      { bufferView: 1, componentType: 5120, normalized: true, count: many, type: 'VEC3' },
      ...(uvs ? [{ bufferView: 2, componentType: 5126, count: many, type: 'VEC2' }] : []),
      ...parts.map((p) => p.part),
    ],
    bufferViews: views, buffers: [{ byteLength: length }],
  }));
  const head = Math.ceil(json.length / 4) * 4, file = new ArrayBuffer(28 + head + length), out = new DataView(file);
  [0x46546c67, 2, file.byteLength, head, 0x4e4f534a].forEach((v, i) => out.setUint32(i * 4, v, true));
  new Uint8Array(file, 20, head).fill(0x20).set(json);
  out.setUint32(20 + head, length, true);
  out.setUint32(24 + head, 0x004e4942, true);
  views.forEach((view, i) => pieces[i]!.put(out, 28 + head + view.byteOffset));
  return file;
}

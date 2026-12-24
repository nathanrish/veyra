/** Reading a GLB without drawing it: only its header, its places and its corners. */

export interface GltfNode { name?: string; mesh?: number; skin?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; [key: string]: unknown }
export interface Primitive { attributes: Record<string, number>; indices?: number; material?: number; mode?: number; extensions?: Record<string, unknown>; [key: string]: unknown }
interface Compressed { buffer: number; byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
export interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: { name?: string; primitives: Primitive[]; [key: string]: unknown }[];
  materials?: { name?: string; alphaMode?: string; emissiveFactor?: number[]; pbrMetallicRoughness?: { baseColorFactor?: number[] }; extensions?: Record<string, unknown> }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[]; sparse?: unknown }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number; extensions?: Record<string, unknown> }[];
  buffers?: { byteLength: number; uri?: string }[];
  animations?: { name?: string }[];
  skins?: { joints: number[] }[];
}
export type Decode = (target: Uint8Array, count: number, size: number, source: Uint8Array, mode: string, filter?: string) => void;
export interface Glb { json: Gltf; bin: Uint8Array; decode?: Decode | undefined; decoded: Map<number, Uint8Array> }

const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export function readGlb(bytes: ArrayBuffer): Glb {
  const view = new DataView(bytes);
  let json: Gltf = {}, bin = new Uint8Array();
  for (let at = 12; at + 8 <= bytes.byteLength;) {
    const length = view.getUint32(at, true), type = view.getUint32(at + 4, true), chunk = new Uint8Array(bytes, at + 8, Math.min(length, bytes.byteLength - at - 8));
    if (type === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(chunk)) as Gltf;
    if (type === BIN_CHUNK && !bin.length) bin = chunk;
    at += 8 + length;
  }
  return { json, bin, decoded: new Map() };
}

export function writeGlb({ buffers, ...json }: Gltf, bin: Uint8Array): ArrayBuffer {
  const own = { ...json, buffers: [{ ...buffers?.[0], byteLength: bin.length }, ...(buffers?.slice(1) ?? [])] };
  const text = new TextEncoder().encode(JSON.stringify(own));
  const long = Math.ceil(text.length / 4) * 4, wide = Math.ceil(bin.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + long + 8 + wide), view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, long, JSON_CHUNK].forEach((v, i) => view.setUint32(i * 4, v, true));
  out.fill(0x20, 20, 20 + long);
  out.set(text, 20);
  view.setUint32(20 + long, wide, true);
  view.setUint32(24 + long, BIN_CHUNK, true);
  out.set(bin, 28 + long);
  return out.buffer;
}

/** Whether its corners are packed in a way that is not read here. */
export const isPacked = (p: Primitive): boolean => !!p.extensions?.['KHR_draco_mesh_compression'];
export const needsDecoder = ({ json }: Glb): boolean => !!json.bufferViews?.some((v) => v.extensions?.['EXT_meshopt_compression']);

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const READERS: Record<number, [bytes: number, read: (v: DataView, at: number) => number, most: number]> = {
  5120: [1, (v, at) => v.getInt8(at), 127], 5121: [1, (v, at) => v.getUint8(at), 255], 5122: [2, (v, at) => v.getInt16(at, true), 32767],
  5123: [2, (v, at) => v.getUint16(at, true), 65535], 5125: [4, (v, at) => v.getUint32(at, true), 1], 5126: [4, (v, at) => v.getFloat32(at, true), 1],
};

function viewBytes(glb: Glb, index: number): { bytes: Uint8Array; stride: number | undefined } | null {
  const view = glb.json.bufferViews?.[index];
  if (!view) return null;
  const packed = view.extensions?.['EXT_meshopt_compression'] as Compressed | undefined;
  if (packed) {
    if (!glb.decode || packed.buffer !== 0) return null;
    let bytes = glb.decoded.get(index);
    if (!bytes) {
      bytes = new Uint8Array(packed.count * packed.byteStride);
      const from = packed.byteOffset ?? 0;
      glb.decode(bytes, packed.count, packed.byteStride, glb.bin.subarray(from, from + packed.byteLength), packed.mode, packed.filter);
      glb.decoded.set(index, bytes);
    }
    return { bytes, stride: view.byteStride ?? packed.byteStride };
  }
  if (view.buffer !== 0) return null;
  const from = view.byteOffset ?? 0;
  return { bytes: glb.bin.subarray(from, from + view.byteLength), stride: view.byteStride };
}

/** The numbers of an accessor, or null when they are not kept in a way that is read here. */
export function numbersOf(glb: Glb, index: number): Float64Array | null {
  const accessor = glb.json.accessors?.[index];
  if (!accessor || accessor.sparse || accessor.bufferView === undefined) return null;
  const source = viewBytes(glb, accessor.bufferView), reader = READERS[accessor.componentType], size = SIZES[accessor.type];
  if (!source || !reader || !size) return null;
  const [wide, read, most] = reader, stride = source.stride ?? wide * size, start = accessor.byteOffset ?? 0;
  if (start + stride * (accessor.count - 1) + wide * size > source.bytes.length) return null;
  const view = new DataView(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength), out = new Float64Array(accessor.count * size);
  const share = accessor.normalized ? 1 / most : 1;
  for (let i = 0, k = 0; i < accessor.count; i++) for (let a = 0; a < size; a++) out[k++] = read(view, start + i * stride + a * wide) * share;
  return out;
}

export type Matrix = readonly number[];
export const STRAIGHT: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Column by column, as in the file. */
export function times(a: Matrix, b: Matrix): Matrix {
  const out = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return out;
}

export function matrixOf({ matrix, translation: [x, y, z] = [0, 0, 0], rotation: [a, b, c, d] = [0, 0, 0, 1], scale: [i, j, k] = [1, 1, 1] }: GltfNode): Matrix {
  if (matrix) return matrix;
  return [
    (1 - 2 * (b! * b! + c! * c!)) * i!, 2 * (a! * b! + c! * d!) * i!, 2 * (a! * c! - b! * d!) * i!, 0,
    2 * (a! * b! - c! * d!) * j!, (1 - 2 * (a! * a! + c! * c!)) * j!, 2 * (b! * c! + a! * d!) * j!, 0,
    2 * (a! * c! + b! * d!) * k!, 2 * (b! * c! - a! * d!) * k!, (1 - 2 * (a! * a! + b! * b!)) * k!, 0,
    x!, y!, z!, 1,
  ];
}

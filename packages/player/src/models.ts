import { Object3D, type AnimationClip, type Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** The most the player opens. New imports are held to less, by the studio. */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;
/** A scene with edited shapes is larger than a plain one, but still a JSON file, not a model. */
export const MAX_SCENE_BYTES = 8 * 1024 * 1024;

export interface Model { root: Object3D; clips: AnimationClip[] }

const tooBig = (label: string, most = MAX_ASSET_BYTES) => new Error(`${label} is larger than ${most / 1024 / 1024} MB`);

/** Reads a body, stopping as soon as it is larger than `most`, even when the host does not say the length. */
export async function readBody(response: Response, label: string, most: number): Promise<ArrayBuffer> {
  if (Number(response.headers.get('content-length')) > most) throw tooBig(label, most);
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > most) throw tooBig(label, most);
    return buffer;
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > most) { await reader.cancel(); throw tooBig(label, most); }
    parts.push(value);
  }
  const whole = new Uint8Array(size);
  for (let at = 0, i = 0; i < parts.length; at += parts[i]!.byteLength, i++) whole.set(parts[i]!, at);
  return whole.buffer;
}

export async function download(url: URL, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${label} (${response.status})`);
  return readBody(response, label, MAX_ASSET_BYTES);
}

/** Checks and opens a GLB from an untrusted source. Whoever has to open larger ones than a page should says so. */
export async function readModel(buffer: ArrayBuffer, label: string, most = MAX_ASSET_BYTES): Promise<Model> {
  if (buffer.byteLength > most) throw tooBig(label, most);

  const loader = new GLTFLoader();
  if (glbUses(buffer, 'EXT_meshopt_compression', label)) {
    // Fetched only for models that need it, to keep the common download small.
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  const gltf = await loader.parseAsync(buffer, '');
  // Where each object stood in the file, so that a scene can use one without the others whatever they are called.
  gltf.scene.traverse((o) => { const at = gltf.parser.associations.get(o)?.nodes; if (at !== undefined) o.userData.place = at; });
  return { root: gltf.scene, clips: gltf.animations };
}

/** Reads a GLB's JSON header, refusing files that point outside themselves. */
function glbUses(buffer: ArrayBuffer, extension: string, label: string): boolean {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error(`${label} is not a GLB file`);
  const length = view.getUint32(12, true);
  if (20 + length > buffer.byteLength) throw new Error(`${label} is damaged`);
  let header: { buffers?: { uri?: unknown }[]; images?: { uri?: unknown }[]; extensionsUsed?: unknown };
  try { header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length))); } catch { throw new Error(`${label} is damaged`); }
  if (!header || typeof header !== 'object') throw new Error(`${label} is damaged`);
  const uris: unknown[] = [...(header.buffers ?? []), ...(header.images ?? [])].map((x) => x.uri).filter(Boolean);
  if (uris.some((u) => typeof u !== 'string' || !u.startsWith('data:'))) {
    throw new Error(`${label} depends on other files. Export it as one self-contained GLB`);
  }
  return Array.isArray(header.extensionsUsed) && header.extensionsUsed.includes(extension);
}


/** Leaves only the wanted things in a copy of a model. What holds them stays, without its looks. */
export function onlyParts(root: Object3D, { parts, without }: { parts?: readonly number[] | undefined; without?: readonly number[] | undefined }): void {
  const kept = (o: Object3D, wanted: boolean): Object3D | null => {
    const { place } = o.userData as { place?: number };
    if (place !== undefined && without?.includes(place)) return null;
    wanted ||= place !== undefined && !!parts?.includes(place);
    const children = [...o.children].map((c) => kept(c, wanted)).filter((c) => c !== null);
    if (!wanted && !children.length && o !== root) return null;
    let holder = o;
    if (!wanted && (o as Mesh).isMesh) {
      holder = new Object3D();
      holder.name = o.name;
      holder.userData = o.userData;
      holder.position.copy(o.position);
      holder.quaternion.copy(o.quaternion);
      holder.scale.copy(o.scale);
    } else for (const c of [...o.children]) if (!children.includes(c)) o.remove(c);
    for (const c of children) if (c.parent !== holder) holder.add(c);
    return holder;
  };
  kept(root, !parts);
}

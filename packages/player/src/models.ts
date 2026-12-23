import type { AnimationClip, Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** The most the player opens. New imports are held to less, by the studio. */
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

export interface Model { root: Object3D; clips: AnimationClip[] }

const tooBig = (label: string) => new Error(`${label} is larger than ${MAX_ASSET_BYTES / 1024 / 1024} MB`);

export async function download(url: URL, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load ${label} (${response.status})`);
  if (Number(response.headers.get('content-length')) > MAX_ASSET_BYTES) throw tooBig(label);
  return response.arrayBuffer();
}

/** Checks and opens a GLB from an untrusted source. */
export async function readModel(buffer: ArrayBuffer, label: string): Promise<Model> {
  if (buffer.byteLength > MAX_ASSET_BYTES) throw tooBig(label);

  const loader = new GLTFLoader();
  if (glbUses(buffer, 'EXT_meshopt_compression', label)) {
    // Fetched only for models that need it, to keep the common download small.
    const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  const gltf = await loader.parseAsync(buffer, '');
  return { root: gltf.scene, clips: gltf.animations };
}

/** Reads a GLB's JSON header, refusing files that point outside themselves. */
function glbUses(buffer: ArrayBuffer, extension: string, label: string): boolean {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error(`${label} is not a GLB file`);
  const length = view.getUint32(12, true);
  if (20 + length > buffer.byteLength) throw new Error(`${label} is damaged`);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
  const uris: unknown[] = [...(header.buffers ?? []), ...(header.images ?? [])].map((x) => x.uri).filter(Boolean);
  if (uris.some((u) => typeof u !== 'string' || !u.startsWith('data:'))) {
    throw new Error(`${label} depends on other files. Export it as one self-contained GLB`);
  }
  return (header.extensionsUsed ?? []).includes(extension);
}


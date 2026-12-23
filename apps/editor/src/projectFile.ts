import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parseScene, type Scene } from '@veyra/core';

/** A project file is a plain zip: scene.json beside its models. Anyone can open it without Veyra. */
export const PROJECT_FILE_SUFFIX = '.veyra.zip';
const MAX_UNPACKED_BYTES = 250 * 1024 * 1024;

export type AssetFiles = ReadonlyMap<string, ArrayBuffer>;

export function packProject(scene: Scene, files: AssetFiles): Uint8Array<ArrayBuffer> {
  const entries: Record<string, Uint8Array> = { 'scene.json': strToU8(JSON.stringify(scene, null, 2)) };
  for (const { file } of scene.assets) entries[file] = new Uint8Array(requireFile(files, file));
  return zipSync(entries, { level: 6 }) as Uint8Array<ArrayBuffer>;
}

/** Opens a project file from an untrusted source. */
export function unpackProject(bytes: ArrayBuffer, limit = MAX_UNPACKED_BYTES): { scene: Scene; files: Map<string, ArrayBuffer> } {
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(bytes), {
      filter: ({ name, originalSize }) => {
        if (name !== 'scene.json' && !/\.glb$/i.test(name)) return false;
        total += originalSize;
        if (total > limit) throw new RangeError();
        return true;
      },
    });
  } catch (e) {
    throw new Error(e instanceof RangeError ? 'This project is too large to open' : 'This is not a Veyra project file');
  }
  if (!entries['scene.json']) throw new Error('This is not a Veyra project file: it has no scene.json');
  let json: unknown;
  try { json = JSON.parse(strFromU8(entries['scene.json'])); } catch { throw new Error('The scene in this project file is damaged'); }
  const scene = parseScene(json);
  const files = new Map<string, ArrayBuffer>();
  for (const { file } of scene.assets) {
    const entry = Object.hasOwn(entries, file) ? entries[file] : undefined;
    if (!entry) throw new Error(`This project file is missing ${file}`);
    files.set(file, entry.slice().buffer);
  }
  return { scene, files };
}

function requireFile(files: AssetFiles, file: string): ArrayBuffer {
  const bytes = files.get(file);
  if (!bytes) throw new Error(`${file} is missing from this project`);
  return bytes;
}

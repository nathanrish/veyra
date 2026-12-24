import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parseScene, type Scene } from '@veyra/core';
import { filesIn, packRecipe, type Recipe } from '@veyra/core/recipe';

/** A project file is a plain zip: scene.json beside its models, and history.json with how it was made and its other versions. Anyone can open it without Veyra. */
export const PROJECT_FILE_SUFFIX = '.veyra.zip';
const MAX_UNPACKED_BYTES = 250 * 1024 * 1024;

export type AssetFiles = ReadonlyMap<string, ArrayBuffer>;

export function packProject(scene: Scene, files: AssetFiles, recipe?: Recipe): Uint8Array<ArrayBuffer> {
  const entries: Record<string, Uint8Array> = { 'scene.json': strToU8(JSON.stringify(scene, null, 2)) };
  if (recipe) entries['history.json'] = strToU8(JSON.stringify(packRecipe(recipe)));
  for (const { file } of [...scene.assets, ...(recipe ? filesIn(recipe) : [])]) entries[file] ??= new Uint8Array(requireFile(files, file));
  return zipSync(entries, { level: 6 }) as Uint8Array<ArrayBuffer>;
}

/** Opens a project file from an untrusted source. */
export function unpackProject(bytes: ArrayBuffer, limit = MAX_UNPACKED_BYTES): { scene: Scene; recipe?: unknown; files: Map<string, ArrayBuffer> } {
  let total = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(bytes), {
      filter: ({ name, originalSize }) => {
        if (name !== 'scene.json' && name !== 'history.json' && !/\.glb$/i.test(name)) return false;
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
  const files = new Map(Object.entries(entries).filter(([name]) => !name.endsWith('.json')).map(([name, bytes]) => [name, bytes.slice().buffer]));
  for (const { file } of scene.assets) if (!files.has(file)) throw new Error(`This project file is missing ${file}`);
  if (!entries['history.json']) return { scene, files };
  // A damaged history costs only the history.
  let recipe: unknown = null;
  try { recipe = JSON.parse(strFromU8(entries['history.json'])); } catch { /* The store says so. */ }
  return { scene, recipe, files };
}

function requireFile(files: AssetFiles, file: string): ArrayBuffer {
  const bytes = files.get(file);
  if (!bytes) throw new Error(`${file} is missing from this project`);
  return bytes;
}

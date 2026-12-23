// Packs the demo scene as a project file, which the editor opens on a first visit.
import { readFile, writeFile } from 'node:fs/promises';
import { parseScene } from '../packages/core/src/index.ts';
import { packProject } from '../apps/editor/src/projectFile.ts';

const at = (path: string) => new URL(`../apps/demo/public/${path}`, import.meta.url);
const scene = parseScene(JSON.parse(await readFile(at('scene.json'), 'utf8')));
const names: Record<string, string> = { sky: 'Sky light', sun: 'Sun', floor: 'Floor', stage: 'Stage' };
for (const n of scene.nodes) n.name ??= names[n.id];
scene.name = 'Robot example';
const files = new Map(await Promise.all(scene.assets.map(async ({ file }) => [file, new Uint8Array(await readFile(at(file))).buffer] as const)));
await writeFile(new URL('../apps/editor/public/example.veyra.zip', import.meta.url), packProject(scene, files));

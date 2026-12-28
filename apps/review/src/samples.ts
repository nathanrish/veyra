import { send, type FileKind, type Kind } from './api.ts';
import type { Manifest } from './stage/frames.ts';

/** What Blender's add-on sent, kept as files. uses names other samples. */
export interface Sample { file: string; kind: Kind; name: string; sequence?: string; note?: string; manifest: Manifest; uses?: { name: string; version: number; changed?: boolean }[] }

/** Fills a project with two models and three shots, in the order in which they were made. */
export async function fill(project: string, progress: (done: number, of: number) => void): Promise<void> {
  const folder = `${import.meta.env.BASE_URL}sample/`;
  const samples = await (await fetch(`${folder}samples.json`)).json() as Sample[];
  const ids = new Map<string, string>();
  for (const [i, { file, uses, ...sample }] of samples.entries()) {
    progress(i, samples.length);
    const body = await (await fetch(folder + file)).blob();
    const { item } = await send(project, body, {
      ...sample, file: file.split('.').at(-1) as FileKind, size: body.size,
      ...(uses ? { uses: uses.map(({ name, ...u }) => ({ ...u, item: ids.get(name)! })) } : {}),
    });
    ids.set(sample.name, item);
  }
}

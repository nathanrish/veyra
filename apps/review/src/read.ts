import type { AnimationClip, Object3D, PerspectiveCamera } from 'three';
import { readModel } from '@veyra/player/models';
import type { FileKind } from './api.ts';
import { lengthOf, type Manifest } from './stage/frames.ts';

export const LARGEST = 100 * 1024 * 1024;
export interface Read { kind: FileKind; manifest: Manifest; uses: { item: string; version: number }[]; hasCamera: boolean }

/** Whether every animation moves something else, so that they belong together. */
export const together = (clips: readonly AnimationClip[]): boolean => {
  const moved = clips.flatMap((c) => c.tracks.map((t) => t.name));
  return new Set(moved).size === moved.length;
};

/** The marks that a sent model leaves on its objects, also in a file that was exported by hand. */
export function marksIn(root: Object3D): { item: string; version: number }[] {
  const found = new Map<string, { item: string; version: number }>();
  root.traverse(({ userData: { veyra_model: item, veyra_version: version } }) => { if (typeof item === 'string' && Number.isInteger(version)) found.set(`${item} ${version}`, { item, version }); });
  return [...found.values()];
}

/** Opens a file that somebody chose, to see that it works and how long it is. Throws what is wrong with it, in words for them. */
export async function readFile(file: File, fps: number): Promise<Read> {
  const kind = /\.(glb|mp4|png|jpe?g)$/i.exec(file.name)?.[1]?.toLowerCase().replace('jpeg', 'jpg') as FileKind | undefined;
  if (!kind) throw new Error(`${file.name} is none of the files that can be reviewed. Send a .glb for 3D, or an .mp4, .png or .jpg for a render.`);
  if (file.size > LARGEST) throw new Error(`${file.name} is larger than 100 MB.`);
  const still = { fps, first: 1, last: 1, zero: 1 };
  if (kind === 'glb') {
    const { root, clips } = await readModel(await file.arrayBuffer(), file.name, LARGEST).catch((e: Error) => { throw new Error(/^\S.* (is|depends) /.test(e.message) ? `${e.message}.` : `${file.name} is damaged.`); });
    const playing = together(clips) ? clips : clips.slice(0, 1);
    let camera: PerspectiveCamera | undefined;
    root.traverse((o) => { if ((o as PerspectiveCamera).isPerspectiveCamera) camera ??= o as PerspectiveCamera; });
    const times = playing.flatMap((c) => c.tracks.map((t) => t.times));
    const first = Math.round(Math.min(...times.map((t) => t[0]!)) * fps), last = Math.round(Math.max(...times.map((t) => t.at(-1)!)) * fps);
    const range = times.length ? { fps, first, last: Math.max(first, last), zero: 0 } : { ...still, first: 0, last: 0, zero: 0 };
    return { kind, manifest: { ...range, together: together(clips), ...(camera?.name ? { camera: camera.name, aspect: camera.aspect } : {}) }, uses: marksIn(root), hasCamera: !!camera };
  }
  const url = URL.createObjectURL(file);
  try {
    if (kind !== 'mp4') {
      const image = new Image();
      image.src = url;
      await image.decode().catch(() => { throw new Error(`${file.name} is damaged.`); });
      return { kind, manifest: still, uses: [], hasCamera: false };
    }
    const video = document.createElement('video');
    video.preload = 'metadata';
    const seconds = await new Promise<number>((done, fail) => {
      video.onloadedmetadata = () => done(video.duration);
      video.onerror = () => fail(new Error(`This browser cannot play ${file.name}. H.264 in an MP4 file plays everywhere.`));
      video.src = url;
    });
    return { kind, manifest: { fps, first: 1, last: lengthOf(seconds, fps), zero: 1 }, uses: [], hasCamera: false };
  } finally { URL.revokeObjectURL(url); }
}

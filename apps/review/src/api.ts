import type { Anchor } from './stage/anchor.ts';
import type { Manifest } from './stage/frames.ts';

export type Kind = 'model' | 'shot';
export type Track = '3d' | 'render';
export type FileKind = 'glb' | 'mp4' | 'png' | 'jpg';
export type Decision = 'approved' | 'changes';
export interface Use { item: string; number: number; changed: boolean }
export interface Newest { id: string; number: number; file: FileKind; manifest: Manifest; picture: string | null; sentAt: string; by: string; decision: Decision | null }
export interface Item { id: string; kind: Kind; name: string; sequence: string | null; first: number | null; last: number | null; open: number; tracks: Record<Track, Newest | null>; uses: Use[] }
export interface Project {
  id: string; name: string; mine: boolean; items: Item[]; members: { login: string; here: boolean }[];
  keys: { id: string; name: string; madeAt: string; usedAt: string | null }[];
}
export interface Summary { id: string; name: string; models: number; shots: number; mine: boolean }
export interface Version {
  id: string; track: Track; number: number; file: FileKind; size: number; manifest: Manifest; note: string | null; pictured: boolean; by: string; sentAt: string;
  decisions: { state: Decision; by: string; at: string }[];
}
export type CommentState = 'open' | 'fixed' | 'accepted';
export interface Comment {
  id: string; track: Track; number: number; text: string; picture: string | null; by: string; at: string; state: CommentState; stateBy: string | null; stateAt: string | null;
  places: { number: number; anchor: Anchor; by: string }[];
}
export interface ItemPage {
  project: { id: string; name: string }; id: string; kind: Kind; name: string; sequence: string | null; first: number | null; last: number | null;
  versions: Version[]; comments: Comment[];
  others: { id: string; kind: Kind; name: string; uses: Use[]; newest: Record<Track, { number: number; decision: Decision | null } | null> }[];
}
export interface Wanted {
  item?: string; kind?: Kind; name?: string; sequence?: string; file: FileKind; size: number; manifest: Manifest; uses?: { item: string; version: number; changed?: boolean }[]; note?: string;
}

/** Something that the page can put into words. */
export class Problem extends Error {
  constructor(readonly code: string) { super(PROBLEMS[code] ?? PROBLEMS.unavailable); }
}
const PROBLEMS: Record<string, string> = {
  unavailable: 'That did not work, and nothing was changed. Try again in a moment.',
  setup: 'Reviewing is not set up on this site.',
  signin: 'You are signed out.',
  approval: 'Only people who are approved for the studio can start a project. Ask the person who runs this site.',
  missing: 'This is not here. It may have been deleted, or you are not in the project.',
  maker: 'Only the person who made the project can do that, and they cannot be removed from it.',
  name: 'There is already one with that name.',
  range: 'The last frame comes before the first one.',
  large: 'The file is larger than 100 MB.',
  full: 'The storage of this site is full. Delete something that nobody needs any more.',
  share: 'This project already holds 450 MB. Delete a version that nobody needs any more.',
  upload: 'The file did not arrive whole. Send it again.',
  request: 'Something in there cannot be used. Check what you typed.',
};
export const said = (e: unknown): string => (e instanceof Error ? e.message : PROBLEMS.unavailable!);

/** Asks Veyra. A path starts at the review's own addresses, unless it begins with a slash. */
export async function ask<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path.startsWith('/') ? path : `/api/review/${path}`, { method, ...(body ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}) }).catch(() => null);
  const data = await response?.json().catch(() => null);
  if (!response?.ok || !data) throw new Problem(data?.problem ?? 'unavailable');
  return data as T;
}

/** Sends a file as a new version. The bytes go straight to the storage. */
export async function send(project: string, file: Blob, wanted: Wanted, progress: (share: number) => void = () => {}): Promise<{ item: string; version: string; number: number }> {
  const { version, upload } = await ask<{ version: string; upload: { url: string; headers: Record<string, string> } }>(`projects/${project}/versions`, 'POST', wanted);
  await new Promise<void>((done, fail) => {
    const request = new XMLHttpRequest(); // fetch does not say how far it is.
    request.open('PUT', upload.url);
    for (const [k, v] of Object.entries(upload.headers)) request.setRequestHeader(k, v);
    request.upload.onprogress = (e) => { if (e.lengthComputable) progress(e.loaded / e.total); };
    request.onload = () => (request.status < 300 ? done() : fail(new Problem('upload')));
    request.onerror = () => fail(new Problem('upload'));
    request.send(file);
  });
  return ask(`projects/${project}/versions/${version}/finish`, 'POST');
}

const SHELF = 'veyra-review-1';
/** A version's address. */
export const link = async (project: string, version: string) => (await ask<{ url: string }>(`projects/${project}/versions/${version}/file`)).url;
/**
 * A version's file. It never changes, so this browser keeps it, and opening it again costs no download. Veyra is
 * still asked each time, so somebody who left the project does not get to see it.
 */
export async function bytes(project: string, version: string): Promise<ArrayBuffer> {
  const url = await link(project, version);
  const shelf = await globalThis.caches?.open(SHELF).catch(() => null), name = `/review/kept/${version}`;
  const kept = await shelf?.match(name);
  if (kept) return kept.arrayBuffer();
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) throw new Problem('unavailable');
  const body = await response.arrayBuffer();
  void shelf?.put(name, new Response(body.slice(0))).catch(() => {}); // Without room, it is fetched again next time.
  return body;
}
export const forgetFiles = async () => { await globalThis.caches?.delete(SHELF).catch(() => {}); };

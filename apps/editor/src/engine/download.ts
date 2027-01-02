/** The engine's files: fetched when somebody first needs them, checked, and kept in the browser's own storage for the next time. */

interface Manifest { version: string; source: string; files: Record<string, { bytes: number; sha256: string }> }
export interface EngineFiles { glue: string; wasm: WebAssembly.Module; data: () => Promise<ArrayBuffer> }
export interface Progress { done: number; total: number }

/** The version that this studio works with. Its files never change, so another one gets another number. */
export const ENGINE_VERSION = '1';
const FOLDER = `engine/${ENGINE_VERSION}/`;
const STORE = 'veyra-engine';
const address = (name: string): string => new URL(FOLDER + name, document.baseURI).href;

export class DownloadError extends Error {}

const parsed = (text: string): Manifest => {
  try { return JSON.parse(text) as Manifest; } catch { throw new DownloadError('This site does not have the engine.'); }
};

const fromSite = async (signal?: AbortSignal): Promise<Manifest> => {
  const response = await fetch(address('engine.json'), { signal }).catch((e) => { throw signal?.aborted ? e : new DownloadError('The engine could not be downloaded. Is this computer online?'); });
  if (!response.ok) throw new DownloadError(`The engine could not be downloaded. The site answered ${response.status}.`);
  return parsed(await response.text());
};

/** What the engine is and where its source is, for whoever asks. When the site can be reached, its copy is the one that counts. */
export async function readManifest(signal?: AbortSignal): Promise<Manifest> {
  // A cached copy is used only when the site cannot be asked, so a later visit still works offline.
  if (!navigator.onLine) {
    const kept = await stored('engine.json');
    if (kept) return parsed(await kept.text());
  }
  try {
    const manifest = await fromSite(signal);
    await (await storage())?.put(address('engine.json'), new Response(JSON.stringify(manifest))).catch(() => {});
    return manifest;
  } catch (e) {
    if (signal?.aborted) throw e;
    const kept = await stored('engine.json');
    if (kept) return parsed(await kept.text());
    throw e instanceof DownloadError ? e : new DownloadError('The engine could not be downloaded. Is this computer online?');
  }
}

/** Without storage, such as in some private windows, everything is fetched each time. */
const storage = (): Promise<Cache | null> => (globalThis.caches ? caches.open(STORE).catch(() => null) : Promise.resolve(null));
async function stored(name: string): Promise<Blob | null> {
  const response = await (await storage())?.match(address(name)).catch(() => undefined);
  return response ? response.blob() : null;
}

const inHex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
const hashed = async (blob: Blob): Promise<string> => inHex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));

/** Whether everything is here already, so that nobody is asked about a download. */
export async function isStored(): Promise<boolean> {
  try {
    const names = Object.keys((await readManifest()).files), cache = await storage();
    return names.length > 0 && (await Promise.all(names.map((n) => cache!.match(address(n))))).every(Boolean);
  } catch { return false; }
}

async function fetched(name: string, { bytes, sha256 }: { bytes: number; sha256: string }, signal: AbortSignal, more: (bytes: number) => void): Promise<Blob> {
  const kept = await stored(name);
  if (kept?.size === bytes && await hashed(kept) === sha256) { more(bytes); return kept; }
  const parts: Uint8Array<ArrayBuffer>[] = [];
  try {
    const response = await fetch(address(name), { signal });
    if (!response.ok) throw new DownloadError(`The engine could not be downloaded. The site answered ${response.status}.`);
    for (const reader = response.body!.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      more(value.length);
    }
  } catch (e) {
    if (signal.aborted || e instanceof DownloadError) throw e;
    throw new DownloadError('The download of the engine broke off. Try again when the connection is better.');
  }
  const whole = new Blob(parts);
  if (whole.size !== bytes || await hashed(whole) !== sha256) throw new DownloadError('The engine arrived damaged. Try again.');
  // A browser that is short of space fetches it again next time.
  await (await storage())?.put(address(name), new Response(whole)).catch(() => {});
  return whole;
}

const unpacked = (blob: Blob): ReadableStream<Uint8Array<ArrayBuffer>> => blob.stream().pipeThrough(new DecompressionStream('gzip'));

export async function getEngine(signal: AbortSignal, onProgress: (progress: Progress) => void): Promise<EngineFiles> {
  const manifest = await readManifest(signal), { files } = manifest;
  const total = Object.values(files).reduce((sum, f) => sum + f.bytes, 0);
  let done = 0;
  onProgress({ done, total });
  const more = (bytes: number) => onProgress({ done: done += bytes, total });
  const get = (name: string) => fetched(`${name}.packed`, files[`${name}.packed`]!, signal, more);
  const [glue, wasm, data] = await Promise.all([get('blender.js'), get('blender.wasm'), get('blender.data')]);
  await dropOthers(manifest);
  const compiled = await WebAssembly.compileStreaming(new Response(unpacked(wasm), { headers: { 'Content-Type': 'application/wasm' } }));
  return { glue: await new Response(unpacked(glue)).text(), wasm: compiled, data: () => new Response(unpacked(data)).arrayBuffer() };
}

/** Notes that this version is whole, and lets go of the files of earlier ones. */
async function dropOthers(manifest: Manifest): Promise<void> {
  const cache = await storage();
  if (!cache) return;
  try {
    await cache.put(address('engine.json'), new Response(JSON.stringify(manifest)));
    for (const request of await cache.keys()) if (!request.url.startsWith(address(''))) await cache.delete(request);
  } catch { /* It costs only space. */ }
}

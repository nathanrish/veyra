import { PoseLandmarker } from '@mediapipe/tasks-vision';
import loader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url';
import binary from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url';
import { POINTS, type Seen } from './lift.ts';

/** Finds a body in the webcam's pictures, away from the interface. Pictures end here: only points leave. */

export type Asked = { model: string; chip: boolean } | { picture: ImageBitmap; t: number };
export type Told = { ready: true } | { slow: true } | { failed: string } | { t: number; seen: Seen | null; took: number };

// The library reports how it is used to its maker. This worker sees the author, so it talks to nobody but Veyra.
const ours = (url: string) => { const { protocol, origin } = new URL(url, location.href); return protocol === 'blob:' || protocol === 'data:' || origin === location.origin; };
const get = self.fetch.bind(self);
self.fetch = (what, how) => (ours(what instanceof Request ? what.url : String(what)) ? get(what, how) : Promise.reject(new TypeError('Not from here')));
self.XMLHttpRequest = class { constructor() { throw new TypeError('Not from here'); } } as unknown as typeof XMLHttpRequest;
Object.defineProperty(self.navigator, 'sendBeacon', { value: () => false });

// It tells the console about its progress as if that were an error.
const complain = console.error.bind(console);
console.error = (...what: unknown[]) => { if (!/^(INFO|[IW]\d{4} )/.test(String(what[0]))) complain(...what); };

let finder: PoseLandmarker | null = null, slow = 0, last = 0, pictures = 0, told = false;
const tell = (told: Told) => self.postMessage(told, 'seen' in told && told.seen ? { transfer: [told.seen.image.buffer, told.seen.world.buffer] } : undefined);

self.onmessage = async ({ data }: MessageEvent<Asked>) => {
  try {
    if ('model' in data) {
      // Once it has used a graphics chip it cannot go on without one: that takes a new worker.
      finder = await PoseLandmarker.createFromOptions({ wasmLoaderPath: new URL(loader, location.href).href, wasmBinaryPath: new URL(binary, location.href).href }, {
        baseOptions: { modelAssetPath: data.model, delegate: data.chip ? 'GPU' : 'CPU' }, runningMode: 'VIDEO', numPoses: 1,
      });
      return tell({ ready: true });
    }
    const { picture, t } = data, began = performance.now();
    // It wants times that only ever go up.
    last = Math.max(last + 1, Math.round(t * 1000));
    const found = finder!.detectForVideo(picture, last), took = performance.now() - began;
    picture.close();
    const [image] = found.landmarks, [world] = found.worldLandmarks;
    const seen: Seen | null = image && world ? { t, image: new Float32Array(POINTS * 3), world: new Float32Array(POINTS * 3) } : null;
    image?.forEach((p, i) => seen?.image.set([p.x, p.y, p.visibility], i * 3));
    world?.forEach((p, i) => seen?.world.set([p.x, p.y, p.z], i * 3));
    tell({ t, seen, took });
    // The first pictures always take long, and some graphics chips are slower than none.
    slow = took > 90 && pictures++ > 1 ? slow + 1 : 0;
    if (slow > 4 && !told) { told = true; tell({ slow: true }); }
  } catch (e) { tell({ failed: e instanceof Error ? e.message : String(e) }); }
};

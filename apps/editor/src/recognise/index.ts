import type { Asks } from './worker.ts';

export type { Guess, Part } from './rules.ts';
export type { Model } from './worker.ts';

type Answer<K extends keyof Asks> = Promise<ReturnType<Asks[K]>>;

let worker: Worker | null = null, last = 0;
const waiting = new Map<number, { done: (answer: never) => void; failed: (why: Error) => void }>();

/** Asks the worker, which starts with the first question. */
export function ask<K extends keyof Asks>(what: K, ...about: Parameters<Asks[K]>): Answer<K> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: never; failed?: string }>) => {
      const asked = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.failed === undefined) asked?.done(data.answer); else asked?.failed(new Error(data.failed));
    };
    worker.onerror = () => {
      for (const { failed } of waiting.values()) failed(new Error('Veyra could not look at the model.'));
      waiting.clear();
      worker = null;
    };
  }
  const id = ++last;
  return new Promise((done, failed) => { waiting.set(id, { done, failed }); worker!.postMessage({ id, do: what, with: about }); }) as Answer<K>;
}

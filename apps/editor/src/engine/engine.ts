import type { Look } from '@veyra/core';
// The engine and everything in its folder are under the GPL, and so is the studio that carries them. See apps/editor/LICENSE.
import { startThread } from '../../../../engine/host/start.js';
import workerText from '../../../../engine/host/worker.js?raw';
import sessionText from '../../../../engine/host/engine_session.py?raw';
import workText from '../../../../engine/host/shape_work.py?raw';
import { getEngine, isStored, type EngineFiles, type Progress } from './download.ts';
import type { Arrays } from './shape.ts';

export type EngineState =
  | { is: 'off' } | { is: 'ready' } | { is: 'starting' }
  | ({ is: 'fetching' } & Progress);
/** What the engine says to a request. Only one of the reasons why it was not done is there. */
export interface Answer {
  faces?: number[]; looks?: Look[]; arrays?: Arrays; file?: Uint8Array<ArrayBuffer>;
  lost?: { why: 'gone' | 'unclear'; maybe: number[] }; cannot?: string; over?: { triangles: number; most: number }; unknown?: string;
}
export interface Request { name: 'begin' | 'do' | 'look' | 'save' | 'load'; input: object; file?: ArrayBuffer | undefined; /** Asks for the shape with this key as well. */ look?: string }

/** The engine ended by itself, such as when the computer ran out of memory. */
export class EngineStopped extends Error {}

const IDLE_MS = 10 * 60_000;

/** Why this browser cannot run the engine, or null. */
export function engineProblem(): string | null {
  const { userAgent, maxTouchPoints } = navigator;
  if (/Android|iPhone|iPad|Mobile/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'Detailed shapes need more memory than a phone or a tablet has. Open this project on a computer.';
  // Its engine passes every test on Linux, but nobody has tried it on a Mac yet.
  if (/Safari\//.test(userAgent) && !/Chrom(e|ium)\//.test(userAgent)) return 'Detailed shapes do not work in Safari yet. Use Chrome, Edge or Firefox.';
  if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') return 'This browser is too old for detailed shapes.';
  if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') return 'This page may not share memory between threads, which detailed shapes need. Open the studio at its own address, or try another browser.';
  return null;
}

type Thread = Awaited<ReturnType<typeof startThread>>;

/** One engine for the page. It starts when it is first needed and stops after a while without work. */
export class Engine {
  state: EngineState = { is: 'off' };
  #files: EngineFiles | null = null;
  #thread: Thread | null = null;
  #starting: Promise<void> | null = null;
  #abort: AbortController | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  #idle: ReturnType<typeof setTimeout> | undefined;

  /** @param onStop called when the engine is gone, whatever the reason. It has forgotten every shape then. */
  constructor(private onChange: () => void, private onStop: () => void) {}

  /** Whether starting it means a download that the author should know about. */
  async needsDownload(): Promise<boolean> { return !this.#files && !(await isStored()); }

  start(): Promise<void> {
    if (this.#thread) return Promise.resolve();
    return this.#starting ??= this.#start().finally(() => { this.#starting = null; });
  }
  async #start(): Promise<void> {
    const problem = engineProblem();
    if (problem) throw new Error(problem);
    const { signal } = this.#abort = new AbortController();
    try {
      if (!this.#files) {
        this.#set({ is: 'starting' });
        const fresh = await this.needsDownload();
        this.#files = await getEngine(signal, (progress) => { if (fresh) this.#set({ is: 'fetching', ...progress }); });
      }
      this.#set({ is: 'starting' });
      const data = await this.#files.data();
      signal.throwIfAborted();
      const thread = await startThread({
        glue: this.#files.glue, worker: workerText, wasm: this.#files.wasm, data, scripts: { 'engine_session.py': sessionText, 'shape_work.py': workText },
        onStop: () => { if (this.#thread !== thread) return; this.#thread = null; clearTimeout(this.#idle); this.#set({ is: 'off' }); this.onStop(); },
      });
      if (signal.aborted) { thread.stop(); signal.throwIfAborted(); }
      this.#thread = thread;
      this.#set({ is: 'ready' });
      this.#rest();
    } catch (e) {
      this.#set({ is: 'off' });
      throw e;
    }
  }
  /** Stops a download or a start that nobody waits for any more. */
  cancel(): void { this.#abort?.abort(); }

  /** Requests are answered one after another, because each may build on the one before. */
  ask({ name, input, file, look }: Request): Promise<Answer> {
    const mine = this.#queue.then(async (): Promise<Answer> => {
      await this.start();
      const thread = this.#thread;
      clearTimeout(this.#idle);
      try {
        return await thread!.call('shape', { name, input, file: file && new Uint8Array(file), look }) as Answer;
      } catch (e) {
        if (this.#thread === thread) throw e;
        throw new EngineStopped((e as Error).message);
      } finally { this.#rest(); }
    });
    this.#queue = mine.catch(() => {});
    return mine;
  }

  /** Gives its memory back when nothing was asked of it for a while. */
  #rest(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => this.#thread?.stop(), IDLE_MS);
  }
  /** Ends it as a crash would. Used by the browser tests. */
  break(): void { this.#thread?.stop(); }
  #set(state: EngineState): void { this.state = state; this.onChange(); }
}

// Starts the engine in a thread of its own. Everything it needs is handed over, so nothing is fetched here
// and an engine that the browser has stored runs without a network.

/**
 * @param {{ glue: string, worker: string, wasm: WebAssembly.Module, data: ArrayBuffer, scripts: Record<string, string>, onStop?: (why: string) => void }} files
 * the build's own script and worker.js as text, the compiled engine, its files, and the Python scripts of this folder by name
 */
export async function startThread({ glue, worker, wasm, data, scripts, onStop }) {
  const address = URL.createObjectURL(new Blob([glue, '\n', worker], { type: 'text/javascript' }));
  const thread = new Worker(address);
  /** @type {Map<number, { done(answer: any): void, fail(problem: Error): void }>} */
  const waiting = new Map();
  let last = 0;
  /** @type {string | null} */
  let ended = null;
  const end = (/** @type {string} */ why) => {
    if (ended !== null) return;
    ended = why;
    thread.terminate();
    for (const { fail } of waiting.values()) fail(new Error(why));
    waiting.clear();
    onStop?.(why);
  };
  thread.onerror = (event) => end(event.message || 'The engine could not start.');
  thread.onmessage = ({ data: { id, answer, error, stopped } }) => {
    if (stopped) return end(stopped);
    const { done, fail } = waiting.get(id) ?? {};
    waiting.delete(id);
    if (error) fail?.(Object.assign(new Error(error.message), { trace: error.trace }));
    else done?.(answer);
  };
  /** @returns {Promise<any>} */
  const call = (/** @type {string} */ name, /** @type {object} */ input = {}, /** @type {Transferable[]} */ transfer = []) =>
    new Promise((done, fail) => {
      if (ended !== null) return fail(new Error(ended));
      waiting.set(++last, { done, fail });
      thread.postMessage({ id: last, call: name, ...input }, transfer);
    });
  try {
    await call('start', { glue, wasm, data, scripts }, [data]);
  } finally {
    URL.revokeObjectURL(address);
  }
  return { call, stop: () => end('The engine was stopped.') };
}

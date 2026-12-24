// The page's side of the engine: starts it, sends edits and keeps the shapes to draw.
import { DrawnShape } from './drawn-shape.js';

/** @param {{ url: string, worker: string, session: string }} from where the build, worker.js and engine_session.py are served */
export async function startEngine({ url, worker, session }) {
  const base = new URL(url, location.href).href;
  const get = async (address) => {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    return response;
  };
  const [wasm, data, script] = await Promise.all([
    WebAssembly.compileStreaming(get(new URL('blender.wasm', base))),
    get(new URL('blender.data', base)).then((r) => r.arrayBuffer()),
    get(session).then((r) => r.text()),
  ]);

  const thread = new Worker(worker);
  const waiting = new Map();
  let last = 0;
  const failAll = (message) => {
    for (const { fail } of waiting.values()) fail(new Error(message));
    waiting.clear();
  };
  thread.onerror = (event) => failAll(event.message);
  thread.onmessage = ({ data: { id, answer, error, stopped } }) => {
    if (stopped) return failAll(stopped);
    const { done, fail } = waiting.get(id) ?? {};
    waiting.delete(id);
    if (error) fail?.(Object.assign(new Error(error.message), { trace: error.trace }));
    else done?.(answer);
  };
  const call = (name, input = {}, transfer = []) =>
    new Promise((done, fail) => {
      waiting.set(++last, { done, fail });
      thread.postMessage({ id: last, call: name, ...input }, transfer);
    });
  await call('start', { url: base, wasm, data, session: script }, [data]);

  /** @type {Map<string, DrawnShape>} */
  const shapes = new Map();
  const apply = ({ all, shapes: changed }) => {
    const there = new Set(all);
    for (const name of shapes.keys()) if (!there.has(name)) shapes.delete(name);
    const written = {};
    for (const [name, changes] of Object.entries(changed)) {
      if (!shapes.has(name)) shapes.set(name, new DrawnShape());
      written[name] = shapes.get(name).apply(changes);
    }
    return written;
  };
  // Changes build on each other, so edits go one after the other.
  let queue = Promise.resolve();
  const inTurn = (task) => {
    const mine = queue.then(task);
    queue = mine.catch(() => {});
    return mine;
  };

  return {
    shapes,
    /** Runs a Python edit. `written` tells which places of which shapes have to go to the graphics card again. */
    edit: (source) =>
      inTurn(async () => {
        const versions = Object.fromEntries([...shapes].map(([name, shape]) => [name, shape.version]));
        const answer = await call('edit', { source, versions });
        return { result: answer.result, written: apply(answer) };
      }),
    open: (file) =>
      inTurn(async () => {
        const answer = await call('open', { file });
        shapes.clear();
        return { written: apply(answer) };
      }),
    save: () => inTurn(() => call('save')),
    /** A fresh copy of a whole shape, without places. For exports and tests. */
    whole: (name) => inTurn(() => call('whole', { name })),
    /** The face of the finished shape that is drawn at a place, or -1. */
    faceAt: (name, place) => inTurn(() => call('faceAt', { name, place })),
    stop: () => {
      thread.terminate();
      failAll('The engine was stopped.');
    },
  };
}

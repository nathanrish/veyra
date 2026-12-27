// The page's side of the engine: starts it, sends edits and keeps the shapes to draw.
import { DrawnShape } from './drawn-shape.js';
import { startThread } from './start.js';

/** @param {{ url: string, host: string }} from where the build and the files of this folder are served */
export async function startEngine({ url, host }) {
  const get = async (address) => {
    const response = await fetch(address);
    if (!response.ok) throw new Error(`${address} answered ${response.status}`);
    return response;
  };
  const text = (address) => get(address).then((r) => r.text());
  const [wasm, data, glue, worker, session, work] = await Promise.all([
    WebAssembly.compileStreaming(get(`${url}blender.wasm`)),
    get(`${url}blender.data`).then((r) => r.arrayBuffer()),
    text(`${url}blender.js`),
    text(`${host}worker.js`),
    text(`${host}engine_session.py`),
    text(`${host}shape_work.py`),
  ]);
  const { call, stop } = await startThread({ glue, worker, wasm, data, scripts: { 'engine_session.py': session, 'shape_work.py': work } });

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
    /** A call of shape_work.py, see worker.js. */
    shape: (input) => inTurn(() => call('shape', input)),
    stop,
  };
}

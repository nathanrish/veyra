import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import worker from '../../../engine/host/worker.js?raw';

it('P15-05 the engine only counts as started when it answers, and no request is lost before that', async () => {
  const said: { id: number; answer?: unknown; error?: unknown }[] = [], asked: number[] = [];
  let listens = false;
  const self = { postMessage: (message: (typeof said)[number]) => said.push(message), onmessage: null as unknown as (event: object) => Promise<void> };
  // Like the real one, it says that it is ready before it takes calls, and says nothing to a call that comes too early.
  const blender = { ENV: {}, FS: { mkdir() {}, writeFile() {} }, bwRun: () => { asked.push(asked.length); return listens ? Promise.resolve('{"result": true}') : new Promise(() => {}); } };
  const createBlenderModule = (options: { preRun: ((module: object) => void)[]; print(line: string): void }) => {
    for (const before of options.preRun) before(blender);
    options.print('VEYRA READY');
    return Promise.resolve();
  };
  runInNewContext(worker, { self, createBlenderModule, setTimeout, Blob, WebAssembly });

  const start = self.onmessage({ data: { id: 1, call: 'start', glue: '', scripts: {} } });
  await new Promise((done) => setTimeout(done, 200));
  expect(said).toEqual([]);
  expect(asked.length).toBeGreaterThan(1);
  listens = true;
  await start;
  expect(said).toEqual([{ id: 1, answer: undefined }]);
});

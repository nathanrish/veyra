// Serves a build of the engine and the test pages on this machine.
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
// The page needs the first three for shared memory.
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  // As strict as the studio's own rules: above all, no code made from text.
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' blob: data:; worker-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'",
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' };

/** @returns {Promise<{ url: string, close(): void }>} */
export async function serve(build) {
  if (!build || !existsSync(path.join(build, 'blender.js'))) throw new Error('give the dist folder of a finished build');
  const served = new Map();
  for (const name of ['blender.js', 'blender.wasm', 'blender.data']) {
    const file = path.join(build, name);
    served.set(`/${name}`, existsSync(file) ? readFileSync(file) : brotliDecompressSync(readFileSync(`${file}.br`)));
  }
  for (const [folder, names] of [
    [here, ['page.html', 'page.js', 'worker.js', 'edits.html', 'edits.js']],
    [path.join(here, '../host'), ['engine.js', 'start.js', 'drawn-shape.js', 'engine_session.py', 'shape_work.py', 'worker.js']],
  ])
    for (const name of names) served.set(folder === here ? `/${name}` : `/host/${name}`, readFileSync(path.join(folder, name)));
  const server = http.createServer((request, response) => {
    const body = served.get(request.url);
    if (!body) return response.writeHead(404).end();
    const type = types[path.extname(request.url)] ?? 'application/octet-stream';
    response.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': body.length }).end(body);
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

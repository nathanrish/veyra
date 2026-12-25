// Films animated figures and writes down what the pose model sees beside what is true. See README.md.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const [folder, what, from = 0, to = 500] = process.argv.slice(2);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm' };
const server = createServer(async (request, response) => {
  const path = normalize(request.url.split('?')[0]);
  const file = path.startsWith('/figures/') ? join(folder, path.slice(9)) : /^\/(node_modules|apps)\//.test(path) ? path.slice(1) : join('scripts/acting/page', path);
  try {
    const bytes = await readFile(file);
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(bytes);
  } catch { response.writeHead(404).end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const home = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
// The pose model's library reports to its maker.
await page.route((url) => url.origin !== home && url.protocol.startsWith('http'), (route) => route.abort());
await page.goto(`${home}/index.html${what === 'practice' ? '?plain' : ''}`);
await page.waitForFunction(() => window.ready);
const put = async (name, clip) => {
  await mkdir(join(folder, what), { recursive: true });
  await writeFile(join(folder, what, `${name}.json`), JSON.stringify(clip));
  console.log(name, `${clip.frames.filter((f) => !f.world).length} of ${clip.frames.length} pictures without a body`);
};
if (what === 'moves') for (const who of ['man', 'woman']) for (const name of await page.evaluate(() => window.moves)) await put(`${who}-${name}`, await page.evaluate(([name, who]) => window.move(name, who), [name, who]));
if (what === 'practice') for (let i = Number(from); i < Number(to); i++) if (!existsSync(join(folder, what, `${i}.json`))) await put(i, await page.evaluate((i) => window.practice(i, 20), i));
if (what === 'clip') {
  await mkdir(join(folder, 'clip'), { recursive: true });
  for (let i = 0; i < 60; i++) {
    await page.evaluate((t) => window.show('wave', t), i / 15);
    await page.locator('canvas').screenshot({ path: join(folder, 'clip', `${String(i).padStart(3, '0')}.png`) });
  }
  console.log(`ffmpeg -framerate 15 -i ${folder}/clip/%03d.png -c:v libvpx -b:v 260k -crf 20 e2e/actor.webm`);
}
await browser.close();
server.close();

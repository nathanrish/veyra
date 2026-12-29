// What the editor's browser tests share. Run "npm run build" first. Pass a folder to also save screenshots there.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { createServer } from 'node:http';
import { unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
// Served with the live site's headers, so a content rule that would break it there fails here first.
const { headers: rules } = JSON.parse(await readFile('vercel.json', 'utf8'));
const headed = (path) => rules.filter(({ source }) => new RegExp(`^${source.replace('.worker', '\\.worker')}$`).test(`/studio${path}`)).flatMap((r) => r.headers).filter((h) => h.key !== 'Cache-Control');
const server = await preview({ root: 'apps/editor', logLevel: 'error', preview: { port: 0, host: '127.0.0.1' }, plugins: [{ name: 'live-headers', configurePreviewServer: ({ middlewares }) => { middlewares.use((request, response, next) => { for (const { key, value } of headed(request.url.split('?')[0])) response.setHeader(key, value); next(); }); } }] });
/** Tests the built files here, or a live copy when SITE is set. */
export const url = process.env.SITE ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
/** Where Chrome is mostly found on Linux, Windows and a Mac. */
const places = ['/usr/bin/google-chrome', ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((v) => (process.env[v] ? [`${process.env[v]}\\Google\\Chrome\\Application\\chrome.exe`] : [])), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
export const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? places.find((p) => existsSync(p)) ?? places[0],
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const desktop = { viewport: { width: 1200, height: 760 } };

/** The browser contexts that the running test has opened. */
const opened = new AsyncLocalStorage();
const newContext = async (options) => {
  const context = await browser.newContext(options);
  opened.getStore()?.push(context);
  return context;
};

/** Chrome draws without a graphics chip here, so the scene gets the simpler light unless a test asks for the full one. */
export async function open({ fullLight = false, firstVisit = false, ...options } = desktop) {
  const context = await newContext({ ...desktop, ...options });
  if (fullLight) await context.addInitScript(() => { window.veyraFullLight = true; });
  // Most tests are about someone who has been here before, and likes exact numbers.
  if (!firstVisit) await context.addInitScript(() => { try { localStorage['veyra-welcomed'] = 'yes'; localStorage['veyra-exact-numbers'] ??= 'open'; } catch { /* No storage here. */ } });
  await context.route(/fonts\.googleapis/, (r) => r.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await ready(page);
  return { page, context, errors, async close() { assert.deepEqual(errors, []); await context.close(); } };
}
export const ready = (page) => page.waitForFunction(() => window.veyraEditor?.viewport);
export const saved = (page) => page.waitForFunction(() => window.veyraEditor.store.state.save === 'saved');
export const nodes = (page) => page.evaluate(() => window.veyraEditor.store.state.scene.nodes);
export const selection = (page) => page.evaluate(() => window.veyraEditor.store.state.selection);
export const named = async (page, name) => (await nodes(page)).find((n) => n.name === name);
export const shoot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
export const button = (page, name) => page.getByRole('button', { name, exact: true });
/** Goes to one of the four steps: Shape, Look, Animate or Play. */
export const mode = (page, name) => button(page, `${name} mode`).click();
export const newProject = async (page) => {
  await button(page, 'Projects').click(); await button(page, 'Empty stage').click();
  await page.waitForFunction(() => window.veyraEditor.viewport && window.veyraEditor.store.state.scene.name === 'Untitled scene');
};

/** Any static host: the files under a folder of the site, with ordinary types and no special headers. */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', glb: 'model/gltf-binary' };
export async function host(files) {
  const server = createServer((request, response) => {
    let path = request.url.replace('/some/folder/', '');
    if (path === '') path = 'index.html';
    const file = files.get(path);
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': TYPES[path.split('.').at(-1)] ?? 'text/plain' }).end(file);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}/some/folder/`, close: () => server.close() };
}

/** Opens a published page as a visitor would. Fails if it calls anywhere else or logs an error. */
export async function visit(files, options = {}) {
  const site = await host(files);
  const context = await newContext({ viewport: { width: 1000, height: 700 }, ...options });
  const page = await context.newPage();
  const problems = [];
  page.on('request', (r) => { if (!r.url().startsWith(site.url) && !/^(blob|data):/.test(r.url())) problems.push(`called ${r.url()}`); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) problems.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) problems.push(`${r.status()} ${r.url()}`); });
  await page.goto(site.url);
  await page.locator('.veyra-message').waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  return { page, async close() { assert.deepEqual(problems, []); await context.close(); site.close(); } };
}
/** The files of the site that the editor publishes. */
export async function download(page) {
  await button(page, 'Publish').click();
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download the site').click()]);
  assert.match(file.suggestedFilename(), /-site\.zip$/);
  await button(page, 'Close').click();
  return new Map(Object.entries(unzipSync(await readFile(await file.path()))));
}

const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
export const accessible = async (page, what) => {
  await page.evaluate(axe);
  assert.deepEqual(await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }), [], what);
};

/** As many as the machine can draw for at once. More only make each other late. */
const LANES = availableParallelism() >= 4 ? 3 : 2;
/**
 * Runs named tests a few at a time, then exits with 1 if any failed. A second argument runs only matching names.
 * Tests in alone run after the others, one by one: they draw so much that a page beside them can wait 30 seconds for a click.
 */
export async function run(tests, alone = {}) {
  const wanted = (from) => Object.entries(from).filter(([name]) => name.includes(process.argv[3] ?? ''));
  const inTurn = async (list) => {
    let failed = 0;
    for (const [name, run] of list) {
      const contexts = [];
      try { await opened.run(contexts, run); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}\n     ${e.stack.split('\n').find((l) => /e2e\/(?!harness)/.test(l)) ?? ''}`);
        // Its pages would go on drawing and slow down the next tests until they fail too.
        await Promise.all(contexts.map((c) => c.close()));
      }
    }
    return failed;
  };
  const results = await Promise.all(Array.from({ length: LANES }, (_, lane) => inTurn(wanted(tests).filter((_, i) => i % LANES === lane))));
  results.push(await inTurn(wanted(alone)));
  await browser.close();
  await server.close();
  process.exit(results.some(Boolean) ? 1 : 0);
}
/** An object in the scene list. */
export const listed = (page, name) => page.locator('.tree .item > button:first-child').getByText(name, { exact: true });
/** The colours of the page at some points, each from 0 to 255. */
export async function colours(page, points) {
  await page.waitForTimeout(150);
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, at]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
    canvas.drawImage(image, 0, 0);
    return at.map(({ x, y }) => [...canvas.getImageData(x, y, 1, 1).data].slice(0, 3));
  }, [picture, points]);
}
export const light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

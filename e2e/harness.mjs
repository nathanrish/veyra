// What the editor's browser tests share. Run "npm run build" first. Pass a folder to also save screenshots there.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
// Served with the live site's headers, so a content rule that would break it there fails here first.
const { headers: [{ headers }] } = JSON.parse(await readFile('vercel.json', 'utf8'));
const server = await preview({ root: 'apps/editor', logLevel: 'error', preview: { port: 0, host: '127.0.0.1', headers: Object.fromEntries(headers.map((h) => [h.key, h.value])) } });
/** Tests the built files here, or a live copy when SITE is set. */
export const url = process.env.SITE ?? `http://127.0.0.1:${server.httpServer.address().port}/`;
export const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const desktop = { viewport: { width: 1200, height: 760 } };

export async function open(options = desktop) {
  const context = await browser.newContext(options);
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
export const newProject = async (page) => {
  await button(page, 'Projects').click(); await button(page, 'New project').click();
  await page.waitForFunction(() => window.veyraEditor.viewport && window.veyraEditor.store.state.scene.name === 'Untitled scene');
};

/** Runs named tests three at a time, then exits with 1 if any failed. A second argument runs only matching names. */
export async function run(tests) {
  const wanted = Object.entries(tests).filter(([name]) => name.includes(process.argv[3] ?? ''));
  const results = await Promise.all([0, 1, 2].map(async (lane) => {
    let failed = 0;
    for (const [name, run] of wanted.filter((_, i) => i % 3 === lane)) {
      try { await run(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}\n     ${e.stack.split('\n').find((l) => /e2e\/(?!harness)/.test(l)) ?? ''}`); }
    }
    return failed;
  }));
  await browser.close();
  await server.close();
  process.exit(results.some(Boolean) ? 1 : 0);
}

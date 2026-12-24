// Drives the built demo in Chrome. Run "npm run build" first. Pass a folder to also save screenshots there.
// Chrome here draws in software, so this checks behaviour and never speed.
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const shots = process.argv[2];
if (shots) await mkdir(shots, { recursive: true });
const server = await preview({ root: 'apps/demo', logLevel: 'error', preview: { port: 0, host: '127.0.0.1' } });
const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function open(options, prepare) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/fonts\.g|ERR_(FAILED|TUNNEL|CONNECTION|CERT|BLOCKED|NAME)/.test(m.text() + m.location().url)) errors.push(m.text()); });
  await page.route(/fonts\.googleapis/, (r) => r.abort());
  await prepare?.(page);
  await page.goto(url);
  return { page, errors, close: () => context.close() };
}
const ready = (page) => page.waitForFunction(() => window.veyra && !document.getElementById('message').textContent, null, { polling: 50 });
const playing = (page, id) => page.evaluate((id) => window.veyra.playback.isPlaying(id), id);
const settled = (page, id) => page.waitForFunction((id) => !window.veyra.playback.isPlaying(id), id);
/** Page position of a node, moved up by a share of the canvas height. */
const at = (page, node, up = 0) => page.evaluate(([node, up]) => {
  const box = window.veyra.canvas.getBoundingClientRect();
  const p = window.veyra.project(node);
  return { x: box.left + p.x, y: box.top + p.y - up * box.height };
}, [node, up]);

const tests = {
  async 'a tap on a phone makes the robot jump and land'() {
    const { page, errors, close } = await open(phone);
    await ready(page); await settled(page, 'arrive');
    if (shots) await page.screenshot({ path: `${shots}/phone.png` });
    const p = await at(page, 'robot', 0.1);
    await page.touchscreen.tap(p.x, p.y);
    assert.equal(await playing(page, 'jump'), true);
    await page.waitForFunction(() => window.veyra.playback.timeOf('jump') > 0.45);
    if (shots) await page.screenshot({ path: `${shots}/phone-jump.png` });
    await settled(page, 'jump');
    await page.touchscreen.tap(p.x, p.y);
    assert.equal(await playing(page, 'jump'), true, 'a second tap jumps again');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll');
    assert.deepEqual(errors, []);
    await close();
  },
  async 'a tap on the stage changes it, and a tap on nothing does nothing'() {
    const { page, close } = await open(phone);
    await ready(page); await settled(page, 'arrive');
    const box = await page.locator('canvas').boundingBox();
    await page.touchscreen.tap(box.x + 6, box.y + 6);
    assert.equal(await playing(page, 'jump') || await playing(page, 'stage-colour'), false);
    const p = await at(page, 'stage', -0.05);
    await page.touchscreen.tap(p.x, p.y);
    assert.equal(await playing(page, 'stage-colour'), true);
    assert.equal(await playing(page, 'jump'), false);
    await close();
  },
  async 'a mouse drag is not a click, and the space key works'() {
    const { page, errors, close } = await open({ viewport: { width: 1100, height: 720 } });
    await ready(page); await settled(page, 'arrive');
    if (shots) await page.screenshot({ path: `${shots}/desktop.png` });
    const p = await at(page, 'robot', 0.1);
    await page.mouse.move(p.x, p.y);
    assert.equal(await page.evaluate(() => window.veyra.canvas.style.cursor), 'pointer');
    await page.mouse.down(); await page.mouse.move(p.x + 40, p.y); await page.mouse.up();
    assert.equal(await playing(page, 'jump'), false);
    await page.locator('canvas').focus(); await page.keyboard.press('Space');
    assert.equal(await playing(page, 'jump'), true);
    assert.deepEqual(errors, []);
    await close();
  },
  async 'reduced motion starts still, and a tap still works'() {
    const { page, close } = await open({ ...phone, reducedMotion: 'reduce' });
    await ready(page);
    assert.equal(await page.evaluate(() => window.veyra.playback.active), false);
    assert.equal(await page.evaluate(() => window.veyra.playback.timeOf('arrive')), 1.2);
    const p = await at(page, 'robot', 0.1);
    await page.touchscreen.tap(p.x, p.y);
    assert.equal(await playing(page, 'jump'), true);
    await close();
  },
  async 'a tap counts even before the first picture is drawn'() {
    const { page, close } = await open({ ...phone, reducedMotion: 'reduce' }, (p) => p.addInitScript(() => { window.requestAnimationFrame = () => 1; window.ResizeObserver = class { observe() {} disconnect() {} }; }));
    await ready(page);
    const p = await at(page, 'robot', 0.1);
    await page.touchscreen.tap(p.x, p.y);
    assert.equal(await playing(page, 'jump'), true);
    await close();
  },
  async 'a scene from a newer Veyra explains itself'() {
    const scene = JSON.parse(await readFile('apps/demo/public/scene.json', 'utf8'));
    const { page, close } = await open(phone, (p) => p.route('**/scene.json', (r) => r.fulfill({ json: { ...scene, formatVersion: 2 } })));
    await page.waitForFunction(() => /Update Veyra/.test(document.getElementById('message').textContent));
    await close();
  },
  async 'a damaged model explains itself'() {
    const { page, close } = await open(phone, (p) => p.route('**/robot.glb', (r) => r.fulfill({ body: 'not a model, just some text' })));
    await page.waitForFunction(() => /not a GLB file/.test(document.getElementById('message').textContent));
    await close();
  },
  async 'the speed test reports and brings the robot back'() {
    const { page, errors, close } = await open(phone);
    await ready(page);
    await page.click('#speed');
    await page.waitForFunction(() => window.veyra.scene.nodes.length > 200);
    if (shots) { await page.waitForTimeout(1500); await page.screenshot({ path: `${shots}/crowd.png` }); }
    await page.waitForFunction(() => /frames per second with 200/.test(document.getElementById('readout').textContent), null, { timeout: 60000 });
    await ready(page);
    await page.waitForFunction(() => window.veyra.scene.nodes.some((n) => n.id === 'robot'));
    console.log('   ', await page.textContent('#readout'));
    assert.equal(await page.locator('canvas').count(), 1);
    assert.deepEqual(errors, []);
    await close();
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message}`); }
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);

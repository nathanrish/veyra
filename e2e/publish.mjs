// Drives the built editor in Chrome: writing a page, publishing it, then opening the result as a visitor.
// Test titles name the criteria in specs/phase-3-publishing.md that they prove.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { FakeGitHub, TOKEN } from '../apps/editor/test/fakeGitHub.ts';
import { browser, button, newProject, open, run, saved, shoot } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
const listed = (page, name) => page.locator('.list').getByRole('list').getByRole('button', { name, exact: true });

/** Any static host: the files under a folder of the site, with ordinary types and no special headers. */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', glb: 'model/gltf-binary' };
async function host(files) {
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
async function visit(files, options = {}) {
  const site = await host(files);
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, ...options });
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
const picture = (page) => page.locator('.veyra-scene canvas').screenshot();
const scrollTo = async (page, share) => {
  await page.evaluate((share) => scrollTo(0, share * (document.documentElement.scrollHeight - innerHeight)), share);
  await page.waitForTimeout(250);
};

/** A box that crosses the screen as the page scrolls, with three sections of text. */
async function writePage(page) {
  await newProject(page);
  await button(page, 'New animation').click();
  await listed(page, 'Box').click();
  await page.getByRole('slider', { name: 'Playhead' }).press('End');
  await page.getByLabel('Position X').fill('2');
  await button(page, 'Play when the page scrolls').click();
  await page.getByText('The page is too short to scroll').waitFor();
  await button(page, 'Done').click();
  await page.evaluate(() => window.veyraEditor.store.select(null));
  await page.getByLabel('Description').fill('A box on a journey');
  for (const [i, heading] of ['One', 'Two <b>', 'Three'].entries()) {
    await button(page, 'Add a section').click();
    await page.getByLabel(`Section ${i + 1} heading`).fill(heading);
    await page.getByLabel(`Section ${i + 1} text`).fill(`Words for ${heading}`);
  }
}
async function download(page) {
  await button(page, 'Publish').click();
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download the site').click()]);
  assert.match(file.suggestedFilename(), /-site\.zip$/);
  await button(page, 'Close').click();
  return new Map(Object.entries(unzipSync(await readFile(await file.path()))));
}
/** Sends the editor's calls to a stand-in for GitHub. */
async function withGitHub(page) {
  const github = new FakeGitHub();
  const seen = [];
  await page.route('https://api.github.com/**', async (route) => {
    const request = route.request();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const { authorization } = await request.allHeaders();
    seen.push(authorization);
    const { status, data } = github.handle(request.method(), request.url(), authorization, request.postDataJSON());
    return route.fulfill({ status, headers, json: data });
  });
  return { github, seen };
}
const accessible = async (page, what) => {
  await page.evaluate(axe);
  assert.deepEqual(await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }), [], what);
};

await run({
  async 'P3-01 P3-05 P3-06 a page is written, undone, and previewed as visitors get it'() {
    const { page, close } = await open();
    await writePage(page);
    const headings = async () => (await scene(page)).page.sections.map((s) => s.heading);
    await button(page, 'Move section 3 up').click();
    assert.deepEqual(await headings(), ['One', 'Three', 'Two <b>']);
    await page.getByLabel('Section 2 side').selectOption('right');
    await button(page, 'Remove section 1').click();
    assert.deepEqual(await headings(), ['Three', 'Two <b>']);
    await shoot(page, 'page-panel');
    for (let i = 0; i < 3; i++) await button(page, 'Undo').click();
    assert.deepEqual(await headings(), ['One', 'Two <b>', 'Three']);
    await button(page, 'Undo').click(); // A whole field is one step.
    assert.equal((await scene(page)).page.sections[2].text, '');
    await button(page, 'Redo').click();
    assert.equal(await page.getByText('The page is too short to scroll').count(), 0);

    await button(page, 'Preview').click();
    await page.locator('.preview canvas').waitFor();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.locator('.preview h2').allTextContents(), ['One', 'Two <b>', 'Three']);
    const top = await picture(page);
    await page.locator('.preview .stage').evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await page.waitForTimeout(400);
    assert.ok(!top.equals(await picture(page)), 'scrolling moved it');
    await shoot(page, 'page-preview');
    await close();
  },
  async 'P3-02 P3-03 P3-07 P3-08 P3-09 P3-10 P3-12 P3-19 the downloaded site works on any host and follows scrolling'() {
    const editor = await open();
    await writePage(editor.page);
    await listed(editor.page, 'Box').click();
    await button(editor.page, 'Add a reaction').click();
    await editor.page.getByLabel('Do', { exact: true }).selectOption('hide');
    const files = await download(editor.page);
    await editor.close();
    const text = (path) => Buffer.from(files.get(path)).toString();
    for (const name of ['three.js', 'zod', 'meshoptimizer', 'Veyra']) assert.ok(text('veyra/LICENSES.txt').includes(name), name);
    const first = ['index.html', 'scene.json', 'veyra/veyra.js'].reduce((sum, path) => sum + gzipSync(files.get(path)).length, 0);
    assert.ok(first < 250 * 1024, `${first} bytes before any model`);

    const { page, close } = await visit(files);
    assert.match(await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content'), /^default-src 'none'; script-src 'self' /);
    assert.equal(await page.title(), 'Untitled scene');
    assert.deepEqual(await page.getByRole('heading', { level: 2 }).allTextContents(), ['One', 'Two <b>', 'Three']);
    await accessible(page, 'the published page');
    const card = page.locator('.veyra-sections');
    await card.evaluate((el) => { el.style.visibility = 'hidden'; }); // Compare the scene alone.
    const start = await picture(page);
    await scrollTo(page, 0.5); const half = await picture(page);
    await scrollTo(page, 1); const end = await picture(page);
    assert.ok(!start.equals(half) && !half.equals(end));
    await scrollTo(page, 0);
    assert.ok(start.equals(await picture(page)), 'and back again');
    await card.evaluate((el) => { el.style.visibility = ''; });
    await shoot(page, 'site');
    await page.mouse.click(500, 350); // The box is in the middle, and the text is on the left.
    await page.waitForTimeout(200);
    await card.evaluate((el) => { el.style.visibility = 'hidden'; });
    assert.ok(!start.equals(await picture(page)), 'the click hid the box');
    await close();
  },
  async 'P3-07 the robot, a model with clips, works when published'() {
    const editor = await open();
    const files = await download(editor.page);
    await editor.close();
    const { page, close } = await visit(files, { reducedMotion: 'reduce' });
    const before = await picture(page);
    assert.ok(before.equals(await picture(page)));
    await page.mouse.click(500, 400);
    await page.waitForTimeout(400);
    assert.ok(!before.equals(await picture(page)), 'it reacts');
    await shoot(page, 'site-robot');
    await close();
  },
  async 'P3-04 P3-20 on a phone it scrolls, and with reduced motion it moves in steps'() {
    const editor = await open();
    await writePage(editor.page);
    const files = await download(editor.page);
    await editor.close();
    const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
    const { page, close } = await visit(files, { ...phone, reducedMotion: 'reduce' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll');
    await shoot(page, 'site-phone');
    const cards = page.locator('.veyra-sections');
    await scrollTo(page, 1);
    assert.ok(await page.getByRole('heading', { name: 'Three' }).isVisible());
    await cards.evaluate((el) => { el.style.visibility = 'hidden'; });
    const seen = [];
    for (const share of [0, 0.2, 0.3, 0.5, 0.7, 0.8, 1]) { await scrollTo(page, share); seen.push((await picture(page)).toString('base64')); }
    assert.equal(seen[0], seen[1]);
    assert.ok(seen[2] === seen[3] && seen[3] === seen[4]);
    assert.equal(seen[5], seen[6]);
    assert.equal(new Set(seen).size, 3, 'one still picture for each section');
    await close();
  },
  async 'P3-11 opened straight from disk, the page explains itself'() {
    const editor = await open();
    const files = await download(editor.page);
    await editor.close();
    const folder = await mkdtemp(join(tmpdir(), 'veyra-site-'));
    for (const [path, bytes] of files) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), bytes);
    }
    const page = await browser.newPage();
    await page.goto(`file://${folder}/index.html`);
    const message = page.getByText('browsers block 3D pages there');
    assert.equal(await message.evaluate((el) => getComputedStyle(el).opacity), '0', 'not at first, since a slow connection is more likely');
    await page.waitForTimeout(5300);
    assert.equal(await message.evaluate((el) => getComputedStyle(el).opacity), '1');
    await page.close();
  },
  async 'P3-13 P3-16 P3-17 P3-18 P3-19 publishing to GitHub, from the first mistake to a working page'() {
    const { page, context, errors, close } = await open();
    const { github, seen } = await withGitHub(page);
    await button(page, 'Publish').click();
    await accessible(page, 'the publish window');
    const go = () => button(page, 'Publish to GitHub').click();
    const alert = (text) => page.getByRole('alert').filter({ hasText: text }).waitFor();
    await go(); await alert('Write the repository as');
    await page.getByLabel('Repository').fill('ada/page');
    await go(); await alert('Paste a token first');
    await page.getByLabel('Token').fill(TOKEN);
    await go(); await alert('There is no repository ada/page');
    await shoot(page, 'publish-error');

    const repository = github.add('ada/page', { empty: true });
    await go();
    const link = page.getByRole('link', { name: 'Pages settings' });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), 'https://github.com/ada/page/settings/pages');
    await accessible(page, 'the publish window, done');
    await shoot(page, 'publish');
    repository.pages = { source: { branch: 'gh-pages', path: '/' }, html_url: 'https://ada.github.io/page/' };
    await go();
    await page.getByText('Published. It can take a minute').waitFor();
    await button(page, 'Close').click();

    assert.ok(seen.length > 0 && seen.every((s) => s === `Bearer ${TOKEN}`));
    await saved(page);
    const kept = await page.evaluate(async () => {
      const databases = [];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); });
        for (const store of db.objectStoreNames) {
          databases.push(await new Promise((ok) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); }));
        }
        db.close();
      }
      return JSON.stringify([databases, { ...localStorage }, { ...sessionStorage }, document.cookie]);
    });
    assert.ok(kept.includes('Robot') && !kept.includes(TOKEN), 'the token is not stored');
    const files = github.files('ada/page');
    for (const [path, bytes] of files) assert.ok(!bytes.includes(TOKEN), path);
    // Chrome itself logs the refused calls above.
    errors.splice(0, errors.length, ...errors.filter((e) => !/status of 40[49]/.test(e)));
    await close(); await context.close();
    const visitor = await visit(files);
    await visitor.close();
  },
});

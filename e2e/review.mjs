// The review as an artist and a reviewer use it, in Chrome. Run "npm run build" first.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NodeIO } from '@gltf-transform/core';
import { accessible, button, run, shoot, site } from './wholeSite.mjs';

const SAMPLE = 'apps/review/public/sample/';
const samples = JSON.parse(await readFile(`${SAMPLE}samples.json`, 'utf8'));

/** Somebody signed in, in a project of their own. */
async function started(options, name = 'Courtyard') {
  const s = await site();
  const page = await s.person(options);
  await s.signIn(page, 99, 'ada', '/review/');
  await page.getByLabel('New project').fill(name);
  await button(page, 'Start').click();
  await page.getByRole('heading', { name, level: 1 }).waitFor();
  const project = new URL(page.url()).searchParams.get('project');
  const ask = (path, body) => page.evaluate(async ([path, body]) => (await fetch(`/api/review/${path}`, body && { method: 'POST', body: JSON.stringify(body) })).json(), [path, body]);
  return { s, page, project, ask };
}
/** Sends a file through the page's own window. */
async function send(page, file, fill = async () => {}) {
  await page.locator('.file input').first().setInputFiles(file);
  const dialog = page.getByRole('dialog');
  await button(dialog, 'Send for review').waitFor();
  await fill(dialog);
  const before = page.url();
  await button(dialog, 'Send for review').click();
  await page.waitForURL((u) => u.href !== before);
  await opened(page);
}
const opened = (page) => page.waitForFunction(() => window.veyraReview && document.querySelector('.view .stage') === window.veyraReview.element);
const frame = (page) => page.evaluate(() => window.veyraReview.frame);
/** The middle of what is on show, on the page. */
const middle = async (page, x = 0.5, y = 0.5) => { const b = await page.locator('.view').boundingBox(); return [b.x + b.width * x, b.y + b.height * y]; };
/** Where a thing in the model is on the page: the middle of the triangles that face the camera. */
const spotOn = (page, name) => page.evaluate((name) => {
  const { element, pick } = window.veyraReview, stage = window.veyraReview, box = element.getBoundingClientRect();
  const found = [];
  for (let y = 4; y < box.height; y += 6) for (let x = 4; x < box.width; x += 6) if (pick.call(stage, { x, y })?.name === name) found.push([x, y]);
  if (!found.length) throw new Error(`${name} is not in sight`);
  const [mx, my] = [0, 1].map((i) => found.reduce((sum, p) => sum + p[i], 0) / found.length);
  const [x, y] = found.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my))[0];
  return [box.left + x, box.top + y];
}, name);
/** Where a pin is on the page. */
const pinAt = async (page, label) => { const b = await page.getByLabel(`Comment ${label}`, { exact: true }).boundingBox(); return b && [b.x + b.width / 2, b.y + b.height / 2]; };
const near = (a, b, most, what) => assert.ok(a && Math.hypot(a[0] - b[0], a[1] - b[1]) <= most, `${what}: ${a} and ${b}`);
/** A slow computer draws late, so what is on the page is looked at until it is right. */
async function soon(check) {
  for (const end = Date.now() + 20_000; ;) {
    try { return await check(); } catch (e) { if (Date.now() > end) throw e; await new Promise((r) => { setTimeout(r, 100); }); }
  }
}
async function comment(page, [x, y], text) {
  await button(page, 'Comment').click();
  await page.mouse.click(x, y);
  await page.getByLabel(/What is wrong here/).fill(text);
  await button(page, 'Add comment').click();
  await page.getByText(text).waitFor();
}
const remark = (page, text) => page.locator('li.remark').filter({ hasText: text });
const file = async (path, name, change) => {
  let buffer = await readFile(path);
  if (change) { const io = new NodeIO(), doc = await io.readBinary(buffer); change(doc.getRoot()); buffer = Buffer.from(await io.writeBinary(doc)); }
  return { name, mimeType: 'application/octet-stream', buffer };
};

await run({
  async 'P17-01 P17-02 P17-29 a project with models says nothing about shots, and the samples fill it'() {
    const { s, page, project, ask } = await started();
    await accessible(page, 'an empty project');
    await send(page, await file(`${SAMPLE}lantern-1.glb`, 'Lamp.glb'));
    await page.getByRole('link', { name: 'Courtyard' }).click();
    const card = page.locator('.card');
    await card.getByText('3D v1: in review').waitFor();
    assert.equal(await card.getByRole('link', { name: 'Lamp', exact: true }).count(), 1);
    await page.waitForFunction(() => document.querySelector('.card img')?.naturalWidth > 100, null, { timeout: 15_000 }).catch(async () => { await page.reload(); await page.locator('.card img').waitFor(); });
    const words = (await page.locator('main > section').innerText()).toLowerCase();
    assert.ok(!/shot|sequence|cut/.test(words), words);

    await page.getByRole('link', { name: 'All projects' }).click();
    await page.getByLabel('New project').fill('Samples');
    await button(page, 'Start').click();
    await button(page, 'Fill it with samples').click();
    await page.getByRole('heading', { name: 'Courtyard', level: 2 }).waitFor({ timeout: 60_000 });
    assert.deepEqual(await page.locator('.card .name').allInnerTexts(), ['010', '020', '030', 'Knight', 'Lantern']);
    const filled = new URL(page.url()).searchParams.get('project');
    const { items } = await ask(`projects/${filled}`);
    const got = (name) => items.find((i) => i.name === name);
    assert.equal(got('Lantern').tracks['3d'].number, 3);
    assert.deepEqual(got('010').uses.find((u) => u.item === got('Lantern').id), { item: got('Lantern').id, number: 2, changed: false });
    await page.getByText('1 model outdated').waitFor();
    // What nobody has opened yet gets its picture from the first page that shows it.
    await page.waitForFunction(() => document.querySelectorAll('.card img').length === 5, null, { timeout: 60_000 });
    await accessible(page, 'a full project');
    await shoot(page, 'review-project');
    // The order can be changed.
    await button(page, 'Move 010 later').click();
    await page.waitForFunction(() => document.querySelector('.card .name').textContent === '020');
    assert.equal(project.length > 10, true);
    await s.close();
  },

  async 'P17-14 P17-15 P17-17 P17-19 P17-21 a comment brings back the frame, the view and the spot'() {
    const { s, page } = await started();
    await send(page, `${SAMPLE}020-1.glb`, async (d) => { await d.getByLabel('What is it?').selectOption('shot'); await d.getByLabel('Name').fill('020'); });
    assert.equal(await frame(page), 1001);
    assert.equal(await page.evaluate(() => window.veyraReview.through), true);
    // Its picture has the shot's shape, whatever shape the page has.
    const gate = await page.locator('.gate').boundingBox();
    assert.ok(Math.abs(gate.width / gate.height - 16 / 9) < 0.02, `${gate.width} by ${gate.height}`);
    await shoot(page, 'review-shot');
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
    assert.equal(await frame(page), 1003);
    await page.getByLabel('Frame number').fill('1020');
    await page.keyboard.press('Enter');
    assert.equal(await frame(page), 1020);

    // Turned away from the shot's camera, to a view of one's own.
    const [x, y] = await middle(page);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 90, y + 20, { steps: 5 }); await page.mouse.up();
    assert.equal(await page.evaluate(() => window.veyraReview.through), false);
    const spot = await spotOn(page, await page.evaluate(() => { const names = []; window.veyraReview.model.root.traverse((o) => { if (o.isSkinnedMesh && /head/i.test(o.name)) names.push(o.name); }); return names[0]; }));
    await comment(page, spot, 'The visor cuts into the nose.');
    await soon(async () => near(await pinAt(page, 1), spot, 2, 'the pin is where the press was'));
    await shoot(page, 'review-comment');
    await accessible(page, 'a shot with a comment');

    // On it goes: the pin moves with him, and playing starts over at the end.
    await button(page, 'Play').click();
    await page.waitForFunction(() => window.veyraReview.frame !== 1020);
    await button(page, 'Pause').click();
    await button(page, 'Shot camera').click();
    await button(page, 'Show comment 1').click();
    assert.equal(await frame(page), 1020);
    await soon(async () => near(await pinAt(page, 1), spot, 2, 'and is there again'));

    const mine = remark(page, 'The visor');
    await button(mine, 'Mark fixed').click();
    await mine.getByText('Marked fixed by ada').waitFor();
    await button(mine, 'Accept').click();
    await page.getByText('1 accepted comment').click();
    await mine.getByText('Accepted by ada').waitFor();
    await button(mine, 'Open again').click();
    await button(mine, 'Mark fixed').waitFor();
    await s.close();
  },

  async 'P17-12 P17-17 P17-22 P17-25 P17-27 the next versions have the comments where they belong'() {
    const { s, page, project, ask } = await started();
    await send(page, await file(`${SAMPLE}lantern-1.glb`, 'Lantern.glb'));
    await comment(page, await spotOn(page, 'Handle'), 'A glove does not fit through.');
    await comment(page, await spotOn(page, 'Body'), 'The glass should be round.');
    await comment(page, await spotOn(page, 'Cap'), 'The cap is too flat.');
    await button(page, 'Ask for changes').click();
    await page.locator('.decide .chip').getByText('Changes needed').waitFor();

    /** What the pin is on, by asking the page what is under it. */
    const under = (label) => page.evaluate((label) => {
      const stage = window.veyraReview, pin = document.querySelector(`[aria-label="Comment ${label}"]`), [, x, y] = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(pin.style.transform);
      return stage.pick({ x: Number(x), y: Number(y) })?.name;
    }, label);
    const show = (label) => button(page, `Show comment ${label}`).click();

    await send(page, await file(`${SAMPLE}lantern-2.glb`, 'whatever.glb'));
    await page.getByText('In review', { exact: true }).waitFor();
    await show(1);
    await soon(async () => assert.equal(await under(1), 'Handle'));
    assert.equal(await page.getByText('Check position').count(), 0);
    assert.equal(await page.getByText('Placed on the new shape').count(), 0);

    // The glass is built anew, and the cap is gone.
    await send(page, await file(`${SAMPLE}lantern-3.glb`, 'x.glb', (root) => root.listNodes().find((n) => n.getName() === 'Cap').dispose()));
    await show(2);
    await soon(async () => assert.equal(await under(2), 'Body'));
    await remark(page, 'round').getByText('Placed on the new shape').waitFor();
    const lost = remark(page, 'too flat');
    await lost.getByText('Check position').waitFor();
    await shoot(page, 'review-carried');
    await button(lost, 'Move the pin').click();
    await page.mouse.click(...await spotOn(page, 'Foot'));
    await lost.getByText('Check position').waitFor({ state: 'detached' });
    await soon(async () => assert.equal(await under(3), 'Foot'));

    await button(page, 'Approve').click();
    await page.locator('.decide .chip').getByText('Approved').waitFor();
    await page.getByLabel('Version', { exact: true }).selectOption({ label: 'Version 1' });
    await page.getByText('This is version 1.').waitFor();
    await opened(page);
    await page.locator('.history').getByText('Changes needed').waitFor();
    assert.equal(await page.getByLabel('Comment 3', { exact: true }).count(), 1);

    // Where it is used, at which version.
    const [{ id }] = (await ask(`projects/${project}`)).items;
    await send(page, await file(`${SAMPLE}030-1.glb`, '030.glb')).catch(() => {}); // It is sent as one more version of the lantern: a file says nothing about what it is.
    const item = await ask(`projects/${project}/items/${id}`);
    assert.deepEqual(item.versions.map((v) => v.number), [4, 3, 2, 1]);
    await s.close();
  },

  async 'P17-16 P17-20 P17-24 P17-26 a render shows the frame that it names, and keeps its comments'() {
    const { s, page, project, ask } = await started();
    await send(page, 'e2e/review/frames.mp4', async (d) => {
      await d.getByLabel('What is it?').selectOption('shot'); await d.getByLabel('Name').fill('010'); await d.getByLabel('Number of its first frame').fill('1001');
      await d.getByText('frames 1001 to 1040').waitFor();
    });
    /** The number that is drawn in the picture itself. */
    const drawn = () => page.evaluate(() => {
      const { shown } = window.veyraReview, canvas = document.createElement('canvas');
      canvas.width = 320; canvas.height = 176;
      const pen = canvas.getContext('2d'); pen.drawImage(shown, 0, 0);
      return Array.from({ length: 8 }, (_, i) => (pen.getImageData(i * 40 + 20, 88, 1, 1).data[0] > 120 ? 1 << i : 0)).reduce((a, b) => a + b);
    });
    const at = async (n) => { await page.waitForFunction((n) => window.veyraReview.frame === n && !window.veyraReview.shown.seeking, n); await soon(async () => assert.equal(await drawn(), n - 1001, `frame ${n}`)); };
    await at(1001);
    for (const n of [1002, 1003, 1004]) { await page.keyboard.press('ArrowRight'); await at(n); }
    await page.keyboard.press('ArrowLeft'); await at(1003);
    for (const n of [1040, 1013, 1012, 1039, 1024]) { await page.getByLabel('Frame number').fill(String(n)); await page.keyboard.press('Enter'); await at(n); }

    const spot = await middle(page, 0.3, 0.5);
    await comment(page, spot, 'This bar flickers.');
    await soon(async () => near(await pinAt(page, 1), spot, 2, 'the pin'));
    await page.keyboard.press('End'); await at(1040);
    assert.equal(await page.getByLabel('Comment 1', { exact: true }).isVisible(), false);
    await button(page, 'Approve').click();
    await page.locator('.decide .chip').getByText('Approved').waitFor();
    assert.equal((await ask(`projects/${project}`)).items[0].tracks.render.decision, 'approved');

    await send(page, 'e2e/review/frames.mp4', async (d) => { assert.equal(await d.getByLabel('Number of its first frame').inputValue(), '1001'); });
    await page.getByText('Check position').waitFor();
    await page.locator('.decide .chip').getByText('In review').waitFor();
    await button(page, 'Show comment 1').click(); await at(1024);
    await soon(async () => near(await pinAt(page, 1), spot, 2, 'the pin in the next render'));
    await button(page, 'Play').click();
    await page.waitForFunction(() => window.veyraReview.frame > 1026);
    await button(page, 'Pause').click();
    await accessible(page, 'a render');
    await page.getByRole('link', { name: 'Courtyard' }).click();
    await page.getByText('0 of 1 shot finished').waitFor();
    await s.close();
  },

  async 'P17-28 the cut plays render, 3D and empty shots in turn'() {
    const { s, page } = await started();
    await send(page, 'e2e/review/frames.mp4', async (d) => { await d.getByLabel('What is it?').selectOption('shot'); await d.getByLabel('Name').fill('010'); await d.getByLabel('Sequence').fill('Night'); });
    await page.getByRole('link', { name: 'Courtyard' }).click();
    await send(page, `${SAMPLE}020-1.glb`, async (d) => { await d.getByLabel('What is it?').selectOption('shot'); await d.getByLabel('Name').fill('020'); });
    await page.getByRole('link', { name: 'Courtyard' }).click();
    await button(page, 'Plan a shot').click();
    const plan = page.getByRole('dialog');
    await plan.getByLabel('Name').fill('030'); await plan.getByLabel('Last frame').fill('1024');
    await button(plan, 'Add the shot').click();
    await page.getByRole('link', { name: 'Play the cut' }).click();
    await page.evaluate(() => {
      window.seen = [];
      const status = document.querySelector('.cut');
      new MutationObserver(() => { const text = document.querySelector('.cut .under p')?.innerText; if (text && window.seen.at(-1) !== text) window.seen.push(text); }).observe(status, { subtree: true, childList: true, characterData: true });
    });
    await page.locator('.cut .stage').waitFor();
    await accessible(page, 'the cut');
    await button(page, 'Play').click();
    await page.getByText('Nothing sent yet').waitFor({ timeout: 40_000 });
    await shoot(page, 'review-cut');
    await button(page, 'Play').waitFor({ timeout: 20_000 });
    const seen = await page.evaluate(() => window.seen);
    const turns = seen.map((t) => t.split(', frame')[0]).filter((t, i, all) => t !== all[i - 1]);
    assert.deepEqual(turns, ['010 Render', '020 3D', '030 Empty', '010 Render']);
    for (const shot of ['010', '020', '030']) assert.ok(new Set(seen.filter((t) => t.startsWith(shot))).size > 1, `${shot} moved: ${seen}`); // How often depends on the computer.
    await s.close();
  },

  async 'P17-12 what cannot be reviewed is refused in plain words'() {
    const { s, page, project, ask } = await started();
    const good = await readFile(`${SAMPLE}lantern-1.glb`);
    const outside = await file(`${SAMPLE}lantern-1.glb`, 'outside.glb');
    const text = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'https://evil.test/x.bin', byteLength: 4 }] }).padEnd(200));
    const head = Buffer.alloc(20); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + text.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
    for (const [name, buffer, words] of [
      ['notes.txt', Buffer.from('hello'), /none of the files that can be reviewed/], ['cut.glb', good.subarray(0, 900), /damaged/], ['text.glb', Buffer.from('hello, this is not a model'), /is not a GLB file/],
      [outside.name, Buffer.concat([head, text]), /depends on other files/], ['fake.png', Buffer.from('hello'), /damaged/], ['fake.mp4', Buffer.from('hello'), /cannot play/],
    ]) {
      await page.locator('.file input').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
      const dialog = page.getByRole('dialog');
      assert.match(await dialog.getByRole('alert').innerText(), words, name);
      assert.equal(await button(dialog, 'Send for review').count(), 0);
      await button(dialog, 'Cancel').click();
    }
    assert.deepEqual((await ask(`projects/${project}`)).items, []);
    s.errors.splice(0, Infinity, ...s.errors.filter((e) => !/fake|Failed to load/.test(e)));
    await s.close();
  },

  async 'P17-04 P17-07 P17-13 people and keys are added and removed on the page'() {
    const { s, page } = await started();
    await send(page, await file(`${SAMPLE}lantern-1.glb`, 'Lantern.glb'));
    const link = page.url();
    const guest = await s.person();
    await s.signIn(guest, 7, 'bob', link.replace(s.url, ''));
    assert.equal(guest.url(), link);
    await guest.getByText('This is not here.').waitFor();
    await page.getByRole('link', { name: 'Courtyard' }).click();
    await button(page, 'People (1)').click();
    await page.getByLabel('GitHub name').fill('bob');
    await button(page, 'Add').click();
    await button(page, 'Remove bob').waitFor();
    await guest.reload();
    await opened(guest);
    await button(page, 'Remove bob').click();
    await button(page, 'Remove bob').waitFor({ state: 'detached' });
    await guest.reload();
    await guest.getByText('This is not here.').waitFor();
    await button(page, 'Close').click();

    await button(page, 'Send from Blender').click();
    await button(page, 'Make a connection line').click();
    const line = await page.getByLabel('Connection line').inputValue();
    assert.match(line, /^http:\/\/localhost:\d+#vr_[\w-]{32}$/);
    const sender = () => fetch(`${s.url}/api/review/sender`, { headers: { Authorization: `Bearer ${line.split('#')[1]}` } });
    assert.equal((await (await sender()).json()).project.name, 'Courtyard');
    await accessible(page, 'the window for Blender');
    const zip = await page.request.get(`${s.url}${await page.getByRole('link', { name: 'Download the add-on' }).getAttribute('href')}`);
    assert.ok(zip.ok() && (await zip.body()).subarray(0, 2).toString() === 'PK');
    await button(page, 'Close').click();
    await button(page, 'Send from Blender').click();
    assert.equal(await page.getByLabel('Connection line').count(), 0);
    await page.getByRole('button', { name: /^Withdraw/ }).click();
    await page.getByText('Your connections').waitFor({ state: 'detached' });
    assert.equal((await sender()).status, 401);
    s.errors.splice(0, Infinity, ...s.errors.filter((e) => !/status of 404/.test(e))); // Bob, twice.
    await s.close();
  },

  async 'P17-18 everything can be done by keyboard and at the size of a phone'() {
    const { s, page } = await started({ viewport: { width: 390, height: 780 }, hasTouch: true });
    await send(page, await file(`${SAMPLE}lantern-1.glb`, 'Lantern.glb'));
    await button(page, 'Comment').waitFor();
    await soon(async () => { await page.keyboard.press('c'); await page.locator('.aim').waitFor({ timeout: 1000 }); });
    for (const key of ['ArrowDown', 'ArrowUp', 'Enter']) await page.keyboard.press(key);
    await page.keyboard.type('Too dark.');
    await page.keyboard.press('Control+Enter');
    await page.getByText('Too dark.').waitFor();
    await page.getByLabel('Comment 1', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the phone');
    await accessible(page, 'at phone size');
    await shoot(page, 'review-phone');
    await page.getByRole('link', { name: 'Courtyard' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('.card').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await accessible(page, 'a project at phone size');
    await shoot(page, 'review-phone-project');
    await s.close();
  },
});

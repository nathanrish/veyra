// Drives the built studio in Chrome: learning a style from projects, trying it, keeping it, and passing it on.
// Test titles name the criteria in specs/phase-12-your-style.md that they prove.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { accessible, button, colours, listed, mode, named, newProject, open, ready, run, saved, shoot } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const styles = (page) => page.evaluate(() => JSON.parse(localStorage['veyra-styles'] ?? 'null')?.styles ?? []);
const project = async (page, content) => { await page.evaluate((s) => window.veyraEditor.store.newProject(s), content); await ready(page); await saved(page); };
const slide = (page, label, value) => page.getByLabel(label).evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })); }, String(value));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const colourDistance = (a, b) => Math.hypot(...rgb(a).map((v, i) => (v - rgb(b)[i]) / 255));
const row = (page, title) => page.locator('.habits > li').filter({ has: page.getByRole('checkbox', { name: title, exact: true }) });

/** A room by someone who likes warm light from the left, rough surfaces and three colours. */
const room = (n, [a, b, c] = ['#d9a066', '#8a3b2e', '#2f4858'], sun = [-6, 4, 3]) => ({
  formatVersion: 1, name: `Room ${n}`, background: '#f3e3c7', camera: { position: [4, 3, 7], target: [0, 0.6, 0], fov: 30 },
  nodes: [
    { id: 'sky', name: 'Sky', light: { type: 'ambient', color: '#fff1dc', ground: '#c9a27a', intensity: 1.3 } }, { id: 'sun', name: 'Sun', position: sun, light: { type: 'sun', color: '#ffd9a0', intensity: 3 } },
    { id: 'floor', name: 'Ground', position: [0, -0.1, 0], scale: [30, 0.2, 30], shape: { type: 'box', color: a, roughness: 0.95 } },
    { id: 'one', name: 'One', position: [n - 2, 0.5, 0], shape: { type: 'box', color: b, roughness: 0.9 } }, { id: 'two', name: 'Two', position: [1.5, 0.5, n * 0.3], shape: { type: 'sphere', color: c, roughness: 0.9 } },
  ],
});
const rooms = async (page, count = 3, ...how) => { for (let n = 1; n <= count; n++) await project(page, room(n, ...how)); };
const yourStyle = async (page) => { await mode(page, 'Look'); await page.keyboard.press('Escape'); await button(page, 'Your style').click(); };
/** Learns a style from three rooms, and goes back to an empty stage. */
async function learned(options) {
  const opened = await open(options);
  const { page } = opened;
  await rooms(page);
  await newProject(page);
  await yourStyle(page);
  await button(page, 'Learn from 3 projects').click();
  await page.getByRole('heading', { name: 'What it knows' }).waitFor();
  return opened;
}

await run({
  async 'P12-01 P12-02 it learns from three projects of the author, not from scenes that came with Veyra, and says what it found'() {
    const { page, close } = await open();
    await rooms(page, 2);
    await newProject(page);
    await saved(page);
    await yourStyle(page);
    const status = page.locator('.inspector [role=status]');
    await status.getByText('Choose 1 more.').waitFor();
    assert.equal(await page.getByRole('checkbox', { name: /Untitled scene/ }).isDisabled(), true);
    assert.equal(await page.getByRole('checkbox', { name: /Robot example/ }).isDisabled(), true);
    assert.equal(await button(page, 'Learn from them').isDisabled(), true);
    await accessible(page, 'choosing projects');
    await shoot(page, 'style-learn');
    await button(page, 'Close').click();
    await project(page, room(3));
    await yourStyle(page);
    await button(page, 'Learn from 3 projects').click();
    assert.match(await row(page, 'Light').innerText(), /warm light from the left[\s\S]*In 3 of 3 scenes/);
    assert.match(await row(page, 'Surfaces').innerText(), /Rough surfaces[\s\S]*In 3 of 3/);
    assert.match(await row(page, 'Pace').innerText(), /No habit[\s\S]*Your scenes differ here/);
    await close();
  },

  async 'P12-03 a habit can be changed, switched off and locked, and learning again respects that'() {
    const { page, close } = await learned();
    await button(page, 'Lock Colours').click();
    await page.getByRole('checkbox', { name: 'Light', exact: true }).uncheck();
    await button(page, 'Change Edges').click();
    await slide(page, 'Sharp to round', 0.3);
    assert.match(await row(page, 'Edges').innerText(), /Very round edges[\s\S]*Chosen by you/);
    const [{ style: before }] = await styles(page);
    await rooms(page, 3, ['#40c060', '#ff50c0', '#3030ff'], [6, 4, -3]);
    await yourStyle(page);
    await button(page, 'Learn again…').click();
    await page.getByRole('checkbox', { name: /Room/ }).first().waitFor();
    for (const box of await page.getByRole('checkbox', { name: /Room/ }).all()) await box.uncheck();
    for (const i of [0, 1, 2]) await page.getByRole('checkbox', { name: /Room/ }).nth(i).check();
    await button(page, 'Learn from 3 projects').click();
    await page.getByRole('heading', { name: 'What it knows' }).waitFor();
    const [{ style: after }] = await styles(page);
    assert.deepEqual([after.habits.colours, after.habits.edges], [before.habits.colours, before.habits.edges]);
    assert.equal(after.habits.light.off, true);
    assert.notDeepEqual(after.habits.light.value, before.habits.light.value, 'it was learned, but it is off');
    await close();
  },

  async 'P12-05 P12-06 it is tried on one thing or on the scene, compared and kept as one step, and undone'() {
    const { page, close } = await learned();
    const start = await scene(page), centre = async () => (await colours(page, [{ x: 575, y: 370 }]))[0];
    await button(page, 'After').waitFor();
    await shoot(page, 'style-try');
    const after = await centre();
    assert.deepEqual(await scene(page), start, 'trying changes nothing');
    await button(page, 'Before').click();
    assert.notDeepEqual(await centre(), after);
    await button(page, 'Close').click();
    await listed(page, 'Box').click();
    await button(page, 'Use my style on this').click();
    await button(page, 'Keep it').click();
    const one = await scene(page);
    assert.notEqual((await named(page, 'Box')).shape.color, start.nodes[3].shape.color);
    assert.deepEqual([one.background, one.nodes.slice(0, 3)], [start.background, start.nodes.slice(0, 3)]);
    await page.keyboard.press('Escape');
    await button(page, 'Your style').click();
    await slide(page, 'How much', 0.5);
    await button(page, 'Keep it').click();
    assert.notEqual((await scene(page)).background, start.background);
    const last = await page.evaluate(() => window.veyraEditor.store.state.steps.map((s) => s.op.do));
    assert.deepEqual(last, ['start', 'style', 'style']);
    // How much can still be changed afterwards.
    await button(page, 'History').click();
    await page.locator('.steps li > button').last().click();
    await page.getByLabel('How much', { exact: true }).fill('1');
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.background === '#f3e3c7');
    await button(page, 'Undo').click();
    for (const _ of [1, 2]) await button(page, 'Undo').click();
    assert.deepEqual(await scene(page), start);
    await close();
  },

  async 'P12-05 everything new gets the style, once the author asks for that'() {
    const { page, close } = await learned();
    await page.getByRole('checkbox', { name: 'Give it to everything I add from now on' }).check();
    await button(page, 'Close').click();
    const add = () => page.evaluate(() => { const { store } = window.veyraEditor; return store.add({ name: 'New', position: [2, 0.5, 0], shape: { type: 'box', color: '#cccccc' } }); });
    await add();
    const { shape } = await named(page, 'New'), known = (await styles(page))[0].style.habits;
    // One of the colours, or a shade of it where that would look like something else in the scene.
    assert.ok(known.colours.value.some((c) => colourDistance(c, shape.color) < 0.15), shape.color);
    assert.equal(shape.roughness, known.surface.value);
    assert.equal((await scene(page)).background, '#4a4d54', 'the rest stays');
    await page.keyboard.press('Escape');
    await button(page, 'Your style').click();
    await page.getByRole('checkbox', { name: 'Give it to everything I add from now on' }).uncheck();
    await button(page, 'Undo').click();
    await add();
    assert.equal((await named(page, 'New')).shape.color, '#cccccc');
    await close();
  },

  async 'P12-10 an imported model keeps its textures, gets other surfaces, and Veyra says so'() {
    const { page, close } = await learned();
    await page.evaluate(async () => { const { store } = window.veyraEditor; await store.openFile(new File([await (await fetch('./example.veyra.zip')).arrayBuffer()], 'robot.zip')); });
    await ready(page);
    await yourStyle(page);
    await page.getByText('Its painted textures and colours stay as they are.').waitFor();
    const files = () => page.evaluate(async () => { const all = [...window.veyraEditor.store.files.values()]; return Promise.all(all.map(async (f) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', f))].join())); });
    const before = await files();
    await shoot(page, 'style-robot');
    await button(page, 'Keep it').click();
    assert.deepEqual(await files(), before);
    assert.equal((await scene(page)).nodes.find((n) => n.asset).finish.share, 1);
    await close();
  },

  async 'P12-08 the finished coin game is won with the same key presses in another style'() {
    const { page, close } = await learned();
    await button(page, 'Projects').click();
    await button(page, 'Coin run').click();
    await page.waitForFunction(() => window.veyraEditor.viewport && window.veyraEditor.store.state.scene.name === 'Coin run');
    const rules = () => page.evaluate(() => {
      const { player, counters, interactions, timelines, nodes } = window.veyraEditor.store.state.scene;
      return { player, counters, interactions, timelines, things: nodes.filter((n) => !n.light).map((n) => [n.id, n.body ?? null, n.position, n.scale, !!n.shape?.mesh]) };
    });
    // The way over the ledges is for people. Here the coins come to the runner.
    await page.evaluate(() => {
      const { store } = window.veyraEditor, { scene } = store.state;
      store.commit('Line up the coins', { ...scene, nodes: scene.nodes.map((n) => (/^coin-\d$/.test(n.id) ? { ...n, position: [0, 0.7, 2.6 - n.id.at(-1) * 0.8] } : n)) });
    });
    const win = async () => {
      await button(page, 'Preview').click();
      await page.locator('.preview').getByRole('button', { name: 'Start' }).click();
      await page.keyboard.down('ArrowUp');
      await page.getByText('You found every coin.').waitFor({ timeout: 40000 });
      await page.keyboard.up('ArrowUp');
      await button(page, 'Back to editing').click();
    };
    const before = await rules(), look = (await scene(page)).background;
    await win();
    await yourStyle(page);
    await button(page, 'Keep it').click();
    assert.notEqual((await scene(page)).background, look);
    assert.deepEqual(await rules(), before);
    await shoot(page, 'style-coins');
    await win();
    await close();
  },

  async 'P12-12 learning and using a style sends nothing, and a deleted one is gone'() {
    const { page, close } = await open();
    await rooms(page);
    await newProject(page);
    await yourStyle(page);
    const calls = [];
    page.on('request', (r) => { if (!/^(blob|data):/.test(r.url())) calls.push(r.url()); });
    await button(page, 'Learn from 3 projects').click();
    await button(page, 'Keep it').click();
    await saved(page);
    assert.deepEqual(calls, []);
    await button(page, 'Your style').click();
    await button(page, 'Delete this style').click();
    await button(page, 'Delete for good').click();
    await page.getByRole('heading', { name: 'Learn your style' }).waitFor();
    await page.reload();
    await ready(page);
    assert.equal(await page.evaluate(() => Object.values(localStorage).some((v) => v.includes('veyraStyle'))), false);
    await yourStyle(page);
    assert.equal(await page.getByRole('heading', { name: 'What it knows' }).count(), 0);
    await close();
  },

  async 'P12-13 a style is saved as a file and opened by someone else, and a damaged one is refused'() {
    const { page, close } = await learned();
    await page.getByLabel('Name', { exact: true }).fill('Warm rooms');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save as a file').click()]);
    assert.equal(file.suggestedFilename(), 'Warm-rooms.veyra-style.json');
    const text = await readFile(await file.path(), 'utf8');
    assert.doesNotMatch(text, /Room|Ground|"nodes"/);
    const other = await open();
    await mode(other.page, 'Look');
    await button(other.page, 'Your style').click();
    const folder = await mkdtemp(join(tmpdir(), 'style-')), damaged = join(folder, 'damaged.json'), whole = join(folder, 'whole.json');
    await writeFile(damaged, text.replace(/"in": 3/, '"in": -3'));
    await writeFile(whole, text);
    await other.page.locator('#style-file').setInputFiles(damaged);
    await other.page.getByRole('alert').getByText(/This style is damaged\. habits\./).waitFor();
    await other.page.locator('#style-file').setInputFiles(whole);
    await other.page.getByRole('heading', { name: 'What it knows' }).waitFor();
    assert.equal(await other.page.getByLabel('Name', { exact: true }).inputValue(), 'Warm rooms');
    assert.deepEqual((await styles(other.page))[0].style, JSON.parse(text));
    await other.close();
    await close();
  },

  async 'P12-14 it works by keyboard at the size of a phone, and habits have words beside their colours'() {
    const { page, close } = await learned({ viewport: { width: 390, height: 800 } });
    await accessible(page, 'the style');
    await shoot(page, 'style-phone');
    assert.match(await row(page, 'Colours').innerText(), /(brown|orange|red|blue|teal)/i);
    const start = await scene(page);
    const press = async (name, key = 'Enter') => { await button(page, name).focus(); await page.keyboard.press(key); };
    await press('Before');
    await page.getByLabel('How much').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowLeft');
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.styling.amount), 0.5);
    await press('Keep it');
    assert.notDeepEqual(await scene(page), start);
    await press('Undo');
    assert.deepEqual(await scene(page), start);
    await close();
  },
});

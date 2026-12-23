// Faces with a colour of their own, lamps, and the whole way from a plain box to a published game.
// Test titles name the criteria in specs/phase-6-the-loop.md that they prove.
import assert from 'node:assert/strict';
import { accessible, button, colours, download, light, listed, mode, named, newProject, open, ready, run, saved, shoot, visit } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const TOP = '4', FRONT = '0', RIGHT = '2';
const fill = async (page, label, value) => { const field = page.getByLabel(label, { exact: true }); await field.fill(String(value)); await field.blur(); };
const hue = ([r, g, b]) => (g > 1.4 * r && g > 1.4 * b ? 'green' : r > 1.4 * g && r > 1.4 * b ? 'red' : b > 1.4 * r && b > 1.2 * g ? 'blue' : `${r},${g},${b}`);
const place = (page, part) => page.evaluate((p) => { const { x, y } = window.veyraEditor.viewport.partPosition(p); return { x: Math.round(x), y: Math.round(y) }; }, part);

await run({
  async 'P6-11 a face gets a colour of its own, and keeps it'() {
    const { page, close } = await open();
    await newProject(page);
    await listed(page, 'Box').click();
    await button(page, 'Edit shape').click();
    const at = await place(page, FRONT), beside = await place(page, RIGHT);
    await page.mouse.click(at.x, at.y);
    await page.getByLabel('This face').fill('#00c040');
    await accessible(page, 'the colour of a face');
    await shoot(page, 'face-colour');
    assert.deepEqual((await named(page, 'Box')).shape.mesh.paint, ['#00c040', null, null, null, null, null]);
    await button(page, 'Done').click();
    await mode(page, 'Look');
    await page.getByLabel('Colour', { exact: true }).fill('#e02020'); // The rest of it.
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.veyraEditor.store.select(null));
    const seen = async (p = page) => (await colours(p, [at, beside])).map(hue);
    assert.deepEqual(await seen(), ['green', 'red']);
    await listed(page, 'Box').click();
    await button(page, 'Neon').click(); // Each part glows in its own colour.
    await page.evaluate(() => window.veyraEditor.store.select(null));
    assert.deepEqual(await seen(), ['green', 'red']);
    await saved(page);
    await page.reload();
    await ready(page);
    assert.equal((await named(page, 'Box')).shape.mesh.paint[0], '#00c040');

    const site = await visit(await download(page), { viewport: { width: 700, height: 700 } });
    const row = await colours(site.page, Array.from({ length: 70 }, (_, i) => ({ x: i * 10, y: 350 })));
    const there = new Set(row.map(hue));
    assert.ok(there.has('green') && there.has('red'), `on the published page: ${[...there]}`);
    await site.close();

    await listed(page, 'Box').click();
    await mode(page, 'Shape');
    await button(page, 'Edit shape').click();
    await button(page, 'All').click();
    await button(page, 'Same as the whole shape').click();
    assert.equal((await named(page, 'Box')).shape.mesh.paint, undefined);
    await close();
  },

  async 'P6-12 a lamp lights what is near, is pressed in the picture, and is carried along'() {
    const { page, close } = await open();
    await newProject(page);
    for (const name of ['Sun', 'Sky light']) await page.evaluate((id) => window.veyraEditor.store.remove(id), (await named(page, name)).id);
    const box = await page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), (await named(page, 'Box')).id);
    const top = { x: Math.round(box.x), y: Math.round(box.y - 75) };
    const [dark] = await colours(page, [top]);
    assert.ok(light(dark) < 5, `no light at all: ${dark}`);
    await button(page, 'Lamp').click();
    await fill(page, 'Position X', 0.3); await fill(page, 'Position Y', 2);
    await page.evaluate(() => window.veyraEditor.store.select(null));
    const [near, far] = await colours(page, [top, { x: 240, y: 150 }]);
    assert.ok(light(near) > 60 && light(near) > light(far) * 2, `near ${near}, far ${far}`);
    await shoot(page, 'lamp');
    const { id } = await named(page, 'Lamp');
    const bulb = await page.evaluate((i) => window.veyraEditor.viewport.pagePosition(i), id);
    await page.mouse.click(bulb.x, bulb.y);
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.selection), id);
    await mode(page, 'Look');
    await page.getByLabel('Colour', { exact: true }).fill('#2040ff');
    await fill(page, 'Strength', 20);
    await page.evaluate(() => window.veyraEditor.store.select(null));
    assert.equal(hue((await colours(page, [top]))[0]), 'blue');
    // Inside the box, it goes where the box goes.
    await mode(page, 'Shape');
    await listed(page, 'Lamp').click();
    await page.getByLabel('Inside').selectOption({ label: 'Box' });
    await listed(page, 'Box').click();
    await fill(page, 'Position X', 2);
    const moved = await page.evaluate((i) => window.veyraEditor.viewport.pagePosition(i), id);
    assert.ok(moved.x > bulb.x + 80, 'the bulb moved with the box');
    await listed(page, 'Lamp').click();
    for (let i = 0; i < 9; i++) await button(page, 'Duplicate').click();
    await page.getByText('A scene can have up to 8 lamps').waitFor();
    assert.equal((await scene(page)).nodes.filter((n) => n.light).length, 8);
    await accessible(page, 'a lamp');
    await close();
  },

  async 'P6-22 a plain box becomes a moving treasure, seen by three cameras, in a published game'() {
    const { page, close } = await open();
    await newProject(page);
    // Shape: a box with a raised, coloured lid.
    await listed(page, 'Box').click();
    await fill(page, 'Name', 'Treasure');
    await button(page, 'Edit shape').click();
    const top = await place(page, TOP);
    await page.mouse.click(top.x, top.y);
    await button(page, 'Inset').click();
    await button(page, 'Extrude').click();
    await page.getByLabel('This face').fill('#ffc62e');
    await button(page, 'Done').click();
    await fill(page, 'Position X', -1.5);
    await fill(page, 'Position Z', -2.6);
    // Look and Animate.
    await mode(page, 'Look');
    await button(page, 'Lacquer').click();
    await page.getByLabel('Colour', { exact: true }).fill('#8040e0');
    await mode(page, 'Animate');
    await button(page, 'Spin').click();
    // Three cameras, in a journey.
    await mode(page, 'Shape');
    for (let i = 0; i < 3; i++) {
      await button(page, 'Camera').click();
      if (i) await fill(page, 'Position X', 3.5 - i * 2);
    }
    await button(page, 'Journey').click();
    for (let i = 0; i < 3; i++) await button(page, 'Add a stop').click();
    // Play.
    await button(page, 'Ball').click();
    await fill(page, 'Name', 'Hero');
    for (const [axis, value] of [['X', 0], ['Y', 0.5], ['Z', 0]]) await fill(page, `Position ${axis}`, value);
    await mode(page, 'Play');
    await page.getByLabel('In a game').selectOption('player');
    await listed(page, 'Treasure').click();
    await button(page, 'When the player touches it').click();
    await shoot(page, 'whole-loop');
    const made = await scene(page);
    assert.deepEqual([made.cameras.length, made.journey.length, made.timelines.length], [3, 3, 1]);
    assert.ok(made.nodes.find((n) => n.name === 'Treasure').shape.mesh.faces.length > 10);
    const files = await download(page);
    await close();

    const site = await visit(files);
    await button(site.page, 'Start').click();
    await site.page.waitForTimeout(1500);
    await shoot(site.page, 'whole-loop-opening');
    await site.page.keyboard.press('Enter'); // Past the opening.
    await site.page.waitForTimeout(500);
    for (let i = 0; i < 3; i++) await site.page.keyboard.press('Enter');
    await site.page.keyboard.down('ArrowUp');
    await site.page.getByText('You did it!').waitFor({ timeout: 40000 });
    await shoot(site.page, 'whole-loop-won');
    await site.close();
  },
});

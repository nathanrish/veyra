// Drives the built studio in Chrome: choosing parts of a shape and changing them, by mouse, keyboard and touch.
// Test titles name the criteria in specs/phase-6-the-loop.md that they prove.
import assert from 'node:assert/strict';
import { accessible, button, download, named, newProject, open, run, saved, shoot, visit, mode } from './harness.mjs';

const box = (page) => named(page, 'Box');
const mesh = async (page) => (await box(page)).shape.mesh;
const chosen = (page) => page.evaluate(() => window.veyraEditor.store.state.shaping.chosen);
const at = async (page, part) => { await page.waitForTimeout(80); return page.evaluate((part) => window.veyraEditor.viewport.partPosition(part), part); };
const press = async (page, part, options) => { const { x, y } = await at(page, part); await page.mouse.click(x, y, options); };
const size = async (page, axis) => { const { corners } = await mesh(page); const all = corners.map((c) => c[axis]); return Math.round((Math.max(...all) - Math.min(...all)) * 1000) / 1000; };
const TOP = '4', FRONT = '0', RIGHT = '2';

async function shaping(options) {
  const opened = await open(options);
  const { page } = opened;
  await newProject(page);
  await page.locator('.list').getByRole('button', { name: 'Box', exact: true }).last().click();
  await button(page, 'Edit shape').click();
  return opened;
}

await run({
  async 'P6-01 a press chooses a face, an edge or a corner, and Shift adds to the choice'() {
    const { page, close } = await shaping();
    await press(page, TOP);
    assert.deepEqual(await chosen(page), [TOP]);
    await page.keyboard.down('Shift'); await press(page, FRONT); await page.keyboard.up('Shift');
    assert.deepEqual(await chosen(page), [TOP, FRONT]);
    await page.getByText('2 of 6 faces chosen').waitFor();
    await shoot(page, 'shape-faces');
    await accessible(page, 'shape mode');

    await button(page, 'Edges').click(); // The same places, as edges.
    assert.equal((await chosen(page)).length, 7);
    await press(page, '6-7');
    assert.deepEqual(await chosen(page), ['6-7']);
    await shoot(page, 'shape-edge');
    await button(page, 'Corners').click();
    await press(page, '6');
    assert.deepEqual(await chosen(page), ['6']);
    await shoot(page, 'shape-corner');
    const { x, y } = await at(page, '6');
    await page.mouse.click(x + 200, y - 150);
    assert.deepEqual(await chosen(page), []);
    assert.equal(await mesh(page), undefined, 'looking changes nothing');
    await button(page, 'Done').click();
    await button(page, 'Edit shape').waitFor();
    await close();
  },

  async 'P6-02 chosen parts are moved, turned and resized, by dragging and by typing'() {
    const { page, close } = await shaping();
    await press(page, TOP);
    const { x, y } = await at(page, TOP);
    const reach = await page.evaluate(() => { // Where the arrow that goes up is on the page.
      const { viewport } = window.veyraEditor;
      const from = viewport.partPosition('4');
      return { x: from.x, y: from.y - 50 };
    });
    await page.mouse.move(reach.x, reach.y); await page.mouse.down(); await page.mouse.move(x, y - 120, { steps: 6 });
    await shoot(page, 'shape-drag');
    await page.mouse.up();
    const tall = await size(page, 1);
    assert.ok(tall > 1.2, `the box is now ${tall} tall`);
    assert.deepEqual([await size(page, 0), await size(page, 2)], [1, 1]);
    await page.getByLabel('Middle Y').fill('1.5');
    assert.equal(await size(page, 1), 2);
    await page.getByLabel('Percent').fill('50');
    await button(page, 'Resize').last().click();
    const top = (m) => m.faces[Number(TOP)].map((c) => m.corners[c]);
    let ring = top(await mesh(page));
    assert.ok(ring.every((c) => Math.abs(Math.abs(c[0]) - 0.25) < 1e-4 && c[1] === 1.5), JSON.stringify(ring));
    await page.getByLabel('Degrees').fill('45');
    await button(page, 'Turn').last().click(); // Around Y.
    ring = top(await mesh(page));
    assert.ok(ring.some((c) => Math.abs(c[0]) < 1e-3 && Math.abs(Math.abs(c[2]) - 0.3536) < 1e-3), JSON.stringify(ring));
    await shoot(page, 'shape-turned');
    await close();
  },

  async 'P6-03 P6-04 P6-05 P6-06 P6-08 a cup is made step by step, undone step by step, and kept'() {
    const { page, close } = await shaping();
    await press(page, TOP);
    await page.getByLabel('Amount').fill('0.1');
    await button(page, 'Inset').click();
    await page.getByLabel('Amount').fill('0.7');
    await button(page, 'Push in').click();
    assert.equal((await mesh(page)).faces.length, 14);
    await page.getByLabel('Amount').fill('0.04');
    await button(page, 'None').click();
    await button(page, 'Round').click();
    assert.ok((await mesh(page)).faces.length > 100);
    await button(page, 'None').click();
    await page.waitForTimeout(100);
    await shoot(page, 'shape-cup');
    const cup = await mesh(page);

    await button(page, 'Undo').click();
    await button(page, 'Undo').click();
    assert.equal((await mesh(page)).faces.length, 10);
    await button(page, 'Undo').click();
    assert.equal(await mesh(page), undefined, 'a plain box again');
    for (let i = 0; i < 3; i++) await button(page, 'Redo').click();
    assert.deepEqual(await mesh(page), cup);

    await saved(page);
    await page.reload();
    await button(page, 'Publish').waitFor();
    assert.deepEqual(await mesh(page), cup);
    const files = await download(page);
    assert.deepEqual(JSON.parse(Buffer.from(files.get('scene.json')).toString()).nodes.find((n) => n.name === 'Box').shape.mesh, cup);
    const site = await visit(files);
    await shoot(site.page, 'shape-cup-published');
    await site.close();
    await close();
  },

  async 'P6-06 a face is deleted and its hole filled, and what cannot be done says why'() {
    const { page, close } = await shaping();
    await press(page, FRONT);
    await page.keyboard.press('Delete');
    assert.equal((await mesh(page)).faces.length, 5);
    await button(page, 'Fill holes').click();
    assert.equal((await mesh(page)).faces.length, 6);
    await button(page, 'None').click();
    await button(page, 'Fill holes').click();
    await page.getByText('There is no hole here to fill.').waitFor();
    await button(page, 'All').click();
    await button(page, 'Delete faces').click();
    await page.getByText('Delete the whole object instead').waitFor();
    assert.equal((await mesh(page)).faces.length, 6);
    await close();
  },

  async 'P6-09 a shape is changed with the keyboard alone'() {
    const { page, close } = await open();
    await newProject(page);
    const go = async (name) => { const b = button(page, name).last(); await b.focus(); await page.keyboard.press('Enter'); };
    await go('Box');
    await page.evaluate(() => window.veyraEditor.store.select(window.veyraEditor.store.state.scene.nodes.find((n) => n.name === 'Box').id));
    await go('Edit shape');
    for (let i = 0; i < 5; i++) await go('Next');
    assert.deepEqual(await chosen(page), [TOP]);
    await go('Extrude');
    assert.equal(await size(page, 1), 1.2);
    await page.getByLabel('Middle Y').focus();
    await page.keyboard.press('ArrowUp');
    assert.equal(await size(page, 1), 1.3);
    await page.getByLabel('Choose several').focus();
    await page.keyboard.press('Space');
    await go('Next'); await go('Next');
    assert.equal((await chosen(page)).length, 3);
    await button(page, 'All').focus();
    await page.keyboard.press('Escape');
    assert.deepEqual(await chosen(page), []);
    await page.keyboard.press('Escape');
    await button(page, 'Edit shape').waitFor();
    await close();
  },

  async 'P6-09 a shape is changed on a phone'() {
    const { page, close } = await shaping({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const tap = async (part) => { await page.evaluate(() => scrollTo(0, 0)); const { x, y } = await at(page, part); await page.touchscreen.tap(x, y); };
    await tap(TOP);
    assert.deepEqual(await chosen(page), [TOP]);
    await page.getByLabel('Choose several').tap();
    await tap(RIGHT);
    assert.deepEqual(await chosen(page), [TOP, RIGHT]);
    await button(page, 'Extrude').tap();
    assert.deepEqual([await size(page, 0), await size(page, 1)], [1.2, 1.2]);
    await shoot(page, 'shape-phone');
    await button(page, 'Corners').tap();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await close();
  },
});

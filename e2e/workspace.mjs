// The studio around the 3D view, and how the picture in it is lit.
import assert from 'node:assert/strict';
import { accessible, button, mode, named, newProject, open, run, selection, shoot } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const MODES = ['Shape', 'Look', 'Animate', 'Play'];
const listed = (page, name) => page.locator('.list').getByRole('button', { name, exact: true });
const state = (page, key) => page.evaluate((k) => window.veyraEditor.store.state[k], key);
const add = (page, node) => page.evaluate((n) => { const { store } = window.veyraEditor; const id = store.add(n); store.select(null); return id; }, node);
/** The colours of the page at some points, each from 0 to 255. */
async function colours(page, points) {
  await page.waitForTimeout(150);
  const picture = (await page.screenshot()).toString('base64');
  return page.evaluate(async ([data, at]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
    canvas.drawImage(image, 0, 0);
    return at.map(({ x, y }) => [...canvas.getImageData(x, y, 1, 1).data].slice(0, 3));
  }, [picture, points]);
}
const light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const where = (page, id) => page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), id);
/** An empty scene with one ball in the middle, lit by soft light alone. */
async function ball(page, shape) {
  await newProject(page);
  for (const name of ['Box', 'Floor', 'Sun']) await page.evaluate((id) => window.veyraEditor.store.remove(id), (await named(page, name)).id);
  const id = await add(page, { name: 'Ball', position: [0, 0.5, 0], scale: [2, 2, 2], shape: { type: 'sphere', color: '#808080', ...shape } });
  return where(page, id);
}
const share = (page) => page.evaluate(() => {
  const { width, height } = document.querySelector('.viewport').getBoundingClientRect();
  return (width * height) / (innerWidth * innerHeight);
});

await run({
  async 'P7-01 P7-03 soft light has a direction, makes highlights, and can be hidden'() {
    const { page, close } = await open({ fullLight: true });
    let at = await ball(page, { roughness: 0.95 });
    const column = (p) => [-90, 0, 90].map((y) => ({ x: p.x + 30, y: p.y + y }));
    const [top, middle, bottom] = (await colours(page, column(at))).map(light);
    assert.ok(top > bottom + 15, `the top ${top} is brighter than the bottom ${bottom}`);

    at = await ball(page, { roughness: 0.04, metalness: 1, color: '#ffffff' });
    const across = Array.from({ length: 60 }, (_, i) => ({ x: at.x - 90 + i * 3, y: at.y - 40 }));
    const seen = (await colours(page, across)).map(light);
    assert.ok(Math.max(...seen) > 230 && Math.min(...seen) < 170, `metal reflects panels and the space between them: ${Math.min(...seen)} to ${Math.max(...seen)}`);
    await shoot(page, 'workspace-chrome');

    at = await ball(page, { roughness: 0.95 });
    await button(page, 'Hide Sky light').click();
    const [, dark] = (await colours(page, column(at))).map(light);
    assert.ok(dark < 5 && middle > 40, `without light it is ${dark}, with it ${middle}`);
    await close();
  },

  async 'P7-02 a shape in bright light keeps its colour'() {
    const { page, close } = await open({ fullLight: true });
    const at = await ball(page, { color: '#e02010' });
    await page.evaluate(() => window.veyraEditor.store.add({ name: 'Bright', position: [0, 3, 6], light: { type: 'sun', intensity: 4 } }));
    await page.evaluate(() => window.veyraEditor.store.select(null));
    const [[r, g, b]] = await colours(page, [{ x: at.x + 40, y: at.y }]);
    assert.ok(r > 200 && r > g * 1.7 && r > b * 1.7, `still red: ${[r, g, b]}`);
    await close();
  },

  async 'P7-04 P7-05 P7-06 the four modes, by pressing and by key'() {
    const { page, close } = await open({ viewport: { width: 1440, height: 900 } });
    await listed(page, 'Robot').click();
    const before = await scene(page);
    for (const [i, name] of MODES.entries()) {
      await page.keyboard.press(String(i + 1));
      assert.equal(await state(page, 'mode'), name.toLowerCase());
      assert.equal(await button(page, `${name} mode`).getAttribute('aria-pressed'), 'true');
      assert.equal(await selection(page), 'robot');
      const seen = await share(page);
      assert.ok(seen >= (name === 'Animate' ? 0.4 : 0.6), `in ${name} the 3D view covers ${seen.toFixed(2)}`);
      assert.equal(await page.locator('.recording').count(), name === 'Animate' ? 1 : 0);
      await accessible(page, name);
      await shoot(page, `workspace-${name.toLowerCase()}`);
    }
    assert.equal(await state(page, 'timelineId'), null);
    assert.deepEqual(await scene(page), before, 'modes change nothing in the scene');

    await mode(page, 'Shape');
    await listed(page, 'Stage').click();
    await button(page, 'Edit shape').click();
    await mode(page, 'Look');
    assert.equal(await state(page, 'shaping'), null);
    await close();
  },

  async 'P7-07 P7-08 things are added from one bar, and hidden from the list'() {
    const { page, close } = await open();
    await newProject(page);
    const bar = page.getByRole('group', { name: 'Add', exact: true });
    for (const name of ['Ball', 'Cylinder', 'Plane', 'Group', 'Light']) await bar.getByRole('button', { name, exact: true }).click();
    assert.deepEqual((await scene(page)).nodes.map((n) => n.name), ['Sky light', 'Sun', 'Floor', 'Box', 'Ball', 'Cylinder', 'Plane', 'Group', 'Sun']);
    await listed(page, 'Box').click();
    const box = await selection(page);
    await button(page, 'Hide Ball').click();
    assert.equal((await named(page, 'Ball')).visible, false);
    assert.equal(await selection(page), box);
    await button(page, 'Show Ball').click();
    assert.equal((await named(page, 'Ball')).visible, true);
    await close();
  },

  async 'P6-10 a shape gets a ready-made material, and one of its own'() {
    const { page, close } = await open();
    await newProject(page);
    await listed(page, 'Box').click();
    await mode(page, 'Look');
    for (const name of ['Clay', 'Plastic', 'Lacquer', 'Steel', 'Chrome', 'Neon']) {
      await button(page, name).click();
      assert.equal(await button(page, name).getAttribute('aria-pressed'), 'true');
    }
    assert.ok((await named(page, 'Box')).shape.glow > 0);
    await button(page, 'Undo').click();
    assert.equal((await named(page, 'Box')).shape.metalness, 1);
    await page.getByLabel('Roughness').fill('0.3'); await page.getByLabel('Metal').fill('0.5'); await page.getByLabel('Glow').fill('2');
    const { roughness, metalness, glow } = (await named(page, 'Box')).shape;
    assert.deepEqual({ roughness, metalness, glow }, { roughness: 0.3, metalness: 0.5, glow: 2 });
    await close();
  },

  async 'P7-09 P7-10 the corner axes turn the view, and the grid can be read on dark and on light'() {
    const { page, close } = await open();
    await newProject(page);
    for (const background of ['#101010', '#f4f4f4']) {
      await page.evaluate((b) => {
        const { store } = window.veyraEditor;
        store.commit('x', { ...store.state.scene, background: b, nodes: store.state.scene.nodes.filter((n) => n.light) });
      }, background);
      const { x, y, width, height } = await page.locator('.viewport').boundingBox();
      const line = Array.from({ length: 300 }, (_, i) => ({ x: x + width * 0.3 + i, y: y + height * 0.72 }));
      const seen = (await colours(page, line)).map(light);
      assert.ok(Math.max(...seen) - Math.min(...seen) > 18, `lines on ${background}: ${Math.min(...seen)} to ${Math.max(...seen)}`);
      await shoot(page, `workspace-grid-${background.slice(1)}`);
    }
    const view = () => page.evaluate(() => window.veyraEditor.viewport.currentView());
    const { x, y, width } = await page.locator('.viewport').boundingBox();
    // The axes are 128 pixels wide. Which way is up never changes, so the green one is found in its column.
    const column = Array.from({ length: 60 }, (_, i) => ({ x: Math.round(x + width - 68), y: Math.round(y + 8 + i) }));
    const green = (await colours(page, column)).findIndex(([r, g, b]) => g > 180 && r < 200 && b < 120);
    assert.ok(green >= 0, 'the Y axis shows');
    await page.mouse.click(column[green].x, column[green].y + 6);
    await page.waitForTimeout(1500);
    const { position, target } = await view();
    assert.ok(Math.hypot(position[0] - target[0], position[2] - target[2]) < 0.1 && position[1] > target[1] + 3, `looks down from ${position}`);
    await close();
  },

  async 'P7-11 P7-12 the shortcuts are listed, and everything fits a phone'() {
    const desk = await open();
    await desk.page.keyboard.press('?');
    await desk.page.getByRole('heading', { name: 'Shortcuts' }).waitFor();
    await accessible(desk.page, 'the shortcuts');
    await desk.page.keyboard.press('Escape');
    await desk.close();

    const { page, close } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await newProject(page);
    const { x, y } = await page.locator('.viewport').boundingBox();
    const floor = (await colours(page, Array.from({ length: 160 }, (_, i) => ({ x: Math.round(x + 60), y: Math.round(y + 180 + i) })))).map(light);
    assert.ok(Math.max(...floor) - Math.min(...floor) > 12, `the grid shows on a floor: ${Math.min(...floor)} to ${Math.max(...floor)}`);
    for (const name of MODES) {
      await button(page, `${name} mode`).tap();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390, name);
      const small = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent && b.offsetHeight < 44).map((b) => b.textContent));
      assert.deepEqual(small, [], `everything in ${name} is big enough for a finger`);
      await accessible(page, `${name} on a phone`);
      await shoot(page, `workspace-phone-${name.toLowerCase()}`);
    }
    await close();
  },
});

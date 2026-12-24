// Drives the built studio in Chrome: several versions of one scene, two of them side by side, and bringing one into the other.
// Test titles name the criteria in specs/phase-10-change-the-past.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { accessible, button, colours, named, newProject, open, ready, run, saved, shoot } from './harness.mjs';

const history = (page) => button(page, 'History').click();
const versions = (page) => page.getByRole('group', { name: 'Versions' });
const openVersion = (page, name) => versions(page).locator('.item > button:first-child').filter({ hasText: name }).click();
const steps = (page) => page.evaluate(() => window.veyraEditor.store.state.steps);
const change = (page, name, label, value) => page.evaluate(([name, label, value]) => {
  const { store } = window.veyraEditor, node = store.state.scene.nodes.find((n) => n.name === name);
  store.change(node.id, `${label} ${name}`, value.color ? { shape: { ...node.shape, ...value } } : value);
}, [name, label, value]);
const x = async (page, name = 'Box') => (await named(page, name))?.position[0];
const marks = (page) => page.evaluate(() => window.veyraEditor.viewport.marks);

/** A stage with a box, a ball and a cylinder that both versions know. "Version 2" is open at the end. */
async function two(options) {
  const opened = await open(options);
  const { page } = opened;
  await newProject(page);
  await page.evaluate(() => {
    const { store } = window.veyraEditor;
    store.add({ name: 'Ball', position: [-1.5, 0.5, 0], shape: { type: 'sphere', color: '#d0d0d0' } });
    store.add({ name: 'Post', position: [1.5, 0.5, 0], shape: { type: 'cylinder', color: '#d0d0d0' } });
    store.select(null);
  });
  await history(page);
  await button(page, 'New version').click();
  return opened;
}

await run({
  async 'P10-12 a version begins at any step, is named, opened and deleted, and is still there after a reload'() {
    const { page, close } = await two();
    await accessible(page, 'versions');
    await page.getByLabel('Name', { exact: true }).fill('Bold');
    await change(page, 'Box', 'Move', { position: [3, 0.5, 0] });
    assert.equal(await x(page), 3);
    const bold = await steps(page);
    await openVersion(page, 'Original');
    assert.equal(await x(page), 0);
    await change(page, 'Box', 'Colour', { color: '#c03030' });
    // Another one, from the past.
    await page.locator('.steps li > button').nth(1).click();
    await button(page, 'New version from step 2').click();
    assert.deepEqual([(await steps(page)).length, await named(page, 'Post')], [2, undefined]);
    assert.deepEqual(await versions(page).locator('.item > button:first-child').allInnerTexts().then((t) => t.map((s) => s.replace(/\s+/g, ' ').trim())), ['Original 4 steps', 'Bold 4 steps', 'Version 3 2 steps']);
    await openVersion(page, 'Bold');
    await saved(page);
    await page.reload();
    await ready(page);
    assert.deepEqual(await steps(page), bold, 'the other versions have not changed this one');
    await history(page);
    // Undo goes back over the opening of a version too, and brings a deleted one back.
    for (const _ of [1, 2]) await button(page, 'Delete version').click();
    assert.equal(await page.getByLabel('Name', { exact: true }).count(), 0, 'the last one cannot be deleted');
    for (const _ of [1, 2]) await button(page, 'Undo').click();
    assert.deepEqual([await versions(page).locator('.item').count(), await x(page)], [3, 3]);
    await close();
  },

  async 'P10-13 two versions stand side by side, seen from the same place, with what differs marked'() {
    const { page, close } = await two();
    await change(page, 'Ball', 'Colour', { color: '#20c040' });
    await openVersion(page, 'Original');
    await button(page, 'Compare with Version 2').click();
    await page.waitForFunction(() => window.veyraEditor.viewport.marks);
    assert.deepEqual(await marks(page), { here: 1, there: 1 }, 'only the ball is marked');
    assert.deepEqual(await page.getByRole('list', { name: 'Changed in Version 2' }).locator('li').allInnerTexts(), ['Ball\nColour #20c040']);
    await accessible(page, 'comparing');
    const [left, right] = await page.locator('.picture canvas').all();
    const box = await left.boundingBox(), other = await right.boundingBox();
    assert.deepEqual([box.width, box.height], [other.width, other.height]);
    const ball = async () => { const at = await page.evaluate(() => window.veyraEditor.viewport.pagePosition(window.veyraEditor.store.state.scene.nodes.find((n) => n.name === 'Ball').id)); return [at, { x: at.x - box.x + other.x, y: at.y }]; };
    const same = async (when) => {
      const [[r, g], [r2, g2]] = await colours(page, await ball());
      assert.ok(Math.abs(r - g) < 25 && g2 - r2 > 40, `${when}: grey here, and green in the same place there (${r} ${g}, ${r2} ${g2})`);
    };
    await same('at first');
    // Turning either picture turns both.
    for (const b of [box, other]) {
      const before = (await ball())[0];
      const at = { x: b.x + b.width / 2, y: b.y + b.height * 0.85 };
      await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 40, at.y + 15, { steps: 4 }); await page.mouse.up();
      await page.waitForTimeout(200);
      const after = (await ball())[0];
      assert.ok(Math.hypot(after.x - before.x, after.y - before.y) > 5, 'the view has turned');
      await same('after turning');
    }
    await page.getByRole('button', { name: 'Ball', exact: true }).click();
    await page.waitForTimeout(200);
    const near = (await ball())[0];
    assert.ok(Math.hypot(near.x - box.x - box.width / 2, near.y - box.y - box.height / 2) < 3, 'pressing its name brings it to the middle');
    await shoot(page, 'versions-compare');
    await button(page, 'Stop comparing').click();
    assert.deepEqual([await page.locator('.picture canvas').count(), await marks(page)], [1, null]);
    await close();
  },

  async 'P10-14 the changes of one version come into another, and what both changed is picked first'() {
    const { page, close } = await two();
    await change(page, 'Ball', 'Colour', { color: '#20c040' });
    await change(page, 'Box', 'Move', { position: [0, 0.5, -2] });
    await page.evaluate(() => window.veyraEditor.store.addCounter());
    await openVersion(page, 'Original');
    await change(page, 'Post', 'Move', { position: [1.5, 0.5, 1] });
    await change(page, 'Box', 'Move', { position: [0, 0.5, 2] });
    const before = await steps(page);
    await button(page, 'Compare with Version 2').click();
    await page.getByText('Pick one more to bring these changes in.').waitFor();
    assert.ok(await button(page, 'Bring changes in').isDisabled());
    const box = page.getByRole('group', { name: 'Box', exact: true });
    assert.deepEqual(await box.getByRole('button').allInnerTexts(), ['Original\nPosition Z 2', 'Version 2\nPosition Z -2']);
    await accessible(page, 'something to pick');
    await box.getByRole('button', { name: 'Version 2' }).click();
    await shoot(page, 'versions-pick');
    await button(page, 'Bring changes in').click();
    const look = async () => [(await named(page, 'Ball')).shape.color, (await named(page, 'Box')).position[2], (await named(page, 'Post')).position[2], await page.evaluate(() => window.veyraEditor.store.state.scene.counters.length)];
    assert.deepEqual(await look(), ['#20c040', -2, 1, 1]);
    assert.equal((await steps(page)).length, before.length + 1);
    // Nothing is left to bring in, and one press takes it all out again.
    await button(page, 'Compare with Version 2').click();
    assert.equal(await button(page, 'Bring changes in').count(), 0);
    await button(page, 'Undo').click();
    assert.deepEqual([await look(), await steps(page)], [['#d0d0d0', 2, 1, 0], before]);
    assert.equal(await button(page, 'Bring changes in').count(), 1, 'the comparison follows');
    await close();
  },

  async 'P10-15 a lamp deleted in one version and switched in the other is asked about'() {
    const { page, close } = await open();
    await newProject(page);
    const lamp = await page.evaluate(() => window.veyraEditor.store.add({ name: 'Bulb', position: [0, 2, 0], light: { type: 'lamp' } }));
    await history(page);
    await button(page, 'New version').click();
    await page.evaluate((lamp) => { const { store } = window.veyraEditor; store.commit('Switch', { ...store.state.scene, interactions: [{ when: { event: 'click', node: 'node-4' }, do: [{ action: 'hide', node: lamp }] }] }); }, lamp);
    await openVersion(page, 'Original');
    await page.evaluate((lamp) => window.veyraEditor.store.remove(lamp), lamp);
    await button(page, 'Compare with Version 2').click();
    const bulb = page.getByRole('group', { name: 'Bulb', exact: true });
    await page.getByText('Deleted in “Original”, but used in the other').waitFor();
    const result = () => page.evaluate(() => { const { scene } = window.veyraEditor.store.state; return [scene.nodes.some((n) => n.light?.type === 'lamp'), scene.interactions.length]; });
    for (const [pick, expected] of [['Version 2', [true, 1]], ['Original', [false, 0]]]) {
      await bulb.getByRole('button', { name: pick }).click();
      await button(page, 'Bring changes in').click();
      assert.deepEqual(await result(), expected);
      await button(page, 'Undo').click();
      await button(page, 'Compare with Version 2').click();
    }
    await close();
  },

  async 'P10-12 P10-22 a project file holds every version once, and a published page none of them'() {
    const { page, close } = await two();
    await page.getByLabel('Name', { exact: true }).fill('Secret plan');
    await change(page, 'Ball', 'Colour', { color: '#20c040' });
    await openVersion(page, 'Original');
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    const kept = JSON.parse(strFromU8(unzipSync(await readFile(await file.path()))['history.json']));
    assert.deepEqual([kept.steps.length, kept.others[0].name, kept.others[0].steps.length], [3, 'Secret plan', 2]);
    await button(page, 'Publish').click();
    const [site] = await Promise.all([page.waitForEvent('download'), button(page, 'Download the site').click()]);
    for (const [name, bytes] of Object.entries(unzipSync(await readFile(await site.path())))) assert.doesNotMatch(strFromU8(bytes), /Secret plan|#20c040/, name);
    await close();
  },

  async 'P10-13 comparing works on a phone, and leaves when something else needs the picture'() {
    const { page, close } = await two({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
    await change(page, 'Ball', 'Colour', { color: '#20c040' });
    await openVersion(page, 'Original');
    await button(page, 'Compare with Version 2').click();
    const [top, bottom] = await Promise.all((await page.locator('.picture canvas').all()).map((c) => c.boundingBox()));
    assert.ok(top.y + top.height <= bottom.y && top.width === bottom.width, 'one above the other');
    await shoot(page, 'versions-phone');
    await accessible(page, 'comparing on a phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await button(page, 'Play here').click();
    assert.equal(await page.locator('.picture canvas').count(), 1);
    await button(page, 'Stop').click();
    await button(page, 'Compare with Version 2').click();
    await button(page, 'Animate mode').click();
    assert.equal(await page.locator('.picture canvas').count(), 1);
    await close();
  },
});

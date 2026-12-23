// Drives the built editor in Chrome: arranging a scene, saving, importing and previewing.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { button, named, newProject, open, ready, run, saved, selection, shoot, url, mode } from './harness.mjs';

await run({
  async 'the gate: a project survives a reload and a round trip through its file'() {
    const { page, close } = await open();
    await shoot(page, 'editor');
    await button(page, 'Ball').click();
    await page.getByLabel('Name', { exact: true }).fill('Moon');
    await page.getByLabel('Position Y').fill('3.25');
    await page.getByLabel('Project name').fill('My robot');
    await saved(page);
    const before = await page.evaluate(() => window.veyraEditor.store.state.scene);
    await page.reload(); await ready(page);
    assert.deepEqual(await page.evaluate(() => window.veyraEditor.store.state.scene), before);

    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    assert.equal(download.suggestedFilename(), 'My-robot.veyra.zip');
    const file = await download.path();
    await newProject(page);
    await button(page, 'Projects').click();
    await page.setInputFiles('#project-file', { name: 'My-robot.veyra.zip', mimeType: 'application/zip', buffer: await readFile(file) });
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.name === 'My robot');
    assert.deepEqual(await page.evaluate(() => window.veyraEditor.store.state.scene), before);
    await saved(page);
    assert.equal(await page.evaluate(async () => (await window.veyraEditor.store.listProjects()).length), 3, 'a file never replaces a project');
    await close();
  },
  async 'click to select, drag a handle, undo and redo'() {
    const { page, close } = await open();
    await newProject(page);
    const { id } = await named(page, 'Box');
    const p = await page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), id);
    await page.mouse.click(p.x, p.y);
    assert.equal(await selection(page), id);
    await page.waitForTimeout(150);
    await shoot(page, 'selected');
    // The green arrow points straight up from the object.
    await page.mouse.move(p.x, p.y - 60); await page.mouse.down();
    await page.mouse.move(p.x, p.y - 100, { steps: 4 }); await page.mouse.up();
    const moved = await named(page, 'Box');
    assert.ok(moved.position[1] > 0.7, `moved up, got ${moved.position}`);
    assert.deepEqual([moved.position[0], moved.position[2]], [0, 0]);
    await page.keyboard.press('Control+z');
    assert.equal((await named(page, 'Box')).position[1], 0.5);
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual((await named(page, 'Box')).position, moved.position);
    // Turning the view must not change the selection or the scene.
    await page.mouse.move(p.x - 250, p.y + 150); await page.mouse.down();
    await page.mouse.move(p.x - 150, p.y + 120, { steps: 3 }); await page.mouse.up();
    assert.equal(await selection(page), id);
    await page.keyboard.press('Delete');
    assert.equal(await named(page, 'Box'), undefined);
    await button(page, 'Undo').click();
    assert.ok(await named(page, 'Box'));
    await close();
  },
  async 'typing a number is one undo step, and half-typed text is harmless'() {
    const { page, close } = await open();
    await newProject(page);
    await page.locator('.list').getByRole('button', { name: 'Box', exact: true }).click();
    const x = page.getByLabel('Position X');
    await x.fill(''); await x.pressSequentially('-12.5'); await x.press('Enter');
    assert.equal((await named(page, 'Box')).position[0], -12.5);
    await button(page, 'Undo').click();
    assert.equal((await named(page, 'Box')).position[0], 0);
    await x.fill(''); await x.blur();
    assert.equal(await x.inputValue(), '0');
    await close();
  },
  async 'import a model, group it, delete it and bring it back'() {
    const { page, close } = await open();
    await newProject(page);
    const robot = await readFile('apps/demo/public/assets/robot.glb');
    await page.setInputFiles('#model-file', { name: 'Tiny Röbot.glb', mimeType: 'model/gltf-binary', buffer: robot });
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.assets.length === 1);
    const model = await named(page, 'Tiny Röbot');
    assert.equal(await selection(page), model.id);

    await button(page, 'Group').click();
    const group = await selection(page);
    await page.getByLabel('Position X').fill('2'); await page.getByLabel('Rotation Y').fill('90');
    const where = () => page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), model.id);
    await button(page, 'Tiny Röbot').click();
    const before = await where();
    await page.getByLabel('Inside').selectOption(group);
    const after = await where();
    assert.ok(Math.hypot(before.x - after.x, before.y - after.y) < 1, 'it stays put when grouped');
    await shoot(page, 'grouped');

    await page.locator('.list').getByRole('button', { name: 'Group', exact: true }).click();
    await button(page, 'Delete').click();
    assert.equal((await page.evaluate(() => window.veyraEditor.store.state.scene.assets)).length, 0);
    await saved(page);
    await button(page, 'Undo').click();
    await saved(page);
    await page.reload(); await ready(page);
    assert.ok(await named(page, 'Tiny Röbot'), 'the model file was stored again');

    await page.setInputFiles('#model-file', { name: 'bad.glb', mimeType: 'model/gltf-binary', buffer: Buffer.from('this is certainly not a model') });
    await page.getByRole('alert').filter({ hasText: 'bad.glb is not a GLB file' }).waitFor();
    await close();
  },
  async 'preview plays the scene with the real player'() {
    const { page, close } = await open();
    await button(page, 'Preview').click();
    await page.locator('.preview canvas').waitFor();
    await page.waitForTimeout(1500);
    await shoot(page, 'preview');
    await page.keyboard.press('Escape');
    await page.locator('.preview').waitFor({ state: 'detached' });
    assert.equal(await page.locator('canvas').count(), 1);
    await close();
  },
  async 'a second tab cannot overwrite the first'() {
    const { page, context, close } = await open();
    await saved(page);
    const second = await context.newPage();
    await second.goto(url); await ready(second);
    await button(page, 'Ball').click(); await saved(page);
    await button(second, 'Box').first().click();
    await second.getByRole('alert').filter({ hasText: 'another tab' }).waitFor();
    await page.reload(); await ready(page);
    assert.ok(await named(page, 'Ball'));
    await close();
  },
  async 'the editor works on a phone'() {
    const { page, close } = await open({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.waitForTimeout(300);
    await shoot(page, 'phone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll');
    const p = await page.evaluate(() => window.veyraEditor.viewport.pagePosition('robot'));
    await page.touchscreen.tap(p.x, p.y - 60);
    assert.equal(await selection(page), 'robot');
    await page.waitForTimeout(200);
    await shoot(page, 'phone-selected');
    await close();
  },
});

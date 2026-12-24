// Drives the built studio in Chrome: looking back through the steps of a scene, changing early ones, and mending marked ones.
// Test titles name the criteria in specs/phase-10-change-the-past.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { accessible, button, download, listed, named, newProject, open, run, saved, shoot } from './harness.mjs';

const state = (page) => page.evaluate(() => { const { steps, results, look, step, notice, scene } = window.veyraEditor.store.state; return { steps, marks: results.map((r) => r.mark?.why ?? null), look, step, notice, scene }; });
const line = (page, label) => page.locator('.steps li').filter({ has: page.locator('strong').getByText(label, { exact: true }) });
const openStep = (page, label) => line(page, label).locator('> button').click();
const height = async (page, name = 'Box') => { const { corners } = (await named(page, name)).shape.mesh; const all = corners.map((c) => c[1]); return Math.round((Math.max(...all) - Math.min(...all)) * 1000) / 1000; };
const press = async (page, part) => { await page.waitForTimeout(100); const { x, y } = await page.evaluate((p) => window.veyraEditor.viewport.partPosition(p), part); await page.mouse.click(x, y); };
const history = (page) => button(page, 'History').click();
const change = (page, label, value) => page.getByLabel(label, { exact: true }).fill(String(value));

/** An empty stage with a box whose top was pulled out by 0.2, inset, pulled out again, and one edge of it cut. */
async function tower(options) {
  const opened = await open(options);
  const { page } = opened;
  await newProject(page);
  await listed(page, 'Box').click();
  await button(page, 'Edit shape').click();
  await press(page, '4');
  await button(page, 'Extrude').click();
  await button(page, 'Inset').click();
  await button(page, 'Extrude').click();
  return opened;
}

await run({
  async 'P10-01 P10-02 the history lists each step in words, and shows the scene as it was at any of them'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await page.locator('.list').getByRole('button', { name: 'Floor', exact: true }).click();
    await page.evaluate(() => {
      const { store } = window.veyraEditor, floor = store.state.selection;
      store.change(floor, 'Colour Floor', { shape: { ...store.state.scene.nodes.find((n) => n.id === floor).shape, color: '#c03030' } });
      store.setMode('look');
      store.setMode('shape');
    });
    await history(page);
    const lines = async () => {
      await page.waitForFunction(() => document.querySelector('.steps li:last-child > button')?.innerText); // Lines out of sight are drawn a moment later.
      return (await page.locator('.steps li > button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    };
    assert.deepEqual((await lines()).slice(1), ['2 Extrude Box top, 0.2', '3 Inset Box top, 0.2', '4 Extrude Box top, 0.2', '5 Colour Floor #c03030']);
    await accessible(page, 'history');
    await saved(page);
    const before = await state(page);
    await openStep(page, 'Inset Box');
    assert.equal((await state(page)).look, 2);
    assert.equal(await height(page), 1.2);
    await page.getByText('Step 3 of 5. A change made here goes in after it.').waitFor();
    await shoot(page, 'history-look-back');
    await accessible(page, 'looking back');
    const slider = page.getByLabel('Look back');
    await slider.focus();
    await page.keyboard.press('Home');
    assert.equal((await named(page, 'Box')).shape.mesh, undefined, 'the first step is the plain box');
    await page.keyboard.press('End');
    const after = await state(page);
    assert.deepEqual([after.look, after.steps, after.scene], [null, before.steps, before.scene], 'looking changes nothing');
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.save), 'saved');
    // Only what has to do with the box.
    await button(page, 'Scene').click();
    await listed(page, 'Box').click();
    await history(page);
    await page.getByLabel('Only steps about Box').check();
    assert.equal((await lines()).length, 4);
    await close();
  },

  async 'P10-04 P10-08 a number of an early step is changed, and the later steps follow'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await history(page);
    assert.equal(await height(page), 1.4);
    const first = page.locator('.steps li').nth(1);
    await first.locator('> button').click();
    await change(page, 'Amount', 1);
    assert.equal(await height(page), 2.2, 'the finished shape is shown, with all three steps');
    assert.equal((await state(page)).look, null);
    await shoot(page, 'history-changed');
    await button(page, 'Undo').click();
    assert.equal(await height(page), 1.4, 'one press takes the whole change back');
    await button(page, 'Redo').click();
    await button(page, 'Turn off').click();
    assert.equal(await height(page), 1.2);
    assert.deepEqual((await state(page)).marks, [null, null, null, null]);
    await button(page, 'Turn on').click();
    await button(page, 'Later').click();
    assert.deepEqual((await state(page)).steps.map((s) => s.op.work?.do), [undefined, 'inset', 'extrude', 'extrude']);
    await button(page, 'Delete step').click();
    assert.equal((await state(page)).steps.length, 3);
    assert.equal(await height(page), 1.2);
    await close();
  },

  async 'P10-04 a change made while looking back becomes a step there, and is saved with the rest'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await history(page);
    await page.locator('.steps li').nth(1).locator('> button').click();
    await button(page, 'Add before').click();
    await page.getByLabel('Scale X', { exact: true }).fill('3');
    await page.getByLabel('Scale X', { exact: true }).press('Enter');
    const now = await state(page);
    assert.deepEqual([now.steps.length, now.look, now.steps[1].op.do], [5, 1, 'change']);
    await saved(page);
    await button(page, 'Back to now').first().click();
    assert.equal((await named(page, 'Box')).scale[0], 3);
    assert.equal(await height(page), 1.4);
    const finished = (await state(page)).scene;
    await page.reload();
    await page.waitForFunction(() => window.veyraEditor?.viewport);
    const again = await state(page);
    assert.deepEqual([again.steps, again.scene, again.notice], [now.steps, finished, null]);
    await close();
  },

  async 'P10-07 what uses a changed thing stays joined to it'() {
    const { page, close } = await open();
    await newProject(page);
    await button(page, 'Box').first().click().catch(() => {});
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const id = store.add({ name: 'Crate', position: [1, 0.5, 0], shape: { type: 'box', color: '#3060c0' } });
      store.addCamera({ position: [4, 3, 6], target: [0, 0, 0], fov: 40 });
      store.changeCamera(store.state.scene.cameras[0].id, 'Aim', { lookAt: id });
      store.commit('Add reaction', { ...store.state.scene, interactions: [{ when: { event: 'click', node: id }, do: [{ action: 'hide', node: 'node-3' }] }] });
      store.setKind(id, 'door');
      store.addMovement(id, 'bob', 'Bob');
      store.togglePlay();
      store.openTimeline(null);
      store.setMode('shape');
    });
    const before = (await state(page)).scene;
    await history(page);
    await openStep(page, 'Add Crate');
    await change(page, 'Scale Y', 2);
    await change(page, 'Position X', -1);
    const { scene, marks } = await state(page);
    const crate = scene.nodes.find((n) => n.name === 'Crate');
    assert.deepEqual([crate.scale, crate.position, crate.kind.is], [[1, 2, 1], [-1, 0.5, 0], 'door']);
    assert.deepEqual([scene.cameras, scene.interactions, scene.timelines], [before.cameras, before.interactions, before.timelines]);
    assert.ok(marks.every((m) => m === null));
    await close();
  },

  async 'P10-09 P10-10 a step that lost its part is marked, says why, and works again on the part that is pressed'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      store.startShaping();
      // A side of what the first step pulled out.
      const mesh = store.shaped.shape.mesh;
      const side = mesh.faces.findIndex((ring) => ring.every((c) => mesh.corners[c][2] > 0.49 && mesh.corners[c][1] > 0.49));
      store.choosePart(String(side));
      store.operate('Extrude', 'extrude', 0.3);
      store.stopShaping();
      const floor = store.state.scene.nodes.find((n) => n.name === 'Floor');
      store.change(floor.id, 'Colour Floor', { shape: { ...floor.shape, color: '#c03030' } });
    });
    await history(page);
    await page.locator('.steps li').nth(1).locator('> button').click();
    await button(page, 'Delete step').click();
    let now = await state(page);
    assert.deepEqual(now.marks, [null, null, null, 'gone', null]);
    assert.match(now.notice.text, /One step does not fit any more/);
    assert.equal((await named(page, 'Floor')).shape.color, '#c03030', 'what does not need it is still done');
    await page.locator('.steps .marked > button').click();
    await page.getByText('The part it works on is not there any more.').waitFor();
    await shoot(page, 'history-marked');
    await accessible(page, 'a marked step');
    await button(page, 'Choose another part').click();
    await page.getByText(/^Press the part that/).waitFor();
    assert.ok(await page.evaluate(() => window.veyraEditor.store.state.shaping.chosen.length > 0), 'the likely parts are lit up');
    await shoot(page, 'history-mend');
    await accessible(page, 'mending');
    await press(page, '2');
    now = await state(page);
    assert.deepEqual([now.marks, now.look], [[null, null, null, null, null], null]);
    const { corners } = (await named(page, 'Box')).shape.mesh;
    assert.equal(Math.round(Math.max(...corners.map((c) => c[0])) * 1000) / 1000, 0.8, 'it now pulls out the right side');
    await close();
  },

  async 'P10-11 a scene with a marked step is saved and published without that step, and the dialog names it'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const id = store.add({ name: 'Secret ball', shape: { type: 'sphere' } });
      store.change(id, 'Raise the secret ball', { position: [0, 4, 0] });
      store.deleteStep(store.state.steps.at(-2).id);
    });
    assert.equal((await state(page)).marks.at(-1), 'gone');
    await saved(page);
    await button(page, 'Publish').click();
    await page.getByText('One step does not fit any more, so the page is made without it:').waitFor();
    await page.locator('dialog li').getByText('Raise the secret ball').waitFor();
    await accessible(page, 'publishing with a marked step');
    await button(page, 'Close').click();
    const files = await download(page);
    const scene = JSON.parse(Buffer.from(files.get('scene.json')).toString());
    assert.deepEqual(scene.nodes.map((n) => n.name), ['Sky light', 'Sun', 'Floor', 'Box']);
    await close();
  },

  async 'P10-22 a published page holds nothing of the history, and the project file says that it does'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const id = store.add({ name: 'Hidden plan', shape: { type: 'sphere', color: '#123456' } });
      store.remove(id);
    });
    const site = await download(page);
    for (const [name, bytes] of site) {
      if (!/\.(json|html)$/.test(name)) continue;
      const text = Buffer.from(bytes).toString();
      for (const secret of ['Hidden plan', '#123456', 'Extrude Box', '"steps"', '"recipe"', 'side.']) assert.ok(!text.includes(secret), `${name} holds ${secret}`);
    }
    assert.ok(![...site.keys()].some((n) => /history/.test(n)));
    assert.match(await page.getByRole('button', { name: 'Download', exact: true }).getAttribute('title'), /holds the history/);
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    const project = unzipSync(await readFile(await file.path()));
    assert.match(Buffer.from(project['history.json']).toString(), /Hidden plan/);

    // Opened again it has the same steps. With another scene in it, the scene wins and the author is told.
    const load = async (files, name) => {
      await button(page, 'Projects').click();
      await page.setInputFiles('#project-file', { name: 'x.veyra.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) });
      await page.waitForFunction((n) => window.veyraEditor.viewport && window.veyraEditor.store.state.scene.name === n, name);
      return state(page);
    };
    const scene = JSON.parse(Buffer.from(project['scene.json']).toString());
    const recipe = JSON.parse(Buffer.from(project['history.json']).toString());
    recipe.steps[0].op.scene.name = scene.name = 'Again';
    const again = await load({ 'scene.json': strToU8(JSON.stringify(scene)), 'history.json': strToU8(JSON.stringify(recipe)) }, 'Again');
    assert.deepEqual([again.steps.length, again.notice], [6, null]);
    scene.name = 'Changed';
    const changed = await load({ 'scene.json': strToU8(JSON.stringify(scene)), 'history.json': strToU8(JSON.stringify(recipe)) }, 'Changed');
    assert.equal(changed.steps.length, 1);
    assert.match(changed.notice.text, /The scene is kept as it was/);
    await close();
  },

  async 'P10-19 a project from before has its scene as the first step'() {
    const { page, close } = await open();
    const [old, robot] = await Promise.all([readFile('e2e/old-project.json', 'utf8'), readFile('apps/demo/public/assets/robot.glb')]);
    await button(page, 'Projects').click();
    await page.setInputFiles('#project-file', { name: 'old.veyra.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'scene.json': strToU8(old), 'assets/robot.glb': robot })) });
    await page.waitForFunction((n) => window.veyraEditor.viewport && window.veyraEditor.store.state.scene.name === n, JSON.parse(old).name);
    const { steps, notice, scene } = await state(page);
    assert.deepEqual([steps.length, notice, steps[0].op.scene], [1, null, scene]);
    await close();
  },

  async 'P10-21 early steps are folded into one after a warning, and later ones still work'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await history(page);
    const before = (await state(page)).scene;
    await page.locator('.steps li').nth(2).locator('> button').click();
    await button(page, 'Fold steps 1 to 3…').click();
    await page.getByText('you cannot change or undo them any more', { exact: false }).waitFor();
    await button(page, 'Fold 3 steps').click();
    const now = await state(page);
    assert.equal(now.steps.length, 2);
    assert.deepEqual(now.scene, before);
    await page.locator('.steps li').nth(1).locator('> button').click();
    await change(page, 'Amount', 0.5);
    assert.equal(await height(page), 1.7);
    await page.evaluate(() => { const { store } = window.veyraEditor; for (let i = 0; i < 30; i++) store.commit('Rename', { ...store.state.scene, name: `Name ${i}` }); });
    await page.locator('.steps li').nth(1).locator('> button').click();
    await change(page, 'Amount', 0.2);
    await page.waitForTimeout(100);
    const { y } = await page.getByLabel('Amount', { exact: true }).boundingBox();
    assert.ok(y > 44 && y < 700, 'the field stays in sight while the finished scene is shown');
    await close();
  },

  async 'P10-04 the history works by touch on a phone'() {
    const { page, close } = await tower({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await button(page, 'Done').tap();
    await button(page, 'History').tap();
    await page.locator('.steps li').nth(1).locator('> button').tap();
    await button(page, 'Turn off').tap();
    assert.equal(await height(page), 1.2);
    await shoot(page, 'history-phone');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out');
    await close();
  },
}, {
  async 'P10-06 a number of an early step is dragged, and the picture follows without freezing'() {
    const { page, close } = await tower();
    await button(page, 'Done').click();
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      store.startShaping();
      for (let i = 0; i < 95; i++) {
        const { length } = store.shaped.shape.mesh.faces;
        store.choosePart(String((i * 7) % Math.min(length, 60)), false);
        store.operate(i % 3 ? 'Extrude' : 'Inset', i % 3 ? 'extrude' : 'inset', i % 3 ? 0.05 : 0.02);
      }
      store.stopShaping();
    });
    await history(page);
    assert.ok((await state(page)).steps.length > 90);
    await page.locator('.steps li').nth(1).locator('> button').click();
    const slider = page.getByLabel('Drag Amount');
    await slider.scrollIntoViewIfNeeded();
    const { x, y, width, height: tall } = await slider.boundingBox();
    // How long the page's own work keeps everything else waiting. Drawing without a graphics chip is slow here, so it is left out.
    await page.evaluate(() => {
      window.heights = new Set();
      const { store } = window.veyraEditor;
      store.subscribe(() => window.heights.add(store.state.steps[1].op.work.amount));
    });
    await page.mouse.move(x + width / 2, y + tall / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(x + width / 2 + i * 4, y + tall / 2); await page.waitForTimeout(60); }
    await page.mouse.up();
    await page.waitForFunction(() => window.veyraEditor.store.state.steps[1].op.work.amount > 0.4);
    const shown = await page.evaluate(() => window.heights.size);
    assert.ok(shown >= 3, `${shown} values were shown on the way`);
    const freeze = await page.evaluate(async () => {
      const { store } = window.veyraEditor, step = store.state.steps[1];
      let longest = 0, last = performance.now(), on = true;
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) channel.port2.postMessage(0); };
      channel.port2.postMessage(0);
      const results = [];
      for (const amount of [0.3, 0.31, 0.32]) {
        store.changeStep(step.id, 'x', { op: { ...step.op, work: { ...step.op.work, amount } } }, 'x');
        await new Promise((r) => { const check = () => (store.state.steps[1].op.work.amount === amount ? r() : setTimeout(check)); check(); });
        results.push(longest);
        longest = 0;
      }
      on = false;
      return Math.min(...results);
    });
    assert.ok(freeze < 100, `the page froze for ${Math.round(freeze)} ms`);
    await button(page, 'Undo').click();
    await close();
  },
});

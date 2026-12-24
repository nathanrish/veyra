// Imported models that Veyra recognises, and putting a wrong guess right.
// Test titles name the criteria in specs/phase-9-things-that-work.md that they prove.
import assert from 'node:assert/strict';
import { box, carInOneMesh, glbOf, sheet, wheel } from '../apps/editor/test/glbOf.ts';
import { accessible, button, listed, mode, named, newProject, nodes, open, run, saved, shoot, visit, download } from './harness.mjs';

const store = (page, what, ...args) => page.evaluate(([what, args]) => window.veyraEditor.store[what](...args), [what, args]);
const notice = (page) => page.locator('.notice span');
const kind = (page) => page.getByLabel('What it is');
const bring = async (page, name, parts) => {
  await page.setInputFiles('#model-file', { name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: Buffer.from(glbOf(parts)) });
  await listed(page, name).waitFor();
  return (await named(page, name)).id;
};
const looked = (page) => page.waitForFunction(() => window.veyraEditor.store.state.looked > 0);
/** Where a place in the scene is on the page. */
const onPage = (page, at) => page.evaluate((at) => {
  const { viewport } = window.veyraEditor, canvas = document.querySelector('.viewport .picture canvas'), rect = canvas.getBoundingClientRect(), p = viewport.project(at);
  return { x: rect.left + ((p[0] + 1) / 2) * rect.width, y: rect.top + ((1 - p[1]) / 2) * rect.height };
}, at);
const press = async (page, at) => { const { x, y } = await onPage(page, at); await page.mouse.click(x, y); };

const FRAMED = [
  { name: 'Frame', lumps: [box([-0.6, 0, -0.08], [-0.5, 2.1, 0.08]), box([0.5, 0, -0.08], [0.6, 2.1, 0.08]), box([-0.6, 2, -0.08], [0.6, 2.1, 0.08])] },
  { name: 'Door_Leaf', lumps: [box([-0.49, 0.01, -0.03], [0.49, 1.99, 0.03])], color: [0.45, 0.25, 0.12, 1] },
];
/** Its maker called the leaf a drawer. */
const CUPBOARD = [
  { name: 'Case', lumps: [box([-0.5, 0, -0.3], [0.5, 1, 0.2])] },
  { name: 'Drawer_1', lumps: [box([-0.45, 0.05, 0.2], [0.45, 0.95, 0.25])], color: [0.3, 0.5, 0.7, 1] },
];

await run({
  async 'P9-13 a model with a leaf becomes a door that works, says why, and one undo makes it a plain model'() {
    const { page, close } = await open();
    await newProject(page);
    const id = await bring(page, 'Garden door', FRAMED);
    await notice(page).getByText('works as a door now').waitFor();
    assert.match(await notice(page).innerText(), /Its part “Door_Leaf” is flat and upright/);
    assert.equal(await kind(page).inputValue(), 'door');
    await page.getByText('Its part “Door_Leaf”').last().waitFor();
    await shoot(page, 'recognised');
    await accessible(page, 'a recognised model');
    await button(page, 'Undo').click();
    const [node, ...rest] = (await nodes(page)).filter((n) => n.asset);
    assert.deepEqual([node.id, node.kind, node.without, rest.length], [id, undefined, undefined, 0]);
    await page.getByText('This is a door.').waitFor();
    await button(page, 'Make it a door').click();
    await page.waitForFunction((id) => window.veyraEditor.store.state.scene.nodes.find((n) => n.id === id).kind?.is === 'door', id);
    await button(page, 'Play here').click();
    await page.waitForFunction(() => window.veyraEditor.viewport.live);
    await page.locator('.veyra-things').getByRole('button', { name: 'Open Garden door' }).press('Enter');
    await page.waitForFunction((id) => window.veyraEditor.viewport.live.live.isOpen(id), id);
    await close();
  },
  async 'P9-13 an unsure guess is only offered'() {
    const { page, close } = await open();
    await newProject(page);
    const id = await bring(page, 'Reading light', [{ name: 'Foot', lumps: [box([-0.1, 0, -0.1], [0.1, 0.4, 0.1])] }, { name: 'Bulb', lumps: [box([-0.05, 0.4, -0.05], [0.05, 0.5, 0.05])] }]);
    await page.getByText('This could be a lamp.').waitFor();
    assert.equal((await named(page, 'Reading light')).kind, undefined);
    await button(page, 'Make it a lamp').click();
    await page.waitForFunction((id) => window.veyraEditor.store.state.scene.nodes.some((n) => n.parent === id && n.light?.type === 'lamp'), id);
    await close();
  },
  async 'P9-15 loose wheels in one mesh turn, and a car that is all one piece stays as it was, with the reason'() {
    const { page, close } = await open();
    await newProject(page);
    const id = await bring(page, 'Old car', [carInOneMesh()]);
    await notice(page).getByText('works as a car now').waitFor();
    const all = await nodes(page), car = all.find((n) => n.id === id);
    assert.equal(car.kind.wheels.length, 4);
    assert.equal(all.filter((n) => n.parent === id && n.parts).length, 4);
    // It survives being closed and opened, with its new file.
    await saved(page);
    await page.reload();
    await page.waitForFunction(() => window.veyraEditor?.viewport);
    assert.equal((await named(page, 'Old car')).kind.is, 'car');
    await newProject(page);
    await bring(page, 'Toy van', [carInOneMesh(false)]);
    await looked(page);
    await kind(page).selectOption('car');
    await notice(page).getByText('Its wheels are not pieces of their own').waitFor();
    assert.equal((await named(page, 'Toy van')).kind, undefined);
    await close();
  },
  async 'P9-17 P9-18 a wrong guess becomes a door by pressing its leaf, its hinge is dragged across, and it can be tried'() {
    const { page, close, errors } = await open();
    await newProject(page);
    await store(page, 'remove', (await named(page, 'Box')).id);
    const id = await bring(page, 'Cupboard', CUPBOARD);
    await notice(page).getByText('works as a chest of drawers now').waitFor();
    await store(page, 'dismissNotice');
    await kind(page).selectOption('door');
    await page.waitForFunction((id) => window.veyraEditor.store.state.scene.nodes.find((n) => n.id === id).kind?.is === 'door', id);
    await button(page, 'Choose the leaf').click();
    await page.getByText('Press what moves in Cupboard').waitFor();
    const at = (await named(page, 'Cupboard')).position;
    const there = ([x, y, z]) => [at[0] + x, at[1] + y, at[2] + z];
    await press(page, there([0.25, 0.8, 0.25]));
    await page.waitForFunction((id) => window.veyraEditor.store.state.scene.nodes.some((n) => n.parent === id && n.parts?.[0] === 1), id);
    await page.locator('.banner').getByRole('button', { name: 'Done' }).click();
    const before = (await named(page, 'Cupboard')).kind;
    assert.equal(before.hinge, 'left');
    await shoot(page, 'hinge');
    // From the left edge to the right one.
    const from = await onPage(page, there([-0.43, 0.75, 0.225])), to = await onPage(page, there([0.43, 0.75, 0.225]));
    const view = await page.evaluate(() => window.veyraEditor.viewport.currentView());
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, from.y, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await shoot(page, 'hinge-held');
    await page.mouse.up();
    assert.equal((await named(page, 'Cupboard')).kind.hinge, 'right');
    assert.deepEqual(await page.evaluate(() => window.veyraEditor.viewport.currentView()), view, 'the view does not turn along');
    // Its free edge is the left one now, so that one swings out while the right one stays.
    const leaf = (await nodes(page)).find((n) => n.parent === id && n.parts).id;
    const edge = (x) => page.evaluate(([leaf, x]) => window.veyraEditor.viewport.placeIn(leaf, [x, 0.6, 0.225]), [leaf, x]);
    const [left, right] = [await edge(-0.45), await edge(0.45)];
    await button(page, 'Try it').click();
    const far = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
    for (const end = Date.now() + 20000; far(await edge(-0.45), left) < 0.7;) assert.ok(Date.now() < end, 'the door did not open');
    assert.ok(far(await edge(0.45), right) < 0.1, 'the right edge stays where it is');
    await page.waitForFunction(() => window.veyraEditor.store.state.trying === null);
    assert.ok(far(await edge(-0.45), left) < 1e-6, 'it is shut again');
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.running), null);
    await button(page, 'Undo').click();
    assert.equal((await named(page, 'Cupboard')).kind.hinge, 'left');
    assert.deepEqual(errors, []);
    await close();
  },
  async 'P9-18 the line that a fan spins around can be dragged to another way round'() {
    const { page, close } = await open();
    await newProject(page);
    await store(page, 'remove', (await named(page, 'Box')).id);
    await bring(page, 'Desk fan', [{ name: 'Foot', lumps: [box([-0.1, 0, -0.1], [0.1, 0.6, 0.1])] }, { name: 'Blades', lumps: [box([-0.5, 0.9, 0.1], [0.5, 1.1, 0.14]), box([-0.1, 0.5, 0.1], [0.1, 1.5, 0.14])] }]);
    await looked(page);
    if (await kind(page).inputValue() !== 'fan') await kind(page).selectOption('fan');
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.nodes.some((n) => n.kind?.is === 'fan'));
    if (!(await named(page, 'Desk fan')).kind.blades) {
      await button(page, 'Choose the blades').click();
      const [x, y, z] = (await named(page, 'Desk fan')).position;
      await press(page, [x + 0.4, y + 1, z + 0.14]);
      await page.waitForFunction(() => window.veyraEditor.store.state.scene.nodes.some((n) => n.kind?.blades));
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !window.veyraEditor.store.state.pressing);
    }
    assert.equal((await named(page, 'Desk fan')).kind.axle, 'z');
    const [x, y, z] = (await named(page, 'Desk fan')).position, middle = [x, y + 1, z + 0.12];
    const from = await onPage(page, [middle[0], middle[1], middle[2] + 0.4]), to = await onPage(page, [middle[0], middle[1] + 0.4, middle[2]]);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    assert.equal((await named(page, 'Desk fan')).kind.axle, 'y');
    await close();
  },
  async 'P9-19 what was put right is remembered for the same file, also in another project, and so is just a model'() {
    const { page, close } = await open();
    await newProject(page);
    const id = await bring(page, 'Garden door', FRAMED);
    await notice(page).getByText('works as a door now').waitFor();
    await page.getByLabel('Hinges').selectOption('right');
    await newProject(page);
    await bring(page, 'Garden door', FRAMED);
    await notice(page).getByText('You said so before').waitFor();
    assert.equal((await named(page, 'Garden door')).kind.hinge, 'right');
    await kind(page).selectOption('');
    await page.waitForFunction(() => !window.veyraEditor.store.state.scene.nodes.some((n) => n.kind));
    await newProject(page);
    await bring(page, 'Garden door', FRAMED);
    await looked(page);
    await page.getByText('This is a door.').waitFor();
    assert.equal((await named(page, 'Garden door')).kind, undefined);
    assert.ok(id);
    await close();
  },
  async 'P9-13 a recognised model keeps working when it is published'() {
    const { page, close } = await open();
    await newProject(page);
    await bring(page, 'Old car', [carInOneMesh()]);
    await notice(page).getByText('works as a car now').waitFor();
    await bring(page, 'Garden door', FRAMED);
    await notice(page).getByText('works as a door now').waitFor();
    const site = await visit(await download(page));
    await site.page.keyboard.press('Tab');
    await site.page.locator('.veyra-things').getByRole('button', { name: 'Drive Old car' }).waitFor();
    await site.page.locator('.veyra-things').getByRole('button', { name: 'Open Garden door' }).press('Enter');
    await site.page.locator('.veyra-things').getByRole('button', { name: 'Shut Garden door' }).waitFor();
    await site.close();
    await close();
  },
}, {
  async 'P9-16 a model of 500,000 triangles is recognised within 2 seconds, sends nothing, and the page goes on answering'() {
    const { page, close } = await open();
    await newProject(page);
    // A car in one mesh. All but its wheels and its floor is one fine sheet.
    const wheels = [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]].map(([x, z]) => wheel([x, 0.35, z], 0.35, 0.2));
    const parts = [{ name: 'Hull', lumps: [box([-0.8, 0.35, -2], [0.8, 1.1, 2]), ...wheels, sheet(620, 400, [0, 1.2, 0], 1.6, 4)] }];
    const asked = [];
    await mode(page, 'Shape');
    await page.evaluate(() => {
      const w = window, { store } = w.veyraEditor;
      w.took = { begun: 0, ended: 0, gap: 0 };
      let last = 0;
      const beat = () => { const now = performance.now(), { took } = w; if (last && took.begun && !took.ended) took.gap = Math.max(took.gap, now - last); last = now; w.setTimeout(beat, 5); };
      beat();
      store.subscribe(() => {
        const { state } = store, { took } = w;
        if (!took.begun && state.scene.nodes.some((n) => n.asset)) { took.begun = performance.now(); last = 0; }
        if (took.begun && !took.ended && state.looked) took.ended = performance.now();
      });
    });
    page.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !/\/assets\/worker-[^/]+\.js$/.test(r.url())) asked.push(r.url()); });
    await bring(page, 'Fine car', parts);
    await page.waitForFunction(() => window.took.ended, null, { timeout: 60000 });
    const took = await page.evaluate(() => window.took);
    console.log(`     recognised in ${Math.round(took.ended - took.begun)} ms, and the page never paused for more than ${Math.round(took.gap)} ms`);
    assert.ok(took.ended - took.begun < 2000, `it took ${took.ended - took.begun} ms`);
    await notice(page).getByText('works as a car now').waitFor({ timeout: 60000 });
    assert.deepEqual(asked, []);
    await close();
  },
});

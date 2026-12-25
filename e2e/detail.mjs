// Works on detailed shapes with Blender's engine in the built studio, in Chrome.
// Test titles name the criteria in specs/phase-15-the-engine-in-the-studio.md that they prove.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { accessible, browser, button, colours, download, light, listed, mode, named, newProject, nodes, open, ready, run, saved, shoot, visit } from './harness.mjs';

/** Waits until the engine has nothing left to do. */
const idle = (page) => page.waitForFunction(() => { const { working, engine } = window.veyraEditor.store.state; return working === null && engine.is !== 'fetching' && engine.is !== 'starting'; }, null, { timeout: 60000 });
const notice = (page) => page.evaluate(() => window.veyraEditor.store.state.notice?.text ?? null);
const undoLabel = (page) => page.evaluate(() => window.veyraEditor.store.state.undoLabel);
const count = (page) => page.evaluate(() => window.veyraEditor.store.detail?.count ?? null);
const store = (page, name, ...args) => page.evaluate(([name, args]) => window.veyraEditor.store[name](...args), [name, args]);
/** Lets the store work, and waits for the end of it. */
const work = async (page, name, ...args) => { await store(page, name, ...args); await idle(page); };
const add = (page, node) => page.evaluate((node) => window.veyraEditor.store.add(node), { position: [0, 0.5, 0], ...node });
const alone = (page) => page.evaluate(() => { const { store } = window.veyraEditor; for (const n of store.state.scene.nodes) if (n.name === 'Box') store.remove(n.id); });
/** Turns something into a detailed shape as the button does, and says yes to the download. */
async function detail(page, id) {
  await store(page, 'select', id);
  await store(page, 'addDetail', id);
  await store(page, 'answer', true);
  await page.waitForFunction(() => window.veyraEditor.store.detail || window.veyraEditor.store.state.notice, null, { timeout: 60000 });
  await idle(page);
  assert.equal(await notice(page), null);
}
/** A project with one detailed box, being edited. */
async function detailed(options, node = { name: 'Thing', shape: { type: 'box', color: '#3060d0' } }) {
  const opened = await open(options), { page } = opened;
  await newProject(page);
  await alone(page);
  const id = await add(page, node);
  await detail(page, id);
  return { ...opened, id };
}
/** Chooses the part of the shape being edited whose middle is nearest to a place. */
const choose = (page, mode, ...places) => page.evaluate(([mode, places]) => {
  const { store } = window.veyraEditor;
  store.setShapeMode(mode);
  store.choosePart(null, false);
  const { editable, shaped } = store, middles = editable.parts(mode).map((part) => [part, editable.middle({ mode, chosen: [part] }, shaped.scale)]);
  for (const at of places) store.choosePart(middles.map(([part, m]) => [part, Math.hypot(...m.map((v, i) => v - at[i]))]).sort((a, b) => a[1] - b[1])[0][0], true);
}, [mode, places]);
const corners = (page) => page.evaluate(() => {
  const { editable, shaped } = window.veyraEditor.store;
  return editable.parts('corner').map((c) => editable.middle({ mode: 'corner', chosen: [c] }, shaped.scale));
});
function same(a, b, what, within = 0.001) {
  assert.equal(a.length, b.length, `${what}: as many corners`);
  const left = [...b];
  for (const p of a) {
    const i = left.findIndex((q) => q.every((v, j) => Math.abs(v - p[j]) < within));
    assert.ok(i >= 0, `${what}: no corner at ${p}`);
    left.splice(i, 1);
  }
}
const size = async (page) => { const all = await corners(page); return [0, 1, 2].map((a) => Math.round((Math.max(...all.map((c) => c[a])) - Math.min(...all.map((c) => c[a]))) * 1000) / 1000); };
const assetOf = async (page, id) => (await nodes(page)).find((n) => n.id === id).asset;
/** The colours of the picture on a grid, without the tools that lie over it. */
const GRID = Array.from({ length: 1200 }, (_, i) => ({ x: 300 + (i % 40) * 14, y: 150 + Math.floor(i / 40) * 17 }));
const picture = async (page) => { await page.waitForTimeout(250); return colours(page, GRID); };
const different = (a, b, by = 12) => a.filter((c, i) => c.some((v, j) => Math.abs(v - b[i][j]) > by)).length;
/** Waits until everything is stored, also what the engine goes on from. */
const settled = async (page) => {
  await page.waitForFunction(() => { const { state, files } = window.veyraEditor.store; return state.scene.assets.every((a) => !a.id.startsWith('detail-') || files.has(`sources/${a.id.slice(7)}.blend`)); }, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  await saved(page);
};
const filesOf = (page) => page.evaluate(() => [...window.veyraEditor.store.files.keys()].sort());
/** Reads and changes what the browser has stored for a project. */
const inStorage = (page, change) => page.evaluate((change) => new Promise((done, fail) => {
  const asked = indexedDB.open('veyra');
  asked.onerror = () => fail(asked.error);
  asked.onsuccess = () => {
    const db = asked.result, names = [...db.objectStoreNames], tx = db.transaction(names, 'readwrite'), found = [];
    for (const name of names) tx.objectStore(name).openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const key = JSON.stringify(cursor.key);
      if (/models\/|sources\//.test(key)) { if (change === 'all' || (change === 'models' && key.includes('models/'))) cursor.delete(); else found.push(key.match(/(models|sources)\/[^"]+/)[0]); }
      cursor.continue();
    };
    tx.oncomplete = () => { db.close(); done(found.sort()); };
  };
}), change);
const engineOff = () => Object.defineProperty(globalThis, 'crossOriginIsolated', { value: false });
const throttled = async (page, megabytes) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: megabytes * 1e6, uploadThroughput: -1 });
  return () => cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
};

await run({
  async 'P15-01 P15-02 P15-03 the engine is fetched once, on request, with its progress, and can be called off'() {
    const { page, close } = await open();
    assert.equal(await page.evaluate(() => crossOriginIsolated), true);
    const asked = [];
    page.on('request', (r) => { if (/engine\/.*packed/.test(r.url())) asked.push(r.url()); });
    await newProject(page);
    await alone(page);
    const id = await add(page, { name: 'Thing', shape: { type: 'box' } });
    await page.waitForTimeout(300);
    assert.deepEqual(asked, []);
    await store(page, 'select', id);
    await button(page, 'Add detail').click();
    await page.getByRole('heading', { name: 'Get the engine for detailed shapes' }).waitFor();
    await accessible(page, 'the question');
    await shoot(page, 'detail-question');
    await button(page, 'Not now').click();
    await page.locator('.ask').waitFor({ state: 'detached' });
    assert.deepEqual([asked, (await named(page, 'Thing')).asset], [[], undefined]);

    const normal = await throttled(page, 2);
    await button(page, 'Add detail').click();
    await button(page, 'Get it').click();
    const bar = page.getByLabel('Download of the engine');
    await bar.waitFor();
    await page.waitForFunction(() => document.querySelector('.engine progress')?.value > 3);
    await page.getByText(/Getting the engine: \d+ of 50 MB/).waitFor();
    await page.getByLabel('Position X').fill('1.5');
    assert.equal((await named(page, 'Thing')).position[0], 1.5, 'work goes on');
    await accessible(page, 'the download');
    await shoot(page, 'detail-download');
    await button(page, 'Cancel').click();
    await bar.waitFor({ state: 'detached' });
    assert.deepEqual([await notice(page), (await named(page, 'Thing')).asset], [null, undefined]);
    await normal();

    await button(page, 'Add detail').click();
    await button(page, 'Get it').click();
    await page.waitForFunction(() => window.veyraEditor.store.detail, null, { timeout: 60000 });
    await saved(page);
    await page.reload();
    await ready(page);
    asked.length = 0;
    const plain = await add(page, { name: 'Other', shape: { type: 'cylinder' } });
    await page.context().setOffline(true);
    const began = Date.now();
    await store(page, 'select', plain);
    await button(page, 'Add detail').click();
    await page.waitForFunction(() => window.veyraEditor.store.detail, null, { timeout: 20000 });
    assert.ok(Date.now() - began < 10000, `ready after ${Date.now() - began} ms`);
    assert.deepEqual(asked, []);
    await page.context().setOffline(false);
    // The playground cannot even ask for it, and P15-15 looks into a published page.
    for (const file of await readdir('apps/playground/dist/assets')) if (file.endsWith('.js')) assert.ok(!(await readFile(`apps/playground/dist/assets/${file}`, 'utf8')).includes('veyra-engine'), file);
    await close();
  },

  async 'P15-04 without what it needs, the studio says why and everything else works'() {
    const why = async (prepare, message) => {
      const context = await browser.newContext({ viewport: { width: 1200, height: 760 } });
      await context.addInitScript(() => { localStorage['veyra-welcomed'] = 'yes'; });
      await prepare(context);
      const page = await context.newPage();
      await page.goto((await import('./harness.mjs')).url);
      await ready(page);
      await newProject(page);
      const { id } = await named(page, 'Box');
      await store(page, 'select', id);
      await button(page, 'Add detail').click();
      const get = button(page, 'Get it'), said = page.locator('.notice').getByText(message);
      await Promise.race([get.waitFor(), said.waitFor()]).catch(() => {});
      if (await get.count()) await get.click();
      await said.waitFor();
      await button(page, 'Edit shape').click();
      await choose(page, 'face', [0, 0.5, 0]);
      await button(page, 'Extrude').click();
      assert.equal((await named(page, 'Box')).shape.mesh.faces.length, 10);
      await context.close();
    };
    await why((c) => c.addInitScript(engineOff), /may not share memory between threads/);
    await why((c) => c.addInitScript(() => { delete globalThis.WebAssembly; }), /too old for detailed shapes/);
    await why((c) => c.route(/engine\.json/, (r) => r.fulfill({ status: 404, body: '' })), /answered 404/);
    await why((c) => c.route(/blender\.js\.packed/, (r) => r.abort()), /broke off/);
    await why((c) => c.route(/blender\.js\.packed/, async (r) => { const response = await r.fetch(), body = await response.body(); body[1000] ^= 1; await r.fulfill({ response, body }); }), /arrived damaged/);
    await why((c) => c.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 16) Chrome/150 Mobile Safari/537.36' })), /more memory than a phone/);
  },

  async 'P15-05 when the engine stops, every finished step is there and the work goes on'() {
    const { page, id, close } = await detailed();
    await work(page, 'operate', 'Bevel', 'bevel', 0.1);
    await choose(page, 'face', [0, 0.5, 0]);
    await work(page, 'operate', 'Extrude', 'extrude', 0.5);
    const before = [await corners(page), await assetOf(page, id), await undoLabel(page)];
    // It goes away in the middle of a step.
    await page.evaluate(() => { const { store } = window.veyraEditor; store.operate('Inset', 'inset', 0.05); setTimeout(() => store.breakEngine(), 0); });
    await page.getByText('The engine stopped and is starting again.').waitFor();
    const began = Date.now();
    await page.waitForFunction(() => window.veyraEditor.store.state.engine.is === 'ready', null, { timeout: 15000 });
    assert.deepEqual([await corners(page), await assetOf(page, id), await undoLabel(page)], before);
    await work(page, 'operate', 'Inset', 'inset', 0.05);
    assert.ok(Date.now() - began < 15000);
    assert.equal(await notice(page), null);
    assert.equal(await undoLabel(page), 'Inset Thing');
    assert.equal((await corners(page)).length, before[0].length + 4);
    await close();
  },

  async 'P15-06 the studio names its licence and the source of the engine that it runs'() {
    const { page, close } = await open();
    await page.keyboard.press('?');
    const { source } = JSON.parse(await readFile('engine/release.json', 'utf8'));
    assert.match(source, /^https:\/\/github\.com\/nathanrish\/veyra\/tree\/[0-9a-f]{40}\/engine$/);
    const link = page.getByRole('link', { name: 'the exact source of the engine it runs' });
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), source);
    await page.getByRole('link', { name: 'GNU General Public License, version 3' }).waitFor();
    await accessible(page, 'about');
    await close();
  },

  async 'P15-07 a shape with more detail looks the same, keeps what it was, and is one undo step'() {
    const { page, close } = await open();
    await newProject(page);
    await alone(page);
    const shapes = ['box', 'sphere', 'cylinder', 'plane'];
    let first = true;
    for (const type of shapes) {
      const id = await add(page, { name: type, position: [0, 0.6, 0], rotation: [20, 30, 0], scale: [1.5, 1, 1.2], shape: { type, color: '#30a060', roughness: 0.5 } });
      await store(page, 'select', null);
      const before = await picture(page);
      await detail(page, id);
      await store(page, 'stopShaping');
      const made = await named(page, type);
      assert.deepEqual([made.position, made.rotation, made.scale], [[0, 0.6, 0], [20, 30, 0], [1.5, 1, 1.2]]);
      await store(page, 'select', null);
      const after = await picture(page), off = different(before, after);
      assert.ok(off <= 12, `${type}: ${off} of ${GRID.length} places look different`);
      if (first) { // One undo step.
        await button(page, 'Undo').click();
        assert.equal((await named(page, type)).shape.type, type);
        await button(page, 'Redo').click();
        assert.ok((await named(page, type)).asset);
        first = false;
      }
      await store(page, 'remove', id);
    }
    // One with coloured faces and rules of its own, whose colour is animated.
    const id = await add(page, { name: 'Painted', shape: { type: 'box', color: '#d0d0d0' }, position: [0, 0.6, 0] });
    await store(page, 'select', id);
    await store(page, 'startShaping');
    await choose(page, 'face', [0, 0.5, 0]);
    await store(page, 'paintParts', '#e02020');
    await store(page, 'stopShaping');
    await store(page, 'select', null);
    const before = await picture(page);
    await page.evaluate((id) => {
      const { store } = window.veyraEditor;
      store.select(id);
      store.newTimeline();
      store.setValues({ node: id }, { color: '#2040ff' }, 'Colour Painted', 'color');
      store.setValues({ node: id }, { 'position.y': 0.6 }, 'Move Painted', 'position.y');
      store.openTimeline(null);
    }, id);
    await mode(page, 'Shape');
    await store(page, 'select', id);
    const tracks = () => page.evaluate((id) => window.veyraEditor.store.state.scene.timelines.flatMap((t) => t.tracks).filter((t) => t.node === id).map((t) => t.property).sort(), id);
    const had = await tracks();
    await button(page, 'Add detail').click();
    await page.getByText(/changes in “.+”. A detailed shape cannot do that/).waitFor();
    await accessible(page, 'the warning');
    await page.locator('.ask').getByRole('button', { name: 'Add detail' }).click();
    await page.waitForFunction(() => window.veyraEditor.store.detail);
    await idle(page);
    assert.ok(had.includes('color'));
    assert.deepEqual(await tracks(), had.filter((p) => p !== 'color'));
    await store(page, 'stopShaping');
    await store(page, 'select', null);
    const off = different(before, await picture(page));
    assert.ok(off <= 12, `painted: ${off} places look different`);
    await button(page, 'Undo').click();
    assert.deepEqual([(await named(page, 'Painted')).shape.type, await tracks()], ['box', had]);
    await close();
  },

  async 'P15-08 the usual tools do the same to a detailed shape as to a plain one'() {
    const { page, close } = await open();
    await newProject(page);
    await alone(page);
    const TOP = [0, 0.5, 0], SIDE = [0.75, 0, 0];
    const cases = [
      ['Extrude', 'face', [TOP], 'operate', 'extrude', 0.4], ['Push in', 'face', [TOP], 'operate', 'extrude', -0.3], ['Extrude two', 'face', [TOP, SIDE], 'operate', 'extrude', 0.3],
      ['Inset', 'face', [TOP], 'operate', 'inset', 0.2], ['Bevel an edge', 'edge', [[0.75, 0.5, 0]], 'operate', 'bevel', 0.1], ['Bevel all', 'edge', [], 'operate', 'bevel', 0.1],
      ['Round an edge', 'edge', [[0.75, 0.5, 0]], 'operate', 'round', 0.1], ['Delete', 'face', [TOP], 'operate', 'delete', 0],
      ['Move a corner', 'corner', [[0.75, 0.5, 0.5]], 'moveParts', { by: [0.2, 0.3, 0.1] }], ['Move an edge', 'edge', [[0.75, 0.5, 0]], 'moveParts', { by: [0, 0.3, 0] }],
      ['Turn', 'face', [TOP], 'moveParts', { turn: { around: [0, 1, 0], degrees: 30 } }], ['Resize', 'face', [TOP], 'moveParts', { size: { by: [0.5, 0.5, 0.5] } }],
      ['Place', 'face', [TOP], 'placeParts', 1, 0.9],
    ];
    for (const [what, mode, places, how, ...args] of cases) {
      const made = [];
      for (const kind of ['plain', 'detailed']) {
        const id = await add(page, { name: kind, shape: { type: 'box' }, scale: [1.5, 1, 1] });
        if (kind === 'plain') { await store(page, 'select', id); await store(page, 'startShaping'); } else await detail(page, id);
        await choose(page, mode, ...places);
        await work(page, how, ...(how === 'placeParts' ? args : [what, ...args]));
        assert.equal(await notice(page), null, what);
        made.push(await corners(page));
        if (what === 'Delete') { await work(page, 'operate', 'Fill holes in', 'fill', 0); made[made.length - 1].push([await page.evaluate(() => window.veyraEditor.store.editable.count('face')), 0, 0]); }
        await store(page, 'remove', id);
      }
      // Both round with three strips, Blender's along an exact circle.
      same(made[0], made[1], what, what.startsWith('Round') ? 0.02 : 0.001);
    }
    // What it cannot do is said, and changes nothing.
    const id = await add(page, { name: 'Thing', shape: { type: 'box' } });
    await detail(page, id);
    const was = await undoLabel(page);
    await work(page, 'chooseAllParts');
    await work(page, 'operate', 'Delete faces of', 'delete', 0);
    assert.match(await notice(page), /at least one face/);
    assert.equal(await undoLabel(page), was);
    await close();
  },

  async 'P15-08 P15-10 parts of a detailed shape are pressed, dragged and typed'() {
    const { page, close } = await detailed();
    await work(page, 'rework', 'Divide', { do: 'divide' });
    assert.deepEqual(await count(page), { face: 24, edge: 48, corner: 26 });
    const chosen = () => page.evaluate(() => window.veyraEditor.store.state.shaping.chosen);
    const partNear = (mode, at) => page.evaluate(([mode, at]) => {
      const { editable, shaped } = window.veyraEditor.store;
      return editable.parts(mode).map((p) => [p, Math.hypot(...editable.middle({ mode, chosen: [p] }, shaped.scale).map((v, i) => v - at[i]))]).sort((a, b) => a[1] - b[1])[0][0];
    }, [mode, at]);
    const press = async (part, options) => { await page.waitForTimeout(80); const at = await page.evaluate((p) => window.veyraEditor.viewport.partPosition(p), part); await page.mouse.click(at.x, at.y, options); return at; };
    const top = await partNear('face', [0.25, 0.5, 0.25]), beside = await partNear('face', [-0.25, 0.5, 0.25]);
    await press(top);
    assert.deepEqual(await chosen(), [top]);
    await page.keyboard.down('Shift'); await press(beside); await page.keyboard.up('Shift');
    assert.deepEqual(await chosen(), [top, beside]);
    await page.getByText('2 of 24 faces chosen').waitFor();
    await accessible(page, 'a detailed shape');
    await shoot(page, 'detail-faces');
    await button(page, 'Edges').click();
    const edge = await partNear('edge', [0.5, 0.5, 0.25]);
    await press(edge);
    assert.deepEqual(await chosen(), [edge]);
    await shoot(page, 'detail-edge');
    await button(page, 'Corners').click();
    const corner = await partNear('corner', [0, 0.5, 0]);
    const at = await press(corner);
    assert.deepEqual(await chosen(), [corner]);
    // Pulled by the arrow that goes up. The shape follows while it lasts.
    await page.mouse.move(at.x, at.y - 50); await page.mouse.down(); await page.mouse.move(at.x, at.y - 120, { steps: 5 });
    await shoot(page, 'detail-drag');
    await page.mouse.up();
    await idle(page);
    const [, tall] = await size(page);
    assert.ok(tall > 1.1, `now ${tall} tall`);
    assert.equal(await undoLabel(page), 'Move part of Thing');
    await page.getByLabel('Middle Y').fill('0.9');
    await idle(page);
    assert.equal((await size(page))[1], 1.4);
    // Off the shape chooses nothing.
    await page.mouse.click(at.x + 260, at.y - 160);
    assert.deepEqual(await chosen(), []);
    await close();
  },

  async 'P15-11 P15-15 the surface is changed for the whole shape or some faces, and visitors see it without the source'() {
    const { page, close } = await detailed();
    await button(page, 'Done').click();
    await mode(page, 'Look');
    const at = async (place) => page.evaluate((place) => {
      const { viewport, store } = window.veyraEditor, o = viewport.objectOf(store.state.scene.nodes.find((n) => n.name === 'Thing').id);
      return viewport.onPage(o.localToWorld(o.position.clone().set(...place)));
    }, place);
    const top = await at([0.2, 0.5, 0.2]), front = await at([0, 0, 0.5]);
    const seen = async () => { await store(page, 'select', null); const c = await colours(page, [top, front]); await store(page, 'select', (await named(page, 'Thing')).id); return c; };
    const greenest = ([r, g, b]) => g > r + 20 && g > b + 20, reddest = ([r, g, b]) => r > g + 20 && r > b + 20;
    await page.getByLabel('Colour', { exact: true }).fill('#20c040');
    await idle(page);
    assert.ok((await seen()).every(greenest), JSON.stringify(await seen()));
    await mode(page, 'Shape');
    await button(page, 'Edit shape').click();
    await choose(page, 'face', [0, 0.5, 0]);
    await page.getByLabel('Colour', { exact: true }).fill('#d02020');
    await idle(page);
    await button(page, 'Done').click();
    let [above, ahead] = await seen();
    assert.ok(reddest(above) && greenest(ahead), JSON.stringify([above, ahead]));
    await mode(page, 'Look');
    await button(page, 'Neon').click();
    await idle(page);
    const { look } = await page.evaluate(() => { const { store } = window.veyraEditor; return { look: store.lookOf(store.state.scene.nodes.find((n) => n.name === 'Thing')) }; });
    assert.deepEqual([look.color, look.glow, look.metalness], ['#20c040', 0.8, 0]);
    const glowing = await seen();
    assert.ok(light(glowing[1]) > light(ahead), 'it glows');
    await shoot(page, 'detail-look');

    const site = await download(page);
    const asset = `models/${(await named(page, 'Thing')).asset.slice(7)}.glb`;
    assert.ok([...site.keys()].some((f) => f.endsWith(asset)), [...site.keys()].join());
    for (const [name, bytes] of site) {
      const text = Buffer.from(bytes).toString('latin1');
      assert.ok(!/\.blend/.test(name) && !/BLENDER|\.blend\b|Colour Thing|engine_session|shape_work/.test(text), name);
    }
    const visitor = await visit(site);
    await visitor.page.waitForTimeout(300);
    const box = visitor.page.viewportSize(), grid = Array.from({ length: 400 }, (_, i) => ({ x: Math.floor(((i % 20) + 0.5) * box.width / 20), y: Math.floor((Math.floor(i / 20) + 0.5) * box.height / 20) }));
    const all = await colours(visitor.page, grid);
    assert.ok(all.some(greenest) && all.some(reddest), 'both colours are on the page');
    await visitor.close();
    await close();
  },

  async 'P15-12 undo and redo go through steps of every kind in one order'() {
    const { page, id, close } = await detailed();
    const state = async () => JSON.stringify([await assetOf(page, id), (await named(page, 'Thing')).position, (await named(page, 'Floor')).shape.color]);
    const look = () => page.evaluate(async (id) => {
      const { store } = window.veyraEditor, { files } = store, node = store.state.scene.nodes.find((n) => n.id === id);
      const bytes = files.get(`models/${node.asset.slice(7)}.glb`);
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join();
    }, id);
    const states = [await state()], looks = [await look()];
    const floor = (await named(page, 'Floor')).id;
    for (let i = 0; i < 5; i++) {
      await store(page, 'chooseAllParts');
      if (i % 2) await choose(page, 'face', [0, 5, 0]);
      const step = [['operate', 'Bevel', 'bevel', 0.05], ['paintParts', '#ff0000'], ['rework', 'Smooth', { do: 'smooth' }], ['operate', 'Extrude', 'extrude', 0.3], ['changeLook', 'Colour', { color: '#00aa00' }]][i];
      await work(page, ...step);
      assert.equal(await notice(page), null, step[1]);
      states.push(await state()); looks.push(await look());
      await store(page, 'change', ...(i % 2 ? [floor, 'Colour Floor', { shape: { type: 'plane', color: `#80${i}0${i}0` } }] : [id, 'Move Thing', { position: [i + 1, 0.5, 0] }]));
      states.push(await state()); looks.push(await look());
    }
    assert.equal(new Set(states).size, 11);
    for (let i = 9; i >= 0; i--) { await button(page, 'Undo').click(); assert.deepEqual([await state(), await look()], [states[i], looks[i]], `undo to ${i}`); }
    for (let i = 1; i <= 10; i++) { await button(page, 'Redo').click(); assert.deepEqual([await state(), await look()], [states[i], looks[i]], `redo to ${i}`); }
    // The parts are at hand again after an undo, and the next step works on them.
    await button(page, 'Undo').click(); await button(page, 'Undo').click();
    await page.waitForFunction(() => window.veyraEditor.store.detail);
    await work(page, 'operate', 'Inset', 'inset', 0.05);
    assert.equal(await undoLabel(page), 'Inset Thing');
    // Undo while a step is being done takes back only that step.
    const held = await state();
    await page.evaluate(() => { const { store } = window.veyraEditor; store.operate('Extrude', 'extrude', 0.2); store.undo(); });
    await idle(page);
    assert.deepEqual([await state(), await undoLabel(page)], [held, 'Inset Thing']);
    await close();
  },

  async 'P15-13 a saved shape opens and is edited further, also from a project file, and is seen without the engine'() {
    const { page, id, close } = await detailed();
    await work(page, 'operate', 'Bevel', 'bevel', 0.1);
    await button(page, 'Done').click();
    await saved(page);
    await settled(page);
    const asset = await assetOf(page, id);
    const further = async (page) => {
      await listed(page, 'Thing').click();
      await button(page, 'Edit shape').click();
      const get = button(page, 'Get it');
      await Promise.race([get.waitFor({ timeout: 60000 }).then(() => get.click()), page.waitForFunction(() => window.veyraEditor.store.detail, null, { timeout: 60000 })]);
      await page.waitForFunction(() => window.veyraEditor.store.detail, null, { timeout: 60000 });
      await choose(page, 'face', [0, 0.5, 0]);
      await work(page, 'operate', 'Extrude', 'extrude', 0.5);
      assert.equal(await notice(page), null);
      assert.equal((await size(page))[1], 1.5);
    };
    await page.reload();
    await ready(page);
    assert.equal(await assetOf(page, id), asset);
    await further(page);
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]), buffer = await readFile(await file.path());
    await close();
    const packed = Object.keys(unzipSync(buffer));
    assert.ok(packed.some((f) => /models\/.*\.glb$/.test(f)) && packed.some((f) => /sources\/.*\.blend$/.test(f)), packed.join());

    const openFile = async (page) => { await button(page, 'Projects').click(); await page.locator('#project-file').setInputFiles({ name: 'Thing.veyra.zip', mimeType: 'application/zip', buffer }); await page.waitForFunction(() => window.veyraEditor.store.state.scene.nodes.some((n) => n.name === 'Thing')); };
    const other = await open();
    await openFile(other.page);
    await listed(other.page, 'Thing').click();
    await button(other.page, 'Undo').isDisabled();
    await button(other.page, 'Edit shape').click();
    await button(other.page, 'Get it').click();
    await other.page.waitForFunction(() => window.veyraEditor.store.detail, null, { timeout: 60000 });
    assert.equal((await size(other.page))[1], 1.5);
    await other.close();

    const without = await browser.newContext({ viewport: { width: 1200, height: 760 } });
    await without.addInitScript(() => { localStorage['veyra-welcomed'] = 'yes'; });
    await without.addInitScript(engineOff);
    const poor = await without.newPage();
    await poor.goto((await import('./harness.mjs')).url);
    await ready(poor);
    await openFile(poor);
    assert.equal(await notice(poor), null);
    await button(poor, 'Play here').click();
    await poor.waitForFunction(() => window.veyraEditor.viewport.live);
    assert.equal(await poor.evaluate(() => { const { live } = window.veyraEditor.viewport; let n = 0; live.view.object(window.veyraEditor.store.state.scene.nodes.find((x) => x.name === 'Thing').id).traverse((o) => { if (o.isMesh) n++; }); return n > 0; }), true);
    await button(poor, 'Stop').click();
    await listed(poor, 'Thing').click();
    await button(poor, 'Edit shape').click();
    await poor.getByText(/may not share memory between threads/).waitFor();
    await without.close();
  },

  async 'P15-14 it is solid, falls, opens as a door and can be clicked'() {
    const { page, id, close } = await detailed(undefined, { name: 'Thing', shape: { type: 'box', color: '#3060d0' }, position: [0, 2, 0], body: 'falling' });
    await work(page, 'operate', 'Bevel', 'bevel', 0.1);
    await button(page, 'Done').click();
    assert.equal((await named(page, 'Thing')).body, 'falling');
    const ball = await add(page, { name: 'Ball', shape: { type: 'sphere' }, position: [0, 4, 0], body: 'falling' });
    await store(page, 'change', (await named(page, 'Floor')).id, 'Harden Floor', { body: 'solid' });
    const play = async () => { await button(page, 'Play here').click(); await page.waitForFunction(() => window.veyraEditor.viewport.live); };
    const y = (id) => page.evaluate((id) => { const { live } = window.veyraEditor.viewport; return live.view.object(id).getWorldPosition(live.view.target.clone()).y; }, id);
    const rest = async (id, from, to) => { for (const end = Date.now() + 15000; Date.now() < end; await page.waitForTimeout(100)) { const at = await y(id); if (at > from && at < to) { await page.waitForTimeout(400); if (Math.abs(await y(id) - at) < 0.02) return; } } assert.fail(`${id} is at ${await y(id)}`); };
    await play();
    await rest(id, 0.4, 0.6);
    await rest(ball, 1.3, 1.7);
    await button(page, 'Stop').click();
    // The same shape as the leaf of a door that a press opens.
    const door = await page.evaluate((thing) => {
      const { store } = window.veyraEditor, door = store.addThing('door', [0, 0, 0]);
      const leaf = store.state.scene.nodes.find((n) => n.parent === door && n.name === 'Leaf');
      store.change(leaf.id, 'Swap', { shape: undefined, asset: store.state.scene.nodes.find((n) => n.id === thing).asset });
      store.remove(thing);
      return { door, leaf: leaf.id };
    }, id);
    await play();
    const at = await page.evaluate((id) => { const { live } = window.veyraEditor.viewport, p = live.view.object(id).getWorldPosition(live.view.target.clone()).project(live.view.camera), box = live.canvas.getBoundingClientRect(); return { x: box.left + ((p.x + 1) / 2) * box.width, y: box.top + ((1 - p.y) / 2) * box.height }; }, door.leaf);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction((id) => window.veyraEditor.viewport.live.live.isOpen(id), door.door);
    await button(page, 'Stop').click();
    await close();
  },

  async 'P15-16 a shape that gets too large says by how much, and is simplified with one press'() {
    const { page, id, close } = await detailed();
    let steps = 0;
    for (; steps < 9 && !(await notice(page)); steps++) await work(page, 'rework', 'Divide', { do: 'divide' });
    assert.match(await notice(page), /[\d,]{7} triangles.*The most is/);
    const { face } = await count(page), asset = await assetOf(page, id);
    await shoot(page, 'detail-too-large');
    await button(page, 'Simplify to half').click();
    await idle(page);
    assert.notEqual(await assetOf(page, id), asset);
    const now = await page.evaluate(() => window.veyraEditor.store.detail.triangles);
    assert.ok(now < face * 2 * 0.55, `${now} triangles of ${face * 2}`);
    await close();
  },

  async 'P15-17 only what the history needs stays in storage, and an author short of space is told what takes it'() {
    const { page, id, close } = await detailed();
    for (let i = 0; i < 23; i++) await work(page, 'moveParts', 'Move part of', { by: [0.01 * (i + 1), 0, 0] }).then(() => i || choose(page, 'face', [0.5, 0, 0]));
    await settled(page);
    const kept = await inStorage(page), models = kept.filter((f) => f.startsWith('models/'));
    const now = `models/${(await assetOf(page, id)).slice(7)}.glb`;
    assert.ok(models.includes(now) && models.length >= 2 && models.length <= 4, `kept: ${kept.join()}`);
    assert.ok(kept.includes(now.replace('models', 'sources').replace('.glb', '.blend')));
    await store(page, 'remove', id);
    await settled(page);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); };
      window.putBack = () => { IDBObjectStore.prototype.put = put; };
    });
    await add(page, { name: 'One more', shape: { type: 'box' } });
    await page.getByText(/no space left for Veyra. This project's models take \d+ MB and the files to go on editing detailed shapes \d+ MB/).waitFor();
    await close();
  },

  async 'P15-27 a missing result is worked out again, and without the engine an outline stands in for it'() {
    const { page, id, context, close } = await detailed();
    await work(page, 'operate', 'Bevel', 'bevel', 0.1);
    await choose(page, 'face', [0, 0.5, 0]);
    await work(page, 'operate', 'Extrude', 'extrude', 0.5);
    await button(page, 'Done').click();
    await settled(page);
    const asset = await assetOf(page, id);
    const standsIn = (page) => page.evaluate((id) => { let lines = 0, meshes = 0; window.veyraEditor.viewport.objectOf(id).traverse((o) => { if (o.isLineSegments) lines++; else if (o.isMesh) meshes++; }); return lines > 0 && meshes === 0; }, id);
    const back = async (page) => {
      await page.waitForFunction((id) => { let n = 0; window.veyraEditor.viewport?.objectOf(id).traverse((o) => { if (o.isMesh) n++; }); return n > 0; }, id, { timeout: 60000 });
      await idle(page);
      assert.equal(await assetOf(page, id), asset);
      await listed(page, 'Thing').click(); await button(page, 'Edit shape').click();
      await page.waitForFunction(() => window.veyraEditor.store.detail);
      assert.equal((await size(page))[1], 1.5);
      await button(page, 'Done').click();
      await settled(page);
    };
    for (const gone of ['models', 'all']) {
      await inStorage(page, gone);
      await page.reload(); await ready(page);
      await back(page);
      assert.equal(await notice(page), null);
      assert.ok((await inStorage(page)).some((f) => f.startsWith('models/')), 'and stored again');
    }
    await inStorage(page, 'all');
    const poor = await context.newPage();
    await poor.addInitScript(engineOff);
    await poor.goto(page.url());
    await ready(poor);
    await poor.getByText(/Thing has to be worked out again, which this browser cannot do/).waitFor();
    assert.equal(await standsIn(poor), true);
    await shoot(poor, 'detail-outline');
    await store(poor, 'change', id, 'Move Thing', { position: [1, 0.5, 0] });
    await poor.waitForTimeout(700); await saved(poor);
    await button(poor, 'Preview').click();
    await poor.getByText(/Thing still has to be worked out/).waitFor();
    await poor.close();
    await page.reload(); await ready(page);
    await back(page);
    assert.equal((await named(page, 'Thing')).position[0], 1);
    // Simplifying never gives exactly the same twice, so that is said.
    await listed(page, 'Thing').click(); await button(page, 'Edit shape').click();
    await page.waitForFunction(() => window.veyraEditor.store.detail);
    await work(page, 'rework', 'Divide', { do: 'divide' });
    await work(page, 'rework', 'Simplify', { do: 'simplify', share: 0.5 });
    await button(page, 'Done').click();
    await settled(page);
    await inStorage(page, 'all');
    await page.reload(); await ready(page);
    await page.getByText(/Thing was worked out again. It may look slightly different/).waitFor({ timeout: 60000 });
    await close();
  },

  async 'P15-28 a shape comes over from another version and is edited there, and no version loses a file'() {
    const { page, id, close } = await detailed();
    await button(page, 'Done').click();
    await page.getByRole('button', { name: 'History' }).click();
    await button(page, 'New version').click();
    await store(page, 'startShaping');
    await page.waitForFunction(() => window.veyraEditor.store.detail);
    await work(page, 'operate', 'Bevel', 'bevel', 0.1);
    const there = await assetOf(page, id);
    await store(page, 'stopShaping');
    const openVersion = (name) => page.locator('.versions .item > button:first-child').filter({ hasText: name }).click();
    await openVersion('Original');
    assert.notEqual(await assetOf(page, id), there);
    await button(page, 'Compare with Version 2').click();
    await button(page, 'Bring changes in').click();
    assert.equal(await assetOf(page, id), there);
    await store(page, 'select', id);
    await store(page, 'startShaping');
    await page.waitForFunction(() => window.veyraEditor.store.detail);
    await choose(page, 'face', [0, 0.5, 0]);
    await work(page, 'operate', 'Extrude', 'extrude', 0.5);
    assert.equal(await notice(page), null);
    assert.equal((await size(page))[1], 1.5);
    await store(page, 'stopShaping');
    await settled(page);
    await page.reload(); await ready(page);
    await page.getByRole('button', { name: 'History' }).click();
    await openVersion('Version 2');
    assert.equal(await assetOf(page, id), there);
    assert.ok((await filesOf(page)).includes(`models/${there.slice(7)}.glb`));
    await page.waitForTimeout(300);
    assert.equal(await notice(page), null);
    await close();
  },
}, {
  async 'P15-09 P15-10 fifty thousand faces: edits are quick, nothing freezes, and choosing follows the pointer'() {
    const { page, close } = await detailed(undefined, { name: 'Thing', shape: { type: 'box', color: '#3060d0' } });
    await choose(page, 'face', [0, 0.5, 0]);
    for (let i = 0; i < 2; i++) await work(page, 'operate', 'Extrude', 'extrude', 0.2);
    await choose(page, 'face', [0, -0.5, 0], [0, 0.9, 0]);
    await work(page, 'operate', 'Delete faces of', 'delete', 0); // Twelve faces are left.
    for (let i = 0; i < 6; i++) await work(page, 'rework', 'Divide', { do: 'divide' });
    const { face } = await count(page);
    console.log(`     ${face} faces`);
    assert.ok(face > 40000 && face < 60000, `${face} faces`);
    // This machine has no graphics chip, and drawing with its processor takes longer than everything else together. So nothing
    // is drawn while the edits are timed. All else is as it is for an author.
    await page.evaluate(() => {
      const gl = WebGL2RenderingContext.prototype;
      window.drawing = { drawElements: gl.drawElements, drawArrays: gl.drawArrays, drawArraysInstanced: gl.drawArraysInstanced };
      for (const name of Object.keys(window.drawing)) gl[name] = () => {};
    });
    const times = [];
    await store(page, 'setShapeMode', 'edge');
    for (let i = 0; i < 10; i++) {
      await page.evaluate((i) => { const { store } = window.veyraEditor; store.setShapeMode('edge'); store.choosePart(String(1000 + i * 3000), false); }, i);
      await page.waitForTimeout(300);
      times.push(await page.evaluate(() => new Promise((done) => {
        const { store } = window.veyraEditor, began = performance.now(), long = [];
        const watch = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration); });
        watch.observe({ type: 'longtask' });
        store.operate('Bevel', 'bevel', 0.001);
        const stop = store.subscribe(() => { if (store.state.working !== null) return; stop(); requestAnimationFrame(() => setTimeout(() => { const took = performance.now() - began; setTimeout(() => { watch.disconnect(); done({ took, longest: Math.max(0, ...long) }); }, 100); })); });
      })));
    }
    const middle = (all) => all.sort((a, b) => a - b)[Math.floor(all.length / 2)];
    console.log(`     edits: ${times.map((t) => Math.round(t.took)).join()} ms; longest pauses: ${times.map((t) => Math.round(t.longest)).join()} ms`);
    assert.ok(middle(times.map((t) => t.took)) < 500);
    assert.ok(middle(times.map((t) => t.longest)) < 100);
    await page.evaluate(() => Object.assign(WebGL2RenderingContext.prototype, window.drawing));
    const pauses = [];
    await store(page, 'setShapeMode', 'face');
    await store(page, 'choosePart', null, false);
    for (let i = 0; i < 20; i++) {
      const at = { x: 480 + i * 9, y: 380 + (i % 5) * 12 };
      await page.mouse.move(at.x, at.y);
      pauses.push(await page.evaluate(({ x, y }) => { const { viewport } = window.veyraEditor, began = performance.now(); viewport.partUnder(x, y); return performance.now() - began; }, at));
    }
    console.log(`     finding the part under the pointer: ${Math.round(middle(pauses) * 10) / 10} ms`);
    assert.ok(middle(pauses) < 16);
    const at = { x: 560, y: 400 };
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(200);
    const under = await page.evaluate(({ x, y }) => window.veyraEditor.viewport.partUnder(x, y), at);
    assert.equal(await page.evaluate(() => window.veyraEditor.viewport.pointedAt), under);
    await page.mouse.click(at.x, at.y);
    assert.deepEqual(await page.evaluate(() => window.veyraEditor.store.state.shaping.chosen), [under]);
    await shoot(page, 'detail-large');
    await close();
  },
});

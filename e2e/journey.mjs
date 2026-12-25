// Drives the built studio in Chrome: placing cameras, ordering them into a journey, and seeing it as a visitor does.
// Test titles name the criteria in specs/phase-6-the-loop.md that they prove.
import assert from 'node:assert/strict';
import { accessible, browser, button, download, named, newProject, open, run, saved, shoot, visit, mode } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const cameras = (page) => page.getByRole('list', { name: 'Cameras' }).getByRole('button');
const where = (page, id) => page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), id);
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not within ${within} of ${b}`);

const decoder = await (await browser.newContext()).newPage();
/** The colour in the middle of a picture, by name, or some way above it: 1 is the upper edge. */
async function middle(locator, above = 0) {
  const png = (await locator.screenshot()).toString('base64');
  const [r, g, b] = await decoder.evaluate(async ([png, above]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = new OffscreenCanvas(1, 1).getContext('2d');
    canvas.drawImage(image, -Math.floor(image.width / 2), -Math.floor((image.height / 2) * (1 - above)));
    return [...canvas.getImageData(0, 0, 1, 1).data];
  }, [png, above]);
  if (r > 1.6 * g && r > 1.6 * b) return 'red';
  if (g > 1.6 * r && g > 1.6 * b) return 'green';
  if (b > 1.6 * r && b > 1.6 * g) return 'blue';
  return `${r},${g},${b}`;
}
/** Drawing without a graphics chip runs in slow motion on a busy machine, so waiting is generous. */
async function shows(page, colour, what, within = 15000) {
  const picture = page.locator('.veyra-scene canvas');
  const end = Date.now() + within;
  let seen;
  do { seen = await middle(picture); if (seen === colour) return; await page.waitForTimeout(60); } while (Date.now() < end);
  assert.equal(seen, colour, what);
}

/** Three coloured blocks far apart, and a camera in front of each. */
const block = (id, x, color) => ({ id, name: id, parent: null, position: [x, 1, 0], rotation: [0, 0, 0], scale: [2, 2, 2], visible: true, shape: { type: 'box', color, opacity: 1 } });
const BLOCKS = [block('Red', -8, '#ff0000'), block('Green', 0, '#00cc00'), block('Blue', 8, '#0000ff')];
const CAMERAS = BLOCKS.map(({ name, position: [x] }, i) => ({ id: `camera-${i + 1}`, name: `${name} camera`, position: [x, 1.5, 7], target: [x, 1, 0], fov: 40 }));
const stop = (n, next, seconds = 0) => ({ camera: `camera-${n}`, arrive: { seconds, ease: 'inOut' }, next });

async function studio(extra = {}, options) {
  const opened = await open(options);
  await newProject(opened.page);
  await opened.page.evaluate(([nodes, cameras, extra]) => {
    const { store } = window.veyraEditor;
    const { scene } = store.state;
    store.commit('Set up', { ...scene, nodes: [...scene.nodes.filter((n) => n.light), ...nodes], cameras, ...extra });
  }, [BLOCKS, CAMERAS, extra]);
  return opened;
}
const preview = async (page) => { await button(page, 'Preview').click(); await page.locator('.preview canvas').waitFor(); };
const back = (page) => button(page, 'Back to editing').click();

await run({
  async 'P6-13 a camera keeps the present view, shows where it stands, and is named, moved, copied and deleted'() {
    const { page, close } = await open();
    await newProject(page);
    const box = await named(page, 'Box');
    const stage = await page.locator('.viewport canvas').boundingBox();
    const [x, y] = [stage.x + stage.width / 2, stage.y + stage.height * 0.8];
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 180, y - 40, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(200);
    const seen = await where(page, box.id);
    await button(page, 'Camera').click();
    assert.equal(await cameras(page).count(), 1);
    await button(page, 'Look through').click();
    await page.getByText('Looking through Camera 1').waitFor();
    await page.waitForTimeout(150);
    const through = await where(page, box.id);
    near(through.x, seen.x, 1, 'the box across'); near(through.y, seen.y, 1, 'the box down');
    await button(page, 'Look through').click();

    await page.getByLabel('Name', { exact: true }).fill('Wide');
    assert.equal(await cameras(page).textContent(), 'Wide');
    await page.getByLabel('Position X').fill('2'); await page.getByLabel('Position Y').fill('1'); await page.getByLabel('Position Z').fill('1');
    await page.waitForTimeout(150);
    await shoot(page, 'camera-panel');
    await accessible(page, 'a camera');

    // Its picture in the scene can be tapped, and dragged by the handles.
    await page.evaluate(() => window.veyraEditor.store.select(null));
    const marker = await where(page, 'camera-1');
    await page.mouse.click(marker.x, marker.y);
    await page.getByLabel('Looks at').waitFor();
    await page.waitForTimeout(100);
    await page.mouse.move(marker.x, marker.y - 45); // The arrow that goes up.
    await page.mouse.down(); await page.mouse.move(marker.x, marker.y - 100, { steps: 5 }); await page.mouse.up();
    const [moved] = (await scene(page)).cameras;
    assert.ok(moved.position[1] > 1.2, `moved to ${moved.position}`);
    assert.deepEqual([moved.position[0], moved.position[2]], [2, 1]);

    await button(page, 'Duplicate').click();
    assert.deepEqual(await cameras(page).allTextContents(), ['Wide', 'Wide copy']);
    await page.keyboard.press('Delete');
    assert.deepEqual(await cameras(page).allTextContents(), ['Wide']);
    await button(page, 'Undo').click();
    assert.equal(await cameras(page).count(), 2);
    await saved(page);
    await page.reload();
    await cameras(page).nth(1).waitFor();
    await close();
  },

  async 'P6-14 a camera keeps a thing in view while the thing moves'() {
    const { page, close } = await studio();
    await cameras(page).filter({ hasText: 'Green' }).click();
    await page.getByLabel('Looks at').selectOption('Red');
    await button(page, 'Look through').click();
    const stage = await page.locator('.viewport canvas').boundingBox();
    for (const position of [[-8, 1, 0], [5, 3, -4], [0, -2, 0]]) {
      await page.evaluate((position) => window.veyraEditor.store.change('Red', 'Move', { position }), position);
      await page.waitForTimeout(100);
      const at = await where(page, 'Red');
      near(at.x, stage.x + stage.width / 2, 1.5, 'across'); near(at.y, stage.y + stage.height / 2, 1.5, 'down');
    }
    // The same while an animation carries it, as a visitor sees it.
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const { scene } = store.state;
      store.commit('Move it', { ...scene, nodes: scene.nodes.map((n) => (n.id === 'Red' ? { ...n, position: [-3, 1, 4] } : n)),
        timelines: [{ id: 'go', duration: 2, loop: true, tracks: [{ node: 'Red', property: 'position.x', keys: [{ t: 0, v: -8, ease: 'linear' }, { t: 1, v: 8, ease: 'linear' }, { t: 2, v: -8, ease: 'linear' }] }] }],
        interactions: [{ when: { event: 'load' }, do: [{ action: 'play', timeline: 'go' }] }] });
      store.addStop('camera-2');
    });
    await preview(page);
    await shows(page, 'red', 'at first');
    for (let i = 0; i < 6; i++) { await page.waitForTimeout(150); assert.equal(await middle(page.locator('.preview canvas')), 'red'); }
    await close();
  },

  async 'P6-15 P6-16 P6-18 a journey is put in order, played from any stop, and is the same when published'() {
    const { page, close } = await studio();
    await button(page, 'Journey').click();
    for (let i = 0; i < 3; i++) await button(page, 'Add a stop').click();
    assert.deepEqual((await scene(page)).journey.map((s) => s.camera), ['camera-1', 'camera-2', 'camera-3']);
    await page.getByText('The view stays here.').waitFor();
    await button(page, 'Move stop 3 up').click(); // Red, blue, green.
    await page.getByLabel('Stop 1 waits seconds').fill('0.4');
    await page.getByLabel('Stop 2 arrives by').selectOption('cut');
    await page.getByLabel('Stop 2 goes on').selectOption('tap');
    await page.getByLabel('Stop 3 move seconds').fill('0.5');
    await page.getByLabel('Stop 3 pace').selectOption('out');
    await shoot(page, 'journey-panel');
    await accessible(page, 'the journey');
    assert.deepEqual((await scene(page)).journey, [
      { camera: 'camera-1', arrive: { seconds: 1.5, ease: 'inOut' }, next: { event: 'after', seconds: 0.4 } },
      { camera: 'camera-3', arrive: { seconds: 0, ease: 'inOut' }, next: { event: 'tap' } },
      { camera: 'camera-2', arrive: { seconds: 0.5, ease: 'out' }, next: { event: 'after', seconds: 2 } },
    ]);

    const goes = async (page, act) => {
      await shows(page, 'blue', 'after the first wait');
      await page.waitForTimeout(400);
      await shows(page, 'blue', 'until somebody clicks');
      await act();
      await shows(page, 'green', 'after the click');
      await page.waitForTimeout(700);
      await shows(page, 'green', 'the last stop stays');
    };
    await preview(page);
    await goes(page, () => page.locator('.preview canvas').click({ position: { x: 300, y: 600 } }));
    await back(page);
    await button(page, 'Play from here').nth(2).click();
    await shows(page, 'green', 'from the third stop');
    await back(page);

    const site = await visit(await download(page));
    await goes(site.page, () => site.page.keyboard.press('Enter')); // The same, without a mouse.
    await site.close();
    await close();
  },

  async 'P6-16 a stop waits for a thing, a key, a counter or the page, as its author chose'() {
    const { page, close } = await studio({
      counters: [{ id: 'taps', name: 'Taps', start: 0, show: false }],
      interactions: [{ when: { event: 'click', node: 'Blue' }, do: [{ action: 'count', counter: 'taps', by: 1 }] }],
    });
    await page.evaluate(() => { const { store } = window.veyraEditor; for (const n of [1, 2, 3, 1]) store.addStop(`camera-${n}`); });
    await page.getByLabel('Stop 1 goes on').selectOption('click');
    await page.getByLabel('Stop 1 waits for a click on').selectOption('Red');
    await page.getByLabel('Stop 2 goes on').selectOption('key');
    await page.getByRole('button', { name: 'Space is pressed' }).click();
    await page.keyboard.press('n');
    await page.getByLabel('Stop 3 goes on').selectOption('counter');
    await page.getByLabel('Stop 3 counter value').fill('2');
    for (const n of [2, 3, 4]) await page.getByLabel(`Stop ${n} arrives by`).selectOption('cut');
    await preview(page);
    const canvas = page.locator('.preview canvas');
    await shows(page, 'red', 'first');
    await canvas.click({ position: { x: 600, y: 40 } });
    await shows(page, 'red', 'a click beside it does nothing');
    await canvas.click();
    await shows(page, 'green', 'the thing was clicked');
    await page.keyboard.press('m');
    await shows(page, 'green', 'the wrong key does nothing');
    await page.keyboard.press('n');
    await shows(page, 'blue', 'the key was pressed');
    await canvas.click();
    await page.waitForTimeout(150);
    await shows(page, 'blue', 'the counter is at 1');
    await canvas.click();
    await shows(page, 'red', 'the counter got there');
    await back(page);

    // Now the page leads, back as well as forth.
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const section = { heading: '', text: '', side: 'left' };
      store.setJourney('Follow the page', store.state.scene.journey.slice(0, 3).map((s) => ({ ...s, arrive: { seconds: 1, ease: 'inOut' }, next: { event: 'scroll' } })));
      store.commit('Add sections', { ...store.state.scene, page: { description: '', sections: [section, section, section] } });
    });
    await button(page, 'Play from here').nth(1).click();
    await shows(page, 'green', 'starts where the second stop is on the page');
    const site = async (share) => page.locator('.stage').evaluate((el, share) => el.scrollTo(0, share * (el.scrollHeight - el.clientHeight)), share);
    await site(1); await shows(page, 'blue', 'the bottom of the page');
    await site(0.5); await shows(page, 'green', 'half way back');
    await site(0); await shows(page, 'red', 'the top');
    await close();
  },

  async 'P6-18 P6-19 a journey opens a game, and a coin shows a camera for a while'() {
    const { page, close } = await studio({
      player: { node: 'Green', speed: 6, jump: 1, camera: 'fixed' },
      camera: { position: [0, 2, 12], target: [0, 1, 0], fov: 30 },
      journey: [stop(1, { event: 'after', seconds: 2 }), stop(3, { event: 'after', seconds: 60 })],
    });
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const { scene } = store.state;
      const thing = (id, position, scale, more) => ({ id, name: id, parent: null, rotation: [0, 0, 0], visible: true, position, scale, shape: { type: 'box', color: '#888888', opacity: 1 }, ...more });
      store.commit('Add a floor and a coin', { ...scene, nodes: [...scene.nodes, thing('floor', [0, -0.25, 0], [30, 0.5, 30], { body: 'solid' }), thing('coin', [2.2, 1, 0], [0.4, 0.4, 0.4], { body: 'zone' })],
        interactions: [{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }] }] });
      store.commit('Show it', { ...store.state.scene, interactions: [{ when: { event: 'touch', node: 'coin' }, do: [
        { action: 'hide', node: 'coin' }, { action: 'view', camera: 'camera-1', arrive: { seconds: 0.3, ease: 'inOut' }, back: 2 }] }] });
    });
    await preview(page);
    await page.locator('.preview').getByRole('button', { name: 'Start' }).click();
    await shows(page, 'red', 'the opening');
    await shows(page, 'blue', 'its second stop');
    await page.keyboard.press('Enter'); // Nobody has to sit through a minute of it.
    await shows(page, 'green', 'the player');
    await page.waitForTimeout(1000);
    await page.keyboard.down('ArrowRight');
    await shows(page, 'red', 'the coin shows the red block');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(4500);
    assert.notEqual(await middle(page.locator('.preview canvas')), 'red', 'and goes back');
    await close();
  },

  async 'P6-19 a reaction that shows a camera is made in the studio'() {
    const { page, close } = await studio();
    await page.evaluate(() => window.veyraEditor.store.select('Green'));
    await mode(page, 'Play');
    await button(page, 'When it is clicked').click();
    await page.getByLabel('Do', { exact: true }).selectOption('view');
    await page.getByLabel('Camera', { exact: true }).selectOption('camera-3');
    await page.getByLabel('Camera arrives by').selectOption('cut');
    await page.getByLabel('Go back after a while').check();
    await page.getByLabel('Seconds before going back').fill('3');
    await page.evaluate(() => window.veyraEditor.store.setValues({ node: 'camera' }, { 'position.x': 0, 'position.y': 1.5, 'position.z': 9, 'target.x': 0, 'target.y': 1, 'target.z': 0 }, 'Move camera'));
    await shoot(page, 'show-a-camera');
    await accessible(page, 'the reaction');
    await preview(page);
    await shows(page, 'green', 'at first');
    await page.locator('.preview canvas').click();
    await shows(page, 'blue', 'after the click', 2800);
    await shows(page, 'green', 'and back again');
    await close();
  },

  async 'P6-20 reduced motion cuts, and an upright phone sees the whole of every subject'() {
    const journey = [stop(1, { event: 'tap' }), stop(3, { event: 'tap' }, 30)];
    const { page, close } = await studio({ journey });
    const files = await download(page);
    await close();
    const calm = await visit(files, { reducedMotion: 'reduce' });
    await shows(calm.page, 'red', 'the first stop');
    await calm.page.locator('.veyra-scene canvas').click();
    await shows(calm.page, 'blue', 'at once, not after 30 seconds', 1500);
    await calm.close();

    const phone = await visit(files, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const edges = () => phone.page.locator('.veyra-scene canvas').screenshot().then((png) => decoder.evaluate(async (png) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, 1).getContext('2d');
      canvas.drawImage(image, 0, -Math.floor(image.height / 2));
      const { data } = canvas.getImageData(0, 0, image.width, 1);
      const strong = [...Array(image.width - 20).keys()].map((x) => x + 10).filter((x) => Math.max(data[x * 4], data[x * 4 + 2]) > 1.6 * Math.max(1, data[x * 4 + 1]));
      return [strong[0] / image.width, strong.at(-1) / image.width];
    }, png.toString('base64')));
    for (const colour of ['red', 'blue']) {
      await shows(phone.page, colour, `${colour} on a phone`);
      await shoot(phone.page, `journey-phone-${colour}`);
      const [from, to] = await edges();
      assert.ok(from > 0.05 && to < 0.95 && to - from > 0.3, `the ${colour} block goes from ${from} to ${to}`);
      await phone.page.locator('.veyra-scene canvas').tap();
    }
    await phone.close();
  },

  async 'P6-21 deleting a camera says where it was used, and undo brings its stops back'() {
    const { page, close } = await studio({
      journey: [stop(1, { event: 'tap' }), stop(2, { event: 'tap' }), stop(1, { event: 'tap' })],
      interactions: [{ when: { event: 'click', node: 'Blue' }, do: [{ action: 'view', camera: 'camera-1', arrive: { seconds: 0, ease: 'inOut' } }] }],
    });
    const before = await scene(page);
    await cameras(page).first().click();
    await button(page, 'Delete').click();
    await page.getByText('Red camera was used by stops 1 and 3 of the journey and 1 reaction step, which went with it.').waitFor();
    assert.equal((await scene(page)).journey.length, 1);
    await button(page, 'Undo').click();
    assert.deepEqual(await scene(page), before);
    await close();
  },

  async 'P11-17 P11-18 a filmed shot plays on a published page, tilt included, and stands still with reduced motion'() {
    // Waits two seconds at each of the three blocks, and tips over on the way to the last one.
    const moves = Array.from({ length: 241 }, (_, i) => {
      const t = i / 30, part = (from) => Math.min(Math.max(t - from, 0), 1), tip = part(5) * (Math.PI / 4);
      return [8 * (part(2) + part(5)), 0, 0, 0, 0, Math.sin(tip / 2), Math.cos(tip / 2)];
    }).flat();
    const filmed = { id: 'shot', name: 'Shot 1', position: [-8, 1, 7], target: [-8, 1, 0], fov: 40, take: { rate: 30, steady: 0, moves } };
    const { page, close } = await studio({ cameras: [filmed, ...CAMERAS], journey: [{ camera: 'shot', arrive: { seconds: 0, ease: 'inOut' }, next: { event: 'after', seconds: 10 } }, stop(2, { event: 'tap' })] });
    const files = await download(page);
    const site = await visit(files), picture = site.page.locator('.veyra-scene canvas');
    for (const colour of ['red', 'green', 'blue']) await shows(site.page, colour, 'the shot goes past');
    await site.page.waitForTimeout(700);
    // Standing on its corner, the block reaches higher than it is tall.
    assert.deepEqual([await middle(picture), await middle(picture, 0.55)], ['blue', 'blue'], 'the picture is tilted');
    await shows(site.page, 'green', 'the next stop');
    assert.notEqual(await middle(picture, 0.55), 'green', 'which is level again');
    await site.close();

    const calm = await visit(files, { reducedMotion: 'reduce' }), still = calm.page.locator('.veyra-scene canvas');
    const first = await still.screenshot();
    for (let i = 0; i < 4; i++) { await calm.page.waitForTimeout(700); assert.ok(first.equals(await still.screenshot()), 'nothing moves'); }
    assert.equal(await middle(still), 'red');
    await shows(calm.page, 'green', 'a cut to the next stop');
    await calm.close();
    await close();
  },

  async 'P6-13 P6-15 cameras and the journey can be used on a phone'() {
    const { page, close } = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await newProject(page);
    await button(page, 'Camera').tap();
    await button(page, 'Add to the journey').tap();
    await page.getByLabel('Stop 1 camera').waitFor();
    await button(page, 'Add a stop').tap();
    await shoot(page, 'journey-editing-phone');
    assert.equal((await scene(page)).journey.length, 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await close();
  },
});

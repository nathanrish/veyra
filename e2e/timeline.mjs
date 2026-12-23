// Drives the built editor in Chrome: recording animations, editing keys and making reactions.
// Test titles name the criteria in specs/phase-2-timeline.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { button, named, newProject, open, ready, run, saved, selection, shoot, mode } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const timeline = async (page) => (await scene(page)).timelines.at(-1);
const track = async (page, property) => (await timeline(page)).tracks.find((t) => t.property === property);
const keys = async (page, property) => (await track(page, property)).keys.map((k) => [k.t, k.v]);
const time = (page) => page.evaluate(() => window.veyraEditor.store.clock.time);
const where = (page, id) => page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), id);
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not within ${within} of ${b}`);
const ruler = (page) => page.getByRole('slider', { name: 'Playhead' });
const listed = (page, name) => page.locator('.list').getByRole('list').getByRole('button', { name, exact: true });

/** Drags across the ruler or a key to a fraction of the animation's length. */
async function drag(page, from, fraction) {
  const box = await ruler(page).boundingBox();
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(box.x + box.width * fraction, from.y, { steps: 5 }); await page.mouse.up();
}
async function seek(page, fraction) {
  const box = await ruler(page).boundingBox();
  await drag(page, { x: box.x + 2, y: box.y + 10 }, fraction);
}
const middle = async (locator) => { const b = await locator.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
/** A new project whose Box is selected and whose first animation is open. */
async function recording(page) {
  await newProject(page);
  await mode(page, 'Animate');
  await button(page, 'New animation').click();
  await listed(page, 'Box').click();
}
const preview = async (page) => {
  await button(page, 'Preview').click();
  await page.locator('.preview canvas').waitFor();
  await page.waitForTimeout(500);
};
const shot = (page) => page.locator('.preview canvas').screenshot();

/** How far below an object's middle its turning ring passes, in pixels, in a new project. */
const RING = 25;

await run({
  async 'P2-01 P2-02 P2-03 P2-08 P2-09 changes are recorded at the playhead and Done puts everything back'() {
    const { page, close } = await open();
    await newProject(page);
    const { id } = await named(page, 'Box');
    const rest = await named(page, 'Box');
    await page.waitForTimeout(100);
    const resting = await where(page, id);
    await mode(page, 'Animate');
    await button(page, 'New animation').click();
    await listed(page, 'Box').click();
    await page.getByText('Recording into Animation 1').waitFor();
    await page.waitForTimeout(100); // The view has a new height.
    const start = await where(page, id);

    await seek(page, 0.5);
    near(await time(page), 1, 1e-6, 'the playhead');
    await page.getByLabel('Position X').fill('2');
    await page.getByLabel('Rotation Y').fill('90');
    await page.getByLabel('Scale Z').fill('1.5');
    await page.getByLabel('Opacity').fill('0.5');
    await page.getByLabel('Colour', { exact: true }).fill('#ff0000');
    assert.deepEqual(await keys(page, 'position.x'), [[0, 0], [1, 2]]);
    assert.deepEqual(await keys(page, 'rotation.y'), [[0, 0], [1, 90]]);
    assert.deepEqual(await keys(page, 'scale.z'), [[0, 1], [1, 1.5]]);
    assert.deepEqual(await keys(page, 'opacity'), [[0, 1], [1, 0.5]]);
    assert.deepEqual((await keys(page, 'color'))[1], [1, '#ff0000']);
    assert.equal(await track(page, 'position.y'), undefined);
    assert.deepEqual(await named(page, 'Box'), rest);
    await shoot(page, 'timeline');

    const end = await where(page, id);
    assert.ok(end.x > start.x + 40, 'it is shown moved');
    await seek(page, 0.25);
    const half = await where(page, id);
    assert.ok(half.x > start.x + 5 && half.x < end.x - 5, 'halfway is in between');
    assert.equal(await page.getByLabel('Position X').inputValue(), '1');
    await ruler(page).focus();
    await page.keyboard.press('ArrowRight');
    near(await time(page), 0.55, 1e-6, 'one step');
    await page.keyboard.press('Home');
    assert.equal(await time(page), 0);
    await page.keyboard.press('End');

    await mode(page, 'Shape');
    await page.waitForTimeout(100);
    const back = await where(page, id);
    near(back.x, resting.x, 0.01, 'x at rest'); near(back.y, resting.y, 0.01, 'y at rest');
    assert.equal(await page.getByLabel('Position X').inputValue(), '0');
    await close();
  },
  async 'P2-04 P2-05 a handle records only what it controls, and turns the short way'() {
    const { page, close } = await open();
    await recording(page);
    const { id } = await named(page, 'Box');
    await seek(page, 0.5);
    const p = await where(page, id);
    await page.mouse.move(p.x, p.y - 60); await page.mouse.down();
    await page.mouse.move(p.x, p.y - 100, { steps: 4 }); await page.mouse.up();
    const tracks = (await timeline(page)).tracks.map((t) => t.property);
    assert.deepEqual(tracks, ['position.y']);

    await button(page, 'Undo').click();
    await page.getByLabel('Rotation Y').fill('170');
    await seek(page, 0.9);
    await button(page, 'Turn').click();
    await page.waitForTimeout(150);
    await shoot(page, 'turn');
    // The near side of the ring around the vertical axis. Past 180 degrees three.js reports other angles.
    await page.mouse.move(p.x, p.y + RING); await page.mouse.down();
    await page.mouse.move(p.x + 40, p.y + RING, { steps: 4 }); await page.mouse.up();
    assert.deepEqual((await timeline(page)).tracks.map((t) => t.property), ['rotation.y']);
    const turned = (await keys(page, 'rotation.y')).at(-1)[1];
    assert.ok(turned > 185 && turned < 260, `a short turn on from 170, got ${turned}`);
    await close();
  },
  async 'P2-06 a part of a model moves on its own'() {
    const { page, close } = await open();
    await mode(page, 'Animate');
    await button(page, 'New animation').click();
    await listed(page, 'Robot').click();
    const parts = await page.getByLabel('Part').locator('option').allTextContents();
    assert.ok(parts.includes('Head'), `parts: ${parts}`);
    await page.getByLabel('Part').selectOption('Head');
    await seek(page, 0.5);
    const head = () => page.evaluate(() => window.veyraEditor.store.valuesOf({ node: 'robot', part: 'Head' })['rotation.y']);
    const y = Number(await page.getByLabel('Rotation Y').inputValue());
    await page.getByLabel('Rotation Y').fill(String(y + 60));
    const t = await track(page, 'rotation.y');
    assert.equal(t.part, 'Head');
    near(await head(), y + 60, 0.01, 'the head');
    await shoot(page, 'part');
    await mode(page, 'Shape');
    assert.equal(await page.getByLabel('Part').count(), 0);
    await close();
  },
  async 'P2-07 a camera move is recorded and can be watched as a visitor'() {
    const { page, close } = await open();
    await recording(page);
    await page.evaluate(() => window.veyraEditor.store.select(null));
    const { id } = await named(page, 'Sun'); // Away from the middle, which the view turns around.
    await button(page, 'Use the current view').click();
    await seek(page, 1);
    // Turn the free view by dragging empty space.
    await page.mouse.move(420, 380); await page.mouse.down(); await page.mouse.move(520, 340, { steps: 4 }); await page.mouse.up();
    const free = await where(page, id);
    await button(page, 'Use the current view').click();
    assert.equal((await keys(page, 'position.x')).length, 2);
    await button(page, "Visitor's view").click();
    await page.waitForTimeout(100);
    const end = await where(page, id);
    near(end.x, free.x, 1, 'the visitor sees the recorded view'); near(end.y, free.y, 1, 'and at the same height');
    await seek(page, 0);
    const start = await where(page, id);
    const camera = await page.evaluate(() => window.veyraEditor.store.valuesOf({ node: 'camera' })['position.x']);
    assert.notEqual(camera, (await keys(page, 'position.x'))[1][1]);
    assert.ok(Math.hypot(start.x - end.x, start.y - end.y) > 1, 'the camera moved');
    await shoot(page, 'visitor');
    assert.equal(await button(page, 'Use the current view').isDisabled(), true);
    await close();
  },
  async 'P2-10 play stops at the end, and loops carry on'() {
    const { page, close } = await open();
    await recording(page);
    await page.getByLabel('Length').fill('0.5');
    await button(page, 'Play').click();
    await page.waitForFunction(() => window.veyraEditor.store.clock.time > 0.05);
    await page.waitForFunction(() => !window.veyraEditor.store.clock.playing);
    assert.equal(await time(page), 0.5);
    await page.getByLabel('Loop').check();
    await button(page, 'Play').click();
    await page.waitForTimeout(1300);
    assert.equal(await page.evaluate(() => window.veyraEditor.store.clock.playing), true);
    await button(page, 'Pause').click();
    const t = await time(page);
    await page.waitForTimeout(200);
    assert.equal(await time(page), t);
    await close();
  },
  async 'P2-11 P2-15 keys move by drag and arrow keys, stop at their neighbours, and undo in one step'() {
    const { page, close } = await open();
    await recording(page);
    await seek(page, 0.5); await page.getByLabel('Position X').fill('1');
    await seek(page, 0.8); await page.getByLabel('Position X').fill('3');
    const times = async () => (await keys(page, 'position.x')).map(([t]) => t);
    assert.deepEqual(await times(), [0, 1, 1.6]);
    const dots = page.locator('button.key');
    await drag(page, await middle(dots.nth(1)), 0.6);
    assert.deepEqual(await times(), [0, 1.2, 1.6]);
    await button(page, 'Undo').click();
    assert.deepEqual(await times(), [0, 1, 1.6]);
    await drag(page, await middle(dots.nth(1)), 0.95);
    assert.deepEqual(await times(), [0, 1.59, 1.6]);
    await button(page, 'Undo').click();
    await dots.nth(2).focus();
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
    assert.deepEqual(await times(), [0, 1, 1.5]);
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
    assert.deepEqual(await times(), [0, 1, 2]);
    await close();
  },
  async 'P2-12 P2-13 P2-14 P2-15 easing, adding, deleting and length'() {
    const { page, close } = await open();
    await recording(page);
    await seek(page, 0.8); await page.getByLabel('Position X').fill('3');
    await page.locator('button.key').first().click();
    await page.getByLabel('Easing').selectOption('linear');
    assert.equal((await track(page, 'position.x')).keys[0].ease, 'linear');
    await seek(page, 0.4);
    const { id } = await named(page, 'Box');
    const before = await where(page, id);
    await page.getByRole('button', { name: 'Add a key to Box position' }).click();
    assert.equal((await keys(page, 'position.x')).length, 3);
    const after = await where(page, id);
    near(after.x, before.x, 0.01, 'nothing jumped');
    await button(page, 'Delete key').click();
    assert.equal((await keys(page, 'position.x')).length, 2);

    await page.getByLabel('Length').fill('0.5'); await page.getByLabel('Length').blur();
    assert.equal((await timeline(page)).duration, 1.6);

    await page.getByRole('button', { name: 'Remove Box position' }).click();
    assert.equal((await timeline(page)).tracks.length, 0);
    await button(page, 'Undo').click();
    assert.equal((await timeline(page)).tracks.length, 1);
    await page.locator('button.key').last().focus(); await page.keyboard.press('Delete');
    assert.equal((await keys(page, 'position.x')).length, 1);
    assert.ok(await named(page, 'Box'), 'Delete on a key never deletes the object');
    await button(page, 'Delete animation').click();
    assert.equal((await scene(page)).timelines.length, 0);
    await button(page, 'Undo').click();
    assert.equal((await scene(page)).timelines.length, 1);
    await close();
  },
  async 'P2-15 P2-18 P2-19 P2-20 an animation nothing plays is fixed in one press, plays in the preview, and survives'() {
    const { page, close } = await open();
    await recording(page);
    await seek(page, 0.25); await page.getByLabel('Position X').fill('1.5');
    await page.getByText('Nothing plays this yet.').waitFor();
    await button(page, 'Play when Box is clicked').click();
    await page.getByText('Plays when Box is clicked.').waitFor();

    await preview(page);
    const still = await shot(page);
    assert.ok(still.equals(await shot(page)), 'nothing moves before the click');
    const { width, height } = page.viewportSize();
    await page.mouse.click(width / 2, height / 2);
    await page.waitForTimeout(1200);
    assert.ok(!still.equals(await shot(page)), 'the click moved it');
    await shoot(page, 'reaction-preview');
    await page.keyboard.press('Escape');

    await saved(page);
    const before = await scene(page);
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    const file = await readFile(await download.path());
    await page.reload(); await ready(page);
    assert.deepEqual(await scene(page), before);
    await newProject(page);
    await button(page, 'Projects').click();
    await page.setInputFiles('#project-file', { name: 'a.veyra.zip', mimeType: 'application/zip', buffer: file });
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.interactions.length === 1);
    assert.deepEqual(await scene(page), before);

    await mode(page, 'Animate'); // Opens the animation.
    await button(page, 'Delete animation').click();
    assert.equal((await scene(page)).interactions.length, 0);
    await close();
  },
  async 'P2-16 P2-17 every trigger and action can be authored, and only safe links are kept'() {
    const { page, close } = await open();
    await listed(page, 'Robot').click();
    const count = (await scene(page)).interactions.length;
    const last = async () => (await scene(page)).interactions.at(-1);
    await mode(page, 'Play');
    await button(page, 'When it is clicked').click();
    assert.equal((await scene(page)).interactions.length, count + 1);
    const card = page.locator('.reaction').last();
    for (const event of ['hoverStart', 'hoverEnd', 'click']) {
      await card.getByLabel('When').selectOption(event);
      assert.deepEqual((await last()).when, { event, node: 'robot' });
    }
    for (const action of ['pause', 'playClip', 'show', 'hide', 'play', 'openLink']) {
      await card.getByLabel('Do', { exact: true }).selectOption(action);
      assert.equal((await last()).do[0].action, action);
    }
    const link = card.getByLabel('Link address');
    const kept = (await last()).do[0].url;
    for (const bad of ['javascript:alert(1)', 'http://example.org', '']) {
      await link.fill(bad); await link.blur();
      await card.getByRole('alert').waitFor();
      assert.equal((await last()).do[0].url, kept);
    }
    await link.fill('example.org/shop'); await link.press('Enter');
    assert.equal((await last()).do[0].url, 'https://example.org/shop');
    await button(page, 'Add a step').last().click();
    assert.equal((await last()).do.length, 2);
    await shoot(page, 'reactions');

    await page.evaluate(() => window.veyraEditor.store.select(null));
    await mode(page, 'Play');
    await button(page, 'When a key is pressed').click();
    await page.locator('.key-picker').last().click();
    await page.keyboard.press('w');
    assert.deepEqual((await last()).when, { event: 'key', key: 'KeyW' });
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.tool), 'translate');
    await button(page, 'When the page opens').click();
    assert.deepEqual((await last()).when, { event: 'load' });
    assert.equal(await page.locator('.reaction').last().locator('option[value=openLink]').isDisabled(), true);
    await shoot(page, 'page-reactions');
    await close();
  },
  async 'P2-22 an animation can be made and played on a phone'() {
    const { page, close } = await open({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await newProject(page);
    await listed(page, 'Box').tap();
    await mode(page, 'Animate');
    await button(page, 'New animation').tap();
    await ruler(page).evaluate((el) => el.scrollIntoView());
    const box = await ruler(page).boundingBox();
    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + 10);
    near(await time(page), 1, 0.06, 'the playhead');
    await page.getByLabel('Position Y').fill('2');
    await button(page, 'Play when Box is clicked').tap();
    await ruler(page).evaluate((el) => el.scrollIntoView());
    await shoot(page, 'phone-timeline');
    await button(page, 'Play').tap();
    await page.waitForFunction(() => window.veyraEditor.store.clock.playing);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no sideways scroll');
    assert.equal((await scene(page)).interactions.length, 1);
    await close();
  },
  async 'P2-23 the automated accessibility check finds nothing'() {
    const { page, close } = await open();
    await page.evaluate(await readFile('node_modules/axe-core/axe.min.js', 'utf8')); // Allowed by the content rules, unlike a script tag.
    const check = async (what) => {
      const found = await page.evaluate(async () => {
        const { violations } = await window.axe.run(document, { preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
        return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
      });
      assert.deepEqual(found, [], what);
    };
    await listed(page, 'Robot').click();
    await mode(page, 'Play');
    await check('a selected object with its reactions');
    await mode(page, 'Animate');
    await page.locator('button.key').first().click();
    await check('an open animation');
    assert.equal(await selection(page), 'robot');
    await close();
  },
});

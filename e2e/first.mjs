// The first ten minutes: what a new person sees, and the guide through a first game.
import assert from 'node:assert/strict';
import { accessible, button, listed, mode, named, newProject, open, ready, run, saved, shoot } from './harness.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const card = (page) => page.getByRole('complementary', { name: 'Your first game' });
const step = (page, n, title) => card(page).getByText(`Step ${n} of 7`).waitFor().then(() => card(page).getByRole('heading', { name: title }).waitFor());
const start = async (options) => {
  const all = await open({ firstVisit: true, ...options });
  await all.page.getByRole('heading', { name: 'What would you like to make?' }).waitFor();
  return all;
};
const marked = (page) => page.evaluate(() => [...document.querySelectorAll('.app *')].filter((e) => getComputedStyle(e).animationName === 'marked').map((e) => e.getAttribute('aria-label') ?? e.textContent.trim()));
const opened = (page, name) => page.waitForFunction((n) => window.veyraEditor.store.state.scene.name === n && window.veyraEditor.viewport && !document.querySelector('dialog[open]'), name);
/** Drags the selected object along the ground with the red arrow, as a person does. */
async function pullAway(page, id) {
  const x = async () => (await scene(page)).nodes.find((n) => n.id === id).position[0];
  for (let i = 0; i < 12; i++) {
    const from = await page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), id);
    // The arrow lies along X, to the right in this view. Its tip moves a little as the ball does.
    const reach = [95, 100, 90][i % 3];
    await page.mouse.move(from.x + reach, from.y + reach * 0.19);
    await page.mouse.down();
    await page.mouse.move(from.x + reach + 60, from.y + reach * 0.19 + 11, { steps: 4 });
    await page.mouse.up();
    if (await x() >= 1.8) return;
  }
  throw new Error('the ball could not be dragged');
}

await run({
  async 'P8-01 P8-08 a first visit asks what to make, and a second does not'() {
    const { page, close } = await start();
    for (const name of ['Empty stage', 'Carousel', 'Tumble', 'Coin run', 'Planets', 'Wave', 'Robot']) await page.locator('dialog').getByRole('button', { name, exact: true }).waitFor();
    assert.ok(await page.locator('.starts img').evaluateAll((all) => all.length === 6 && all.every((i) => i.complete && i.naturalWidth > 0)), 'every picture shows');
    await accessible(page, 'the start window');
    await shoot(page, 'first-start');
    await page.keyboard.press('Escape');
    await saved(page);
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('dialog[open]').count(), 0);
    await close();
  },

  async 'P8-02 finished scenes open as new projects'() {
    const { page, close } = await open();
    await newProject(page);
    await button(page, 'Ball').click();
    await saved(page);
    for (const name of ['Carousel', 'Tumble', 'Coin run', 'Planets', 'Wave', 'Robot']) {
      await button(page, 'Projects').click();
      await button(page, name).click();
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      assert.ok((await scene(page)).nodes.length > 3);
      assert.equal(await page.locator('.notice.bad').count(), 0, name);
      await saved(page);
    }
    await button(page, 'Projects').click();
    await page.locator('.projects li').filter({ hasText: 'Untitled scene' }).getByRole('button', { name: 'Open', exact: true }).click();
    await opened(page, 'Untitled scene');
    assert.ok(await named(page, 'Ball'));
    await close();
  },

  async 'P8-03 P8-04 P8-05 P8-08 the guide leads to a game that can be won, without typing'() {
    const { page, close } = await start();
    await page.getByRole('button', { name: /^Your first game/ }).click();
    await opened(page, 'Untitled scene');
    await step(page, 1, 'Add something to find');
    assert.deepEqual(await marked(page), ['Ball']);
    await accessible(page, 'the guide');
    await shoot(page, 'guide-1');
    await button(page, 'Ball').click();
    await step(page, 2, 'Put it further away');
    await button(page, 'Undo').click();
    await step(page, 1, 'Add something to find');
    await button(page, 'Redo').click();
    await card(page).getByText('Select the Ball').waitFor();
    await listed(page, 'Ball').click();
    await pullAway(page, (await named(page, 'Ball')).id);
    await step(page, 3, 'Give it a look');
    assert.deepEqual(await marked(page), ['Look mode']);
    await shoot(page, 'guide-3');
    await mode(page, 'Look');
    await button(page, 'Neon').click();
    await step(page, 4, 'Make it move');
    await saved(page);
    await page.reload();
    await ready(page);
    await step(page, 4, 'Make it move'); // It carries on where it was.
    await mode(page, 'Animate');
    await listed(page, 'Ball').click();
    await button(page, 'Bob').click();
    await step(page, 5, 'Choose who you play as');
    await shoot(page, 'guide-5');
    await mode(page, 'Play');
    await listed(page, 'Box').click();
    await page.getByLabel('In a game').selectOption('player');
    await step(page, 6, 'Decide how to win');
    await listed(page, 'Ball').click();
    await shoot(page, 'guide-6');
    await button(page, 'When the player touches it').click();
    await step(page, 7, 'Play it');
    assert.deepEqual(await marked(page), ['Preview']);
    await button(page, 'Preview').click();
    await page.locator('.preview').getByRole('button', { name: 'Start' }).click();
    // The ball is to the right, and a little nearer.
    await page.keyboard.down('ArrowRight');
    const won = page.getByText('You did it!');
    for (let i = 0; i < 40 && !(await won.count()); i++) {
      await page.keyboard.down('ArrowDown'); await page.waitForTimeout(200); await page.keyboard.up('ArrowDown'); await page.waitForTimeout(260);
    }
    await won.waitFor();
    await shoot(page, 'guide-won');
    await page.keyboard.up('ArrowRight');
    await button(page, 'Back to editing').click();
    await card(page).getByRole('heading', { name: 'You made a game' }).waitFor();
    await accessible(page, 'the end of the guide');
    await shoot(page, 'guide-done');
    await button(page, 'Keep building').click();
    assert.equal(await card(page).count(), 0);
    await close();
  },

  async 'P8-05 P8-08 the guide fits a phone, and can be closed'() {
    const { page, close } = await start({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await accessible(page, 'the start window on a phone');
    await shoot(page, 'first-phone');
    await page.getByRole('button', { name: /^Your first game/ }).tap();
    await opened(page, 'Untitled scene');
    await step(page, 1, 'Add something to find');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await button(page, 'Ball').tap();
    await step(page, 2, 'Put it further away');
    await accessible(page, 'the guide on a phone');
    await shoot(page, 'guide-phone');
    await button(page, 'Close the guide').tap();
    assert.equal(await card(page).count(), 0);
    await close();
  },

  async 'P8-06 a movement takes one press, and one undo'() {
    const { page, close } = await open();
    await newProject(page);
    for (const [name, property] of [['Spin', 'rotation.y'], ['Bob', 'position.y'], ['Pulse', 'scale.x']]) {
      await mode(page, 'Animate');
      await listed(page, 'Box').click();
      await button(page, name).click();
      const { timelines: [t], interactions } = await scene(page);
      assert.equal(t.name, `Box ${name.toLowerCase()}`);
      assert.equal(t.tracks[0].property, property);
      assert.deepEqual(interactions.map((it) => it.when.event), ['load']);
      await page.getByText('Plays when the page opens').waitFor();
      assert.ok(await page.locator('button.key').count() >= 2, 'its keys are in the timeline');
      const time = () => page.evaluate(() => window.veyraEditor.store.clock.time);
      const before = await time();
      await page.waitForTimeout(400);
      assert.notEqual(await time(), before, 'it moves at once');
      await button(page, 'Undo').click();
      const after = await scene(page);
      assert.deepEqual([after.timelines, after.interactions], [[], []]);
    }
    await close();
  },

  async 'P8-07 exact numbers wait until they are asked for, and then stay'() {
    const { page, close } = await start();
    await button(page, 'Empty stage').click();
    await opened(page, 'Untitled scene');
    await listed(page, 'Box').click();
    const x = page.getByLabel('Position X');
    assert.equal(await x.isVisible(), false);
    await page.getByText('Exact numbers').focus();
    await page.keyboard.press('Enter');
    await x.waitFor();
    await mode(page, 'Look');
    await page.getByLabel('Roughness').waitFor();
    await saved(page);
    await page.reload();
    await ready(page);
    await listed(page, 'Box').click();
    await x.waitFor();
    await page.getByText('Exact numbers').click();
    await x.waitFor({ state: 'hidden' });
    await close();
  },
});

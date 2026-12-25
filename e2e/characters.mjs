// The ready-made characters. Test titles name the criteria in specs/phase-16-ready-made-characters.md that they prove.
import assert from 'node:assert/strict';
import { accessible, button, download, mode, named, newProject, nodes, open, ready, run, saved, shoot, visit } from './harness.mjs';
import { CHARACTERS } from '../apps/editor/src/characters.ts';

const picker = (page) => page.locator('#characters');
const opener = (page) => page.locator('.add').getByRole('button', { name: 'Characters', exact: true });
const pick = async (page, name) => {
  const before = (await nodes(page)).length;
  await opener(page).click();
  await picker(page).getByRole('button', { name, exact: true }).click();
  await page.waitForFunction((n) => window.veyraEditor.store.state.scene.nodes.length > n, before);
  return (await nodes(page)).at(-1);
};
const live = (page, id) => page.evaluate((id) => { const { view, live } = window.veyraEditor.viewport.live; return { doing: live.doing(id), at: view.object(id).getWorldPosition(view.target.clone()).toArray() }; }, id);
const does = (page, id, what) => page.waitForFunction(([id, what]) => window.veyraEditor.viewport.live?.live.doing(id) === what, [id, what]);
const play = async (page) => { await button(page, 'Play here').click(); await page.waitForFunction(() => window.veyraEditor.viewport.live); };

await run({
  async 'P16-01 P16-02 P16-09 P16-12 each character stands in a free place, and walks and runs as the player'() {
    const { page, close } = await open();
    await newProject(page);
    await opener(page).click();
    assert.deepEqual(await picker(page).getByRole('button').allInnerTexts(), CHARACTERS.map((c) => c.name));
    await page.waitForFunction(() => [...document.querySelectorAll('#characters img')].every((i) => i.complete && i.naturalWidth));
    for (const name of ['KayKit', 'Microsoft Rocketbox']) await picker(page).getByRole('link', { name }).waitFor();
    await shoot(page, 'characters-picker');
    await accessible(page, 'the characters');
    await page.keyboard.press('Escape');
    const there = [];
    for (const { name } of CHARACTERS) {
      const node = await pick(page, name);
      assert.deepEqual([node.name, node.kind], [name, { is: 'character' }]);
      assert.equal(await page.evaluate(() => window.veyraEditor.store.state.selection), node.id);
      assert.equal(node.position[1], 0);
      for (const other of there) assert.ok(Math.hypot(other.position[0] - node.position[0], other.position[2] - node.position[2]) >= 1, `${name} stands in ${other.name}`);
      there.push(node, ...(there.length ? [] : [await named(page, 'Box')]));
    }
    await shoot(page, 'characters-all');

    const everybody = there.filter((n) => n.asset);
    for (const name of ['Knight', 'Woman in a blazer', 'Boy']) {
      const { id } = await named(page, name);
      await page.evaluate((id) => window.veyraEditor.store.setRole(id, 'player'), id);
      await play(page);
      for (const other of everybody) await does(page, other.id, 'Idle');
      const before = (await live(page, id)).at;
      await page.keyboard.down('KeyS');
      await does(page, id, 'Walk');
      await does(page, id, 'Run');
      await shoot(page, `characters-run-${name.toLowerCase().replaceAll(' ', '-')}`);
      await page.keyboard.up('KeyS');
      await does(page, id, 'Idle');
      const after = (await live(page, id)).at;
      assert.ok(Math.hypot(after[0] - before[0], after[2] - before[2]) > 0.5, `${name} got somewhere`);
      await button(page, 'Stop').click();
    }
    await close();
  },
  async 'P16-03 a reaction plays an animation of a character'() {
    const { page, close } = await open();
    await newProject(page);
    const { id } = await pick(page, 'Mage');
    assert.ok((await page.evaluate((id) => { const { store } = window.veyraEditor; return store.clipsOf(store.state.scene.nodes.find((n) => n.id === id)); }, id)).includes('Cheer'));
    await mode(page, 'Play');
    await button(page, 'When it is clicked').click();
    await page.getByLabel('Clip').waitFor().catch(async () => { throw new Error(await page.locator('.inspector').innerText()); });
    await page.getByLabel('Clip').selectOption(JSON.stringify([id, 'Cheer']));
    assert.ok(JSON.stringify(await page.evaluate(() => window.veyraEditor.store.state.scene)).includes('"clip":"Cheer"'));
    await close();
  },
  async 'P16-05 P16-06 two knights are one file, and undo, reopening and publishing keep them right'() {
    const { page, close } = await open();
    await newProject(page);
    const count = async () => (await nodes(page)).filter((n) => n.name === 'Knight').length;
    await pick(page, 'Knight');
    await pick(page, 'Knight');
    assert.equal((await page.evaluate(() => window.veyraEditor.store.state.scene.assets)).length, 1);
    await button(page, 'Undo').click();
    assert.equal(await count(), 1);
    await button(page, 'Redo').click();
    assert.equal(await count(), 2);
    await saved(page);
    await page.reload();
    await ready(page);
    assert.equal(await count(), 2);
    await pick(page, 'Knight');
    assert.deepEqual((await page.evaluate(() => window.veyraEditor.store.state.scene.assets)).map((a) => a.file), ['assets/knight.glb'], 'also after it was opened again');
    const files = await download(page);
    assert.deepEqual([...files.keys()].filter((f) => f.startsWith('assets/')), ['assets/knight.glb']);
    // Fails if the page asks anybody else for anything.
    const site = await visit(files);
    if (process.argv[2]) await site.page.screenshot({ path: `${process.argv[2]}/characters-published.png` });
    await site.close();
    await close();
  },
  async 'P16-08 nothing is fetched before it is asked for, and a character that cannot be fetched changes nothing'() {
    const { page, context, errors } = await open();
    const asked = [];
    page.on('request', (r) => { if (/characters\//.test(r.url())) asked.push(r.url()); });
    await page.reload();
    await ready(page);
    await newProject(page);
    assert.deepEqual(asked, []);
    await page.route(/knight\.glb/, (r) => r.abort());
    const before = JSON.stringify(await nodes(page));
    await opener(page).click();
    await picker(page).getByRole('button', { name: 'Knight', exact: true }).click();
    await page.getByText('Knight could not be fetched. Check your connection, then try again.').waitFor();
    assert.equal(JSON.stringify(await nodes(page)), before);
    await page.unroute(/knight\.glb/);
    await pick(page, 'Knight');
    assert.deepEqual(errors, []);
    await context.close();
  },
  async 'P16-10 a character can be picked by keyboard, and by touch at the size of a phone'() {
    const { page, close } = await open();
    await newProject(page);
    await opener(page).focus();
    await page.keyboard.press('Enter');
    await picker(page).waitFor();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Businesswoman');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.nodes.some((n) => n.name === 'Businesswoman'));
    await picker(page).waitFor({ state: 'hidden' });
    await close();

    const phone = await open({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
    await newProject(phone.page);
    await opener(phone.page).tap();
    const box = await picker(phone.page).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 700, JSON.stringify(box));
    await shoot(phone.page, 'characters-phone');
    await accessible(phone.page, 'the characters on a phone');
    await picker(phone.page).getByRole('button', { name: 'Skeleton rogue', exact: true }).tap();
    await phone.page.waitForFunction(() => window.veyraEditor.store.state.scene.nodes.some((n) => n.name === 'Skeleton rogue'));
    await phone.close();
  },
});

// Plays small games in the built editor's preview, as a visitor would.
// Test titles name the criteria in specs/phase-4-games.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync, strToU8, zipSync } from 'fflate';
import { accessible as allAccessible, button, download, listed, mode, newProject, open, run, saved, shoot, visit } from './harness.mjs';

const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
/** Checks what is playing, rather than the editor behind it. */
const accessible = async (page, what) => {
  await page.evaluate(axe);
  assert.deepEqual(await page.evaluate(async () => {
    const { violations } = await window.axe.run(document.querySelector('.preview'), { preload: false, runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] });
    return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }), [], what);
};

/** Two coins straight ahead, a wide one off to the side, and an edge to fall from. */
const coin = (id, x, z) => ({ id, position: [x, 0.6, z], rotation: [90, 0, 0], scale: [0.7, 0.12, 0.7], shape: { type: 'cylinder', color: '#ffc62e' } });
const GAME = {
  formatVersion: 1, name: 'Coin run', background: '#dfe7ff', camera: { position: [0, 6, 9], target: [0, 0.5, 0], fov: 40 },
  nodes: [
    { id: 'sky', light: { type: 'ambient', ground: '#b9c4ea', intensity: 1.6 } },
    { id: 'sun', position: [3, 6, 4], light: { type: 'sun', intensity: 2.4 } },
    { id: 'floor', position: [0, -0.25, 0], scale: [12, 0.5, 12], shape: { type: 'box', color: '#8fb4ff' }, body: 'solid' },
    { id: 'hero', position: [0, 0.5, 3], scale: [0.7, 1, 0.7], shape: { type: 'box', color: '#f0412e' } },
    coin('coin-1', 0, 1), coin('coin-2', 0, -1), { id: 'coin-3', position: [3, 0.6, -2], scale: [0.3, 0.7, 7], shape: { type: 'box', color: '#ffc62e' } }, // Too wide to walk past.
  ],
  player: { node: 'hero' },
  counters: [{ id: 'coins', name: 'Coins' }, { id: 'lives', name: 'Lives', start: 2 }],
  interactions: [
    ...['coin-1', 'coin-2', 'coin-3'].map((node) => ({ when: { event: 'touch', node }, do: [{ action: 'hide', node }, { action: 'count', counter: 'coins', by: 1 }] })),
    { when: { event: 'counter', counter: 'coins', is: 'atLeast', value: 3 }, do: [{ action: 'end', result: 'win', message: 'All three!' }] },
    { when: { event: 'fall' }, do: [{ action: 'count', counter: 'lives', by: -1 }] },
    { when: { event: 'counter', counter: 'lives', is: 'atMost', value: 0 }, do: [{ action: 'end', result: 'lose', message: 'Mind the edge.' }] },
  ],
};

async function play(game, options) {
  const { page, close } = await open(options);
  await newProject(page);
  await page.evaluate((scene) => {
    const { store } = window.veyraEditor;
    store.commit('Make a game', { page: { description: '', sections: [] }, assets: [], timelines: [], cameras: [], journey: [], ...scene,
      nodes: scene.nodes.map((n) => ({ parent: null, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, ...n, ...(n.shape ? { shape: { opacity: 1, ...n.shape } } : {}) })),
      player: scene.player && { speed: 4, jump: 1.2, camera: 'follow', ...scene.player }, counters: scene.counters.map((c) => ({ start: 0, show: true, ...c })) });
  }, game);
  await button(page, 'Preview').click();
  const start = page.locator('.preview').getByRole('button', { name: 'Start' });
  await start.waitFor();
  // Without a graphics card a game runs in slow motion, so this waits far longer than play would take.
  return { page, close, start, score: (text) => page.locator('.veyra-score').getByText(text, { exact: true }).waitFor({ timeout: 25000 }) };
}

const fill = async (page, label, value) => { const field = page.getByLabel(label, { exact: true }); await field.fill(String(value)); await field.blur(); };
const sceneOf = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);

await run({
  async 'P4-10 P4-12 P4-13 P4-21 a game is started, won and played again from scratch'() {
    const { page, close, start, score } = await play(GAME);
    await page.getByText('Move with the arrow keys').waitFor();
    await accessible(page, 'the start screen');
    await shoot(page, 'game-start');
    await page.keyboard.press('Enter'); // Start already has the keyboard.
    await start.waitFor({ state: 'hidden' });
    await score('Lives 2');
    await page.keyboard.down('ArrowUp');
    await score('Coins 2');
    await page.keyboard.up('ArrowUp'); // Before anything slow, or she walks on over the edge.
    await shoot(page, 'game-playing');
    await accessible(page, 'playing');
    await page.keyboard.down('KeyD');
    await page.getByText('All three!').waitFor({ timeout: 25000 });
    await page.keyboard.up('KeyD');
    await page.getByRole('heading', { name: 'You won' }).waitFor();
    await accessible(page, 'the end screen');
    await shoot(page, 'game-won');
    await button(page, 'Play again').click();
    await score('Coins 0');
    await page.keyboard.down('KeyW');
    await score('Coins 2'); // The coins and the player are back.
    await page.keyboard.up('KeyW');
    await close();
  },
  async 'P4-07 P4-12 a game is lost by falling off twice'() {
    const { page, close, start, score } = await play(GAME);
    await start.click();
    await page.keyboard.down('ArrowDown');
    await score('Lives 1');
    await page.getByRole('heading', { name: 'You lost' }).waitFor({ timeout: 15000 });
    await page.getByText('Mind the edge.').waitFor();
    await close();
  },
  async 'P4-09 on a phone, a stick and a jump button work at the same time'() {
    const { page, close, start } = await play(GAME, { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await page.getByText('Move with the stick').waitFor();
    await start.tap();
    const middle = async (selector) => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const stick = await middle('.veyra-stick'), jump = await middle('.veyra-jump');
    const cdp = await page.context().newCDPSession(page);
    const fingers = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
    await fingers('touchStart', stick);
    const up = { x: stick.x, y: stick.y - 55 };
    await fingers('touchMove', up);
    await fingers('touchStart', up, jump);
    await page.waitForTimeout(200);
    await shoot(page, 'game-phone');
    assert.ok(await page.locator('.veyra-jump.veyra-held').count(), 'both are held');
    await page.locator('.veyra-score').getByText(/^Coins [1-3]$/).waitFor({ timeout: 25000 }); // The next may follow at once.
    await fingers('touchEnd'); // Always lifts every finger, so only once the coin is there.
    await close();
  },
  async 'P4-15 P4-19 P4-21 a game is made with the controls alone, published, won and lost'() {
    const { page, close } = await open();
    await newProject(page);
    // Straight ahead, as the starting camera sees it, are two coins. Behind is something to avoid.
    const ball = async (name, x, z) => {
      await mode(page, 'Shape');
      await button(page, 'Ball').click();
      await fill(page, 'Name', name);
      for (const [axis, value] of [['X', x], ['Y', 0.5], ['Z', z]]) await fill(page, `Position ${axis}`, value);
      await mode(page, 'Play');
    };
    await mode(page, 'Play');
    await page.getByText('To make this a game, select an object').waitFor();
    await button(page, 'Add a counter').click();
    await fill(page, 'Counter 1 name', 'Coins');
    await listed(page, 'Box').click();
    await page.getByLabel('In a game').selectOption('player');
    await page.getByText('Floor became solid too').waitFor();
    await fill(page, 'Speed', 5);
    await allAccessible(page, 'the player');
    await shoot(page, 'make-player');

    await ball('Coin', -0.9, -1.55);
    await button(page, 'When the player touches it').click();
    await mode(page, 'Shape');
    await button(page, 'Duplicate').click(); // The copy counts too.
    await fill(page, 'Position X', -1.8);
    await fill(page, 'Position Z', -3.1);
    await ball('Spike', 1.2, 2.05);
    await button(page, 'When the player touches it').click();
    await page.getByLabel('Do', { exact: true }).first().selectOption('end');
    await page.getByLabel('Result').selectOption('lose');
    await fill(page, 'Message at the end', 'Ouch.');
    await button(page, 'Remove step').last().click();

    await page.keyboard.press('Escape');
    await button(page, 'When a counter reaches a number').click();
    assert.equal(await page.getByLabel('Number to reach').inputValue(), '2', 'it asks for both coins');
    await fill(page, 'Message at the end', 'Both coins!');
    await allAccessible(page, 'the rules');
    await shoot(page, 'make-rules');
    const files = await download(page);
    await close();
    assert.ok([...files.keys()].some((f) => f.startsWith('veyra/physics')), 'physics goes with the game');

    const site = await visit(files);
    const game = site.page;
    await button(game, 'Start').click();
    await game.keyboard.down('ArrowUp');
    await game.getByText('Both coins!').waitFor({ timeout: 40000 });
    await game.keyboard.up('ArrowUp');
    await game.getByRole('heading', { name: 'You won' }).waitFor();
    await shoot(game, 'made-game-won');
    await button(game, 'Play again').click();
    await game.keyboard.down('ArrowDown');
    await game.getByText('Ouch.').waitFor({ timeout: 40000 });
    await game.getByRole('heading', { name: 'You lost' }).waitFor();
    await site.close();
  },
  async 'P4-10 P4-11 P4-18 every rule can be changed, and removing a counter says what went with it'() {
    const { page, close } = await open();
    await newProject(page);
    await mode(page, 'Play');
    await listed(page, 'Box').click();
    await page.getByLabel('In a game').selectOption('player');
    await fill(page, 'Jump height', 2);
    await page.getByLabel('Camera', { exact: true }).selectOption('fixed');
    await page.keyboard.press('Escape');
    await button(page, 'Add a counter').click();
    await fill(page, 'Starts at', 3);
    await page.getByLabel('Show it on screen').uncheck();
    await button(page, 'When the player falls off').click();
    await page.getByLabel('Do', { exact: true }).selectOption('count');
    await fill(page, 'Change by', -1);
    await button(page, 'When a counter reaches a number').click();
    await page.getByLabel('Direction').selectOption('atMost');
    await fill(page, 'Number to reach', 0);
    await page.getByLabel('Result').selectOption('lose');
    await button(page, 'When time has passed').click();
    await fill(page, 'Seconds', 20);
    const { player, counters: [counter], interactions } = await sceneOf(page);
    assert.deepEqual([player.jump, player.camera, counter.start, counter.show], [2, 'fixed', 3, false]);
    assert.deepEqual(interactions.map((it) => [it.when.event, it.when.is ?? it.when.seconds, it.when.value, it.do[0].action, it.do[0].by ?? it.do[0].result]),
      [['fall', undefined, undefined, 'count', -1], ['counter', 'atMost', 0, 'end', 'lose'], ['timer', 20, undefined, 'end', 'lose']]);
    await button(page, 'Remove counter 1').click();
    await page.getByText('The reactions that used this counter went with it').waitFor();
    assert.deepEqual((await sceneOf(page)).interactions.map((it) => it.when.event), ['timer']);
    await button(page, 'Undo').click();
    assert.equal((await sceneOf(page)).interactions.length, 3);
    // Without a player there is nothing left to stand, fall or touch.
    await listed(page, 'Box').click();
    await page.getByLabel('In a game').selectOption('none');
    assert.equal((await sceneOf(page)).player, undefined);
    await close();
  },
  async 'P4-16 the start window has a finished game, which can be won'() {
    const { page, close } = await open();
    await button(page, 'Projects').click();
    await button(page, 'Coin run').click();
    await page.waitForFunction(() => window.veyraEditor.store.state.scene.name === 'Coin run' && window.veyraEditor.viewport);
    await saved(page);
    // The way over the ledges is for people. Here the coins come to the runner.
    await page.evaluate(() => {
      const { store } = window.veyraEditor, { scene } = store.state;
      store.commit('Line up the coins', { ...scene, nodes: scene.nodes.map((n) => (/^coin-\d$/.test(n.id) ? { ...n, position: [0, 0.7, 2.6 - n.id.at(-1) * 0.8] } : n)) });
    });
    await button(page, 'Preview').click();
    await page.locator('.preview').getByRole('button', { name: 'Start' }).click();
    await page.keyboard.down('ArrowUp');
    await page.getByText('You found every coin.').waitFor({ timeout: 40000 });
    await page.keyboard.up('ArrowUp');
    await close();
  },
  async 'P4-19 P6-23 a page without physics leaves it out, and stays small'() {
    const { page, close } = await open();
    await newProject(page);
    const files = await download(page);
    await close();
    assert.deepEqual([...files.keys()].filter((f) => /physics/.test(f)), []);
    const site = await visit(files);
    const sent = [];
    site.page.on('response', (r) => sent.push(decodeURIComponent(r.url().split('/some/folder/')[1] || 'index.html')));
    await site.page.reload();
    await site.page.locator('.veyra-message').waitFor({ state: 'detached' });
    await site.page.waitForTimeout(500);
    const size = sent.reduce((sum, name) => sum + (files.has(name) ? gzipSync(files.get(name), { level: 9 }).length : 0), 0);
    assert.ok(sent.length > 3 && size < 250 * 1024, `${sent.length} files, ${size} bytes`);
    await site.close();
  },
  async 'P4-20 P6-23 a project from before games opens unchanged'() {
    const { page, close } = await open();
    const [old, robot] = await Promise.all([readFile('e2e/old-project.json', 'utf8'), readFile('apps/demo/public/assets/robot.glb')]);
    const buffer = Buffer.from(zipSync({ 'scene.json': strToU8(old), 'assets/robot.glb': robot }));
    await page.setInputFiles('#project-file', { name: 'old.veyra.zip', mimeType: 'application/zip', buffer }).catch(async () => {
      await button(page, 'Projects').click();
      await page.setInputFiles('#project-file', { name: 'old.veyra.zip', mimeType: 'application/zip', buffer });
    });
    const { name } = JSON.parse(old);
    await page.waitForFunction((n) => window.veyraEditor.store.state.scene.name === n, name);
    const now = await sceneOf(page);
    /** Everything the old file says, wherever it says it. New settings may stand beside it. */
    const keeps = (was, is, where) => {
      if (was === null || typeof was !== 'object') return assert.equal(is, was, where);
      if (Array.isArray(was)) assert.equal(is.length, was.length, where);
      for (const key of Object.keys(was)) keeps(was[key], is?.[key], `${where}.${key}`);
    };
    keeps(JSON.parse(old), now, 'scene');
    assert.deepEqual([now.player, now.counters, now.nodes.filter((n) => n.body)], [undefined, [], []]);
    await button(page, 'Preview').click();
    await page.locator('.preview canvas').waitFor();
    await page.waitForTimeout(500);
    assert.equal(await page.getByRole('button', { name: 'Start' }).count(), 0, 'it is not a game');
    await close();
  },
});

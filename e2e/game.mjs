// Plays small games in the built editor's preview, as a visitor would.
// Test titles name the criteria in specs/phase-4-games.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { button, newProject, open, run, shoot, mode } from './harness.mjs';

const axe = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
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
const hold = async (page, key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };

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
    await shoot(page, 'game-playing');
    await accessible(page, 'playing');
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('KeyD');
    await page.getByText('All three!').waitFor({ timeout: 8000 });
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
});

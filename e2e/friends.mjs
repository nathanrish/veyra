// Lets real browser pages into a scene while its author builds it. Run "npm run build" first.
// Test titles name the criteria in specs/phase-13-build-while-they-play.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'vite';
import { accessible, button, run, shoot, site } from './wholeSite.mjs';

const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const until = async (page, ask, arg, what) => { await page.waitForFunction(ask, arg, { timeout: 15_000 }).catch(() => assert.fail(what)); };

/** A studio with a game in it: a floor, a player, a coin and a door. */
async function studio(s, { game = true } = {}) {
  const page = await s.person({ viewport: { width: 1100, height: 700 } });
  // All pages share one clipboard, so each keeps what it copied to itself.
  await page.addInitScript(() => { localStorage['veyra-welcomed'] = 'yes'; navigator.clipboard.writeText = async (text) => { window.copied = text; }; });
  await s.signIn(page, 99, 'boss');
  await page.goto(`${s.url}/studio/`);
  await page.waitForFunction(() => window.veyraEditor?.viewport);
  if (game) await page.evaluate(() => {
    const { store } = window.veyraEditor, { scene } = store.state, look = { opacity: 1, roughness: 0.6, metalness: 0, glow: 0 };
    const at = (id, name, position, scale, shape, more) => ({ id, name, parent: null, position, rotation: [0, 0, 0], scale, visible: true, shape: { ...look, ...shape }, ...more });
    store.commit('Make a game', {
      ...scene, name: 'Coins', assets: [], timelines: [], journey: [], cameras: [], player: { node: 'hero', speed: 4, jump: 1.2, camera: 'follow' }, counters: [{ id: 'coins', name: 'Coins', start: 0, show: true }],
      camera: { position: [0, 6, 11], target: [0, 0.5, 0], fov: 40 },
      nodes: [...scene.nodes.filter((n) => n.light), at('ground', 'Ground', [0, -0.5, 0], [40, 1, 40], { type: 'box', color: '#6b7a5e' }, { body: 'solid' }),
        at('hero', 'Hero', [0, 0.5, 0], [0.8, 1, 0.8], { type: 'cylinder', color: '#e7c14a' }), at('coin', 'Coin', [0, 0.5, -5], [0.6, 0.6, 0.6], { type: 'sphere', color: '#ffd23e' })],
      interactions: [{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }, { action: 'count', counter: 'coins', by: 1 }] }],
    });
  });
  return page;
}
async function open(page) {
  await button(page, 'Invite').click();
  await button(page, 'Open the room').click();
  return link(page);
}
async function link(page) {
  await button(page, 'Copy the link').click();
  await button(page, 'Copied').waitFor();
  return page.evaluate(() => window.copied);
}
async function guest(s, address, name, options = {}) {
  const page = await s.person({ viewport: { width: 640, height: 460 }, ...options });
  await page.addInitScript(() => {
    // Lets a test cut the line.
    const Peer = RTCPeerConnection;
    window.peers = [];
    window.RTCPeerConnection = class extends Peer { constructor(...a) { super(...a); window.peers.push(this); } };
  });
  await page.goto(address);
  await page.getByLabel('Your name').fill(name);
  await button(page, 'Come in').click();
  await inside(page);
  return page;
}
/** Says what the page showed when somebody does not get in, since that tells a closed door from a slow one. */
const inside = async (page) => {
  const began = Date.now();
  // Being let in is up to the room. The first picture after that is up to the computer, and three pages may be drawing on this one.
  await page.getByText('You', { exact: true }).waitFor({ timeout: 15_000 }).then(() => page.waitForFunction(() => window.veyraVisit?.player, null, { timeout: 45_000 }))
    .catch(async () => assert.fail(`the guest did not come in, and reads: ${await page.locator('main').innerText()} (lines: ${await page.evaluate(() => window.peers.map((p) => `${p.connectionState}/${p.iceConnectionState}/${p.signalingState}`).join(', '))})`));
  if (Date.now() - began > 15_000) console.log(`     coming in took ${Date.now() - began} ms`);
};
const placeOf = (page, id) => page.evaluate((id) => { const o = (window.veyraVisit?.player ?? window.veyraEditor.viewport.live).view.object(id); o.updateWorldMatrix(true, false); return [o.matrixWorld.elements[12], o.matrixWorld.elements[13], o.matrixWorld.elements[14]]; }, id);
/** Goes somewhere in small steps, since nobody may leap. */
const go = async (page, at) => {
  await page.evaluate(async (at) => {
    const { player } = window.veyraVisit, from = player.stand.at, steps = Math.ceil(Math.hypot(...at.map((v, i) => v - from[i])));
    for (let i = 1; i <= steps; i++) { player.putAt({ at: at.map((v, k) => from[k] + (v - from[k]) * (i / steps)), facing: Math.PI }); await new Promise((f) => setTimeout(f, 200)); }
  }, at);
};
/** Holds a key, and waits until the figure has come to a stop, which takes a moment after the key is let go. */
const walk = async (page, key, ms) => {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForFunction(() => { const now = String(window.veyraVisit.player.stand.at.map((v) => v.toFixed(3))), still = window.stood === now; window.stood = now; return still; }, null, { polling: 400 });
};

/** The author's and the guest's side of a room without the pages around them, to say things there that no page would say. */
async function bare(s) {
  const { output } = [await build({ configFile: false, logLevel: 'error', build: { write: false, target: 'es2022', lib: { fileName: 'room', entry: 'packages/phone/src/room.ts', formats: ['es'] } } })].flat()[0];
  const page = await s.person();
  await s.signIn(page, 99, 'boss');
  await page.route('**/bare.js', (r) => r.fulfill({ contentType: 'text/javascript', body: output[0].code }));
  await page.evaluate(async () => {
    const { Room, Visit } = await import('/bare.js');
    window.said = [];
    window.room = new Room({
      stage: (stage, code) => { window.said.push(['stage', stage]); if (code) window.code = code; }, arrived: (g) => window.said.push(['arrived', g]),
      dropped: (g) => window.said.push(['dropped', g]), left: (g, why) => window.said.push(['left', g, why]), said: (g, words) => window.said.push(['said', g, words]),
    });
    window.visit = () => { const heard = []; const visit = new Visit({ stage: (stage, guest) => heard.push(guest ?? stage), said: (w) => heard.push(w), piece() {}, code() {} }); visit.join(window.code); return { visit, heard }; };
    window.room.open();
  });
  await until(page, () => window.code, null, 'no room');
  return page;
}

await run({
  async 'P13-01 P13-04 P13-05 P13-08 P13-09 P13-10 friends come in by a link, walk, and see the scene change'() {
    const s = await site(), page = await studio(s);
    await button(page, 'Invite').click();
    await page.getByText('Each of them gets a copy of this scene and its models.').waitFor();
    assert.deepEqual(s.world.calls.filter((c) => c.includes('/phone/')), [], 'nothing is sent before the room is opened');
    await button(page, 'Open the room').click();
    const address = await link(page);
    assert.match(address, /\/visit\/#[\w-]{22}$/);
    const ann = await guest(s, address, 'Ann');
    const ben = await guest(s, address, 'Ben');
    await page.getByText('2 of at most 8 guests').waitFor();
    await ann.getByText('Ben').waitFor();
    const before = await placeOf(ann, 'room-guest-1');
    await walk(ann, 'ArrowRight', 800);
    const after = await placeOf(ann, 'room-guest-1');
    assert.ok(after[0] - before[0] > 0.8, `Ann walked from ${before} to ${after}`);
    for (const other of [page, ben]) await until(other, (x) => { const o = (window.veyraVisit?.player ?? window.veyraEditor.viewport.live).view.object('room-guest-1'); return Math.abs(o.position.x - x) < 0.1; }, after[0], 'the others did not see Ann walk');
    // The author builds.
    await page.evaluate(() => { const { store } = window.veyraEditor; store.select('coin'); store.change('coin', 'Move Coin', { position: [2, 0.5, -3] }); });
    for (const g of [ann, ben]) await until(g, () => window.veyraVisit.scene.nodes.find((n) => n.id === 'coin').position[0] === 2 && window.veyraVisit.player.view.object('coin').position.x === 2, null, 'the coin did not move for a guest');
    // What one takes is taken for all, and counts once however often it is told.
    await go(ann, [2, 0.5, -1.6]);
    await walk(ann, 'ArrowUp', 900);
    for (const g of [ann, ben]) await g.getByText('Coins 1').waitFor();
    for (const g of [ann, ben]) assert.equal(await g.evaluate(() => window.veyraVisit.player.view.object('coin').visible), false);
    await ann.evaluate(() => { const { player } = window.veyraVisit; for (let i = 0; i < 3; i++) player.trigger({ event: 'touch', node: 'coin' }); });
    await ann.waitForTimeout(400);
    assert.equal(await ben.getByText('Coins 1').count(), 1);
    await shoot(page, 'friends-panel');
    await button(page, 'Hide this').click();
    await shoot(page, 'friends-author');
    await shoot(ann, 'friends-ann');
    await s.close();
  },

  async 'P13-02 P13-18 a guest is sent away, names are hidden, and a closed room stays closed'() {
    const s = await site(), page = await studio(s), first = await open(page);
    const ann = await guest(s, first, '<b>Ann</b>'), ben = await guest(s, first, 'x'.repeat(500), { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
    await page.getByText('<b>Ann</b>').waitFor();
    await page.getByText('x'.repeat(24), { exact: true }).waitFor();
    await accessible(page, 'the panel of the author');
    await accessible(ann, 'the page of a guest');
    await accessible(ben, 'the page of a guest on a phone');
    await shoot(ben, 'friends-phone');
    await page.getByLabel('Hide the names of guests').check();
    await ben.getByText('Guest 1').waitFor();
    assert.equal(await ben.getByText('Ann').count(), 0);
    await button(page, 'Send away Guest 1').click();
    await ann.getByText('You were sent away').waitFor();
    // The old link lets nobody in, and the one who stayed is still there.
    const again = await s.person();
    await again.goto(first);
    await accessible(again, 'the page before coming in');
    await button(again, 'Come in').click();
    const second = await link(page);
    assert.notEqual(second, first);
    await again.getByText('The room is closed').waitFor({ timeout: 40_000 });
    const cleo = await guest(s, second, '');
    await cleo.getByText('Guest 2').waitFor();
    await button(page, 'Close the room').click();
    for (const g of [ben, cleo]) await g.getByText('The room is closed').waitFor();
    await page.getByText('The old link no longer works.').waitFor();
    assert.equal(await page.evaluate(() => window.veyraEditor.viewport.live.scene.nodes.some((n) => n.id.startsWith('room-'))), false);
    assert.equal((await scene(page)).nodes.some((n) => n.id.startsWith('room-')), false, 'guests never become part of the project');
    await s.close();
  },

  async 'P13-12 P13-13 a dropped line comes back as the same person in the same place'() {
    const s = await site(), page = await studio(s);
    const address = await open(page), ann = await guest(s, address, 'Ann');
    await walk(ann, 'ArrowRight', 700);
    const before = await placeOf(ann, 'room-guest-1');
    const cut = (p) => p.evaluate(() => { for (const x of window.peers) x.close(); });
    // She is let in again only after both sides were seen without her.
    let letIn = () => {};
    const seen = new Promise((f) => { letIn = f; });
    await ann.route('**/api/phone/take', async (r) => { await seen; await r.continue().catch(() => {}); });
    await cut(ann);
    await page.getByText('Lost the connection, may come back').waitFor({ timeout: 20_000 });
    await ann.getByText('Everything holds still until it is back.').waitFor({ timeout: 20_000 });
    letIn();
    await until(ann, () => window.veyraVisit.player.speed === 1, null, 'Ann did not come back');
    await page.getByText('Lost the connection, may come back').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.guests li').count(), 1);
    const after = await placeOf(ann, 'room-guest-1');
    assert.ok(Math.hypot(...after.map((v, i) => v - before[i])) < 0.1, `Ann was at ${before} and is at ${after}`);
    await walk(ann, 'ArrowRight', 500);
    await until(page, (x) => window.veyraEditor.viewport.live.view.object('room-guest-1').position.x > x + 0.3, after[0], 'Ann cannot walk after coming back');
    // The author is gone for good.
    await page.close();
    await ann.getByText('Everything holds still until it is back.').waitFor({ timeout: 20_000 });
    const still = await placeOf(ann, 'room-guest-1');
    await walk(ann, 'ArrowRight', 400);
    assert.deepEqual(await placeOf(ann, 'room-guest-1'), still);
    await ann.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 5 * 60_000; });
    await ann.getByText(/The room is closed|cannot reach each other/).waitFor({ timeout: 40_000 });
    await s.close();
  },

  async 'P13-09 doors, balls, lamps and crates are the same for everyone'() {
    const s = await site(), page = await studio(s);
    const [door, ball, lamp] = await page.evaluate(() => {
      const { store } = window.veyraEditor;
      return [['door', [-3, 0, -3]], ['ball', [3, 0, -3]], ['lamp', [0, 0, -5]]].map(([is, at]) => { store.addThing(is, at); return store.state.selection; });
    });
    const address = await open(page), small = { viewport: { width: 400, height: 300 } };
    // Three pages with a lamp's shadows are much to draw for a computer without a graphics chip.
    await page.setViewportSize({ width: 600, height: 400 });
    const ann = await guest(s, address, 'Ann', small), ben = await guest(s, address, 'Ben', small);
    const live = (id, ask) => page.evaluate(([id, ask]) => window.veyraEditor.viewport.live.live[ask](id), [id, ask]);
    assert.equal(await live(door, 'isOpen'), false);
    const lit = await live(lamp, 'isOn'), from = await placeOf(page, ball);
    // A door opens by itself for whoever comes near, also for a guest, and everyone sees it.
    await go(ann, [-2.5, 0.5, -1.7]);
    await until(page, (id) => window.veyraEditor.viewport.live.live.isOpen(id), door, 'the door did not open for Ann');
    for (const g of [ann, ben]) await until(g, (id) => { const { player, scene } = window.veyraVisit, leaf = scene.nodes.find((n) => n.parent === id && n.name === 'Leaf'); return 2 * Math.acos(Math.min(1, Math.abs(player.view.object(leaf.id).quaternion.w))) > 0.5; }, door, 'a guest did not see the door open'); // By half a radian at least.
    // A press on something further away, and then the key that uses what is near.
    /** Points at something until the hand shows that it can be pressed, which takes until his physics is there. */
    const press = async (id) => {
      const { x, y } = await ben.evaluate((id) => window.veyraVisit.player.project(id), id), until = Date.now() + 15_000;
      for (let i = 0; await ben.mouse.move(x + (i % 2), y), await ben.evaluate(() => window.veyraVisit.player.canvas.style.cursor) !== 'pointer'; i++) { assert.ok(Date.now() < until, 'the ball cannot be pressed'); await ben.waitForTimeout(200); }
      await ben.mouse.click(x, y);
    };
    await press(ball);
    await until(page, ([id, x]) => { const o = window.veyraEditor.viewport.live.view.object(id); return Math.abs(o.position.x - x) > 0.5 || Math.abs(o.position.z + 3) > 0.5; }, [ball, from[0]], 'the ball did not roll');
    await go(ann, [0, 0.5, -4]);
    await ann.getByText(/^Turn (on|off) /).waitFor();
    await ann.keyboard.press('e');
    await until(page, ([id, lit]) => window.veyraEditor.viewport.live.live.isOn(id) !== lit, [lamp, lit], 'the lamp did not change');
    await until(ben, ([id, lit]) => window.veyraVisit.player.live.isOn(id) !== lit, [lamp, lit], 'the lamp did not change for Ben');
    // At rest all pages agree.
    await page.waitForFunction((id) => { const o = window.veyraEditor.viewport.live.view.object(id).position, still = window.was && window.was.distanceTo(o) < 1e-3; window.was = o.clone(); return still; }, ball, { polling: 1000, timeout: 30_000 });
    await page.waitForTimeout(1000);
    const stands = (p) => p.evaluate(() => { const { view } = window.veyraVisit?.player ?? window.veyraEditor.viewport.live, all = {}; for (const n of (window.veyraVisit ?? window.veyraEditor.store.state).scene.nodes) { if (n.light?.type === 'sun') continue; /* It goes along with whoever looks. */ const o = view.object(n.id); all[n.name + n.id] = [...o.position.toArray(), ...o.quaternion.toArray()]; } return all; });
    const [here, ...there] = [await stands(page), await stands(ann), await stands(ben)];
    for (const other of there) for (const id in here) {
      const [a, b] = [here[id], other[id]], far = Math.hypot(...[0, 1, 2].map((i) => a[i] - b[i])), turned = 2 * Math.acos(Math.min(1, Math.abs([3, 4, 5, 6].reduce((sum, i) => sum + a[i] * b[i], 0)))) * (180 / Math.PI);
      assert.ok(far < 0.05 && turned < 1, `${id} is ${far} away and turned by ${turned}`);
    }
    await shoot(ann, 'friends-things');
    await s.close();
  },

  async 'P13-12 someone whose computer freezes while it starts stays in the room'() {
    const s = await site(), page = await studio(s), address = await open(page), ann = await guest(s, address, 'Ann');
    await ann.evaluate(() => { const until = Date.now() + 14_000; while (Date.now() < until); });
    await ann.waitForTimeout(2500);
    assert.deepEqual(await ann.evaluate(() => window.peers.map((p) => p.connectionState)), ['connected'], 'she had to join again');
    await s.close();
  },

  async 'P13-06 no change leaves a guest inside something solid, or out of the game'() {
    const s = await site(), page = await studio(s), address = await open(page), ann = await guest(s, address, 'Ann');
    const change = (work) => page.evaluate(work);
    await change(() => { const { store } = window.veyraEditor, { scene } = store.state, wall = { ...scene.nodes.find((n) => n.id === 'ground'), id: 'wall', name: 'Wall', position: [0, 1.5, 1.4], scale: [3, 3, 3] }; store.commit('Add a wall', { ...scene, nodes: [...scene.nodes, wall] }); });
    await until(ann, () => window.veyraVisit.player.scene.nodes.some((n) => n.id === 'wall'), null, 'no wall');
    const free = async () => { await ann.waitForTimeout(700); const [x, , z] = await placeOf(ann, 'room-guest-1'); assert.ok(Math.abs(x) > 1.8 || Math.abs(z - 1.4) > 1.8, `Ann is inside the wall at ${x}, ${z}`); };
    await free();
    const [x] = await placeOf(ann, 'room-guest-1');
    await until(page, (x) => Math.abs(window.veyraEditor.viewport.live.view.object('room-guest-1').position.x - x) < 0.1, x, 'the author still sees Ann in the wall');
    // Another size for the player, and so for everyone.
    await change(() => window.veyraEditor.store.change('hero', 'Resize Hero', { scale: [1.2, 1.6, 1.2], position: [0, 0.8, 0] }));
    await until(ann, () => window.veyraVisit.player.view.object('room-guest-1').scale.y === 1.6, null, 'Ann kept the old size');
    await free();
    // Without a floor she falls, and comes back to where she began.
    await change(() => window.veyraEditor.store.remove?.('ground') ?? window.veyraEditor.store.commit('Delete Ground', (({ nodes, ...rest }) => ({ ...rest, nodes: nodes.filter((n) => n.id !== 'ground') }))(window.veyraEditor.store.state.scene)));
    await until(ann, () => window.veyraVisit.player.view.object('room-guest-1').position.y < -2, null, 'Ann does not fall');
    await page.evaluate(() => window.veyraEditor.store.undo());
    await until(ann, () => window.veyraVisit.player.scene.nodes.some((n) => n.id === 'ground') && Math.abs(window.veyraVisit.player.view.object('room-guest-1').position.y) < 1, null, 'Ann does not stand again');
    const was = await placeOf(ann, 'room-guest-1');
    await walk(ann, 'ArrowRight', 600);
    assert.notDeepEqual(await placeOf(ann, 'room-guest-1'), was);
    await s.close();
  },

  async 'P13-07 a large model has a stand-in until it is there, and play goes on'() {
    const s = await site(), page = await studio(s), address = await open(page), ann = await guest(s, address, 'Ann');
    // Ten megabytes, by leaving room at the end of the file.
    const robot = await readFile('apps/demo/public/assets/robot.glb'), json = robot.readUInt32LE(12), more = 10_000_000;
    const big = Buffer.concat([robot.subarray(0, 20 + json), Buffer.alloc(more, ' '), robot.subarray(20 + json)]);
    big.writeUInt32LE(big.length, 8);
    big.writeUInt32LE(json + more, 12);
    await ann.evaluate(() => { window.boxes = 0; window.gaps = []; let last = performance.now(); const look = () => { const now = performance.now(); window.gaps.push(now - last); last = now; if (window.veyraVisit.player.scene.nodes.some((n) => n.id.startsWith('room-waiting-'))) window.boxes++; requestAnimationFrame(look); }; look(); });
    await page.locator('input[type=file][accept*=glb]').first().setInputFiles({ name: 'Big robot.glb', mimeType: 'model/gltf-binary', buffer: big });
    await until(ann, () => window.veyraVisit.scene.assets.length === 1 && window.veyraVisit.player.scene.nodes.some((n) => n.asset), null, 'the model did not arrive');
    const { boxes, longest } = await ann.evaluate(() => ({ boxes: window.boxes, longest: Math.max(...window.gaps) }));
    assert.ok(boxes > 0, 'there was no stand-in');
    console.log('     longest pause', Math.round(longest), 'ms, frames with a stand-in', boxes);
    assert.equal(await ann.evaluate(() => window.veyraVisit.player.scene.nodes.some((n) => n.id.startsWith('room-waiting-'))), false);
    await s.close();
  },

  async 'P13-07 P13-08 a guest sees a detailed shape, and each change to it'() {
    const s = await site(), page = await studio(s), address = await open(page), ann = await guest(s, address, 'Ann');
    const idle = () => page.waitForFunction(() => { const { working, engine, notice } = window.veyraEditor.store.state; return notice || (window.veyraEditor.store.detail && working === null && engine.is !== 'fetching' && engine.is !== 'starting'); }, null, { timeout: 60_000 });
    /** The shape that the author has now is what the guest is shown, and not a stand-in for it. */
    const seen = async (what) => {
      const asset = (await scene(page)).nodes.find((n) => n.id === 'coin').asset;
      assert.match(asset, /^detail-/);
      await until(ann, (asset) => { const { player } = window.veyraVisit, node = player.scene.nodes.find((n) => n.id === 'coin'); let faces = 0; player.view.object('coin').traverse((o) => { if (o.geometry) faces += (o.geometry.index ?? o.geometry.attributes.position).count / 3; }); return node.asset === asset && faces > 12; }, asset, what);
      return asset;
    };
    await page.evaluate(async () => { const { store } = window.veyraEditor; store.select('coin'); await store.addDetail('coin'); await store.answer(true); });
    await idle();
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.notice), null);
    const first = await seen('the detailed shape did not arrive');
    await page.evaluate(() => { const { store } = window.veyraEditor; store.setShapeMode('face'); store.choosePart(store.editable.parts('face')[0], false); store.moveParts('Move Faces', { by: [0, 1, 0] }); });
    await page.waitForFunction((first) => window.veyraEditor.store.state.scene.nodes.find((n) => n.id === 'coin').asset !== first, first, { timeout: 30_000 });
    await idle();
    assert.notEqual(await seen('the change to the detailed shape did not arrive'), first);
    await shoot(ann, 'friends-detail');
    await s.close();
  },

  async 'P13-11 P13-05 on a slow line that loses messages, one\'s own figure answers at once'() {
    const s = await site(), page = await studio(s), slow = (share) => {
      window.share = share;
      // 100 ms each way, and every fiftieth message late by another round, or lost if nobody waits for it.
      const { send } = RTCDataChannel.prototype;
      const lines = new Map();
      RTCDataChannel.prototype.send = function (data) {
        const lost = Math.random() < window.share;
        if (lost && this.label === 'moves') return;
        const at = Math.max(performance.now() + 100 + (lost ? 200 : 0), this.label === 'moves' ? 0 : lines.get(this) ?? 0);
        lines.set(this, at);
        setTimeout(() => { if (this.readyState === 'open') send.call(this, data); }, at - performance.now());
      };
    };
    await page.evaluate(slow, 0.02);
    const address = await open(page), ann = await guest(s, address, 'Ann', { viewport: { width: 320, height: 240 } });
    await page.setViewportSize({ width: 800, height: 400 }); // Drawn without a graphics chip, a large picture takes longer than the line.
    await ann.evaluate(slow, 0.02);
    const { first, back } = await ann.evaluate(async () => {
      const { player } = window.veyraVisit, x = () => player.stand.at[0], from = x(), began = performance.now();
      dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', bubbles: true }));
      player.canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', bubbles: true }));
      let first = 0, most = from, back = 0, frames = 0;
      while (performance.now() - began < 3000) { await new Promise(requestAnimationFrame); frames++; if (!first && x() > from + 0.001) first = frames; most = Math.max(most, x()); back = Math.max(back, most - x()); }
      return { first, back };
    });
    assert.ok(first > 0 && first <= 3, `she moved after ${first} pictures`);
    assert.ok(back < 0.3, `she was pulled back by ${back}`);
    // Fifty changes, and how long each takes to be seen on a line that is only slow.
    for (const p of [page, ann]) await p.evaluate(() => { window.share = 0; });
    const zero = async (p) => p.evaluate(() => Date.now() - performance.now());
    const [a, b] = [await zero(page), await zero(ann)];
    await ann.evaluate(() => { window.seen = {}; const look = () => { const x = window.veyraVisit.scene.nodes.find((n) => n.id === 'coin').position[1]; window.seen[x] ??= performance.now(); if (!window.enough) requestAnimationFrame(look); }; look(); });
    const made = await page.evaluate(async () => { const made = {}; for (let i = 1; i <= 50; i++) { const y = 1 + i / 100; window.veyraEditor.store.change('coin', 'Move Coin', { position: [5, y, 5] }); made[y] = performance.now(); await new Promise((f) => setTimeout(f, 90)); } return made; });
    await until(ann, () => window.veyraVisit.scene.nodes.find((n) => n.id === 'coin').position[1] === 1.5, null, 'the last change did not arrive');
    const seen = await ann.evaluate(() => { window.enough = true; return window.seen; });
    const took = Object.entries(made).map(([y, at]) => { const later = Object.entries(seen).filter(([v]) => Number(v) >= Number(y) && Number(v) <= 1.5).map(([, t]) => t); return Math.min(...later) + b - at - a; }).sort((x, y) => x - y);
    console.log('     a change is seen after', Math.round(took[25]), 'ms, the slowest of 95% after', Math.round(took[47]), 'ms');
    assert.ok(took[47] < 500, `95% of the changes took up to ${took[47]} ms`);
    assert.deepEqual(await ann.evaluate(() => window.veyraVisit.scene), await scene(page));
    await s.close();
  },

  async 'P13-03 P13-15 P13-17 eight fit, and nothing but movement and touches is heard from a guest'() {
    const s = await site(), page = await bare(s);
    await page.evaluate(() => { window.all = Array.from({ length: 9 }, () => window.visit()); });
    await page.waitForFunction(() => window.all.every((v) => v.heard.some((h) => typeof h === 'number' || ['full', 'ended', 'unreachable', 'unavailable'].includes(h))), null, { timeout: 90_000 }).catch(() => {});
    const got = await page.evaluate(() => window.all.map((v) => v.heard.find((h) => typeof h === 'number' || h === 'full')));
    assert.deepEqual(got.sort(), [1, 2, 3, 4, 5, 6, 7, 8, 'full'], `they heard ${await page.evaluate(() => JSON.stringify([window.all.map((v) => v.heard.filter((h) => typeof h !== 'object')), window.said.slice(0, 40)]))}`);
    const heard = await page.evaluate(async () => {
      const { visit } = window.all.find((v) => v.heard.includes(1)), from = window.said.length;
      for (const words of [{ say: 'change', change: { gone: ['floor'] } }, { say: 'at', n: 1, at: [1, 2], facing: 0 }, { say: 'did', event: { event: 'load' } }, { say: 'at', n: 1, at: [1, 2, 3], facing: 0, guest: 2 }, { say: 'use', node: '../x' }]) visit.say(words);
      await new Promise((f) => setTimeout(f, 1500));
      const heard = window.said.slice(from);
      visit.say({ say: 'hello', name: 'x'.repeat(200_000) });
      for (let i = 0; i < 1000; i++) visit.say({ say: 'at', n: i, at: [0, 0, 0], facing: 0 });
      await new Promise((f) => setTimeout(f, 1500));
      return { heard, after: window.said.slice(from).filter(([what]) => what === 'left'), many: window.said.slice(from).length };
    });
    assert.deepEqual(heard.heard, [['said', 1, { say: 'at', n: 1, at: [1, 2, 3], facing: 0 }]], 'as guest 1, whatever it claims');
    assert.deepEqual(heard.after, [['left', 1, 'flood']]);
    assert.ok(heard.many < 200);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(window.all.map((v) => v.heard))), /candidate|\d+\.\d+\.\d+\.\d+/, 'nobody hears an address');
    await page.evaluate(() => window.room.close());
    await until(page, () => window.all.slice(0, 9).every((v) => v.heard.some((h) => ['ended', 'full', 'away'].includes(h))), null, 'someone was not told that the room is closed');
    assert.equal((await s.db.query('select count(*)::int as n from phones')).rows[0].n <= 1, true);
    await s.close();
  },

  async 'P13-03 a crowd comes in through a slow door, and one who turns back does not block it'() {
    const s = await site(), page = await bare(s);
    // The author's computer takes long to say how it can be reached, so most of the time nobody can be let in just now.
    await page.route('**/api/phone/wait', async (r) => { await new Promise((f) => setTimeout(f, 4000)); await r.continue().catch(() => {}); });
    const code = await page.evaluate(() => window.code);
    assert.equal(await page.evaluate(async (code) => (await fetch('/api/phone/take', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })).status, code), 200, 'someone looks in and turns back');
    const waited = await page.evaluate(async () => {
      const began = performance.now(), all = Array.from({ length: 9 }, () => window.visit());
      const over = (h) => typeof h === 'number' || ['full', 'ended', 'unreachable', 'unavailable'].includes(h);
      while (!all.every((v) => v.heard.some(over)) && performance.now() - began < 110_000) await new Promise((f) => setTimeout(f, 100));
      return { took: performance.now() - began, got: all.map((v) => v.heard.find(over)) };
    });
    assert.deepEqual(waited.got.sort(), [1, 2, 3, 4, 5, 6, 7, 8, 'full']);
    assert.ok(waited.took > 15_000, `the door was not slow: ${waited.took} ms`);
    console.log('     nine came through a slow door in', Math.round(waited.took / 1000), 's');
    await s.close();
  },

  async 'P13-14 without the service nobody can come in, and building goes on'() {
    const s = await site(), page = await studio(s);
    s.world.broken = true;
    await button(page, 'Invite').click();
    await button(page, 'Open the room').click();
    await page.getByText('The site did not answer, so nobody can come in. Building goes on as before.').waitFor({ timeout: 30_000 });
    await page.evaluate(() => window.veyraEditor.store.change('coin', 'Move Coin', { position: [1, 0.5, 1] }));
    await until(page, () => window.veyraEditor.store.state.save === 'saved', null, 'the project was not saved');
    s.world.broken = false;
    await button(page, 'Open a new room').click();
    await link(page);
    await s.close();
  },

  async 'P13-16 a scene that is not one is refused, and nothing in it runs'() {
    const s = await site(), page = await bare(s), code = await page.evaluate(() => window.code);
    const ann = await s.person(), asked = [];
    ann.on('request', (r) => { if (!r.url().startsWith(s.url) && !/^(blob|data):/.test(r.url())) asked.push(r.url()); });
    await ann.goto(`${s.url}/visit/#${code}`);
    await button(ann, 'Come in').click();
    await until(page, () => window.said.some(([what]) => what === 'said'), null, 'nobody came');
    const good = { formatVersion: 1, name: '<img src=x onerror="window.ran=1">', nodes: [{ id: 'box', name: '<script>window.ran=1</script>', shape: { type: 'box' } }], interactions: [{ when: { event: 'load' }, do: [{ action: 'openLink', url: 'https://example.com/' }] }, { when: { event: 'click', node: 'box' }, do: [{ action: 'openLink', url: 'https://example.com/' }] }] };
    await page.evaluate((scene) => { window.room.say({ say: 'scene', scene, sizes: {} }); window.room.say({ say: 'people', host: '<b onclick=1>', all: [{ guest: 1, name: 'x' }, 7, null] }); window.room.say({ say: 'world', world: { moved: { box: 'x', nothing: [1] }, offers: 'no', values: [], ending: 1 }, at: { 3: 'x' } }); }, good);
    await inside(ann);
    await ann.waitForTimeout(300);
    await ann.mouse.click(600, 380);
    assert.equal(ann.context().pages().length, 1, 'a link was opened');
    await page.evaluate(() => window.room.say({ say: 'change', change: { nodes: [{ id: 'box', shape: { type: 'box', color: 'url(https://example.com/x)' } }] } }));
    await ann.getByText('This scene could not be shown').waitFor();
    assert.equal(await ann.evaluate(() => window.ran), undefined);
    assert.deepEqual(asked, []);
    await s.close();
  },
}, 1); // One after another, because each opens several pages that all draw.

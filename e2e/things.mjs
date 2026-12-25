// Doors, cars and lamps, and playing inside the studio while building.
// Test titles name the criteria in specs/phase-9-things-that-work.md that they prove.
import assert from 'node:assert/strict';
import { accessible, button, colours, download, light, listed, mode, named, newProject, nodes, open, ready, selection, run, saved, shoot, visit } from './harness.mjs';
import { walker } from './walker.mjs';

const live = (page, what, arg) => page.evaluate(([what, arg]) => {
  const { live } = window.veyraEditor.viewport;
  if (!live) return null;
  if (what === 'at') return live.view.object(arg).getWorldPosition(live.view.target.clone()).toArray();
  if (what === 'driving') return live.live.driving;
  return live.live[what](arg);
}, [what, arg]);
/** Waits until a live value passes a test. */
const until = async (page, what, arg, test) => {
  for (const end = Date.now() + 25000; Date.now() < end; await page.waitForTimeout(50)) if (test(await live(page, what, arg))) return;
  assert.fail(`${what} ${arg} stayed ${await live(page, what, arg)}, not ${test}`);
};
/** The buttons that add things: in the list on the left a thing has the same name. */
const add = (page, name) => page.locator('.add').getByRole('button', { name, exact: true });
/** The less common things, behind the More button. */
const addMore = async (page, name) => { await add(page, 'More').click(); await add(page, name).click(); };
const playHere = async (page) => { await button(page, 'Play here').click(); await page.waitForFunction(() => window.veyraEditor.viewport.live); };
const stopped = (page) => page.waitForFunction(() => !window.veyraEditor.viewport.live && !window.veyraEditor.store.state.running);
const sceneOf = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
const changeNode = (page, id, change) => page.evaluate(([id, change]) => window.veyraEditor.store.change(id, 'Change', change), [id, change]);
/** Presses the middle of something in the playing picture. */
const press = async (page, id) => {
  const at = await page.evaluate((id) => {
    const { live } = window.veyraEditor.viewport;
    const middle = live.view.object(id).getWorldPosition(live.view.target.clone()).project(live.view.camera);
    const box = live.canvas.getBoundingClientRect();
    return { x: box.left + ((middle.x + 1) / 2) * box.width, y: box.top + ((1 - middle.y) / 2) * box.height };
  }, id);
  await page.mouse.click(at.x, at.y);
};
const partOf = async (page, thing, name) => { const all = await nodes(page); const { id } = all.find((n) => n.name === thing); return all.find((n) => n.parent === id && n.name === name).id; };
const asPlayer = async (page, at) => {
  const box = await named(page, 'Box');
  await page.evaluate((id) => window.veyraEditor.store.setRole(id, 'player'), box.id);
  if (at) await changeNode(page, box.id, { position: at });
  return box.id;
};

await run({
  async 'P9-01 P9-08 each thing works in the studio with nothing set'() {
    const { page, close } = await open();
    await newProject(page);
    for (const name of ['Door', 'Car', 'Floor lamp']) await add(page, name).click();
    const [door, car, lamp] = [await named(page, 'Door'), await named(page, 'Car'), await named(page, 'Floor lamp')];
    await playHere(page);
    assert.equal(await page.locator('.inspector').isVisible(), true, 'the panels are still there');
    await page.getByText('Keys go to the game.').waitFor();
    await press(page, await partOf(page, 'Door', 'Leaf'));
    await until(page, 'isOpen', door.id, Boolean);
    await press(page, await partOf(page, 'Floor lamp', 'Globe'));
    assert.equal(await live(page, 'isOn', lamp.id), false);
    await press(page, await partOf(page, 'Car', 'Body'));
    assert.equal(await live(page, 'driving'), car.id);
    const [, , z] = await live(page, 'at', car.id);
    await page.keyboard.down('ArrowUp');
    await until(page, 'at', car.id, (v) => v[2] > z + 4);
    await shoot(page, 'things-drive');
    await page.keyboard.up('ArrowUp');
    await accessible(page, 'playing in the studio');
    await page.keyboard.press('Escape');
    await stopped(page);
    assert.deepEqual((await named(page, 'Car')).position, car.position);
    await close();
  },
  async 'P9-03 the player gets into a car, and out of it on the side without a wall'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Car').click();
    const car = await named(page, 'Car');
    const [x, , z] = car.position;
    const hero = await asPlayer(page, [x - 2.2, 0.5, z]);
    await page.evaluate(([x, z]) => window.veyraEditor.store.add({ name: 'Wall', shape: { type: 'box' }, position: [x + 1.4, 1, z], scale: [0.2, 2, 200], body: 'solid' }), [x, z]);
    await playHere(page);
    await page.getByRole('button', { name: 'Drive Car' }).hover();
    await accessible(page, 'pointing at what can be used'); // The studio's own buttons turn dark.
    await page.keyboard.press('KeyE');
    assert.equal(await live(page, 'driving'), car.id);
    await page.keyboard.down('KeyW');
    await until(page, 'at', car.id, (v) => v[2] > z + 3);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyE');
    assert.equal(await live(page, 'driving'), null);
    const [heroX] = await live(page, 'at', hero), [carX] = await live(page, 'at', car.id);
    assert.ok(heroX < carX - 1, `beside it, away from the wall: ${heroX} and ${carX}`);
    await close();
  },
  async 'P9-04 a lamp lights what is near it, and counts among the eight'() {
    const { page, close } = await open({ fullLight: true });
    await newProject(page);
    await add(page, 'Floor lamp').click();
    const lamp = await named(page, 'Floor lamp');
    // Nothing else shines, so what is seen on the floor is the lamp's.
    await page.evaluate(() => { const { store } = window.veyraEditor; for (const n of store.state.scene.nodes) if (n.light && n.light.type !== 'lamp') store.change(n.id, 'Dim', { visible: false }); });
    await playHere(page);
    const foot = await page.evaluate((id) => {
      const { live } = window.veyraEditor.viewport, v = live.view, box = live.canvas.getBoundingClientRect();
      const p = v.object(id).getWorldPosition(v.target.clone()); p.x += 0.2; p.z += 0.7; p.project(v.camera);
      return { x: Math.round(box.left + ((p.x + 1) / 2) * box.width), y: Math.round(box.top + ((1 - p.y) / 2) * box.height) };
    }, lamp.id);
    const seen = async () => light((await colours(page, [foot]))[0]);
    const globe = await partOf(page, 'Floor lamp', 'Globe');
    const lit = await seen();
    await press(page, globe);
    const dark = await seen();
    await press(page, globe);
    const again = await seen();
    assert.ok(lit > dark + 25, `lit ${lit}, dark ${dark}`);
    assert.ok(Math.abs(again - lit) < 3, `lit ${lit}, again ${again}`);
    await button(page, 'Stop').click();
    for (let i = 0; i < 7; i++) await add(page, 'Floor lamp').click();
    const { length } = await nodes(page);
    await add(page, 'Floor lamp').click();
    await page.getByText('A scene can have up to 8 lamps.').waitFor();
    assert.equal((await nodes(page)).length, length);
    await close();
  },
  async 'P9-05 P9-06 settings are its own, undo as one step, and reach the published page'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Door').click();
    const { id } = await named(page, 'Door');
    const kind = async () => (await nodes(page)).find((n) => n.id === id).kind;
    assert.equal(await page.getByLabel('Top speed').count(), 0);
    await page.getByLabel('Hinges', { exact: true }).selectOption('right');
    assert.equal((await kind()).hinge, 'right');
    await button(page, 'Undo').click();
    assert.equal((await kind()).hinge, 'left');
    await button(page, 'Redo').click();
    const field = page.getByLabel('Opens to', { exact: true });
    await field.fill('45');
    await field.blur();
    await page.getByLabel('What it is').selectOption('');
    assert.equal(await kind(), undefined);
    await button(page, 'Undo').click();
    assert.deepEqual({ hinge: (await kind()).hinge, widest: (await kind()).widest }, { hinge: 'right', widest: 45 });
    await shoot(page, 'things-door-settings');
    await saved(page);
    await page.reload();
    await ready(page);
    assert.equal((await kind()).widest, 45);

    const files = await download(page);
    assert.ok([...files.keys()].some((f) => /^veyra\/things-/.test(f)), 'it carries what makes doors work');
    assert.ok(![...files.keys()].some((f) => /^veyra\/physics-/.test(f)), 'and not what only a game needs');
    const site = await visit(files);
    await site.page.keyboard.press('Tab');
    const use = site.page.locator('.veyra-things button');
    assert.equal(await use.textContent(), 'Open Door');
    await use.focus();
    await site.page.keyboard.press('Enter');
    await site.page.waitForFunction(() => document.querySelector('.veyra-things button').textContent === 'Shut Door');
    await shoot(site.page, 'things-published-door');
    await site.close();
    await close();
  },
  async 'P9-07 a counter counts each time a door opens'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Door').click();
    const { id } = await named(page, 'Door');
    await page.evaluate(() => window.veyraEditor.store.addCounter());
    await mode(page, 'Play');
    await button(page, 'When it opens').click();
    await playHere(page);
    const leaf = await partOf(page, 'Door', 'Leaf');
    const post = await partOf(page, 'Door', 'Left post');
    for (const times of [1, 2]) {
      await press(page, times === 1 ? leaf : post);
      await page.locator('.veyra-score').getByText(`Points ${times}`, { exact: true }).waitFor();
      await press(page, post);
      await until(page, 'isOpen', id, (v) => !v);
    }
    await close();
  },
  async 'P9-08 P9-12 keys walk or type, never both, and Escape puts everything back'() {
    const { page, close } = await open();
    await newProject(page);
    const hero = await asPlayer(page);
    const before = await sceneOf(page);
    await playHere(page);
    await page.keyboard.down('KeyD');
    await until(page, 'at', hero, (v) => Math.hypot(v[0], v[2]) > 1);
    await page.keyboard.up('KeyD');
    await listed(page, 'Floor').click();
    await page.getByText('Keys go to the studio. Press the picture to play on.').waitFor();
    // Once it has glided to a stop. Counted in drawn frames, because a slow machine may draw none between two looks.
    await page.evaluate(async (id) => {
      const { live } = window.veyraEditor.viewport;
      const at = live.view.object(id).position;
      for (let still = 0; still < 10;) {
        const { x, z } = at;
        await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
        still = x === at.x && z === at.z ? still + 1 : 0;
      }
    }, hero);
    const from = await live(page, 'at', hero);
    const name = page.getByLabel('Name', { exact: true });
    await name.fill('');
    await name.pressSequentially('wasd12');
    await page.waitForTimeout(400);
    const to = await live(page, 'at', hero);
    assert.ok(Math.hypot(to[0] - from[0], to[2] - from[2]) < 0.02, `typing moved the player from ${from} to ${to}`);
    assert.equal((await nodes(page)).find((n) => n.id === 'node-3').name, 'wasd12');
    await page.locator('.viewport canvas').click({ position: { x: 300, y: 200 } });
    await page.getByText('Keys go to the game.').waitFor();
    await name.focus();
    await page.keyboard.press('Escape');
    await stopped(page);
    const after = await sceneOf(page);
    assert.deepEqual(after.nodes.find((n) => n.id === hero), before.nodes.find((n) => n.id === hero));
    await close();
  },
  async 'P9-08 play can be stopped, and started again, before it has begun'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Box').click();
    const id = await selection(page);
    const plays = await page.evaluate(async (id) => {
      const { store, viewport } = window.veyraEditor;
      const settled = () => new Promise((done) => setTimeout(done, 400));
      const reshape = (type) => store.change(id, 'Shape', { shape: { ...store.state.scene.nodes.find((n) => n.id === id).shape, type } });
      for (const type of ['sphere', 'box', 'cylinder']) {
        store.startPlay();
        reshape(type); // What is selected is built anew while the player is still loading.
        store.stopPlay();
        await settled();
        store.clock.seek(Math.random()); // Draws again, which logs an error if the handles hold something that is gone.
        await settled();
        if (viewport.live) return 'played after it was stopped';
      }
      store.startPlay(); store.stopPlay(); store.startPlay();
      for (const end = Date.now() + 20000; !viewport.live && Date.now() < end;) await settled();
      const first = viewport.live;
      await settled();
      return !first ? 'did not play' : first === viewport.live ? 'once' : 'twice';
    }, id);
    assert.equal(plays, 'once');
    await page.evaluate(() => window.veyraEditor.store.stopPlay());
    await stopped(page);
    await close();
  },
  async 'P9-09 a change shows at once, while the score, the player and a falling ball carry on'() {
    const { page, errors, close } = await open();
    await newProject(page);
    const hero = await asPlayer(page, [2, 0.5, 2]);
    const { ball, wall } = await page.evaluate(() => {
      const { store } = window.veyraEditor;
      const ball = store.add({ name: 'High ball', shape: { type: 'sphere' }, position: [-3, 60, 0], body: 'falling' });
      const wall = store.add({ name: 'Wall', shape: { type: 'box', color: '#ffffff' }, position: [-2, 1, -3], scale: [3, 2, 0.2] });
      store.addCounter();
      store.commit('Count', { ...store.state.scene, interactions: [{ when: { event: 'key', key: 'KeyC' }, do: [{ action: 'count', counter: 'counter-1', by: 1 }] }] });
      return { ball, wall };
    });
    await playHere(page);
    for (let i = 0; i < 3; i++) await page.keyboard.press('KeyC');
    await page.locator('.veyra-score').getByText('Points 3', { exact: true }).waitFor();
    await page.keyboard.down('KeyD');
    await until(page, 'at', hero, (v) => v[0] !== 2);
    await page.keyboard.up('KeyD');
    const took = await page.evaluate(async ([ball, wall]) => {
      const { store, viewport: { live } } = window.veyraEditor;
      const height = () => live.view.object(ball).position.y;
      const before = height();
      const began = performance.now();
      const node = store.state.scene.nodes.find((n) => n.id === wall);
      store.change(wall, 'Colour', { shape: { ...node.shape, color: '#ff0000' } });
      const box = store.add({ name: 'New box', shape: { type: 'box' }, position: [0, 3, -2], body: 'falling' });
      live.view.object(box);
      const work = performance.now() - began;
      const red = live.view.object(wall).material.color.r > 0.9 && live.view.object(wall).material.color.g < 0.1;
      return { work, red, jump: Math.abs(height() - before) };
    }, [ball, wall]);
    assert.ok(took.red);
    assert.ok(took.work < 100, `the change took ${took.work} ms`);
    assert.ok(took.jump < 0.01, `the ball jumped ${took.jump}`);
    await page.waitForTimeout(300);
    assert.equal(await live(page, 'value', 'counter-1'), 3);
    assert.notEqual((await live(page, 'at', hero))[0], 2);
    const [, y] = await live(page, 'at', ball);
    await until(page, 'at', ball, (v) => v[1] < y - 1); // And falls on.
    // What an author adds now works now.
    await page.evaluate(() => window.veyraEditor.store.addThing('door', [0, 0, 2]));
    const door = await named(page, 'Door');
    await until(page, 'isOpen', door.id, (v) => v !== null);
    await page.evaluate((id) => window.veyraEditor.store.setKind(id, 'lamp'), wall);
    assert.equal(await live(page, 'isOn', wall), true);
    assert.deepEqual(errors, []);
    await close();
  },
  async 'P9-09 P9-10 things are moved by hand while it runs, and only that is kept'() {
    const { page, close } = await open();
    await newProject(page);
    await page.evaluate(() => {
      const { store } = window.veyraEditor;
      store.setRole('node-3', 'solid');
      store.add({ name: 'Crate', shape: { type: 'box' }, position: [2, 3, 0], body: 'falling' });
      store.add({ name: 'Chair', shape: { type: 'box' }, position: [-2, 0.5, 0], scale: [0.6, 1, 0.6] });
    });
    const crate = await named(page, 'Crate'), chair = await named(page, 'Chair');
    await playHere(page);
    await until(page, 'at', crate.id, (v) => v[1] < 0.52);
    await button(page, 'Change it').click();
    await page.getByText('It runs on. Keys go to the studio.').waitFor();
    const at = await page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id), chair.id);
    await page.mouse.click(at.x, at.y);
    assert.equal(await page.evaluate(() => window.veyraEditor.store.state.selection), chair.id);
    await page.waitForTimeout(200);
    // The green arrow, straight up from the middle.
    await page.mouse.move(at.x, at.y - 45);
    await page.mouse.down();
    await page.mouse.move(at.x, at.y - 90, { steps: 6 });
    await page.mouse.up();
    const moved = await named(page, 'Chair');
    assert.ok(moved.position[1] > 0.7, `it went up: ${moved.position}`);
    await shoot(page, 'things-change-while-running');
    await page.keyboard.press('Control+z');
    assert.deepEqual((await named(page, 'Chair')).position, chair.position);
    assert.ok(Math.abs((await live(page, 'at', chair.id))[1] - 0.5) < 0.01);
    await page.keyboard.press('Control+Shift+z');
    assert.deepEqual((await named(page, 'Chair')).position, moved.position);
    await page.keyboard.press('Escape');
    await stopped(page);
    assert.deepEqual((await named(page, 'Crate')).position, crate.position);
    assert.deepEqual((await named(page, 'Chair')).position, moved.position);
    const y = await page.evaluate((id) => window.veyraEditor.viewport.pagePosition(id).y, crate.id);
    assert.ok(y < at.y, 'the crate hangs in the air again');
    await close();
  },
  async 'P9-11 play stops and says why when the player is deleted'() {
    const { page, close } = await open();
    await newProject(page);
    const hero = await asPlayer(page);
    await playHere(page);
    await page.evaluate((id) => window.veyraEditor.store.remove(id), hero);
    await page.getByText('There is no player any more, so play stopped.').waitFor();
    await stopped(page);
    await button(page, 'Undo').click();
    await playHere(page);
    await close();
  },
  async 'P9-20 P9-22 the other ready-made things work with nothing set'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Floor lamp').click();
    for (const name of ['Drawers', 'Fan', 'Switch', 'Bouncy ball', 'Curtain', 'Window']) await addMore(page, name);
    const is = async (kind) => (await nodes(page)).find((n) => n.kind?.is === kind);
    const lamp = await is('lamp'), chest = await is('drawer'), fan = await is('fan'), ball = await is('ball');
    assert.deepEqual((await is('switch')).kind.works.length, 1, 'a new switch works something at once');
    await listed(page, 'Switch').click();
    for (const name of ['Floor lamp', 'Fan']) await page.getByRole('group', { name: 'What it works' }).getByLabel(name).check();
    await shoot(page, 'kinds-switch');
    await accessible(page, 'the settings of a switch');
    await button(page, 'Play here').click();
    await page.waitForFunction(() => window.veyraEditor.viewport.live);
    const use = (name) => page.locator('.veyra-things').getByRole('button', { name });
    await use('Open Chest of drawers').press('Enter');
    await until(page, 'isOpen', chest.id, Boolean);
    await shoot(page, 'kinds-room');
    await use('Switch').press('Enter');
    assert.deepEqual([await live(page, 'isOn', lamp.id), await live(page, 'isOn', fan.id)], [false, false]);
    await use('Switch').press('Enter');
    assert.deepEqual([await live(page, 'isOn', lamp.id), await live(page, 'isOn', fan.id)], [true, true]);
    await use('Turn off Fan').press('Enter');
    assert.equal(await live(page, 'isOn', fan.id), false);
    const [x, , z] = await live(page, 'at', ball.id);
    await use('Kick Ball').press('Enter');
    await until(page, 'at', ball.id, (v) => Math.hypot(v[0] - x, v[2] - z) > 0.5);
    await page.evaluate(() => window.veyraEditor.store.stopPlay());
    await stopped(page);
    await close();
  },
  async 'P9-22 glass that is hit breaks, a counter counts it, and it is whole when play begins again'() {
    const { page, close } = await open();
    await newProject(page);
    await addMore(page, 'Window');
    const glass = (await nodes(page)).find((n) => n.kind?.is === 'glass'), pane = await partOf(page, 'Window', 'Glass');
    await page.evaluate(() => window.veyraEditor.store.addCounter());
    await mode(page, 'Play');
    await button(page, 'When it breaks').click();
    // Laid flat like a table, with a stone falling onto the middle of it.
    await page.evaluate(({ id, position: [x, , z] }) => {
      const { store } = window.veyraEditor;
      store.change(id, 'Lay flat', { position: [x, 1.2, z], rotation: [90, 0, 0] });
      store.add({ name: 'Stone', shape: { type: 'sphere' }, scale: [0.5, 0.5, 0.5], position: [x, 6, z + 1], body: 'falling' });
    }, glass);
    const drawn = (id) => page.evaluate((id) => window.veyraEditor.viewport.live.view.object(id).visible, id);
    for (const time of ['first', 'second']) {
      await playHere(page);
      assert.equal(await drawn(pane), true, `whole the ${time} time`);
      await page.locator('.veyra-score').getByText('Points 1', { exact: true }).waitFor();
      assert.equal(await drawn(pane), false);
      if (time === 'first') await shoot(page, 'kinds-glass');
      await page.keyboard.press('Escape');
      await stopped(page);
    }
    await close();
  },
  async 'P9-22 P9-23 a solid wall does not keep the floor from becoming solid under a ball or a player'() {
    const { page, close } = await open();
    await newProject(page);
    const { id } = await named(page, 'Box');
    await page.evaluate((id) => {
      const { store } = window.veyraEditor;
      store.add({ name: 'Wall', shape: { type: 'box' }, position: [0, 1.5, -4], scale: [9, 3, 0.2], body: 'solid' });
      store.setRole(id, 'player');
    }, id);
    assert.equal((await named(page, 'Floor')).body, 'solid');
    await button(page, 'Undo').click();
    assert.notEqual((await named(page, 'Floor')).body, 'solid');
    await addMore(page, 'Bouncy ball');
    assert.equal((await named(page, 'Floor')).body, 'solid');
    await close();
  },
  async 'P9-20 P9-21 their settings undo as one step, and a published switch works its lamp'() {
    const { page, close } = await open();
    await newProject(page);
    await add(page, 'Floor lamp').click();
    await addMore(page, 'Curtain');
    const kind = async (is) => (await nodes(page)).find((n) => n.kind?.is === is).kind;
    const wind = page.getByLabel('Wind', { exact: true });
    await wind.fill('0.5');
    await wind.blur();
    assert.equal((await kind('cloth')).wind, 0.5);
    await button(page, 'Undo').click();
    assert.equal((await kind('cloth')).wind, 0);
    await button(page, 'Redo').click();
    await addMore(page, 'Switch');
    await saved(page);
    await page.reload();
    await ready(page);
    assert.deepEqual([(await kind('cloth')).wind, (await kind('switch')).works.length], [0.5, 1]);
    const files = await download(page);
    assert.ok(![...files.keys()].some((f) => /^veyra\/physics-/.test(f)), 'none of these needs the physics');
    const site = await visit(files);
    await site.page.keyboard.press('Tab');
    const use = (name) => site.page.locator('.veyra-things').getByRole('button', { name });
    await use('Turn off Floor lamp').waitFor();
    await use('Switch').press('Enter');
    await use('Turn on Floor lamp').waitFor();
    await shoot(site.page, 'kinds-published');
    await site.close();
    await close();
  },
  async 'P9-23 a character walks with its own clips, and one without any still moves and turns'() {
    const { page, close } = await open();
    await newProject(page);
    for (const clips of [true, false]) {
      const name = clips ? 'Walker' : 'Statue';
      await mode(page, 'Shape');
      await page.setInputFiles('#model-file', { name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer: await walker({ clips }) });
      await listed(page, name).waitFor();
      const { id } = await named(page, name);
      await page.evaluate(({ id, clips }) => {
        const { store } = window.veyraEditor;
        store.select(id);
        if (!clips) store.setRole(id, 'player');
        store.change(id, 'Move', { position: [clips ? 0 : 2, 0.2, 2] });
      }, { id, clips });
      await mode(page, 'Play');
      await page.getByLabel('What it is').selectOption('character');
      // The model is looked into first, which takes a moment.
      await page.waitForFunction((id) => { const { player, nodes } = window.veyraEditor.store.state.scene; return player?.node === id && nodes.find((n) => n.id === id).kind?.is === 'character'; }, id);
      await playHere(page);
      await until(page, 'doing', id, (v) => v === (clips ? 'Idle' : null));
      const [x, , z] = await live(page, 'at', id);
      await page.keyboard.down('KeyA');
      await until(page, 'at', id, (v) => Math.hypot(v[0] - x, v[2] - z) > 1);
      assert.equal(await live(page, 'doing', id), clips ? 'Walking_A' : null);
      const way = await page.evaluate((id) => {
        const { view } = window.veyraEditor.viewport.live, o = view.object(id);
        const e = o.matrixWorld.elements;
        return Math.atan2(e[8], e[10]);
      }, id);
      assert.ok(Math.abs(way) > 0.8, `it faces the way it goes, not ${way}`);
      if (clips) await shoot(page, 'kinds-walker');
      await page.keyboard.up('KeyA');
      await until(page, 'doing', id, (v) => v === (clips ? 'Idle' : null));
      await page.keyboard.press('Escape');
      await stopped(page);
    }
    await close();
  },
  async 'P9-24 a page without kinds does not carry their code'() {
    const { page, close } = await open();
    await newProject(page);
    const names = [...(await download(page)).keys()];
    assert.ok(!names.some((f) => /things|physics/.test(f)), names.join(', '));
    await close();
  },
  async 'P9-26 everything works by keyboard alone'() {
    const { page, close } = await open();
    await newProject(page);
    for (const name of ['Door', 'Car', 'Floor lamp']) { await add(page, name).focus(); await page.keyboard.press('Enter'); }
    const [door, car, lamp] = [await named(page, 'Door'), await named(page, 'Car'), await named(page, 'Floor lamp')];
    await button(page, 'Play here').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.veyraEditor.viewport.live);
    const use = (name) => page.locator('.veyra-things').getByRole('button', { name });
    await use('Open Door').focus();
    await shoot(page, 'things-keyboard');
    await page.keyboard.press('Enter');
    await until(page, 'isOpen', door.id, Boolean);
    await use('Turn off Floor lamp').focus();
    await page.keyboard.press('Space');
    assert.equal(await live(page, 'isOn', lamp.id), false);
    await use('Drive Car').focus();
    await page.keyboard.press('Enter');
    const [, , z] = await live(page, 'at', car.id);
    await page.keyboard.down('KeyW');
    await until(page, 'at', car.id, (v) => v[2] > z + 2);
    await page.keyboard.up('KeyW');
    await page.keyboard.press('KeyE');
    assert.equal(await live(page, 'driving'), null);
    await close();
  },
  async 'P9-26 everything works by touch at the size of a phone'() {
    const { page, close } = await open({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await newProject(page);
    await add(page, 'More').tap();
    const box = await page.locator('.more-things').boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390, 'the other things fit on the screen');
    await shoot(page, 'kinds-phone');
    await accessible(page, 'more things on a phone');
    await page.keyboard.press('Escape');
    for (const name of ['Door', 'Car', 'Floor lamp']) await add(page, name).tap();
    const [door, car] = [await named(page, 'Door'), await named(page, 'Car')];
    await button(page, 'Play here').tap();
    await page.waitForFunction(() => window.veyraEditor.viewport.live);
    const tap = async (id) => {
      const p = await page.evaluate((id) => window.veyraEditor.viewport.live.project(id), id);
      const box = await page.locator('.viewport canvas').boundingBox();
      await page.touchscreen.tap(box.x + p.x, box.y + p.y);
    };
    await tap(await partOf(page, 'Door', 'Leaf'));
    await until(page, 'isOpen', door.id, Boolean);
    await tap(await partOf(page, 'Car', 'Body'));
    assert.equal(await live(page, 'driving'), car.id);
    const stick = page.locator('.veyra-stick');
    await stick.waitFor();
    const b = await stick.boundingBox();
    const [, , z] = await live(page, 'at', car.id);
    const cdp = await page.context().newCDPSession(page);
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 55 }] });
    await until(page, 'at', car.id, (v) => v[2] > z + 2);
    await shoot(page, 'things-phone');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('button', { name: 'Get out of Car' }).tap();
    assert.equal(await live(page, 'driving'), null);
    await accessible(page, 'playing on a phone');
    await close();
  },
}, {
  async 'P9-11 a minute of random changes while someone runs about breaks nothing'() {
    const { page, errors, close } = await open();
    await newProject(page);
    await asPlayer(page, [0, 0.5, 3]);
    await playHere(page);
    const log = await page.evaluate(async () => {
      let seed = 7;
      const next = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
      const { store, viewport } = window.veyraEditor;
      const THINGS = ['door', 'car', 'lamp', 'drawer', 'switch', 'fan', 'ball', 'cloth', 'glass'];
      const log = [];
      const held = new Set();
      const key = (type, code) => viewport.live?.canvas.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
      const until = performance.now() + 60000;
      while (performance.now() < until) {
        const { nodes } = store.state.scene;
        const any = nodes[Math.floor(next() * nodes.length)];
        const spot = () => [Math.round(next() * 16 - 8), Math.round(next() * 3), Math.round(next() * 16 - 8)];
        const roll = Math.floor(next() * 14);
        log.push(`${roll} ${any?.id}`);
        if (roll === 0) store.addThing(THINGS[Math.floor(next() * THINGS.length)], spot());
        else if (roll === 1) store.add({ name: 'B', shape: { type: ['box', 'sphere', 'cylinder'][Math.floor(next() * 3)] }, position: spot(), body: ['solid', 'falling', 'zone'][Math.floor(next() * 3)] });
        else if (roll === 2 && any && (nodes.length > 60 || next() < 0.4)) store.remove(any.id);
        else if (roll === 3 && any) store.change(any.id, 'Move', { position: spot() });
        else if (roll === 4 && any && !any.light) store.change(any.id, 'Resize', { scale: [next() * 2 + 0.1, next() * 2 + 0.1, next() * 2 + 0.1] });
        else if (roll === 5 && any?.shape) store.change(any.id, 'Colour', { shape: { ...any.shape, color: '#12ab34' } });
        else if (roll === 6 && any && !any.light) store.setKind(any.id, [...THINGS, null][Math.floor(next() * (THINGS.length + 1))]);
        else if (roll === 7) store.undo();
        else if (roll === 8) store.redo();
        else if (roll === 9) store.setHands(next() < 0.7 ? 'play' : 'change');
        else if (roll === 10 && any) store.duplicate(any.id);
        else if (roll === 11) key('keydown', 'KeyE');
        else {
          const code = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'][Math.floor(next() * 5)];
          if (held.delete(code)) key('keyup', code); else { held.add(code); key('keydown', code); }
        }
        if (!store.state.running) {
          if (!store.state.scene.player) { const box = store.add({ name: 'Me', shape: { type: 'box' }, position: [0, 2, 0] }); store.setRole(box, 'player'); }
          store.startPlay();
        }
        await new Promise((done) => setTimeout(done, 40));
      }
      return log;
    });
    assert.deepEqual(errors, [], log.slice(-8).join(', '));
    assert.ok(log.length > 100);
    await page.evaluate(() => window.veyraEditor.store.stopPlay());
    await stopped(page);
    const before = await sceneOf(page);
    await saved(page);
    await page.reload(); // Loading checks the whole scene.
    await ready(page);
    assert.deepEqual(await sceneOf(page), before);
    await close();
  },
});

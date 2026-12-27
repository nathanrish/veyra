// Acting in front of a webcam. The webcam is a film of an animated figure (CC0, made by scripts/acting), who
// stands, waves with the right arm and stands again. Test titles name the criteria in specs/phase-11-direct-it.md.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { box, glbOf } from '../apps/editor/test/glbOf.ts';
import { accessible, browser, button, listed, download, mode, named, newProject, open, ready, run, saved, shoot, url, visit } from './harness.mjs';

const store = (page, what, ...args) => page.evaluate(([what, args]) => window.veyraEditor.store[what](...args), [what, args]);
const state = (page, key) => page.evaluate((key) => window.veyraEditor.store.state[key], key);

/** The film as pictures, 15 a second, since the studio's content rules let no film in. */
const pictures = await (async () => {
  const page = await browser.newPage(), film = (await readFile('e2e/actor.webm')).toString('base64');
  const all = await page.evaluate(async (film) => {
    const video = Object.assign(document.createElement('video'), { src: `data:video/webm;base64,${film}`, muted: true });
    await new Promise((done) => { video.oncanplaythrough = done; });
    const canvas = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight }), all = [];
    for (let t = 0.03; t < video.duration; t += 1 / 15) {
      await new Promise((done) => { video.onseeked = done; video.currentTime = t; });
      canvas.getContext('2d').drawImage(video, 0, 0);
      all.push(canvas.toDataURL('image/jpeg', 0.85));
    }
    return all;
  }, film);
  await page.close();
  return all;
})();
/** Gives the page a webcam that shows the film, changed as the test wants: { zoom, up, dark, empty }.
 * With { slow }, each look at it takes that many milliseconds more, as on a slow computer. */
const webcam = (context, how = {}) => context.addInitScript(([pictures, how]) => {
  window.camera = { how, streams: [] };
  const look = window.createImageBitmap.bind(window);
  window.createImageBitmap = async (...what) => { const { slow } = window.camera.how; if (slow) await new Promise((done) => { setTimeout(done, slow); }); return look(...what); };
  navigator.mediaDevices.getUserMedia = async () => {
    const film = await Promise.all(pictures.map(async (src) => { const image = Object.assign(new Image(), { src }); await image.decode(); return image; }));
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 }), to = canvas.getContext('2d'), began = performance.now();
    const draw = () => {
      const { zoom = 1, up = 0, dark = 1, empty = false } = window.camera.how;
      to.filter = `brightness(${dark})`;
      to.fillStyle = '#9a9a94';
      to.fillRect(0, 0, 640, 480);
      const at = window.camera.at = Math.floor(((performance.now() - began) / 1000) * 15) % film.length;
      if (!empty) to.drawImage(film[at], 320 - 320 * zoom, 240 - 240 * zoom + up, 640 * zoom, 480 * zoom);
    };
    draw();
    const timer = setInterval(draw, 40), stream = canvas.captureStream(25), [track] = stream.getTracks(), stop = track.stop.bind(track);
    window.camera.streams.push(stream);
    track.stop = () => { clearInterval(timer); stop(); };
    return stream;
  };
}, [pictures, how]);
const bring = async (page, name, buffer) => {
  await page.setInputFiles('#model-file', { name: `${name}.glb`, mimeType: 'model/gltf-binary', buffer });
  await listed(page, name).waitFor();
  return (await named(page, name)).id;
};
const robot = await readFile('apps/demo/public/assets/robot.glb');
const recorder = (page) => button(page, 'Record').waitFor({ timeout: 90_000 });
/** An empty stage with a character on it, a webcam, and the panel open. */
const start = async (how, model = robot, name = 'Robot') => {
  const all = await open(), { page, context } = all;
  await webcam(context, how);
  await page.reload();
  await ready(page);
  await newProject(page);
  const id = await bring(page, name, model);
  await saved(page);
  await mode(page, 'Animate');
  await button(page, 'Act it').click();
  return { ...all, id };
};
/** Records and waits until the take can be looked at. */
const act = async (page, seconds = 5) => {
  await page.getByLabel('Length').selectOption(String(seconds));
  await button(page, 'Record').click();
  await button(page, 'Keep it').waitFor({ timeout: 180_000 });
};
const timelines = async (page) => (await state(page, 'scene')).timelines;
const webcamIsOff = (page) => page.evaluate(() => window.camera.streams.length > 0 && window.camera.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')));
/** How far the character's hand is above its shoulder on the screen, in parts of its height. */
const handUp = (page, id, side) => page.evaluate(([id, side]) => {
  const { viewport } = window.veyraEditor, at = (n) => viewport.partsOnScreen(id, [n])[0].y;
  return (at(`${side}Arm`) - at(`${side}Hand`)) / (at('LeftFoot') - at('Head'));
}, [id, side]);
/** The same model with other names for its parts, or without most of them. */
const renamed = (glb, name) => {
  const long = glb.readUInt32LE(12), json = JSON.parse(glb.subarray(20, 20 + long).toString());
  json.nodes.forEach((n, i) => { n.name = name(n.name, i); });
  delete json.animations;
  let text = JSON.stringify(json);
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4);
  const head = Buffer.alloc(20);
  glb.copy(head, 0, 0, 20);
  head.writeUInt32LE(20 + Buffer.byteLength(text) + glb.length - 20 - long, 8);
  head.writeUInt32LE(Buffer.byteLength(text), 12);
  return Buffer.concat([head, Buffer.from(text), glb.subarray(20 + long)]);
};

/** Someone from the picker raises a hand with the actor, without a joint being pressed. */
const acts = async (name, file, bones) => {
  const { page, id, close } = await start({}, await readFile(`apps/editor/public/characters/${file}.glb`), name);
  await recorder(page);
  const up = (side) => page.evaluate(([id, [arm, hand], [foot, head]]) => {
    const { viewport } = window.veyraEditor, at = (n) => viewport.partsOnScreen(id, [n])[0].y;
    return (at(arm) - at(hand)) / (at(foot) - at(head));
  }, [id, bones[side], bones.tall]);
  let most = -1;
  for (const end = Date.now() + 60_000; Date.now() < end && most < 0.05; await page.waitForTimeout(100)) most = Math.max(most, await up('r'));
  assert.ok(most > 0.05, `the ${name.toLowerCase()} raises a hand with the actor, and reached ${most}`);
  assert.ok(await up('l') < 0, 'and leaves the other one down');
  await shoot(page, `act-${name.toLowerCase().replaceAll(' ', '-')}`);
  await act(page);
  await button(page, 'Keep it').click();
  assert.equal((await timelines(page))[0].name, `${name} acts`);
  await close();
};

// One by one, since following a body takes all that a test machine has.
await run({
  async 'P11-01 without a webcam, and without leave to use it, the author is told what to do'() {
    const { page, context, close } = await open();
    await context.addInitScript(() => {
      const why = ['NotAllowedError', 'NotFoundError', 'NotReadableError'];
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', why.shift()); };
    });
    await page.reload();
    await ready(page);
    await newProject(page);
    await bring(page, 'Robot', robot);
    await mode(page, 'Animate');
    await saved(page);
    const before = JSON.stringify(await state(page, 'scene'));
    await button(page, 'Act it').click();
    await page.getByRole('alert').getByText(/allow it for this page/).waitFor();
    await accessible(page, 'acting without a webcam');
    await button(page, 'Try again').click();
    await page.getByRole('alert').getByText(/No webcam was found/).waitFor();
    await button(page, 'Try again').click();
    await page.getByRole('alert').getByText(/Another program is using/).waitFor();
    await button(page, 'Close').click();
    await button(page, 'Act it').waitFor();
    assert.equal(JSON.stringify(await state(page, 'scene')), before);
    await close();
  },
  async 'P11-07 a chair is refused with the reason, and the webcam stays off'() {
    const { page, close } = await start({}, Buffer.from(glbOf([{ name: 'Seat', lumps: [box([-0.3, 0.4, -0.3], [0.3, 0.5, 0.3])] }, { name: 'Leg_L', lumps: [box([-0.3, 0, -0.3], [-0.2, 0.4, 0.3])] }, { name: 'Leg_R', lumps: [box([0.2, 0, -0.3], [0.3, 0.4, 0.3])] }])), 'Chair');
    await page.getByText(/Nothing in Chair can act. A character needs a head, two arms and two legs/).waitFor();
    assert.equal(await page.evaluate(() => window.camera.streams.length), 0);
    await close();
  },
}, {
  async 'P16-04 a ready-made knight does what is acted, with no joint pressed'() {
    await acts('Knight', 'knight', { r: ['upperarmr', 'handr'], l: ['upperarml', 'handl'], tall: ['footl', 'head'] });
  },
  async 'P16-04 P16-12 a ready-made person does what is acted, with no joint pressed'() {
    await acts('Older man', 'people/older-man', { r: ['Bip01_R_UpperArm', 'Bip01_R_Hand'], l: ['Bip01_L_UpperArm', 'Bip01_L_Hand'], tall: ['Bip01_L_Foot', 'Bip01_Head'] });
  },
  async 'P11-01 P11-03 P11-08 P11-19 P11-20 a robot does what is acted, and it can be changed, kept and undone'() {
    const { page, context, id, close } = await start();
    const asked = [];
    context.on('request', (r) => { if (!/^(blob|data):/.test(r.url())) asked.push([r.method(), r.url()]); });
    await recorder(page);
    // It moves along before anything is recorded.
    await page.waitForFunction(() => /Follows you \d+ times/.test(document.querySelector('.inspector').innerText), null, { timeout: 60_000 });
    let most = -1;
    for (let i = 0; i < 80 && most < 0.05; i++) { most = Math.max(most, await handUp(page, id, 'Right')); await page.waitForTimeout(100); }
    assert.ok(most > 0.05, `the robot raises its hand with the actor, and reached ${most}`);
    assert.ok(await handUp(page, id, 'Left') < 0, 'and leaves the other one down');
    await shoot(page, 'act-follows');
    await accessible(page, 'acting');
    const before = await state(page, 'undoLabel');
    await act(page);
    await shoot(page, 'act-review');
    await accessible(page, 'a take');
    assert.deepEqual([(await timelines(page)).length, await state(page, 'undoLabel')], [0, before], 'nothing is kept yet');

    const slide = (name, to) => page.getByRole('slider', { name }).fill(String(to));
    await slide('Starts at', 1);
    await slide('Ends at', 3);
    await page.getByLabel('Speed').selectOption('0.5');
    await slide('Smooth', 0.6);
    await page.getByLabel(/Goes on for ever/).check();
    await button(page, 'Keep it').click();
    const [take] = await timelines(page);
    assert.equal(take.name, 'Robot acts');
    assert.ok(Math.abs(take.duration - 4) < 0.1, `two seconds at half the speed are ${take.duration}`);
    assert.equal(take.loop, true);
    assert.ok(take.tracks.every((t) => t.node === id && t.part));
    assert.ok(await webcamIsOff(page), 'the webcam is off');
    assert.equal(await state(page, 'undoLabel'), 'Act Robot');
    await saved(page);

    // Then it is an animation like any other: one of its keys can go.
    const keys = async () => (await timelines(page))[0]?.tracks.reduce((n, t) => n + t.keys.length, 0);
    const all = await keys();
    await shoot(page, 'act-kept');
    await store(page, 'setValues', { node: id, part: 'Head' }, { 'rotation.y': 40 }, 'Turn Head');
    assert.notDeepEqual((await timelines(page))[0], take);
    await button(page, 'Undo').click();
    assert.equal(await keys(), all);
    await button(page, 'Undo').click();
    assert.equal((await timelines(page)).length, 0);
    await button(page, 'Redo').click();

    // It plays when the scene does.
    await button(page, 'Play here').click();
    await page.waitForFunction(() => window.veyraEditor.viewport.live);
    most = -1;
    for (let i = 0; i < 100 && most < 0.05; i++) { most = Math.max(most, await handUp(page, id, 'Right')); await page.waitForTimeout(100); }
    assert.ok(most > 0.05, `it waves in play too, and reached ${most}`);
    await shoot(page, 'act-plays');
    await button(page, 'Stop').click();

    // Nothing of the author went anywhere: only files were fetched, all of them Veyra's own.
    assert.deepEqual(asked.filter(([how, where]) => how !== 'GET' || !where.startsWith(url)), []);
    assert.ok(asked.some(([, where]) => where.endsWith('/acting/pose.task')));
    const stored = await page.evaluate(async () => {
      let text = JSON.stringify({ ...localStorage });
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((done) => { const r = indexedDB.open(name); r.onsuccess = () => done(r.result); });
        for (const at of db.objectStoreNames) text += JSON.stringify(await new Promise((done) => { const r = db.transaction(at).objectStore(at).getAll(); r.onsuccess = () => done(r.result); }));
        db.close();
      }
      return text;
    });
    assert.ok(stored.includes('Robot acts') && !/image\/jpeg|visibility|webcam/i.test(stored));

    // A published page has the animation and nothing else of this.
    const site = await download(page);
    assert.ok([...site].every(([path, bytes]) => !/pose|vision|mediapipe/i.test(path) && !/mediapipe|getUserMedia/i.test(path.endsWith('.js') ? Buffer.from(bytes).toString() : '')));
    const visitor = await visit(site);
    await visitor.close();
    await close();
  },
  async 'P11-02 it says what is wrong with the picture, and the recording waits'() {
    const { page, close } = await start({ empty: true });
    await recorder(page);
    const told = page.locator('.inspector [role=status]');
    const how = (change) => page.evaluate((change) => { window.camera.how = change; }, change);
    await told.getByText('Step into the picture.').waitFor({ timeout: 60_000 });
    await button(page, 'Record').click();
    await how({ dark: 0.15 });
    await page.locator('.act-large').getByText(/too dark/).waitFor({ timeout: 60_000 });
    // A slow computer sees that the light is on again too.
    await how({ zoom: 1.5, up: 0, slow: 600 });
    await page.locator('.act-large').getByText(/Step back until your feet/).waitFor({ timeout: 60_000 });
    await shoot(page, 'act-advice');
    assert.equal(await page.locator('.act-large').getAttribute('data-stage'), 'placing');
    await how({});
    await page.locator('.act-large[data-stage=recording]').waitFor({ timeout: 60_000 });
    await button(page, 'Stop').click();
    await button(page, 'Keep it').or(page.getByText(/not seen for long enough/)).first().waitFor({ timeout: 90_000 });
    await button(page, 'Close').click();
    assert.ok(await webcamIsOff(page));
    await close();
  },
  async 'P11-07 P11-10 joints without names are pointed out in the picture, and one part is acted again for the arms alone'() {
    const names = [], { page, id, close } = await start({}, renamed(robot, (name, i) => { names[i] = name; return `n${i}`; }), 'Stranger');
    const is = (name) => `n${names.indexOf(name)}`;
    await page.getByText(/5 are missing/).waitFor();
    await shoot(page, 'act-joints');
    for (const [asked, name] of [['Head', 'Head'], ['Left upper arm', 'LeftArm'], ['Right upper arm', 'RightArm'], ['Left thigh', 'LeftLeg'], ['Right thigh', 'RightLeg']]) {
      await page.getByRole('button', { name: `${asked} is ${is(name)}`, exact: true }).press('Enter');
    }
    await recorder(page);
    await act(page);
    await button(page, 'Act one part again').click();
    await page.getByRole('slider', { name: 'To' }).last().fill('1.5');
    await page.getByLabel('Change the arms alone').check();
    await button(page, 'Record this part').click();
    await page.locator('.act-large[data-stage=recording]').waitFor({ timeout: 60_000 });
    await button(page, 'Keep it').waitFor({ timeout: 180_000 });
    await page.getByLabel('Only the arms').check();
    await button(page, 'Keep it').click();
    const [take] = await timelines(page), parts = new Set(take.tracks.map((t) => t.part));
    assert.ok(parts.has(is('RightArm')) && !parts.has(is('RightLeg')) && take.tracks.every((t) => t.node === id));
    await close();
  },
});

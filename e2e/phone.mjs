// Joins two real browser pages, one as the computer and one as the phone, and films the scene. Run "npm run build" first.
// The phone's movement is made up. Everything else is what people get: the codes, the server's part, and the two pages talking directly.
// Test titles name the criteria in specs/phase-11-direct-it.md that they prove.
import assert from 'node:assert/strict';
import { accessible, button, run, shoot, site } from './wholeSite.mjs';

const PHONE = { viewport: { width: 412, height: 860 }, isMobile: true, hasTouch: true };
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a} is not within ${within} of ${b}`);
const scene = (page) => page.evaluate(() => window.veyraEditor.store.state.scene);
/** Where the picture is taken from now. */
const seen = (page) => page.evaluate(() => window.veyraEditor.viewport.inHand);

/** A studio with "Film with your phone" open, and the address in its code. */
async function studio(s) {
  const page = await s.person();
  await page.addInitScript(() => { localStorage['veyra-welcomed'] = 'yes'; });
  await s.signIn(page, 99, 'boss');
  await page.goto(`${s.url}/studio/`);
  await page.waitForFunction(() => window.veyraEditor?.viewport);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await button(page, 'Journey').click();
  await button(page, 'Film with your phone').click();
  return { page, code: await codeOn(page) };
}
async function codeOn(page) {
  await page.getByRole('img', { name: 'A code that opens the camera page on a phone' }).waitFor();
  await button(page, 'Copy the address').click();
  await button(page, 'Copied').waitFor();
  return page.evaluate(() => navigator.clipboard.readText());
}
/** A phone that is held upright, until told otherwise. With "walks" its browser knows where it is in the room. */
async function phone(s, { walks = false, sensors = true } = {}) {
  const page = await s.person(PHONE);
  await page.addInitScript(([walks, sensors]) => {
    window.held = { alpha: 0, beta: 90, gamma: 0, position: [0, 0, 0], turn: [0, 0, 0, 1] };
    if (sensors) setInterval(() => dispatchEvent(new DeviceOrientationEvent('deviceorientation', window.held)), 16);
    // Lets a test cut the line.
    const Peer = RTCPeerConnection;
    window.peers = [];
    window.RTCPeerConnection = class extends Peer { constructor(...a) { super(...a); window.peers.push(this); } };
    if (!walks) { Object.defineProperty(navigator, 'xr', { value: undefined }); return; }
    window.XRWebGLLayer = class {};
    Object.defineProperty(navigator, 'xr', { value: {
      isSessionSupported: async (mode) => mode === 'immersive-ar',
      requestSession: async (mode, asked) => {
        window.asked = { mode, features: asked.requiredFeatures };
        const session = new EventTarget();
        return Object.assign(session, {
          updateRenderState: async () => {}, requestReferenceSpace: async () => ({}), end: async () => { session.over = true; session.dispatchEvent(new Event('end')); },
          requestAnimationFrame: (each) => requestAnimationFrame((time) => {
            const { position: [x, y, z], turn: [a, b, c, w] } = window.held;
            if (!session.over) each(time, { getViewerPose: () => ({ emulatedPosition: false, transform: { position: { x, y, z }, orientation: { x: a, y: b, z: c, w } } }) });
          }),
        });
      },
    } });
  }, [walks, sensors]);
  return page;
}
const hold = (page, change) => page.evaluate((change) => { Object.assign(window.held, change); }, change);
const start = async (page) => { await button(page, 'Start').click(); await page.locator('.shutter').waitFor(); };
/** Moves evenly from where the phone is held to somewhere else. */
const carry = (page, to, seconds) => page.evaluate(([to, seconds]) => new Promise((done) => {
  const from = structuredClone(window.held), began = performance.now();
  const step = () => {
    const x = Math.min((performance.now() - began) / 1000 / seconds, 1);
    for (const key in to) window.held[key] = Array.isArray(to[key]) ? to[key].map((v, i) => from[key][i] + (v - from[key][i]) * x) : from[key] + (to[key] - from[key]) * x;
    if (x < 1) requestAnimationFrame(step); else done();
  };
  step();
}), [to, seconds]);
const settle = async (page, ask, what) => { const end = Date.now() + 8000; for (;;) { if (await ask()) return; if (Date.now() > end) assert.fail(what); await page.waitForTimeout(50); } };

await run({
  async 'P11-11 P11-12 P11-14 a code joins a phone that turns the camera, and works once'() {
    const s = await site();
    const { page, code } = await studio(s);
    assert.match(code, /\/phone\/#[\w-]{22}$/);
    await shoot(page, 'film-code');
    await accessible(page, 'the code');
    const handy = await phone(s);
    const began = Date.now();
    await handy.goto(code);
    await handy.getByRole('heading', { name: 'Your phone is the camera' }).waitFor();
    await page.getByText('Your phone has joined.').waitFor();
    assert.ok(Date.now() - began < 10_000, `joined after ${Date.now() - began} ms`);
    assert.deepEqual((await s.db.query('select * from phones')).rows, [], 'nothing stays on the server');
    await accessible(handy, 'the phone before it starts');
    await shoot(handy, 'phone-start');

    await start(handy);
    await page.getByText('This phone turns the camera, and its thumb stick moves it.').waitFor();
    await handy.getByText('Move with the thumb stick.').waitFor();
    // The phone shows what the computer draws.
    await handy.waitForFunction(() => { const v = document.querySelector('video'); return v.videoWidth > 200 && v.currentTime > 0; });
    await accessible(handy, 'the phone');
    const first = await seen(page);
    await hold(handy, { alpha: 30 });
    await settle(page, async () => Math.abs((await seen(page)).heading - first.heading - Math.PI / 6) < 0.01, 'the camera turns with the phone');
    await hold(handy, { beta: 45, gamma: 40 });
    await settle(page, async () => Math.abs((await seen(page)).roll) > 0.3, 'it tilts');
    await hold(handy, { alpha: 0, beta: 90, gamma: 0 });
    await settle(page, async () => Math.abs((await seen(page)).roll) < 0.01, 'and stands straight again');
    const from = await seen(page);
    const stick = await handy.getByRole('application', { name: /^Move/ }).boundingBox();
    await handy.mouse.move(stick.x + stick.width / 2, stick.y + stick.height / 2);
    await handy.mouse.down(); await handy.mouse.move(stick.x + stick.width / 2, stick.y + 4);
    await settle(page, async () => { const now = await seen(page); return Math.hypot(now.position[0] - from.position[0], now.position[2] - from.position[2]) > 0.5; }, 'the stick moves it');
    await shoot(handy, 'phone-turns');
    await handy.mouse.up();
    const there = await seen(page);
    near((there.position[0] - from.position[0]) * Math.cos(from.heading) - (there.position[2] - from.position[2]) * Math.sin(from.heading), 0, 0.02, 'straight ahead, and not aside');
    near(there.position[1], from.position[1], 0.001, 'as high as before');

    // Nobody else can use the code, and the phone cannot ask for anything.
    const other = await phone(s);
    await other.goto(code);
    await other.getByRole('heading', { name: 'This code no longer works' }).waitFor();
    const before = JSON.stringify(await scene(page));
    await handy.evaluate(() => { /* What a changed page on the phone could try. */ for (const p of window.peers) { const c = p.createDataChannel('scene'); c.onopen = () => c.send('{"say":"edit"}'); } });
    await page.waitForTimeout(300);
    assert.equal(JSON.stringify(await scene(page)), before);
    await button(page, 'Close').click();
    await handy.getByText('Joining again').waitFor();
    await s.close();
  },

  async 'P11-14 P11-16 P11-17 a phone that knows its place films a walk, and it becomes a stop of the journey'() {
    const s = await site();
    const { page, code } = await studio(s), handy = await phone(s, { walks: true });
    await handy.goto(code);
    await handy.getByText('It follows your phone through the room').waitFor();
    await start(handy);
    assert.deepEqual(await handy.evaluate(() => window.asked), { mode: 'immersive-ar', features: ['local', 'dom-overlay'] });
    await page.getByText('Walk around, and the camera walks too.').waitFor();
    assert.equal(await handy.getByRole('application').count(), 0);
    await settle(page, async () => !!await seen(page), 'the camera is in the hand');
    const from = await seen(page);
    await page.getByLabel('One step is').selectOption('2');
    await handy.locator('.shutter').click();
    await page.getByText(/^Filming, /).waitFor();
    await carry(handy, { position: [0, 0, -1] }, 1.5);
    const to = await seen(page);
    near(Math.hypot(to.position[0] - from.position[0], to.position[2] - from.position[2]), 2, 0.1, 'two metres for one');
    await shoot(handy, 'phone-films'); await shoot(page, 'film-films');
    await handy.waitForTimeout(300);
    await button(handy, 'Stop filming').click();
    await page.getByText('What you filmed').waitFor();
    await handy.getByText('One take on your computer.').waitFor();
    await page.getByLabel('Steady').fill('0.6');
    await shoot(page, 'film-takes');
    await accessible(page, 'what was filmed');
    await button(page, 'Watch it').click();
    await button(page, 'Stop watching').click();
    await button(page, 'Keep it in the journey').click();
    const { cameras: [shot], journey: [stop] } = await scene(page);
    assert.equal(shot.name, 'Shot 1');
    assert.equal(shot.take.steady, 0.6);
    const seconds = (shot.take.moves.length / 7 - 1) / shot.take.rate, end = shot.take.moves.slice(-7);
    near(seconds, 1.8, 0.6, 'as long as it was filmed'); near(Math.hypot(end[0], end[2]), 2, 0.1, 'as far as it was walked');
    near(stop.next.seconds, seconds, 0.01, 'it goes on when the shot is over');
    await button(page, 'Undo').click();
    assert.equal((await scene(page)).cameras.length + (await scene(page)).journey.length, 0, 'one step back');
    await button(page, 'Redo').click();

    // Another place to start from: the view is turned by hand, and the phone goes on from there.
    await button(page, 'Start somewhere else').click();
    await page.mouse.move(500, 300); await page.mouse.down(); await page.mouse.move(700, 300, { steps: 5 }); await page.mouse.up();
    await button(page, 'Start from here').click();
    await settle(page, async () => { const now = await seen(page); return now && Math.abs(now.heading - from.heading) > 0.3; }, 'a new start');

    await button(page, 'Close').click();
    await page.getByRole('list', { name: 'Cameras' }).getByRole('button', { name: 'Shot 1' }).click();
    await page.getByText('Filmed by hand').waitFor();
    await page.getByLabel('Steady').fill('0');
    assert.equal((await scene(page)).cameras[0].take.steady, 0, 'steadied afterwards');
    await shoot(page, 'film-shot');
    await s.close();
  },

  async 'P11-13 when the line is cut while filming, the shot is kept and goes on without a leap'() {
    const s = await site();
    const { page, code } = await studio(s), handy = await phone(s, { walks: true });
    await handy.goto(code);
    await start(handy);
    await settle(page, async () => !!await seen(page), 'the camera is in the hand');
    await handy.locator('.shutter').click();
    await page.getByText(/^Filming, /).waitFor();
    await carry(handy, { position: [0, 0, -0.5] }, 1);
    await handy.evaluate(() => window.peers.at(-1).close());
    await page.getByText('The phone is gone for the moment.').waitFor();
    await hold(handy, { position: [4, 0, 4], turn: [0, 1, 0, 0] }); // It is on the other side of the room by then.
    await page.getByText('Walk around, and the camera walks too.').waitFor({ timeout: 25_000 });
    await handy.waitForTimeout(1000);
    await carry(handy, { position: [4, 0, 4.5] }, 1);
    await button(handy, 'Stop filming').click();
    await button(page, 'Keep it in the journey').click();
    const { moves } = (await scene(page)).cameras[0].take, at = (i) => moves.slice(i * 7, i * 7 + 3), end = moves.slice(-7);
    near(Math.hypot(end[0], end[2]), 1, 0.1, 'both halves of the walk, one after the other');
    for (let i = 1; i < moves.length / 7; i++) assert.ok(Math.hypot(...at(i).map((v, j) => v - at(i - 1)[j])) < 0.15, `a leap at picture ${i}`);
    assert.equal((await s.db.query('select * from phones')).rows.length, 0);
    // The page can be opened anew, too.
    await handy.reload();
    await handy.getByRole('heading', { name: 'Your phone is the camera' }).waitFor({ timeout: 25_000 });
    await s.close();
  },

  async 'P11-12 P11-14 a code runs out, a phone without sensors is dragged, and a site that is down says so'() {
    const s = await site();
    const { page, code } = await studio(s);
    s.world.now += 5 * 60_000 + 1000;
    const late = await phone(s);
    await late.goto(code);
    await late.getByRole('heading', { name: 'This code no longer works' }).waitFor();
    await button(page, 'Close').click();
    await button(page, 'Film with your phone').click();
    const next = await codeOn(page);
    assert.notEqual(next, code);
    const handy = await phone(s, { sensors: false });
    await handy.goto(next);
    await start(handy);
    await page.getByText('Drag its picture to turn the camera.').waitFor();
    await settle(page, async () => !!await seen(page), 'the camera is in the hand');
    const from = await seen(page);
    await handy.mouse.move(100, 400); await handy.mouse.down(); await handy.mouse.move(200, 400, { steps: 4 }); await handy.mouse.up();
    await settle(page, async () => Math.abs((await seen(page)).heading - from.heading) > 0.3, 'it is turned');
    await handy.getByRole('application', { name: /^Up and down/ }).focus();
    await handy.keyboard.down('ArrowUp');
    await settle(page, async () => (await seen(page)).position[1] > from.position[1] + 0.2, 'it is lifted');
    await handy.keyboard.up('ArrowUp');
    await button(handy, 'Leave').click();
    await codeOn(page);
    s.world.broken = true;
    await button(page, 'Close').click();
    await button(page, 'Film with your phone').click();
    await page.getByRole('alert').getByText('The site did not answer.').waitFor();
    s.world.broken = false;
    await button(page, 'Show a new code').click();
    await codeOn(page);
    await s.close();
  },
}, 1); // Each draws, films and shows its picture on two pages at once.

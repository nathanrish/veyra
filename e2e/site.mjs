// The whole site as a visitor meets it: playground, login, approval and the studio's gate. Run "npm run build" first.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { accessible, browser, button, run, shoot, site } from './wholeSite.mjs';

const play = async (page, address, name = 'Carousel') => {
  await page.goto(address);
  await page.waitForFunction((name) => window.veyraPlayground?.toy.ready.name === name, name);
};
const node = (page, id) => page.evaluate((id) => window.veyraPlayground.toy.node(id), id);
/** Where something is on the page, by the name it has in the scene. */
const place = (page, id) => page.evaluate((id) => {
  const { view } = window.veyraPlayground.table.player;
  const box = view.canvas.getBoundingClientRect();
  const { x, y } = window.veyraPlayground.table.player.project(id);
  return { x: box.left + x, y: box.top + y };
}, id);
const picture = (page) => page.locator('.scene canvas').screenshot();
/** Text and shape of a thing where it is now, not where the scene says it began. */
const live = (page, id) => page.evaluate((id) => window.veyraPlayground.table.player.view.object(id).getWorldPosition(window.veyraPlayground.table.player.view.target.clone()).toArray(), id);

await run({
  async 'P5-01 P5-02 P5-07 P5-08 P5-21 the first visit is a playing scene, small, and asks no sign-in service'() {
    const s = await site();
    const page = await s.person({ routed: false });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    let bytes = 0, requests = 0;
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
    page.on('request', (r) => { if (!/^(data|blob):/.test(r.url())) requests++; });
    await play(page, `${s.url}/`);
    await page.waitForLoadState('networkidle');
    assert.ok(requests <= 10, `${requests} requests`);
    // Vercel compresses. This server may not, so weigh the files themselves.
    const { gzipSync } = await import('node:zlib');
    const files = await page.evaluate(() => [location.pathname, ...performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname)].filter((p) => !/image|base64/.test(p)));
    let weight = 0;
    for (const f of new Set(files)) weight += gzipSync(await readFile(`apps/playground/dist${f === '/' ? '/index.html' : f}`)).length;
    assert.ok(weight < 500 * 1024, `${weight} bytes`);
    console.log(`     first visit: ${requests} requests, ${(weight / 1024).toFixed(0)} KB compressed`);
    assert.deepEqual(s.world.calls, []);
    assert.equal(await page.locator('.gallery img').count(), 6);
    assert.ok(await page.locator('.gallery img').evaluateAll((all) => all.every((i) => i.naturalWidth > 100)));
    assert.equal(await page.getByText(/^(Import|Publish|New animation)/).count(), 0);
    assert.equal(await button(page, 'Go to the studio', 'link').getAttribute('href'), '/login/');
    const first = await picture(page);
    await page.waitForTimeout(400);
    assert.ok(!first.equals(await picture(page)), 'it moves');
    await accessible(page, 'the playground');
    await shoot(page, 'playground');
    const again = await page.context().newPage();
    let fetched = 0;
    again.on('response', async (r) => { if (!/^(data|blob):/.test(r.url()) && r.status() === 200 && !r.fromServiceWorker() && (await r.request().sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize > 2000) fetched++; });
    await play(again, `${s.url}/`);
    await again.waitForTimeout(200);
    assert.equal(fetched, 0, `${fetched} files were downloaded again`);
    await s.close();
  },
  async 'P5-02 P5-06 every scene opens, by keyboard alone, and one without motion stays still'() {
    const s = await site();
    const page = await s.person({ reducedMotion: 'reduce' });
    await play(page, `${s.url}/`);
    for (const name of ['Tumble', 'Coin run', 'Planets', 'Wave', 'Robot']) {
      await button(page, name).focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction((name) => window.veyraPlayground?.toy.ready.name === name, name);
      await page.waitForTimeout(150);
      const before = await picture(page);
      await page.waitForTimeout(250);
      assert.ok(before.equals(await picture(page)), `${name} holds still`);
    }
    assert.equal(new URL(page.url()).hash, '#robot');
    await button(page, 'Wave').press('Enter');
    await page.waitForFunction(() => window.veyraPlayground?.toy.ready.id === 'wave');
    const list = page.getByLabel('Change a thing');
    await list.focus();
    await list.selectOption('floor');
    await button(page, 'Green').press('Enter');
    assert.equal((await node(page, 'floor')).shape.color, '#1f9d6b');
    await button(page, 'Ball').press('Enter');
    const { position: [x, y] } = await node(page, 'mine-1');
    await button(page, 'Right').press('Enter'); await button(page, 'Up').press('Enter');
    const { position: now } = await node(page, 'mine-1');
    assert.deepEqual([now[0], now[1]], [x + 0.25, y + 0.25]);
    await page.getByLabel('Size').press('ArrowRight');
    assert.ok((await node(page, 'mine-1')).scale[0] > 1);
    await button(page, 'Undo').press('Enter');
    assert.equal((await node(page, 'mine-1')).scale[0], 1);
    await accessible(page, 'with a thing chosen');
    await s.close();
  },
  async 'P5-03 P5-05 things are picked, dragged and recoloured while the scene plays, and stay so'() {
    const s = await site();
    const page = await s.person();
    await play(page, `${s.url}/#tumble`, 'Tumble');
    await page.waitForTimeout(1200); // Let the bricks settle.
    const from = await place(page, 'brick-17');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 60, from.y + 60, { steps: 6 });
    await page.mouse.up();
    const picked = await page.getByLabel('Change a thing').inputValue();
    assert.match(picked, /^brick-/);
    const old = await page.evaluate((id) => window.veyraPlayground.toy.original.nodes.find((n) => n.id === id).position, picked);
    assert.notDeepEqual((await node(page, picked)).position, old);
    // It falls as fast as pictures are drawn, which is slow without a graphics chip.
    await page.waitForFunction((id) => window.veyraPlayground.table.player.view.object(id).position.y < 1, picked, { timeout: 15_000 })
      .catch(async () => assert.fail(`let go, it falls, but ${picked} is at ${await live(page, picked)}`));
    await shoot(page, 'playground-drag');
    let where, before;
    do { // On a slow machine it is still coming to rest here.
      before = await live(page, picked);
      await page.waitForTimeout(400);
      where = await live(page, picked);
    } while (where.some((v, i) => Math.abs(v - before[i]) > 0.001));
    await button(page, 'Violet').click();
    await page.waitForTimeout(200);
    assert.ok((await live(page, picked)).every((v, i) => Math.abs(v - where[i]) < 0.05), 'a new colour does not move it');
    const gate = await place(page, 'gate');
    await page.mouse.click(gate.x, gate.y);
    await page.waitForFunction(() => {
      const { view } = window.veyraPlayground.table.player;
      return !view.object('gate').visible && view.object('ball').position.x > -4.3;
    }, null, { timeout: 8000 });

    await page.reload();
    await page.waitForFunction(() => window.veyraPlayground);
    assert.equal((await node(page, picked)).shape.color, '#7b61ff');
    await button(page, 'Start over').click();
    assert.equal(await page.evaluate(() => window.veyraPlayground.toy.changed), false);
    await button(page, 'Undo').click();
    assert.equal((await node(page, picked)).shape.color, '#7b61ff');
    await s.close();
  },
  async 'P5-04 light, background and time change at once'() {
    const s = await site();
    const page = await s.person();
    await play(page, `${s.url}/`);
    await page.getByLabel('Speed').fill('0');
    await page.waitForTimeout(100);
    const still = await picture(page);
    await page.waitForTimeout(300);
    assert.ok(still.equals(await picture(page)), 'time stands still');
    await page.getByLabel('Brightness').fill('0.3');
    await page.waitForTimeout(100);
    const dark = await picture(page);
    assert.ok(!still.equals(dark), 'darker, even with time stopped');
    await page.getByLabel('Background colour').fill('#222244');
    await page.waitForTimeout(100);
    assert.ok(!dark.equals(await picture(page)));
    await page.getByLabel('Speed').fill('2');
    await button(page, 'Box').click();
    await page.waitForTimeout(200);
    await shoot(page, 'playground-dark');
    await button(page, 'Start over').click();
    assert.equal(await page.getByLabel('Speed').inputValue(), '1');
    await s.close();
  },
  async 'P5-02 the game in the playground can be started, changed while playing, and started over'() {
    const s = await site();
    const page = await s.person();
    await play(page, `${s.url}/#coin-run`, 'Coin run');
    await accessible(page, 'a game waiting to start');
    await button(page, 'Start').click();
    await page.keyboard.down('ArrowUp');
    await page.getByText('Coins 1', { exact: true }).waitFor({ timeout: 8000 });
    await page.keyboard.up('ArrowUp');
    let at = await live(page, 'hero');
    for (let before; !before || Math.hypot(...at.map((v, i) => v - before[i])) > 1e-3;) { before = at; await page.waitForTimeout(150); at = await live(page, 'hero'); } // Runs on a little, and for longer on a slow machine.
    await page.getByLabel('Change a thing').selectOption('hero-body');
    await button(page, 'Blue').click();
    await page.getByLabel('Change a thing').selectOption('crate');
    await button(page, 'Left').click();
    await page.waitForTimeout(100);
    assert.ok(Math.abs((await live(page, 'hero'))[2] - at[2]) < 1, 'the runner stays where they were');
    await page.getByText('Coins 1', { exact: true }).waitFor();
    await button(page, 'Play from the beginning').click();
    await page.getByText('Coins 0', { exact: true }).waitFor();
    await s.close();
  },
  async 'P5-06 on a phone, things are tapped and dragged and nothing runs off the side'() {
    const s = await site();
    const page = await s.person({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await play(page, `${s.url}/#wave`, 'Wave');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await button(page, 'Ball').tap();
    const from = await place(page, 'mine-1');
    const cdp = await page.context().newCDPSession(page);
    const finger = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] });
    const before = (await node(page, 'mine-1')).position;
    await finger('touchStart', from.x, from.y);
    for (let i = 1; i <= 5; i++) await finger('touchMove', from.x + i * 12, from.y);
    await finger('touchEnd');
    assert.ok((await node(page, 'mine-1')).position[0] > before[0] + 0.3);
    await shoot(page, 'playground-phone');
    await accessible(page, 'the playground on a phone');
    await s.close();
  },
  async 'P5-09 P5-21 with sign-in broken, the playground works and the login page says why'() {
    const s = await site();
    s.world.broken = true;
    const page = await s.person();
    await play(page, `${s.url}/`);
    await button(page, 'Go to the studio', 'link').click();
    await button(page, 'Sign in with GitHub', 'link').click();
    await page.getByRole('alert').getByText('not working right now').waitFor();
    await accessible(page, 'the login page with a problem');
    await button(page, 'Back to the playground', 'link').click();
    await page.waitForFunction(() => window.veyraPlayground);
    await s.close();
  },
  async 'P7-13 the playground, login, approval and studio pages share one style'() {
    const s = await site();
    const admin = await s.person();
    await s.signIn(admin, 99, 'boss');
    await admin.waitForURL('**/studio/');
    const looks = [];
    for (const [path, frame] of [['/studio/', '.panel'], ['/', '.tweaks'], ['/login/', '.page'], ['/admin/', '.page']]) {
      await admin.goto(s.url + path);
      looks.push(await admin.locator(frame).first().evaluate((el) => {
        const [body, panel] = [getComputedStyle(document.body), getComputedStyle(el)];
        return [body.backgroundColor, body.color, body.fontFamily, panel.backgroundColor];
      }));
    }
    for (const look of looks) assert.deepEqual(look, looks[0]);
    await s.close();
  },
  async 'P5-10 P5-11 P5-12 P5-14 P5-15 P5-16 P5-19 P5-21 asking, being approved, working in the studio, and losing it again'() {
    const s = await site();
    const ada = await s.person(), admin = await s.person();
    // Work from before this phase, in the same browser and at the same address.
    await ada.goto(`${s.url}/studio/`);
    await ada.waitForURL('**/login/');
    await ada.getByText('nothing private').waitFor();
    await accessible(ada, 'the login page');
    await shoot(ada, 'login');
    await s.signIn(ada, 1, 'ada');
    await ada.getByRole('heading', { name: 'You are on the list' }).waitFor();
    await shoot(ada, 'login-waiting');
    assert.equal((await ada.request.get(`${s.url}/studio/index.html`, { maxRedirects: 0 })).status(), 302);
    await ada.goto(`${s.url}/admin/`);
    await ada.getByRole('alert').getByText('Only the person who runs this site').waitFor();

    await s.signIn(admin, 99, 'boss');
    await admin.waitForURL('**/studio/');
    await admin.goto(`${s.url}/login/`);
    await button(admin, 'Approve people', 'link').click();
    await button(admin, 'Approve ada').waitFor();
    await accessible(admin, 'the approval page');
    await shoot(admin, 'admin');
    await button(admin, 'Approve ada').click();
    await admin.getByRole('region', { name: 'Approved' }).getByText('ada').waitFor();

    await ada.goto(`${s.url}/login/`);
    await button(ada, 'Open the studio', 'link').click();
    await ada.waitForFunction(() => window.veyraEditor?.viewport);
    await button(ada, 'Close').click(); // The start window, on a first visit.
    await button(ada, 'Animate mode').click();
    await button(ada, 'New animation').click();
    await button(ada, 'Shape mode').click();
    await ada.locator('#project-name').fill('Kept');
    await ada.waitForFunction(() => window.veyraEditor.store.state.save === 'saved');
    await ada.reload();
    await ada.waitForFunction(() => window.veyraEditor?.store.state.scene.name === 'Kept');
    await shoot(ada, 'studio');

    await button(admin, 'Decline ada').click();
    await admin.getByRole('region', { name: 'Declined' }).getByText('ada').waitFor();
    s.world.now = 16 * 60_000;
    await ada.reload();
    await ada.getByRole('heading', { name: 'The studio is not open to you' }).waitFor();
    await button(ada, 'Delete my account').click();
    await button(ada, 'Delete it for good').click();
    await ada.getByRole('heading', { name: 'Sign in to Veyra' }).waitFor();
    assert.deepEqual((await s.db.query('select login from people')).rows, [{ login: 'boss' }]);
    await button(admin, 'Back to your account', 'link').click();
    await button(admin, 'Sign out').click();
    await admin.getByRole('heading', { name: 'Sign in to Veyra' }).waitFor();
    assert.deepEqual(await admin.context().cookies(), []);
    await s.close();
  },
});

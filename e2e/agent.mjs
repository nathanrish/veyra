// Asks for things in the built studio, in Chrome, with answers that were written before in the place of a model.
// Test titles name the criteria in specs/phase-18-ask-for-it.md that they prove.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { ask, chooseModel, NO_KEY, play, requestsOf, scripted, withKey, without } from '../proof/play.mjs';
import { PROPS } from '../proof/props.mjs';
import { PLAYBACK, reportOf } from '../proof/report.mjs';
import { refusal } from '../proof/scripted.mjs';
import { accessible, button, download, named, newProject, nodes, open, ready, run, saved, shoot, visit } from './harness.mjs';

const STOOL = { say: 'A round seat on three legs.', calls: [
  ['add_part', { name: 'Stool', type: 'group' }], ['add_part', { name: 'Seat', type: 'cylinder', inside: 'Stool', position: [0, 0.45, 0], scale: [0.36, 0.04, 0.36], color: '#a07040' }],
  ...[[0.1, 0.1], [-0.1, 0.1], [0, -0.13]].map(([x, z], i) => ['add_part', { name: `Leg ${i + 1}`, type: 'box', inside: 'Stool', position: [x, 0.217, z], scale: [0.04, 0.434, 0.04], color: '#6b4526' }]),
] };
const DONE = { say: 'There it is.' };
const log = (page) => page.locator('.agent-log');
async function asking({ key, service, address, model: name, ...options } = {}) {
  const opened = await open(options), { page } = opened;
  await newProject(page);
  await page.evaluate(() => { const { store } = window.veyraEditor; for (const n of store.state.scene.nodes) if (n.name === 'Box') store.remove(n.id); });
  const model = await scripted(page, service);
  await withKey(page, key, { service, address, model: name });
  return { ...opened, model, async done(calls, options) { model.next({ calls }, DONE); return ask(page, 'Do it', options); } };
}
const measured = (page, name) => page.evaluate((name) => {
  const { store, measuring: { measure, surfaceOf } } = window.veyraEditor, { scene } = store.state;
  const { open, volume } = measure(surfaceOf(scene, scene.nodes.find((n) => n.name === name), (a) => store.models.get(a)?.root));
  return { open, volume };
}, name);
const steps = (page) => page.evaluate(() => window.veyraEditor.store.state.steps.map((s) => s.label));
const answers = (model) => model.heard.at(-1).body.messages.at(-1).content.filter((b) => b.type === 'tool_result').map((b) => b.content[0].text);
const box = (name, scale, position = [0, scale[1] / 2, 0]) => ['add_part', { name, type: 'box', position, scale }];

const results = [];
/** Plays some of the props and their changes, each in a page of its own. */
async function playAll(from, to) {
  for (const prop of PROPS.slice(from, to)) {
    const { page, model, close } = await asking(), result = await play(page, prop, { model });
    results.push(result);
    assert.equal(result.rounds.length, 3);
    for (const r of result.rounds) {
      assert.deepEqual([r.state, r.why, r.checks.filter((c) => !c.ok), r.refused], ['done', undefined, [], []], `${prop.name}: ${r.ask}`);
      assert.ok(r.telling, `${prop.name}: ${r.ask} Its checks were already true before it.`);
      assert.equal(r.pictures.length, 4);
    }
    assert.deepEqual([result.edits.length, result.edits.filter((e) => !e.ok)], [5, []], prop.name);
    assert.equal(model.left(), 0);
    // One with plain parts and one with parts that were cut.
    if (prop.name === 'Mug' || prop.name === 'Toy car') await (await visit(await download(page))).close();
    await close();
  }
}

await run({
  async 'P18-20 a prop without one of its parts fails its checks'() {
    const { page, model, close } = await asking();
    // Only the first request of each. The parts that stay are the same ones as in the full run.
    for (const prop of PROPS) {
      const known = (await nodes(page)).map((n) => n.id);
      model.next(...prop.build);
      assert.equal((await ask(page, prop.ask)).state, 'done');
      const { id } = (await nodes(page)).find((n) => !known.includes(n.id) && !n.parent), failed = (await without(page, prop, id)).filter((c) => !c.ok);
      assert.ok(failed.length, `${prop.name} passes without its ${prop.leaveOut}`);
      await page.evaluate((id) => window.veyraEditor.store.remove(id), id);
    }
    await close();
  },

  async 'P18-01 the key goes to the model’s maker and nowhere else'() {
    const { page, context, model } = await asking(), sent = [], said = [];
    page.on('request', (r) => sent.push([r.url(), JSON.stringify(r.headers()), r.postData() ?? ''].join('\n')));
    page.on('console', (m) => said.push(m.text()));
    model.next({ fail: refusal(401, `invalid key ${NO_KEY.slice(0, 5)}`, 'authentication_error') }, STOOL, DONE);
    await ask(page, 'a stool');
    await ask(page, 'a stool');
    assert.ok(await named(page, 'Seat'));
    await saved(page);
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
    const places = {
      project: Object.values(unzipSync(await readFile(await file.path()))).map((b) => Buffer.from(b).toString('latin1')).join('\n'),
      site: [...(await download(page)).values()].map((b) => Buffer.from(b).toString('latin1')).join('\n'),
      console: said.join('\n'),
      page: await page.content(),
      storage: await page.evaluate(async () => {
        const db = await new Promise((done) => { const asked = indexedDB.open('veyra'); asked.onsuccess = () => done(asked.result); }), all = [];
        for (const name of db.objectStoreNames) all.push(await new Promise((done) => { const asked = db.transaction(name).objectStore(name).getAll(); asked.onsuccess = () => done(asked.result); }));
        const text = JSON.stringify(all, (_, v) => (v instanceof ArrayBuffer ? new TextDecoder('latin1').decode(v) : ArrayBuffer.isView(v) ? new TextDecoder('latin1').decode(v) : v));
        return [text, JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie].join('\n');
      }),
      others: sent.filter((s) => !s.startsWith('https://api.anthropic.com/')).join('\n'),
    };
    for (const [place, text] of Object.entries(places)) { assert.ok(text.length > 0 || place === 'console', place); assert.ok(!text.includes(NO_KEY), `the key is in: ${place}`); }
    assert.ok(places.storage.includes('Seat'), 'it did look into the stored project');
    for (const { headers, body, url } of model.heard) {
      assert.equal(headers['x-api-key'], NO_KEY);
      assert.ok(!url.includes(NO_KEY) && !JSON.stringify(body).includes(NO_KEY));
    }
    assert.deepEqual((await context.cookies()).map((c) => c.name), []);
    // The browser says in the console that a request was refused, which is what was asked for here.
    await context.close();
  },

  async 'P18-02 the key is never stored: it is gone after a reload, and can be forgotten before'() {
    const { page, close } = await asking(), stored = () => page.evaluate((key) => JSON.stringify([localStorage, sessionStorage]).includes(key), NO_KEY);
    assert.equal(await stored(), false);
    await page.getByText('Model, limit and key').click();
    await button(page, 'Forget the key').click();
    await page.getByLabel('Your key').fill(NO_KEY);
    await button(page, 'Use this key').click();
    await page.getByLabel('What do you want?').waitFor();
    await page.reload(); await ready(page); await button(page, 'Ask').click();
    await page.getByLabel('Your key').waitFor();
    assert.equal(await page.getByLabel('Your key').inputValue(), '');
    await close();
  },

  async 'P18-27 the page cannot read the key, and cannot reach an AI service without its keeper'() {
    const { page, context, model } = await asking({ service: 'gemini' });
    model.next({ calls: STOOL.calls }, DONE);
    await ask(page, 'a stool');
    assert.equal(model.heard.at(-1).headers['x-goog-api-key'], NO_KEY);
    // Everything that the page holds in memory, after what is not needed any more was cleared away.
    const session = await context.newCDPSession(page), parts = [];
    session.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => parts.push(chunk));
    await session.send('HeapProfiler.collectGarbage');
    await session.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
    const heap = parts.join('');
    assert.ok(heap.includes('Leg 3'), 'it did look into the memory');
    assert.ok(!heap.includes(NO_KEY), 'the key is in the memory of the page');
    for (const url of ['https://generativelanguage.googleapis.com/v1beta/models', 'https://api.anthropic.com/v1/messages', 'http://localhost:11434/v1/models']) {
      assert.equal(await page.evaluate((url) => new Promise((done) => {
        document.addEventListener('securitypolicyviolation', (e) => done(e.effectiveDirective), { once: true });
        fetch(url).then(() => done('went through'), () => setTimeout(() => done('failed otherwise'), 500));
      }), url), 'connect-src', url);
    }
    await context.close();
  },

  async 'P18-24 and P18-26 other services and a local program build too, each with its own key and address'() {
    const { page, close, model } = await asking({ service: 'gemini' }), openai = await scripted(page, 'openai'), local = await scripted(page, 'other');
    const settings = page.locator('.agent-panel details'), service = page.getByLabel('Service', { exact: true });
    model.next(STOOL, DONE);
    assert.equal((await ask(page, 'a stool')).state, 'done');
    // Another model of the same service, from the names that it gives.
    await chooseModel(page, 'gemini-next');
    await page.getByText('Gemini names one model.').waitFor();
    assert.ok(await page.getByLabel('Stop a request at').evaluate((f) => f.selectedOptions[0].text.endsWith('tokens')));
    model.next(DONE);
    await ask(page, 'and now');
    assert.ok(model.heard.at(-1).url.endsWith('/models/gemini-next:generateContent'));
    // Another service asks for its own key, and hears what was asked before.
    await service.selectOption('openai');
    await page.getByLabel('Your key').fill('AIzaSyA-1234567890123456789012345678901');
    await button(page, 'Use this key').click();
    await page.getByRole('alert').getByText('This looks like a key for Gemini.').waitFor();
    await page.getByLabel('Your key').fill('second-key-000111');
    await button(page, 'Use this key').click();
    await chooseModel(page, 'gpt-builder');
    openai.next({ calls: [['change_part', { part: 'Seat', color: '#ff0000' }]] }, DONE);
    assert.equal((await ask(page, 'a red seat')).state, 'done');
    assert.equal((await named(page, 'Seat')).shape.color, '#ff0000');
    assert.equal(openai.heard[0].headers.authorization, 'Bearer second-key-000111');
    assert.match(openai.heard[0].body.messages.at(-1).content, /You take over from another model.*"a stool"/s);
    assert.ok(!JSON.stringify(openai.heard).includes(NO_KEY) && !JSON.stringify(model.heard).includes('second-key'));
    // A program on this computer needs no key.
    await service.selectOption('other');
    await page.getByLabel('Address').fill('http://example.com/v1');
    await button(page, 'Use this service').click();
    await page.getByRole('alert').getByText('https://').waitFor();
    await accessible(page, 'with a wrong address');
    await page.getByLabel('Address').fill('http://localhost:11434/v1/');
    await button(page, 'Use this service').click();
    await chooseModel(page, 'local-builder');
    assert.ok(await settings.evaluate((d) => d.open));
    await accessible(page, 'with a model to write in');
    await shoot(page, 'agent-other');
    local.next(DONE);
    assert.equal((await ask(page, 'fine')).state, 'done');
    assert.equal(local.heard[0].headers.authorization, undefined);
    // The first service still has its key and its model.
    await service.selectOption('gemini');
    await page.getByLabel('What do you want?').waitFor();
    model.next(DONE);
    assert.equal((await ask(page, 'back')).state, 'done');
    assert.ok(model.heard.at(-1).url.endsWith('/models/gemini-next:generateContent'));
    await close();
  },

  async 'P18-28 a key that was pasted into the request is not sent'() {
    const { page, close, model } = await asking();
    await page.getByLabel('What do you want?').fill(`use sk-ant-${'a1'.repeat(20)}`);
    await page.keyboard.press('Enter');
    await page.getByRole('alert').getByText('There is a key in your text').waitFor();
    assert.equal(model.heard.length, 0);
    await close();
  },

  async 'P18-03 a wrong key and a broken line are said in a sentence, and the author can go on'() {
    const { page, context, model } = await asking();
    model.next({ fail: refusal(401, 'invalid x-api-key', 'authentication_error') });
    await ask(page, 'a stool');
    await page.getByRole('alert').getByText('Anthropic does not accept this key.').waitFor();
    // The line breaks after the first parts are there. What is finished stays.
    model.next({ calls: STOOL.calls.slice(0, 2) }, { drop: true }, { drop: true }, { drop: true });
    assert.equal((await ask(page, 'a stool', { minutes: 1 })).state, 'failed');
    await page.getByRole('alert').getByText('Anthropic could not be reached.').waitFor();
    assert.ok(await named(page, 'Seat'));
    model.next({ calls: STOOL.calls.slice(2) }, DONE);
    assert.equal((await ask(page, 'go on')).state, 'done');
    assert.equal((await nodes(page)).filter((n) => n.name?.startsWith('Leg')).length, 3);
    await context.close();
  },

  async 'P18-04 and P18-05 parts, steps and costs are shown as it works'() {
    const { page, model, close } = await asking(), before = (await steps(page)).length;
    model.next({ ...STOOL, usage: { input_tokens: 5000, output_tokens: 2000 } }, { calls: [['check', { part: 'Stool' }], ['take_pictures', { part: 'Stool', from: ['front', 'corner'] }]] }, { ...DONE, usage: { input_tokens: 1000, output_tokens: 100 } });
    assert.equal((await ask(page, 'a stool')).state, 'done');
    assert.equal((await steps(page)).length, before + 5);
    await log(page).getByText('5 steps').waitFor();
    await page.getByText('About $0.07 so far').waitFor(); // 6,000 tokens at $4 and 2,100 at $20 a million.
    assert.match(answers(model)[0], /Every part touches another one/);
    assert.equal(await log(page).locator('img').count(), 2);
    await shoot(page, 'agent-stool');
    await log(page).getByRole('button', { name: 'Add Seat' }).click();
    const { step, history, steps: all } = await page.evaluate(() => window.veyraEditor.store.state);
    assert.deepEqual([history, all.find((s) => s.id === step)?.label], [true, 'Add Seat']);
    await close();
  },

  async 'P18-08 pictures show one thing without others or handles, and the author’s view stays'() {
    const { page, done, close } = await asking();
    await done([['add_part', { name: 'Red', type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#ff0000' }], ['add_part', { name: 'Green', type: 'box', position: [0.9, 0.5, 0.6], scale: [1, 1, 1], color: '#00ff00' }]]);
    const found = await page.evaluate(async () => {
      const { store, viewport } = window.veyraEditor, { id } = store.state.scene.nodes.find((n) => n.name === 'Red');
      store.select(id);
      await new Promise((d) => setTimeout(d, 200));
      const counts = [];
      for (const only of [id, null]) for (const data of viewport.photograph(only, [[0, 0, 1], [1, 0.75, 1.3]])) {
        const image = await createImageBitmap(await (await fetch(data)).blob()), paper = new OffscreenCanvas(image.width, image.height).getContext('2d');
        paper.drawImage(image, 0, 0);
        const { data: dots } = paper.getImageData(0, 0, image.width, image.height), n = { red: 0, green: 0, blue: 0 };
        for (let i = 0; i < dots.length; i += 4) { const [r, g, b] = [dots[i], dots[i + 1], dots[i + 2]]; if (r > 90 && r > 2 * g && r > 2 * b) n.red++; if (g > 90 && g > 2 * r && g > 2 * b) n.green++; if (b > 120 && b > 1.6 * r && b > 1.6 * g) n.blue++; }
        counts.push(n);
      }
      return counts;
    });
    for (const n of found.slice(0, 2)) { assert.ok(n.red > 10000, JSON.stringify(n)); assert.ok(n.green < 40 && n.blue < 40, `something else is in the picture: ${JSON.stringify(n)}`); }
    assert.ok(found[3].green > 5000, 'the whole scene has both');
    // What the author sees is the same picture before and after.
    const seen = async () => { await page.waitForTimeout(250); return (await page.locator('canvas').first().screenshot()).toString('base64'); }, before = await seen();
    await page.evaluate(() => { const { store, viewport } = window.veyraEditor; viewport.photograph(store.state.selection, [[0, 1, 0], [-1, 0, 0]]); });
    assert.equal(await seen(), before);
    await close();
  },

  async 'P18-09 it stops while the model answers and while the engine works, and goes on afterwards'() {
    const { page, model, done, close } = await asking();
    let go; model.next({ ...STOOL, wait: new Promise((d) => { go = d; }) });
    await ask(page, 'a stool', { wait: false });
    await button(page, 'Stop').click();
    await log(page).getByText('You stopped it. What is finished is there.').waitFor();
    go();
    assert.equal(await named(page, 'Stool'), undefined);
    assert.equal((await done([box('Block', [1, 1, 1])])).state, 'done');
    const before = await steps(page);
    model.next({ calls: [['cut', { part: 'Block', with: 'cylinder', position: [0, 0.5, 0], scale: [0.4, 2, 0.4] }], box('Never', [1, 1, 1])] });
    await ask(page, 'a hole in it', { wait: false });
    await button(page, 'Get it').click();
    await page.waitForFunction(() => window.veyraEditor.store.state.engine.is !== 'off' || window.veyraEditor.store.state.working);
    await button(page, 'Stop').click();
    await page.waitForFunction(() => !window.veyraEditor.agent.getState().working);
    await page.waitForTimeout(1500); // Nothing of it may arrive late.
    assert.equal(await named(page, 'Never'), undefined);
    const after = await steps(page);
    assert.ok(after.length <= before.length + 1 && after.every((s) => !s.startsWith('Cut')), after.join());
    assert.equal((await done([['cut', { part: 'Block', with: 'cylinder', position: [0, 0.5, 0], scale: [0.4, 2, 0.4] }]])).state, 'done');
    assert.equal((await steps(page)).at(-1), 'Cut Block');
    await close();
  },

  async 'P18-10 the engine is only fetched after a yes, and after a no the agent goes on without it'() {
    const { page, model, done, close } = await asking(), fetched = [];
    page.on('request', (r) => { if (/\/engine\/.*\.(wasm|gz|data|br)/.test(r.url())) fetched.push(r.url()); });
    const cut = ['cut', { part: 'Block', with: 'box', position: [0, 1, 0], scale: [0.5, 0.5, 0.5] }];
    const no = await done([box('Block', [1, 1, 1]), cut, box('Next', [0.2, 0.2, 0.2], [2, 0.1, 0])], { engine: false });
    assert.equal(no.state, 'done');
    assert.match(answers(model)[1], /Go on without cutting/);
    assert.deepEqual(fetched, []);
    assert.ok((await named(page, 'Block')).shape && await named(page, 'Next'));
    assert.equal((await done([cut])).state, 'done');
    assert.ok(fetched.length > 0);
    assert.ok((await named(page, 'Block')).asset);
    await close();
  },

  async 'P18-12, P18-13 and P18-14 cuts are exact, are refused with a reason, and can be changed later'() {
    const { page, model, done, close } = await asking(), whole = 0.8 * 0.5 * 0.4;
    const shapes = { box: [[0.2, 0.3, 0.2], 0.2 * 0.2 * 0.2], cylinder: [[0.2, 0.3, 0.3], (48 / 2) * Math.sin((2 * Math.PI) / 48) * 0.1 * 0.15 * 0.2], sphere: [[0.2, 0.2, 0.2], (4 / 3) * Math.PI * 0.001 / 2] };
    for (const [type, [scale, gone]] of Object.entries(shapes)) {
      // From the top, half in or all but a little, in a part whose sides differ and that is turned and moved.
      const position = type === 'sphere' ? [1, 0.5, 2] : [1, 0.45, 2];
      const refused = (await done([['add_part', { name: type, type: 'box', position: [1, 0.25, 2], scale: [0.8, 0.5, 0.4] }], ['cut', { part: type, with: type, position, scale }]])).lines.filter((l) => l.kind === 'refused');
      assert.deepEqual(refused, []);
      const { open, volume } = await measured(page, type);
      assert.equal(open, 0);
      assert.ok(Math.abs(whole - volume - gone) < gone * 0.02, `${type}: ${whole - volume} is gone instead of ${gone}`);
    }

    await done([box('Block', [1, 1, 1], [0, 0.5, 0])]);
    const before = await steps(page);
    await done([
      ['cut', { part: 'Block', with: 'box', position: [3, 0.5, 0], scale: [0.5, 0.5, 0.5] }], ['cut', { part: 'Block', with: 'box', position: [0, 0.5, 0], scale: [2, 2, 2] }],
      ['add_part', { name: 'Open', type: 'box', position: [5, 0.5, 0] }], ['edit_shape', { part: 'Open', do: 'delete', on: 'faces', where: 'top' }], ['cut', { part: 'Open', with: 'box', position: [5, 0, 0], scale: [0.5, 0.5, 0.5] }],
    ]);
    const why = answers(model);
    assert.match(why[0], /does not touch/); assert.match(why[1], /Nothing would be left/); assert.match(why[4], /Only a closed shape can be cut/);
    assert.deepEqual((await steps(page)).slice(before.length).filter((s) => s.startsWith('Cut')), []);

    // Later, by hand in the history, and then by asking.
    await done([['cut', { part: 'Block', with: 'cylinder', position: [0, 0.5, 0], scale: [0.4, 2, 0.4] }], ['edit_shape', { part: 'Block', do: 'extrude', on: 'faces', where: 'left', amount: 0.2 }]]);
    const first = await measured(page, 'Block'), count = (await steps(page)).length;
    await log(page).getByRole('button', { name: 'Cut Block' }).click();
    await page.getByLabel('Scale X', { exact: true }).last().fill('0.6');
    await page.keyboard.press('Tab');
    await page.waitForFunction((volume) => { const { store, measuring: { measure, surfaceOf } } = window.veyraEditor, { scene, working } = store.state, node = scene.nodes.find((n) => n.name === 'Block'), root = store.models.get(node.asset)?.root; return !working && root && measure(surfaceOf(scene, node, () => root)).volume < volume - 0.01; }, first.volume);
    const second = await measured(page, 'Block');
    assert.equal(second.open, 0);
    await shoot(page, 'agent-cut-changed');
    await done([['change_step', ({ step }) => ({ step: step('Cut Block'), scale: [0.8, 2, 0.8] })]]);
    const third = await measured(page, 'Block');
    assert.ok(third.volume < second.volume - 0.1 && third.open === 0, JSON.stringify([first, second, third, answers(model)]));
    assert.equal((await steps(page)).length, count);
    await close();
  },

  async 'P18-16 and P18-17 a change that a later step cannot follow is taken back, and a request can be taken back'() {
    const { page, model, done, close } = await asking();
    await done([box('Block', [1, 1, 1]), ['cut', { part: 'Block', with: 'box', position: [0, 1, 0], scale: [0.5, 0.5, 0.5] }]]);
    const scene = () => page.evaluate(() => JSON.stringify(window.veyraEditor.store.state.scene.nodes)), before = await scene();
    const { lines } = await done([['change_step', ({ step }) => ({ step: step('Cut Block'), position: [0, 5, 0] })]]);
    assert.match(answers(model)[0], /It was not changed\. “Cut Block” does not fit .*does not touch/s);
    assert.equal(lines.filter((l) => l.kind === 'refused').length, 1);
    assert.equal(await scene(), before);
    model.next(STOOL, DONE);
    await ask(page, 'a stool');
    await page.evaluate(() => { const { store } = window.veyraEditor; store.change(store.state.scene.nodes.find((n) => n.name === 'Floor').id, 'Colour Floor', { visible: false }); });
    await log(page).getByRole('button', { name: 'Take it back' }).last().click();
    await page.waitForFunction(() => !window.veyraEditor.store.state.scene.nodes.some((n) => n.name === 'Stool'));
    assert.equal((await named(page, 'Floor')).visible, false);
    await button(page, 'Undo').click();
    assert.ok(await named(page, 'Leg 3'));
    await close();
  },

  async 'P18-19 the panel works with the keyboard and passes the accessibility check'() {
    const { page, close } = await open();
    const model = await scripted(page);
    await newProject(page);
    await button(page, 'Ask').focus();
    await page.keyboard.press('Enter');
    await page.getByLabel('Your key').focus();
    await accessible(page, 'before a key is given');
    await shoot(page, 'agent-key');
    await page.keyboard.type(NO_KEY);
    await page.keyboard.press('Enter');
    await page.getByLabel('What do you want?').focus();
    await accessible(page, 'before a request');
    let go; model.next({ ...STOOL, wait: new Promise((d) => { go = d; }) }, DONE);
    await page.keyboard.type('a stool');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('with three legs');
    await page.keyboard.press('Enter');
    await button(page, 'Stop').waitFor();
    await accessible(page, 'during a request');
    go();
    await page.waitForFunction(() => window.veyraEditor.agent && !window.veyraEditor.agent.getState().working);
    assert.equal((await requestsOf(page))[0].text, 'a stool\nwith three legs');
    await accessible(page, 'after a request');
    // The place to write in still has the focus, and the steps and "Take it back" come before it.
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Take it back');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.veyraEditor.store.state.scene.nodes.some((n) => n.name === 'Stool'));
    await button(page, 'Hide this').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('.agent-panel').count(), 0);
    // What was said is still there when it is opened again.
    await button(page, 'Ask').click();
    await log(page).getByText('Taken back').waitFor();
    await close();
  },

  async 'P18-18, P18-20 and P18-21 table, mug and bookshelf: actions written by hand pass, and what they made can be edited'() { await playAll(0, 3); },
  async 'P18-18, P18-20 and P18-21 lantern, chest and barrel: actions written by hand pass, and what they made can be edited'() { await playAll(3, 6); },
  async 'P18-18, P18-20 and P18-21 birdhouse, fan, signpost and car: actions written by hand pass, and what they made can be edited'() { await playAll(6, 10); },
}, {
  async 'P18-22 the report says who chose the actions, and has pictures and numbers for each prop'() {
    // With a filter on the command line the props may not have been run.
    if (process.argv[3]) return;
    assert.equal(results.length, PROPS.length);
    const { html, sum, data } = reportOf(results, { who: null });
    assert.deepEqual([sum.props, sum.changes, sum.editable, sum.goal], [[10, 10], [20, 20], [10, 10], null]);
    assert.ok(html.includes(PLAYBACK) && html.includes('by hand, while building phase 18') && html.includes('none, no model was asked'));
    assert.equal(html.match(/<img src="data:image\/jpeg/g).length, 10 * 3 * 4);
    for (const r of data.results) { assert.ok(html.includes(`<h2>${r.name}</h2>`)); for (const x of r.rounds) assert.ok(x.seconds > 0 && x.steps >= 0 && x.checks.length > 1); }
    const scored = reportOf(results, { who: 'some model' });
    assert.ok(!scored.html.includes('Playback') && scored.html.includes('Scored with some model') && scored.html.includes('about $0.00'));
  },
});


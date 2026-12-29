// Takes one prop of the proof through the real panel, and scores what is in the scene afterwards.
import { button } from '../e2e/harness.mjs';
import { answerOf, geminiAnswer, openAnswer } from './scripted.mjs';
import { sound } from './props.mjs';
import { surveyed, Thing } from './thing.mjs';

/** What the panel is given when answers come from a file. It is not a key. */
export const NO_KEY = 'not-a-key-but-a-marker-9f4c2e';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** How the fake of each service answers: at which address, in which form, and under which name the panel has it. */
const FAKES = {
  claude: { at: 'https://api.anthropic.com/', type: 'text/event-stream', answer: answerOf },
  gemini: { at: 'https://generativelanguage.googleapis.com/', type: 'application/json', answer: geminiAnswer, names: { models: [{ name: 'models/gemini-next', supportedGenerationMethods: ['generateContent'] }, { name: 'models/only-pictures', supportedGenerationMethods: ['predict'] }] } },
  openai: { at: 'https://api.openai.com/', type: 'application/json', answer: openAnswer, names: { data: [{ id: 'gpt-builder' }, { id: 'gpt-other' }] } },
  other: { at: 'http://localhost:11434/', type: 'application/json', answer: openAnswer, names: { data: [{ id: 'local-builder' }] } },
};

/**
 * Answers in the place of the model's maker, with turns that were written before. Actions may ask for the scene, because
 * ids are only known then. Everything that the page sent is kept in `heard`. A turn can also be { fail: { status, body } },
 * { drop: true } or { wait: promise }.
 */
export async function scripted(page, service = 'claude') {
  const queue = [], heard = [], { at, type, answer, names } = FAKES[service];
  let number = 0;
  await page.route(`${at}**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (names && request.method() === 'GET') return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': type }, body: JSON.stringify(names) });
    heard.push({ url: request.url(), headers: request.headers(), body: request.postDataJSON() });
    const turn = queue.shift() ?? { say: 'There is nothing more to do.' };
    if (turn.wait) await turn.wait;
    if (turn.drop) return route.abort('connectionreset').catch(() => {});
    if (turn.fail) return route.fulfill({ status: turn.fail.status, headers: { ...CORS, 'x-should-retry': 'false', 'content-type': 'application/json' }, body: turn.fail.body });
    const { nodes, steps } = await page.evaluate(() => { const { scene, steps } = window.veyraEditor.store.state; return { nodes: scene.nodes.map(({ id, name, parent }) => ({ id, name, parent })), steps: steps.map(({ id, label }) => ({ id, label })) }; });
    const help = {
      step: (label) => steps.findLast((s) => s.label === label)?.id ?? 's999',
      part: (name, inside) => nodes.find((n) => n.name === name && (!inside || nodes.find((m) => m.id === n.parent)?.name === inside))?.id ?? 'nowhere',
    };
    const calls = (turn.calls ?? []).map(([name, input]) => [name, typeof input === 'function' ? input(help) : input]);
    // The page may have pressed Stop meanwhile.
    await route.fulfill({ headers: { ...CORS, 'content-type': type }, body: answer({ ...turn, calls }, ++number) }).catch(() => {});
  });
  return { heard, next: (...turns) => queue.push(...turns), left: () => queue.length };
}

/** Opens the panel, chooses a service and gives it a key, as an author does. An address is for a service that is not in the list. */
export async function withKey(page, key = NO_KEY, { service = 'claude', address, model } = {}) {
  await button(page, 'Ask').click();
  await page.getByLabel('Service', { exact: true }).selectOption(service);
  if (address) await page.getByLabel('Address', { exact: true }).fill(address);
  await page.getByLabel('Your key').fill(key);
  await button(page, service === 'other' ? 'Use this service' : 'Use this key').click();
  await page.getByLabel('What do you want?').waitFor();
  if (model) await chooseModel(page, model);
}
/** Chooses a model from the list, or writes its name where the list does not have it. */
export async function chooseModel(page, model) {
  const settings = page.locator('.agent-panel details');
  if (!(await settings.evaluate((d) => d.open))) await settings.locator('summary').click();
  const field = page.getByLabel('Model', { exact: true });
  if (await field.evaluate((f, model) => f.tagName === 'SELECT' && [...f.options].some((o) => o.value === model), model)) await field.selectOption(model);
  else if (await field.evaluate((f) => f.tagName === 'SELECT')) { await field.selectOption(''); await page.getByLabel('Its name').fill(model); } else await field.fill(model);
}
export const requestsOf = (page) => page.evaluate(() => (window.veyraEditor.agent?.getState().requests ?? []).map((r) => ({ ...r, lines: r.lines.map(({ pictures, ...l }) => ({ ...l, pictures: pictures?.length })) })));

/** Writes a request and waits for its end. Says yes when the engine is asked for. */
export async function ask(page, text, { engine = true, minutes = 3, wait = true } = {}) {
  await page.getByLabel('What do you want?').fill(text);
  await page.keyboard.press('Enter');
  const before = Date.now();
  while (wait) {
    await page.waitForFunction(() => { const { agent, store } = window.veyraEditor; return store.state.asking || (agent && !agent.getState().working); }, null, { timeout: minutes * 60000 - (Date.now() - before) });
    if (!(await page.evaluate(() => !!window.veyraEditor.store.state.asking))) break;
    await page.getByRole('dialog').getByRole('button', { name: engine ? 'Get it' : 'Not now' }).click();
    await page.waitForFunction(() => !window.veyraEditor.store.state.asking);
  }
  return (await requestsOf(page)).at(-1);
}

export const look = async (page, id) => { const seen = await page.evaluate(surveyed, id); return seen && new Thing(seen); };
const settled = (page) => page.waitForFunction(() => { const { working, engine } = window.veyraEditor.store.state; return working === null && engine.is !== 'fetching' && engine.is !== 'starting'; }, null, { timeout: 60000 });
/** The scene and its history as text. Keys are sorted, since their order means nothing. */
const sceneOf = (page) => page.evaluate(() => {
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  return JSON.stringify(sorted([window.veyraEditor.store.finished.nodes, window.veyraEditor.store.state.steps]));
});
const verdict = (list) => list.map(([what, ok]) => ({ what, ok: !!ok }));
const judged = (rule) => { try { return verdict(rule()); } catch (e) { return [{ what: `the check could not be made: ${e.message}`, ok: false }]; } };

/** Finds the thing that was built: the new object that holds the most. */
async function found(page, known) {
  return page.evaluate((known) => {
    const { nodes } = window.veyraEditor.store.state.scene, holds = (id) => nodes.filter((n) => n.parent === id).reduce((sum, n) => sum + 1 + holds(n.id), 0);
    return nodes.filter((n) => !known.includes(n.id) && !known.includes(n.parent ?? '') && !n.parent).sort((a, b) => holds(b.id) - holds(a.id))[0]?.id ?? null;
  }, known);
}

/** One prop with its two changes. Answers with checks, cost, time and pictures of each, and whether it can still be edited by hand. */
export async function play(page, prop, { model = null, minutes = 15 } = {}) {
  const rounds = [], known = await page.evaluate(() => window.veyraEditor.store.state.scene.nodes.map((n) => n.id));
  let id = null, was = null;
  for (const [i, { ask: text, turns, right }] of [{ ask: prop.ask, turns: prop.build, right: prop.right }, ...prop.changes.map((c) => ({ ask: c.ask, turns: c.do, right: c.right }))].entries()) {
    model?.next(...turns);
    const { state, why, cost, tokens, seconds, steps, lines } = await ask(page, text, { minutes });
    await settled(page);
    id ??= await found(page, known);
    const now = id && await look(page, id);
    const checks = now ? [...judged(() => sound(now, i ? { ...prop, reach: [0, Infinity] } : prop)), ...judged(() => right(now, was))] : [{ what: 'something was built', ok: false }];
    rounds.push({
      ask: text, state, why, cost, tokens, seconds, steps, refused: lines.filter((l) => l.kind === 'refused').map((l) => l.text), said: lines.filter((l) => l.kind === 'said').at(-1)?.text ?? '', checks, passed: state === 'done' && checks.every((c) => c.ok),
      // A check that is also true of the thing as it was before says nothing.
      telling: i === 0 || !was || judged(() => right(was, was)).some((c) => !c.ok),
      pictures: id ? await page.evaluate((id) => window.veyraEditor.viewport.photograph(id, [[1, 0.6, 1.4], [0, 0, 1], [1, 0, 0], [-1, 0.6, -1.4]], 320), id) : [],
    });
    if (!now) break;
    was = now;
  }
  return { name: prop.name, id, rounds, edits: id ? await editable(page, id) : [] };
}

/** Whether a prop fails its own checks when a part of it is missing. */
export async function without(page, prop, id, name = prop.leaveOut) {
  await page.evaluate(([id, name]) => {
    const { store } = window.veyraEditor, { nodes } = store.state.scene, inside = (n) => n?.id === id || (!!n?.parent && inside(nodes.find((m) => m.id === n.parent)));
    store.remove(nodes.find((n) => n.name === name && inside(n)).id);
  }, [id, name]);
  await settled(page);
  const now = await look(page, id), checks = [...judged(() => sound(now, prop)), ...judged(() => prop.right(now, null))];
  await page.evaluate(() => window.veyraEditor.store.undo());
  await settled(page);
  return checks;
}

/** Does by hand what an author would: pull a face, change a number of an early step, undo both, save and open again. */
export async function editable(page, id) {
  const results = [], say = (what, ok) => results.push({ what, ok: !!ok }), before = await sceneOf(page), was = await look(page, id);
  // The largest part that is still a plain or shaped object, or a detailed one if there is nothing else.
  const part = [...was.parts].sort((a, b) => Number(!!b.type) - Number(!!a.type) || b.volume - a.volume)[0].id;
  await page.evaluate((part) => { const { store } = window.veyraEditor; store.select(part); store.startShaping(); }, part);
  await page.waitForFunction(() => window.veyraEditor.store.editable, null, { timeout: 30000 });
  await page.evaluate(() => {
    const { store } = window.veyraEditor, { editable, shaped } = store, high = (p) => editable.middle({ mode: 'face', chosen: [p] }, shaped.scale)[1];
    store.setShapeMode('face');
    store.choosePart(editable.parts('face').reduce((a, b) => (high(b) > high(a) ? b : a)), false);
    store.operate('Extrude', 'extrude', 0.03);
  });
  await settled(page);
  const pulled = await look(page, id), of = (thing) => thing.parts.find((p) => p.id === part);
  say('a face can be pulled', of(pulled).volume > of(was).volume * 1.000001 && !of(pulled).open);
  await page.evaluate(() => { window.veyraEditor.store.stopShaping(); window.veyraEditor.store.undo(); });
  await settled(page);
  say('and pushed back by Undo', await sceneOf(page) === before);

  // The step that added it, or an ancestor's copy of it.
  const changed = await page.evaluate((id) => {
    const { store } = window.veyraEditor, { nodes } = store.state.scene, inside = (n) => n && (n.id === id || inside(nodes.find((m) => m.id === n.parent)));
    const marks = store.state.results.filter((r) => r.mark).length;
    const step = store.state.steps.find((s) => s.op.do === 'change' && s.op.edits.some((e) => e.to?.shape && inside(nodes.find((n) => n.id === e.to.id))));
    if (!step) return null;
    const op = structuredClone(step.op), edit = op.edits.find((e) => e.to?.shape);
    // Colours are hardly ever changed again by later steps, and sizes sometimes are. Both have to go through.
    edit.to.scale = edit.to.scale.map((v) => v * 1.1); edit.to.shape.roughness = 0.123;
    store.changeStep(step.id, 'Change an early step', { op });
    return marks;
  }, id);
  await page.waitForTimeout(150);
  await settled(page);
  const after = await sceneOf(page), marks = await page.evaluate(() => window.veyraEditor.store.state.results.filter((r) => r.mark).length);
  say('a number of an early step can be changed, and the later steps follow', changed !== null && marks === changed && after !== before && after.includes('0.123'));
  await page.evaluate(() => window.veyraEditor.store.undo());
  await page.waitForTimeout(150);
  await settled(page);
  say('and changed back by Undo', await sceneOf(page) === before);

  const project = await page.evaluate(() => window.veyraEditor.store.state.projectId);
  await page.evaluate(async () => { const { store } = window.veyraEditor, { name, bytes } = store.projectFile(); await store.openFile(new File([bytes], name)); });
  await page.waitForFunction((old) => window.veyraEditor.viewport && window.veyraEditor.store.state.projectId !== old, project);
  await settled(page);
  const again = await look(page, id), form = (thing) => JSON.stringify(thing?.parts.map((p) => [p.id, p.corners.length, p.open, ...p.size.map((v) => v.toFixed(4))]));
  say('saved and opened again, it is the same', await sceneOf(page) === before && form(again) === form(was));
  return results;
}

// Scores the agent on ten props with two changes each, in the built studio. Run "npm run build" first.
//   npm run proof                    asks a real model. It takes the key from VEYRA_PROOF_KEY, and Anthropic bills you for it.
//   npm run proof -- --replay        plays actions that were written by hand. It needs no key and is not a score of a model.
//   npm run proof -- --only=Mug,Table    runs some of the props.
// VEYRA_PROOF_MODEL chooses another model of the panel, and VEYRA_PROOF_LIMIT how many dollars one request may cost.
import { mkdir, writeFile } from 'node:fs/promises';

const flags = process.argv.slice(2), replay = flags.includes('--replay'), only = flags.find((f) => f.startsWith('--only='))?.slice(7).split(',');
process.argv.length = 2; // The browser tests read their own arguments from there.
const key = process.env.VEYRA_PROOF_KEY, wanted = process.env.VEYRA_PROOF_MODEL ?? 'claude-opus-5-6', limit = process.env.VEYRA_PROOF_LIMIT ?? '2';
if (!replay && !key) {
  console.error('Set VEYRA_PROOF_KEY to your own Anthropic key, best one with a spending limit. Or add "-- --replay" to play the actions written by hand.');
  process.exit(1);
}
const { browser, newProject, open } = await import('../e2e/harness.mjs');
const { PROPS } = await import('../proof/props.mjs');
const { play, scripted, withKey } = await import('../proof/play.mjs');
const { reportOf } = await import('../proof/report.mjs');

const list = PROPS.filter((p) => !only || only.includes(p.name)), results = [];
if (!list.length) { console.error(`There is no such prop. There are: ${PROPS.map((p) => p.name).join(', ')}`); process.exit(1); }
if (!replay) console.log(`Asking ${wanted} for ${list.length} props. Each of the ${list.length * 3} requests stops at about $${limit}.`);
const todo = [...list];
await Promise.all([0, 1, 2].map(async () => {
  for (let prop = todo.shift(); prop; prop = todo.shift()) {
    const { page, context } = await open({ viewport: { width: 1200, height: 800 } });
    try {
      await newProject(page);
      await page.evaluate(() => { const { store } = window.veyraEditor; for (const n of store.state.scene.nodes) if (n.name === 'Box') store.remove(n.id); });
      const model = replay ? await scripted(page) : null;
      if (!replay) await page.evaluate(([m, l]) => { localStorage['veyra-agent-model'] = m; localStorage['veyra-agent-most'] = l; }, [wanted, limit]);
      await withKey(page, replay ? undefined : key);
      const result = await play(page, prop, { model });
      results.push(result);
      console.log(`${prop.name}: ${result.rounds.map((r) => (r.passed ? 'passed' : `did not pass (${[r.why, ...r.checks.filter((c) => !c.ok).map((c) => c.what)].filter(Boolean).join('; ')})`)).join(', ')}`);
    } catch (e) {
      // The key was typed into this page, so what went wrong is said without its details.
      results.push({ name: prop.name, id: null, rounds: [{ ask: prop.ask, state: 'failed', why: `The run broke off: ${e.name}`, cost: 0, seconds: 0, steps: 0, refused: [], said: '', checks: [], passed: false, telling: true, pictures: [] }], edits: [] });
      console.log(`${prop.name}: the run broke off (${replay ? e.message : e.name})`);
    }
    await context.close();
  }
}));
results.sort((a, b) => list.findIndex((p) => p.name === a.name) - list.findIndex((p) => p.name === b.name));
const { sum, html, data } = reportOf(results, { who: replay ? null : wanted }), folder = replay ? 'proof/results/playback' : `proof/results/${wanted}`;
await mkdir(folder, { recursive: true });
await writeFile(`${folder}/report.html`, html);
await writeFile(`${folder}/report.json`, JSON.stringify(data, null, 1));
await browser.close();
console.log(`${sum.label}\nProps ${sum.props.join(' of ')}, changes ${sum.changes.join(' of ')}, editable ${sum.editable.join(' of ')}. Report: ${folder}/report.html`);
process.exit(sum.props[0] === sum.props[1] && sum.changes[0] === sum.changes[1] ? 0 : 1);

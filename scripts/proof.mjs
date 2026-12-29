// Scores the agent on ten props with two changes each, in the built studio. Run "npm run build" first.
//   npm run proof                    asks a real model. It asks for your key without showing it, and the service bills you.
//   npm run proof -- --replay        plays actions that were written by hand. It needs no key and is not a score of a model.
//   npm run proof -- --only=Mug,Table    runs some of the props.
// VEYRA_PROOF_KEY       the key, where nobody can type it in.
// VEYRA_PROOF_MODEL     the model, such as claude-opus-5-6 (when nothing is said) or gemini-4-hydrogen.
// VEYRA_PROOF_SERVICE   openai, openrouter, grok, or the address of any service that speaks OpenAI's chat format, such as
//                       http://localhost:11434/v1. Models whose names begin with claude or gemini need none.
// VEYRA_PROOF_LIMIT     how many dollars one request may cost, or tokens where the price is not known. 2, or 1000000.
import { mkdir, writeFile } from 'node:fs/promises';

const flags = process.argv.slice(2), replay = flags.includes('--replay'), only = flags.find((f) => f.startsWith('--only='))?.slice(7).split(',');
process.argv.length = 2; // The browser tests read their own arguments from there.
let key = process.env.VEYRA_PROOF_KEY;
delete process.env.VEYRA_PROOF_KEY; // The browser that is started below would get a copy.
const wanted = process.env.VEYRA_PROOF_MODEL ?? 'claude-opus-5-6';
const at = process.env.VEYRA_PROOF_SERVICE ?? ['claude', 'gemini'].find((s) => wanted.startsWith(`${s}-`)), address = at?.includes('://') ? at : undefined, service = address ? 'other' : at;
if (!replay && !['claude', 'gemini', 'openai', 'openrouter', 'grok', 'other'].includes(service)) {
  console.error(`Say in VEYRA_PROOF_SERVICE who has the model ${wanted}: openai, openrouter, grok, or an address such as http://localhost:11434/v1.`);
  process.exit(1);
}
if (!replay && !key && process.stdin.isTTY) key = await typed(`Your key for ${address ?? service}${address ? ', or nothing if it needs none' : ', best one with a spending limit'} (it is not shown): `);
if (!replay && !key && !address) {
  console.error('There is no key. Run this where you can type it in, or set VEYRA_PROOF_KEY. Or add "-- --replay" to play the actions written by hand.');
  process.exit(1);
}
const { browser, newProject, open } = await import('../e2e/harness.mjs');
const { PROPS } = await import('../proof/props.mjs');
const { play, scripted, withKey } = await import('../proof/play.mjs');
const { reportOf } = await import('../proof/report.mjs');

const list = PROPS.filter((p) => !only || only.includes(p.name)), results = [];
if (!list.length) { console.error(`There is no such prop. There are: ${PROPS.map((p) => p.name).join(', ')}`); process.exit(1); }
if (!replay) console.log(`Asking ${wanted} for ${list.length} props with two changes each, so ${list.length * 3} requests. Each takes some minutes.`);
/** One key without billing is let through a few times a minute, so other services than Anthropic get one prop at a time. */
const lanes = replay || service === 'claude' ? [0, 1, 2] : [0];
const todo = [...list];
await Promise.all(lanes.map(async () => {
  for (let prop = todo.shift(); prop; prop = todo.shift()) {
    const { page, context } = await open({ viewport: { width: 1200, height: 800 } });
    try {
      await newProject(page);
      await page.evaluate(() => { const { store } = window.veyraEditor; for (const n of store.state.scene.nodes) if (n.name === 'Box') store.remove(n.id); });
      const model = replay ? await scripted(page) : null;
      if (!replay) await page.evaluate((limit) => { if (limit) localStorage[Number(limit) > 1000 ? 'veyra-agent-most-tokens' : 'veyra-agent-most'] = limit; }, process.env.VEYRA_PROOF_LIMIT);
      if (replay) await withKey(page); else await withKey(page, key ?? '', { service, address, model: wanted });
      const result = await play(page, prop, { model, minutes: 40 });
      results.push(result);
      console.log(`${prop.name}: ${result.rounds.map((r) => (r.passed ? 'passed' : `did not pass (${[r.why, ...r.checks.filter((c) => !c.ok).map((c) => c.what)].filter(Boolean).join('; ')})`)).join(', ')}`);
    } catch (e) {
      // The key was typed into this page, so what went wrong is said without its details.
      results.push({ name: prop.name, id: null, rounds: [{ ask: prop.ask, state: 'failed', why: `The run broke off: ${e.name}`, cost: 0, tokens: 0, seconds: 0, steps: 0, refused: [], said: '', checks: [], passed: false, telling: true, pictures: [] }], edits: [] });
      console.log(`${prop.name}: the run broke off (${replay ? e.message : e.name})`);
    }
    await context.close();
  }
}));
results.sort((a, b) => list.findIndex((p) => p.name === a.name) - list.findIndex((p) => p.name === b.name));
const { sum, html, data } = reportOf(results, { who: replay ? null : wanted }), folder = replay ? 'proof/results/playback' : `proof/results/${wanted.replace(/[^\w.-]+/g, '-')}`;
await mkdir(folder, { recursive: true });
await writeFile(`${folder}/report.html`, html);
await writeFile(`${folder}/report.json`, JSON.stringify(data, null, 1));
await browser.close();
console.log(`${sum.label}\nProps ${sum.props.join(' of ')}, changes ${sum.changes.join(' of ')}, editable ${sum.editable.join(' of ')}. Report: ${folder}/report.html`);
process.exit(sum.props[0] === sum.props[1] && sum.changes[0] === sum.changes[1] ? 0 : 1);

/** Asks for a line and shows nothing of it. */
function typed(question) {
  const { stdin, stdout } = process;
  stdout.write(question);
  return new Promise((done) => {
    let text = '';
    const take = (chunk) => {
      for (const c of chunk.replace(/\x1b\[20[01]~/g, '')) {
        if (c === '\x03') { stdin.setRawMode(false); stdout.write('\n'); process.exit(130); }
        if (c === '\r' || c === '\n') { stdin.off('data', take); stdin.setRawMode(false); stdin.pause(); stdout.write('\n'); done(text.trim()); return; }
        text = c === '\x7f' || c === '\b' ? text.slice(0, -1) : text + c;
      }
    };
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', take);
  });
}

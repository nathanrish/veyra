// The result of a proof as one page that needs nothing else, and as data.

const safe = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const PLAYBACK = 'Playback of actions written by hand. This is not a score of a model.';
const middle = (list) => { const s = [...list].sort((a, b) => a - b), h = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

const many = (tokens) => `${Math.round(tokens).toLocaleString('en')} tokens`;

/** `who` is the model's name, or null for a playback. */
export function reportOf(results, { who, date = new Date().toISOString().slice(0, 10) }) {
  const builds = results.map((r) => r.rounds[0]), changes = results.flatMap((r) => r.rounds.slice(1));
  const passed = (list) => list.filter((r) => r?.passed).length;
  const sum = {
    label: who ? `Scored with ${who}` : PLAYBACK, by: who ?? 'Claude, by hand, while building phase 18', date,
    props: [passed(builds), results.length], changes: [passed(changes), results.length * 2],
    editable: [results.filter((r) => r.edits.length && r.edits.every((e) => e.ok)).length, results.length],
    // The answers of a playback cost nothing, so there is no cost to give.
    // Some services do not say what an answer costs. Then only tokens are known.
    medianCost: who && builds.every((r) => r.cost !== null) && changes.every((r) => r.cost !== null) ? middle(results.map((r) => r.rounds.reduce((s, x) => s + x.cost, 0))) : null, medianTokens: middle(results.map((r) => r.rounds.reduce((s, x) => s + (x.tokens ?? 0), 0))), medianSeconds: middle(results.map((r) => r.rounds.reduce((s, x) => s + x.seconds, 0))),
  };
  // The goal of P18-23, in the same proportion when only some props were run.
  sum.goal = who ? sum.props[0] >= results.length * 0.8 && sum.changes[0] >= results.length * 1.6 && sum.editable[0] === results.length : null;
  const ticks = (checks) => `<ul>${checks.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✗'} ${safe(c.what)}</li>`).join('')}</ul>`;
  const round = (r) => `<section><h3>${safe(r.ask)}</h3>
<p class="mark ${r.passed ? 'ok' : 'bad'}">${r.passed ? 'Passed' : 'Did not pass'}</p>
<div class="shots">${r.pictures.map((p) => `<img src="${safe(p)}" alt="">`).join('')}</div>
${r.said ? `<blockquote>${safe(r.said)}</blockquote>` : ''}${r.why ? `<p>${safe(r.why)}</p>` : ''}
<p class="quiet">${r.steps} steps, ${Math.round(r.seconds)} s${who ? `, about ${r.cost === null ? many(r.tokens) : `$${r.cost.toFixed(2)}`}` : ''}${r.refused.length ? `, ${r.refused.length} actions refused` : ''}</p>${ticks(r.checks)}</section>`;
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Veyra: ten props</title><style>
body{margin:0 auto;max-width:1180px;padding:32px 20px;font:15px/1.5 system-ui,sans-serif;color:#e8e9ec;background:#1b1c1f}h1{margin:0 0 4px}h2{margin:44px 0 10px}h3{margin:0;font-size:15px}
.label{padding:12px 16px;border-radius:8px;font-weight:600;background:${who ? '#24443a' : '#5a4216'}}table{border-spacing:0}td{padding:4px 24px 4px 0}.prop{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}
section{padding:14px;border-radius:8px;background:#26282c}.shots{display:grid;grid-template-columns:1fr 1fr;gap:4px}.shots img{width:100%;border-radius:4px}ul{margin:8px 0 0;padding:0;list-style:none;font-size:13px}.ok{color:#8fd6a5}.bad{color:#ff9d90}.mark{margin:2px 0 8px}.quiet{color:#a8abb3;font-size:13px}blockquote{margin:10px 0 0;padding-left:10px;border-left:3px solid #555}
</style><h1>Ten props from text, each with two changes</h1><p class="label">${safe(sum.label)}</p>
<table><tr><td>Who chose the actions</td><td>${safe(sum.by)}</td></tr><tr><td>Props that pass their checks</td><td>${sum.props.join(' of ')}</td></tr><tr><td>Changes that pass their checks</td><td>${sum.changes.join(' of ')}</td></tr><tr><td>Can be edited by hand afterwards</td><td>${sum.editable.join(' of ')}</td></tr>
<tr><td>Median time of a prop with its changes</td><td>${Math.round(sum.medianSeconds)} s</td></tr><tr><td>Median cost of a prop with its changes</td><td>${who ? sum.medianCost === null ? `about ${many(sum.medianTokens)}, at a price that is not known here` : `about $${sum.medianCost.toFixed(2)} at list prices` : 'none, no model was asked'}</td></tr><tr><td>Date</td><td>${date}</td></tr></table>
<p class="quiet">The checks look at the scene only. Whether a thing looks right is for a person to say.</p>
${results.map((r) => `<h2>${safe(r.name)}</h2><div class="prop">${r.rounds.map(round).join('')}</div><div class="quiet">By hand afterwards:${ticks(r.edits)}</div>`).join('\n')}</html>`;
  return { sum, html, data: { ...sum, results: results.map((r) => ({ ...r, rounds: r.rounds.map(({ pictures, ...x }) => ({ ...x, pictures: pictures.length })) })) } };
}

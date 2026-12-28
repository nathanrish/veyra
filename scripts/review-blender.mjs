// Tries the add-on in real Blender: npm run blender-test. It needs Python with Blender in it (pip install bpy numpy).
// Say where that is with BLENDER_PYTHON. GitHub does not run this, because it is 400 MB to fetch.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { serveLocally } from './review-local.mjs';

const run = promisify(execFile);
export const python = (...args) => run(process.env.BLENDER_PYTHON ?? 'python3', args, { maxBuffer: 1e8 });

/** A local review with one project, a person in it, and a connection line for Blender. */
export async function reviewed(name) {
  const site = await serveLocally(0);
  const jar = new Map();
  const send = async (address, options = {}) => {
    const r = await fetch(new URL(address, site.url), { redirect: 'manual', ...options, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), origin: site.url } });
    for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); jar.set(k, v); }
    return r;
  };
  for (let to = '/api/auth/start'; to && !to.startsWith('/studio');) to = (await send(to)).headers.get('location');
  const ask = async (path, body) => { const r = await send(`/api/review/${path}`, body && { method: 'POST', body: JSON.stringify(body) }); assert.equal(r.status, 200, path); return r.json(); };
  const { id } = await ask('projects', { name });
  const { key } = await ask(`projects/${id}/keys`, { name: 'Blender' });
  return { ...site, ask, project: id, line: `${site.url}#${key}` };
}
/** What a .glb says about itself. */
export const headOf = (file) => JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());

if (import.meta.main) {
  const folder = await mkdtemp(join(tmpdir(), 'veyra-blender-'));
  const { ask, project, line, files, close } = await reviewed('Tried in Blender');
  try {
    const { stdout, stderr } = await python('blender/try.py', line, folder).catch((e) => { throw new Error(`${e.stdout.slice(-1500)}\n${e.stderr.slice(-3000)}`); });
    assert.match(stdout, /TRIED/, stderr);
    const { sent, ids, now } = JSON.parse(await readFile(join(folder, 'sent.json'), 'utf8'));
    const head = (which) => headOf(files.held.get(`review/${project}/${sent[which].version}/file.glb`).body);
    const { items } = await ask(`projects/${project}`);
    const [chair, linked, copied] = ['Chair', '010', '020'].map((name) => items.find((i) => i.name === name));
    assert.equal(items.length, 3);

    // The times are the artist's own.
    assert.deepEqual([linked.first, linked.last, linked.sequence], [1001, 1048, 'Room']);
    const { manifest } = linked.tracks['3d'];
    assert.ok(Math.abs(manifest.fps - 23.976) < 0.001 && Math.abs(manifest.aspect - 2048 / 858) < 1e-6, JSON.stringify(manifest));
    assert.equal(manifest.camera, 'Shot cam.001');
    const shot = head('linked'), [clip] = shot.animations, times = shot.accessors[clip.samplers[0].input];
    assert.ok(Math.abs(times.min[0] * manifest.clock - 1001) < 0.01 && Math.abs(times.max[0] * manifest.clock - 1048) < 0.01, JSON.stringify(times));
    assert.ok(shot.nodes.some((n) => n.name === 'Shot cam.001' && n.camera !== undefined));
    // Something that does not move has no length.
    assert.equal(chair.tracks['3d'].manifest.first, chair.tracks['3d'].manifest.last);

    // Everyone is still who they were.
    const named = (h) => Object.fromEntries(h.nodes.filter((n) => n.mesh !== undefined).map((n) => [n.name, n.extras.veyra_id]));
    assert.deepEqual(named(head('chair')), ids);
    assert.deepEqual(named(head('chair 2')), now);

    // What shots are made of, linked and copied, altered or not.
    const { versions } = await ask(`projects/${project}/items/${chair.id}`);
    assert.deepEqual(versions.map((v) => [v.number, v.note]), [[2, 'Third leg, finer cushion'], [1, null]]);
    assert.deepEqual(linked.uses, [{ item: chair.id, number: 2, changed: false }]);
    assert.deepEqual(copied.uses, [{ item: chair.id, number: 1, changed: true }]);
    assert.ok(![...files.held.keys()].some((k) => k.includes('.blend')));
    console.log('ok   P17-08 P17-09 P17-10 P17-11 in Blender', manifest.sentWith);
  } finally { await close(); await rm(folder, { recursive: true, force: true }); }
}

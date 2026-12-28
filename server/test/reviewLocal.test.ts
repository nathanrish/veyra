import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { reviewed } from '../../scripts/review-blender.mjs';

it('P17-30 the review runs on one computer, with nobody signed up anywhere, and takes a version from Blender', async () => {
  const { url, ask, project, line, close } = await reviewed('At home');
  try {
    expect(await (await fetch(`${url}/`)).text()).toContain('Veyra review');
    const [site, key] = line.split('#'), headers = { Authorization: `Bearer ${key}` };
    const file = await readFile('apps/review/public/sample/lantern-1.glb');
    const tell = async (path: string, body?: object) => (await fetch(`${site}/api/review/${path}`, { method: 'POST', headers, body: body && JSON.stringify(body) })).json();
    const sent = await tell('sender/versions', { kind: 'model', name: 'Lantern', file: 'glb', size: file.length, manifest: { fps: 24, first: 1, last: 1, zero: 0 } });
    expect((await fetch(sent.upload.url, { method: 'PUT', headers: sent.upload.headers, body: new Uint8Array(file) })).status).toBe(200);
    await tell(`sender/versions/${sent.version}/finish`);
    const { items } = await ask(`projects/${project}`);
    expect(items).toMatchObject([{ name: 'Lantern', tracks: { '3d': { number: 1, by: 'you' } } }]);
    const { url: from } = await ask(`projects/${project}/versions/${sent.version}/file`);
    expect(Buffer.from(await (await fetch(from)).arrayBuffer()).equals(file)).toBe(true);
  } finally { await close(); }
});

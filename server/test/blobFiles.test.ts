import { expect, it } from 'vitest';
import { blobFiles } from '../review/blobFiles.js';

// Only the real storage can say whether it does what the review needs. Its key is in Vercel alone, so this runs there, when a branch is built.
// It is left out when the live site is built, which does not have to wait for a storage that has a bad day.
const { BLOB_READ_WRITE_TOKEN, VERCEL_ENV } = process.env;
it.runIf(BLOB_READ_WRITE_TOKEN && VERCEL_ENV === 'preview')('P17-12 the real storage takes just the file that was announced, and gives it to browsers', async () => {
  const origin = 'https://veyra.example', path = `try/${crypto.randomUUID()}/file.glb`, type = 'model/gltf-binary', body = new Uint8Array(3000).fill(7);
  const { url, headers } = await blobFiles.place(path, type, body.length);
  try {
    expect(new URL(url).origin).toBe('https://vercel.com');
    const may = await fetch(url, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } });
    expect([may.status < 300, may.headers.get('access-control-allow-origin')]).toEqual([true, expect.stringMatching(/^(\*|https:\/\/veyra\.example)$/)]);
    expect(may.headers.get('access-control-allow-headers')?.toLowerCase()).toMatch(/content-type|\*/);
    expect((await fetch(url, { method: 'PUT', headers, body: new Uint8Array(4000) })).ok, 'too large').toBe(false);
    expect(await blobFiles.size(path)).toBe(null);
    const put = await fetch(url, { method: 'PUT', headers: { ...headers, Origin: origin }, body });
    expect([put.status, put.ok ? '' : await put.text()]).toEqual([200, '']);
    expect(await blobFiles.size(path)).toBe(body.length);
    expect((await fetch(url, { method: 'PUT', headers, body })).ok, 'a second time').toBe(false);

    const link = await blobFiles.link(path);
    expect(new URL(link).host).toMatch(/^[\w-]+\.private\.blob\.vercel-storage\.com$/);
    const got = await fetch(link, { headers: { Origin: origin } });
    expect([got.status, got.headers.get('access-control-allow-origin'), got.headers.get('content-type')]).toEqual([200, expect.stringMatching(/^(\*|https:\/\/veyra\.example)$/), type]);
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(body);
    const part = await fetch(link, { headers: { Origin: origin, Range: 'bytes=100-199' } }); // How a video is fetched.
    expect([part.status, (await part.arrayBuffer()).byteLength]).toEqual([206, 100]);
    expect((await fetch(link.split('?')[0]!)).ok, 'without a link that was signed').toBe(false);
  } finally { await blobFiles.remove([path]); }
  expect(await blobFiles.size(path)).toBe(null);
}, 60_000);

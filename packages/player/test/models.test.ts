import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { download, MAX_ASSET_BYTES, MAX_SCENE_BYTES, readBody, readModel } from '../src/models.ts';

const robot = () => {
  const bytes = readFileSync('apps/demo/public/assets/robot.glb');
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

afterEach(() => { vi.unstubAllGlobals(); });

describe('GLB loading', () => {
  it('opens a self-contained model', async () => {
    const model = await readModel(robot(), 'robot.glb');
    expect(model.root.children.length).toBeGreaterThan(0);
  });

  it('says when a file is not a GLB', async () => {
    await expect(readModel(new TextEncoder().encode('hello, this is not a model').buffer, 'text.glb')).rejects.toThrow('text.glb is not a GLB file');
  });

  it('says when a GLB header is damaged, instead of throwing a parse error', async () => {
    const whole = new Uint8Array(robot());
    const damaged = whole.slice();
    damaged[20] = 0x7b; // '{'
    damaged[21] = 0x21; // '!'
    await expect(readModel(damaged.buffer, 'cut.glb')).rejects.toThrow('cut.glb is damaged');
  });

  it('refuses a model that is larger than the player opens', async () => {
    await expect(readModel(new ArrayBuffer(MAX_ASSET_BYTES + 1), 'big.glb')).rejects.toThrow('big.glb is larger than 25 MB');
  });
});

describe('download bodies', () => {
  it('stops a download that never says its length, once it is too large', async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
      pull(controller) {
        if (sent > MAX_ASSET_BYTES) { controller.close(); return; }
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    })));
    await expect(download(new URL('https://veyra.test/big.glb'), 'big.glb')).rejects.toThrow('big.glb is larger than 25 MB');
  });

  it('refuses a body whose length is already too large', async () => {
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(8), { headers: { 'content-length': String(MAX_ASSET_BYTES + 1) } }));
    await expect(download(new URL('https://veyra.test/big.glb'), 'big.glb')).rejects.toThrow('larger than 25 MB');
  });

  it('reads a scene.json that fits, and refuses one that does not', async () => {
    const small = new TextEncoder().encode('{"formatVersion":1}');
    expect(new TextDecoder().decode(await readBody(new Response(small), 'scene.json', MAX_SCENE_BYTES))).toBe('{"formatVersion":1}');
    const huge = new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(MAX_SCENE_BYTES + 1)); controller.close(); },
    });
    await expect(readBody(new Response(huge), 'scene.json', MAX_SCENE_BYTES)).rejects.toThrow('scene.json is larger than 8 MB');
  });
});

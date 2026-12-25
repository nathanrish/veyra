// The files of the ready-made characters. Titles name the criteria in specs/phase-16-ready-made-characters.md.
import { readdirSync, readFileSync } from 'node:fs';
import { readModel } from '@veyra/player/models';
import { Box3, Vector3, type SkinnedMesh } from 'three';
import { expect, it, vi } from 'vitest';
import { findSkeleton } from '../src/acting/skeleton.ts';
import { CHARACTERS, CHARACTER_SCALE, pictureOf } from '../src/characters.ts';
import { checkDetail } from '../src/limits.ts';

const FOLDER = 'apps/editor/public/';
const bytesOf = (file: string) => { const b = readFileSync(`${FOLDER}characters/${file}.glb`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
// Node cannot open pictures, and their looks are not what is tested.
vi.stubGlobal('self', globalThis);
vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));

it('P16-03 P16-07 every character is light, stands on the floor as tall as a person, and has its animations', async () => {
  for (const { name, file } of CHARACTERS) {
    const bytes = bytesOf(file);
    expect(bytes.byteLength, name).toBeLessThan(500 * 1024);
    const model = await readModel(bytes, name);
    checkDetail(name, model);
    for (const clip of ['Idle', 'Walk', 'Run', 'Jump', 'Cheer', 'Sit']) expect(model.clips.map((c) => c.name), name).toContain(clip);
    expect(model.clips.every((c) => c.duration > 0 && c.tracks.length > 0), name).toBe(true);

    // As it is drawn, with every point moved by its bones.
    model.root.updateWorldMatrix(true, true);
    const box = new Box3(), at = new Vector3();
    model.root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position!.count; i++) box.expandByPoint(mesh.getVertexPosition(i, at).applyMatrix4(mesh.matrixWorld));
    });
    const tall = (box.max.y - box.min.y) * CHARACTER_SCALE;
    expect(tall, name).toBeGreaterThan(1.4);
    expect(tall, name).toBeLessThan(2.1);
    expect(Math.abs(box.min.y * CHARACTER_SCALE), name).toBeLessThan(0.03);

    const { skeleton } = findSkeleton(model.root);
    expect(skeleton, name).not.toBeNull();
    expect(Object.keys(skeleton!.by), name).toHaveLength(17);
  }
});

it('P16-09 the licence lies beside the files, and nothing lies there that nobody can pick', () => {
  const licence = readFileSync(`${FOLDER}characters/LICENSE.txt`, 'utf8');
  for (const words of ['Kay Lousberg', 'Creative Commons Zero, CC0', 'Adventurers', 'Skeletons', 'Changed for Veyra']) expect(licence).toContain(words);
  expect(readdirSync(`${FOLDER}characters`).sort()).toEqual(['LICENSE.txt', ...CHARACTERS.flatMap((c) => [`${c.file}.glb`, pictureOf(c).replace('characters/', '')])].sort());
});

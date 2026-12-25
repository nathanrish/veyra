// The files of the ready-made characters. Titles name the criteria in specs/phase-16-ready-made-characters.md.
import { readdirSync, readFileSync } from 'node:fs';
import { readModel } from '@veyra/player/models';
import { Box3, Vector3, type SkinnedMesh } from 'three';
import { expect, it, vi } from 'vitest';
import { findSkeleton } from '../src/acting/skeleton.ts';
import { CHARACTERS, FANTASY, PEOPLE, pictureOf } from '../src/characters.ts';
import { checkDetail } from '../src/limits.ts';

const FOLDER = 'apps/editor/public/';
const bytesOf = (file: string) => { const b = readFileSync(`${FOLDER}characters/${file}.glb`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
// Node cannot open pictures, and their looks are not what is tested.
vi.stubGlobal('self', globalThis);
vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close() {} }));

it('P16-03 P16-07 P16-12 P16-13 every character is light, stands on the floor as tall as a person, and has its animations', async () => {
  for (const character of CHARACTERS) {
    const { name, file, scale } = character, person = PEOPLE.includes(character);
    const bytes = bytesOf(file);
    expect(bytes.byteLength, name).toBeLessThan((person ? 1500 : 500) * 1024);
    const model = await readModel(bytes, name);
    checkDetail(name, model);
    for (const clip of ['Idle', 'Walk', 'Run', 'Cheer', 'Sit', ...(person ? ['Wave', 'Talk'] : ['Jump'])]) expect(model.clips.map((c) => c.name), name).toContain(clip);
    expect(model.clips.every((c) => c.duration > 0 && c.tracks.length > 0), name).toBe(true);

    // On the spot, or somebody who walks slides away from where the game has them, and jumps back.
    for (const clip of model.clips.filter((c) => ['Idle', 'Walk', 'Run'].includes(c.name))) for (const { name: track, values } of clip.tracks.filter((t) => t.name.endsWith('.position'))) {
      for (const k of [0, 1, 2]) {
        const along = values.filter((_, i) => i % 3 === k);
        expect((Math.max(...along) - Math.min(...along)) * scale, `${name}, ${clip.name}, ${track}`).toBeLessThan(0.25);
      }
    }

    // As it is drawn, with every point moved by its bones.
    model.root.updateWorldMatrix(true, true);
    const box = new Box3(), at = new Vector3();
    model.root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isMesh) return;
      for (let i = 0; i < mesh.geometry.attributes.position!.count; i++) box.expandByPoint(mesh.getVertexPosition(i, at).applyMatrix4(mesh.matrixWorld));
    });
    const tall = (box.max.y - box.min.y) * scale;
    expect(tall, name).toBeGreaterThan(1.4);
    expect(tall, name).toBeLessThan(2.1);
    expect(Math.abs(box.min.y * scale), name).toBeLessThan(0.03);

    const { skeleton } = findSkeleton(model.root);
    expect(skeleton, name).not.toBeNull();
    expect(Object.keys(skeleton!.by), name).toHaveLength(17);
  }
});

it('P16-09 P16-14 the licences lie beside the files, each of the people carries its own, and nothing lies there that nobody can pick', () => {
  const licence = readFileSync(`${FOLDER}characters/LICENSE.txt`, 'utf8');
  for (const words of ['Kay Lousberg', 'Creative Commons Zero, CC0', 'Adventurers', 'Skeletons', 'Changed for Veyra']) expect(licence).toContain(words);
  const theirs = readFileSync(`${FOLDER}characters/people/LICENSE.txt`, 'utf8'), notice = ['Copyright (c) 2020 Microsoft', 'Permission is hereby granted', 'WITHOUT WARRANTY OF ANY KIND'];
  for (const words of ['Microsoft Rocketbox', 'MIT License', 'Changed for Veyra', ...notice]) expect(theirs).toContain(words);
  for (const { file, name } of PEOPLE) {
    const bytes = Buffer.from(bytesOf(file)), { asset } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString()) as { asset: { copyright: string } };
    for (const words of notice) expect(asset.copyright, name).toContain(words);
  }
  const files = (some: typeof CHARACTERS) => some.flatMap((c) => [`${c.file}.glb`, pictureOf(c).replace('characters/', '')]);
  expect(readdirSync(`${FOLDER}characters`).sort()).toEqual(['LICENSE.txt', 'people', ...files(FANTASY)].sort());
  expect(readdirSync(`${FOLDER}characters/people`).sort()).toEqual(['LICENSE.txt', ...files(PEOPLE).map((f) => f.replace('people/', ''))].sort());
});

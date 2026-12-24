import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseScene, removeNode, updateNode } from '@veyra/core';
import { Making, parseRecipe, same, startWith } from '@veyra/core/recipe';
import { packProject, unpackProject } from '../src/projectFile.ts';
import { ConflictError, ProjectStorage } from '../src/storage.ts';

const read = (p: string) => new Uint8Array(readFileSync(p)).buffer;
const scene = parseScene(JSON.parse(readFileSync('apps/demo/public/scene.json', 'utf8')));
const files = new Map([['assets/robot.glb', read('apps/demo/public/assets/robot.glb')]]);
const zip = (entries: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]))).slice().buffer;

describe('project files', () => {
  it('come back exactly as they were', () => {
    const opened = unpackProject(packProject(scene, files).buffer);
    expect(opened.scene).toEqual(scene);
    expect(new Uint8Array(opened.files.get('assets/robot.glb')!)).toEqual(new Uint8Array(files.get('assets/robot.glb')!));
  });
  it('P10-20 carry the history, with models that only an earlier step used, and survive a damaged one', () => {
    const making = new Making(startWith(scene));
    making.commit('Delete robot', { do: 'remove', list: 'nodes', id: 'robot' });
    expect(making.finished.assets).toEqual([]);
    const opened = unpackProject(packProject(making.finished, files, making.recipe).buffer);
    const recipe = parseRecipe(opened.recipe)!;
    expect(same(recipe, making.recipe)).toBe(true);
    expect(opened.files.size).toBe(1);
    const damaged = unpackProject(zip({ 'scene.json': '{"formatVersion":1,"nodes":[]}', 'history.json': '{' }));
    expect([damaged.recipe, damaged.scene.nodes]).toEqual([null, []]);
  });
  it.each([
    ['text', strToU8('hello').slice().buffer, /not a Veyra project/],
    ['a zip without a scene', zip({ 'notes.txt': 'x' }), /no scene\.json/],
    ['broken JSON', zip({ 'scene.json': '{' }), /damaged/],
    ['an unsafe scene', zip({ 'scene.json': JSON.stringify({ formatVersion: 1, nodes: [], script: 'x' }) }), /problem/],
    ['a missing model', zip({ 'scene.json': JSON.stringify(scene) }), /missing assets\/robot\.glb/],
  ])('refuse %s', (_name, bytes, message) => {
    expect(() => unpackProject(bytes)).toThrow(message);
  });
  it('refuse to unpack more than the limit', () => {
    const bytes = zip({ 'scene.json': '{}', 'a.glb': 'x'.repeat(1000) });
    expect(() => unpackProject(bytes, 1001)).toThrow(/too large/);
    expect(() => unpackProject(bytes, 1002)).toThrow(/problem/);
  });
});

describe('ProjectStorage', () => {
  let storage: ProjectStorage;
  let n = 0;
  beforeEach(async () => { storage = await ProjectStorage.open(`test-${n++}`); });

  it('saves, lists, loads and removes', async () => {
    expect(await storage.save('p', scene, files, 0)).toBe(1);
    expect(await storage.list()).toMatchObject([{ id: 'p', name: scene.name }]);
    const loaded = await storage.load('p');
    expect(loaded.scene).toEqual(scene);
    expect(loaded.files.get('assets/robot.glb')!.byteLength).toBe(files.get('assets/robot.glb')!.byteLength);
    await storage.remove('p');
    expect(await storage.list()).toEqual([]);
    await expect(storage.load('p')).rejects.toThrow(/no longer/);
  });
  it('refuses to overwrite another tab, and leaves its work in place', async () => {
    await storage.save('p', scene, files, 0);
    await storage.save('p', updateNode(scene, 'stage', { name: 'Other tab' }), files, 1);
    await expect(storage.save('p', scene, files, 1)).rejects.toBeInstanceOf(ConflictError);
    expect((await storage.load('p')).scene.nodes.find((x) => x.id === 'stage')!.name).toBe('Other tab');
  });
  it('drops a deleted model, and stores it again after undo', async () => {
    await storage.save('p', scene, files, 0);
    await storage.save('p', removeNode(scene, 'robot'), files, 1);
    expect((await storage.load('p')).files.size).toBe(0);
    await storage.save('p', scene, files, 2);
    expect((await storage.load('p')).files.size).toBe(1);
  });
  it('keeps projects with similar ids apart', async () => {
    await storage.save('p', scene, files, 0);
    await storage.save('pp', scene, files, 0);
    await storage.remove('p');
    expect((await storage.load('pp')).files.size).toBe(1);
  });
  it('P10-20 keeps the history, and the models that only an earlier step used', async () => {
    const making = new Making(startWith(scene));
    making.commit('Delete robot', { do: 'remove', list: 'nodes', id: 'robot' });
    await storage.save('p', making.finished, files, 0, making.recipe);
    const loaded = await storage.load('p');
    expect(loaded.recipe).toEqual(making.recipe);
    expect(loaded.files.size).toBe(1);
  });
});

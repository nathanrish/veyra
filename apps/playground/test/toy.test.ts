import { describe, expect, it } from 'vitest';
import { parseScene } from '@veyra/core';
import { SCENES } from '../src/scenes.ts';
import { MOST_ADDED, Toy } from '../src/toy.ts';

const shelf = () => {
  const kept = new Map<string, string>();
  return { kept, getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
};
const scene = (id: string) => SCENES.find((s) => s.id === id)!;

describe('ready-made scenes', () => {
  it('P5-02 there are at least five, all valid, and each moves or reacts', () => {
    expect(SCENES.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(SCENES.length);
    for (const ready of SCENES) {
      const parsed = parseScene(ready.scene);
      expect(parsed.interactions.length, ready.name).toBeGreaterThan(0);
      for (const id of ready.still) expect(parsed.nodes.some((n) => n.id === id), `${ready.name}: ${id}`).toBe(true);
    }
  });
});

describe('changing a scene', () => {
  it('P5-03 colour, size, place and removal, each undone in one step', () => {
    const toy = new Toy(scene('tumble'), null);
    toy.recolour('ball', '#111111'); toy.recolour('ball', '#222222'); toy.seal();
    toy.resize('ball', 2); toy.resize('ball', 1.5); toy.seal();
    toy.move('ball', [1, 2, 3]); toy.seal();
    expect(toy.node('ball')).toMatchObject({ position: [1, 2, 3], shape: { color: '#222222' } });
    expect(toy.sizeOf('ball')).toBeCloseTo(1.5);
    toy.remove('gate');
    expect(toy.scene.interactions).toEqual([]);
    for (let i = 0; i < 4; i++) toy.undo();
    expect(toy.scene).toBe(toy.original);
    expect([toy.canRemove('floor'), new Toy(scene('coin-run'), null).canRemove('hero')]).toEqual([false, false]);
  });
  it('P5-04 light, background, and up to 40 added shapes', () => {
    const toy = new Toy(scene('tumble'), null);
    toy.brighten(0.5); toy.tint('#ff0000'); toy.background('#000000');
    expect(toy.brightness).toBeCloseTo(0.5);
    expect([toy.sunColor, toy.scene.background]).toEqual(['#ff0000', '#000000']);
    toy.brighten(0); toy.brighten(1);
    expect(toy.brightness).toBe(1); // All the way down is not a dead end.
    for (let i = 0; i < MOST_ADDED; i++) expect(toy.add('sphere')).toBeTruthy();
    expect(toy.add('box')).toBeNull();
    expect(toy.node('mine-1')!.body).toBe('falling');
    toy.remove('mine-3');
    expect(toy.add('box')).toBe('mine-3');
    expect(parseScene(JSON.parse(JSON.stringify(toy.scene)))).toEqual(toy.scene);
  });
  it('P5-05 is kept for each scene, and starting over can be undone', () => {
    const storage = shelf();
    const toy = new Toy(scene('wave'), storage);
    toy.recolour('bar-1', '#123456');
    expect(new Toy(scene('wave'), storage).node('bar-1')!.shape!.color).toBe('#123456');
    expect(new Toy(scene('planets'), storage).changed).toBe(false);
    toy.startOver();
    expect(storage.kept.size).toBe(0);
    toy.undo();
    expect(new Toy(scene('wave'), storage).node('bar-1')!.shape!.color).toBe('#123456');
    for (const key of storage.kept.keys()) storage.kept.set(key, '{"broken":');
    expect(new Toy(scene('wave'), storage).scene.nodes).toHaveLength(toy.original.nodes.length);
    // A new version of the scene starts clean.
    expect(new Toy({ ...scene('wave'), version: 2 }, storage).changed).toBe(false);
  });
});

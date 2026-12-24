import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseScene, type KindName, type Scene } from '@veyra/core';
import { plain, takenOut, working } from '../src/recognise/apply.ts';
import { readGlb } from '../src/recognise/glb.ts';
import { netOf, outlineOf, type Outline } from '../src/recognise/outline.ts';
import { asKind, recognise, withPart, type Guess } from '../src/recognise/rules.ts';
import { split } from '../src/recognise/split.ts';
import { box, carInOneMesh, glbOf, wheel, type Part } from './glbOf.ts';

interface Known { from: string; is: KindName | null; fresh: boolean; outline: Outline }
/** What models.md says about them. The fresh half was labelled and measured before any rule had seen it. */
const MODELS = JSON.parse(readFileSync(new URL('./models.json', import.meta.url), 'utf8')) as Known[];
const read = (file: string, parts: Part[]) => { const glb = readGlb(glbOf(parts)); return { glb, outline: outlineOf(glb, file) }; };
const guess = (file: string, parts: Part[]) => recognise(read(file, parts).outline);

describe('the fixed set of models', () => {
  const measure = (models: Known[]) => {
    let applied = 0, right = 0, found = 0;
    const misses: string[] = [], kinds = models.filter((m) => m.is);
    for (const { from, is, outline } of models) {
      const all = recognise(outline), sure = all.find((g) => g.sure);
      if (sure) { applied++; if (sure.is === is) right++; else misses.push(`${from} was taken for ${sure.is}, and is ${is ?? 'none'}`); }
      if (is && all.some((g) => g.is === is)) found++; else if (is) misses.push(`${from} was not seen to be ${is}`);
    }
    return { applied, right: right / applied, found: found / kinds.length, misses };
  };
  it('P9-14 has 113 models of ten kinds and 49 of none, and half of them were new to the rules', () => {
    expect(MODELS.filter((m) => m.is)).toHaveLength(113);
    expect(MODELS.filter((m) => !m.is)).toHaveLength(49);
    expect(new Set(MODELS.map((m) => m.is)).size).toBe(11);
    expect(MODELS.filter((m) => m.fresh)).toHaveLength(79);
    expect(new Set(MODELS.map((m) => m.from)).size).toBe(162);
  });
  it('P9-14 is right in at least 95 of 100 guesses that it applies, and finds at least 70 of 100 models with a kind', () => {
    const { applied, right, found, misses } = measure(MODELS);
    expect(applied).toBeGreaterThan(60);
    expect(right, misses.join('\n')).toBeGreaterThanOrEqual(0.95);
    expect(found, misses.join('\n')).toBeGreaterThanOrEqual(0.7);
  });
  it('P9-14 is as careful with models that the rules had never seen', () => {
    const { right, misses } = measure(MODELS.filter((m) => m.fresh));
    expect(right, misses.join('\n')).toBeGreaterThanOrEqual(0.95);
  });
});

describe('what only looks like something', () => {
  it('P9-14 a picture frame, a book and a phone are not taken for doors', () => {
    expect(guess('Picture frame', [{ name: 'Frame', lumps: [box([-0.4, 0, -0.02], [0.4, 1, 0.02])] }])).toEqual([]);
    expect(guess('Old book', [{ name: 'Cover', lumps: [box([-0.1, 0, -0.02], [0.1, 0.3, 0.02])] }])).toEqual([]);
    expect(guess('Phone', [{ name: 'Body', lumps: [box([-0.04, 0, -0.004], [0.04, 0.16, 0.004])] }, { name: 'Screen', lumps: [box([-0.035, 0.01, 0.004], [0.035, 0.15, 0.005])] }])).toEqual([]);
  });
  it('P9-14 a doormat, a tree with leaves and an office chair on wheels are none of these', () => {
    expect(guess('Doormat', [{ name: 'Doormat', lumps: [box([-0.4, 0, -0.3], [0.4, 0.02, 0.3])] }])).toEqual([]);
    expect(guess('Oak', [{ name: 'Trunk', lumps: [box([-0.1, 0, -0.1], [0.1, 1, 0.1])] }, { name: 'Leaf', lumps: [box([-0.5, 1, -0.05], [0.5, 2, 0.05])] }])).toEqual([]);
    expect(guess('Office chair', [{ name: 'Seat', lumps: [box([-0.3, 0.4, -0.3], [0.3, 0.5, 0.3])] }, ...[-1, 1].flatMap((x) => [-1, 1].map((z): Part => ({ name: 'Wheel', lumps: [wheel([x * 0.25, 0.05, z * 0.25], 0.05, 0.03)] })))]).some((g) => g.sure)).toBe(false);
  });
});

/** Where every triangle of every thing is, in any order. */
const triangles = (bytes: ArrayBuffer) => {
  const glb = readGlb(bytes);
  return glb.json.nodes!.flatMap((n) => {
    const net = n.mesh === undefined ? null : netOf(glb, n.mesh);
    return net ? Array.from({ length: net.index.length / 3 }, (_, t) => [0, 1, 2].map((c) => [0, 1, 2].map((a) => net.points[net.index[t * 3 + c]! * 3 + a]!.toFixed(4)).join()).join(' ')) : [];
  }).sort();
};

describe('loose pieces', () => {
  it('P9-15 a car in one mesh gets four wheels of its own, and looks the same as before', () => {
    const bytes = glbOf([carInOneMesh()]), glb = readGlb(bytes), [car] = recognise(outlineOf(glb, 'Old car'));
    expect(car).toMatchObject({ is: 'car', sure: true });
    expect(car!.parts).toHaveLength(4);
    const done = split(glb, car!.parts.map((p) => ({ place: p.place, pieces: p.pieces! })));
    if (typeof done === 'string') throw new Error(done);
    const { things } = outlineOf(readGlb(done.bytes), 'Old car');
    expect(things).toHaveLength(5);
    expect(new Set(done.places).size).toBe(4);
    expect(triangles(done.bytes)).toEqual(triangles(bytes));
  });
  it('P9-15 a car whose wheels are one with its body is left alone, with the reason', () => {
    const { outline } = read('Old car', [carInOneMesh(false)]);
    expect(recognise(outline)).toEqual([]);
    expect(asKind(outline, 'car')).toMatch(/^Its wheels are not pieces of their own/);
  });
});

describe('putting a guess right', () => {
  const chest: Part[] = [
    { name: 'Case', lumps: [box([-0.5, 0, -0.25], [0.5, 1, 0.2])] }, { name: 'Drawer_Front', lumps: [box([-0.48, 0.02, 0.2], [0.48, 0.98, 0.25])], at: [0, 0, 0] },
  ];
  it('P9-17 another kind can be chosen, and the part that moves in it', () => {
    const { outline } = read('Cupboard', chest);
    expect(recognise(outline)[0]).toMatchObject({ is: 'drawer', parts: [{ place: 1 }] });
    const door = asKind(outline, 'door') as Guess;
    expect(withPart(outline, { ...door, parts: [] }, 1, null)).toMatchObject({ is: 'door', parts: [{ place: 1, hinge: 'left' }] });
  });
  it('P9-17 what there can be several of is added and taken away, and one always stays', () => {
    const { outline } = read('Cupboard', [...chest, { name: 'Lid', lumps: [box([-0.5, 1, -0.25], [0.5, 1.1, 0.25])] }]);
    const one = withPart(outline, { is: 'drawer', sure: false, why: '', parts: [] }, 1, null) as Guess, two = withPart(outline, one, 2, null) as Guess;
    expect(two.parts.map((p) => p.place)).toEqual([1, 2]);
    expect((withPart(outline, two, 1, null) as Guess).parts.map((p) => p.place)).toEqual([2]);
    expect(withPart(outline, one, 1, null)).toBe('One of them has to stay.');
  });
  it('P9-17 one wheel stands for all that are like it', () => {
    const { outline } = read('Thing', [{ name: 'Body', lumps: [box([-0.8, 0.35, -2], [0.8, 1.2, 2])] }, ...[-1, 1].flatMap((x) => [-1, 1].map((z): Part => ({ name: 'Round', lumps: [wheel([x * 0.85, 0.35, z * 1.3], 0.35, 0.2)] })))]);
    expect((withPart(outline, { is: 'car', sure: false, why: '', parts: [] }, 1, null) as Guess).parts.map((p) => p.place)).toEqual([1, 2, 3, 4]);
  });
});

describe('a model at work', () => {
  const scene = (): Scene => parseScene({ formatVersion: 1, assets: [{ id: 'asset-1', file: 'assets/a.glb' }], nodes: [{ id: 'node-1', name: 'Gate', asset: 'asset-1' }] });
  const doors: Guess = { is: 'door', sure: true, why: '', parts: [{ place: 1, hinge: 'left' }, { place: 2, hinge: 'right' }] };
  it('P9-13 what moves becomes an object of its own inside the model, and a plain model has none', () => {
    const made = working(scene(), 'node-1', doors) as Scene, [root] = made.nodes;
    expect(root).toMatchObject({ without: [1, 2] });
    expect(root!.kind).toBeUndefined();
    expect(takenOut(made, 'node-1').map((n) => [n.name, n.parts, n.kind?.is])).toEqual([['Leaf 1', [1], 'door'], ['Leaf 2', [2], 'door']]);
    expect(() => parseScene(made)).not.toThrow();
    expect(plain(made, 'node-1').nodes).toEqual(scene().nodes);
  });
  it('P9-13 every kind makes a scene that can be saved', () => {
    for (const is of ['door', 'drawer', 'car', 'fan', 'switch', 'cloth', 'glass', 'lamp', 'ball', 'character'] as const) {
      const made = working(scene(), 'node-1', { is, sure: true, why: '', parts: is === 'car' ? [1, 2, 3, 4].map((place) => ({ place })) : ['lamp', 'ball', 'character'].includes(is) ? [] : [{ place: 1 }] });
      expect(typeof made, is).toBe('object');
      expect(() => parseScene(made), is).not.toThrow();
      expect((made as Scene).nodes[0]!.kind?.is).toBe(is);
    }
  });
});

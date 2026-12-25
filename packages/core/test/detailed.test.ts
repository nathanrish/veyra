import { describe as group, expect, it } from 'vitest';
import { addMovement, detailAsset, detailOf, EVERYTHING, keyAfter, parseScene, updateNode, type DetailOp, type DetailWork, type Scene, type Spot } from '../src/index.ts';
import { build, detailFilesIn, detailsIn, filesIn, Making, parseRecipe, startWith } from '../src/recipe.ts';

const scene = (): Scene => parseScene({
  formatVersion: 1,
  nodes: [
    { id: 'box', name: 'Box', shape: { type: 'box', color: '#ff0000' }, position: [1, 2, 3] },
    { id: 'other', name: 'Other', shape: { type: 'box', color: '#ff0000' } },
  ],
});
const TOP: Spot = { mode: 'face', parts: [[0, 0.5, 0, 0, 1, 0]] };
const step = (work: DetailWork, node = 'box', target = EVERYTHING): DetailOp => ({ do: 'engine', node, target, work, by: '1' });
const begun = () => { const making = new Making(startWith(scene())); making.commit('Add detail', step({ do: 'begin' })); return making; };
const assetOf = (s: Scene, id = 'box') => s.nodes.find((n) => n.id === id)!.asset;
const fileOf = (making: Making) => detailAsset(detailOf(assetOf(making.scene))!).file;

group('Steps of detailed shapes', () => {
  it('P15-07 a detailed shape keeps everything but its surface', () => {
    const making = begun(), box = making.scene.nodes.find((n) => n.id === 'box')!;
    expect(box).toMatchObject({ name: 'Box', position: [1, 2, 3] });
    expect(box.shape).toBeUndefined();
    expect(making.scene.assets).toEqual([{ id: box.asset, file: fileOf(making) }]);
    expect(parseScene(JSON.parse(JSON.stringify(making.scene)))).toEqual(making.scene);
    const moving = addMovement(scene(), 'box', 'spin', 'Spin');
    expect(moving.scene.timelines).toHaveLength(1);
    const later = new Making(startWith(moving.scene));
    later.commit('Add detail', step({ do: 'begin' }));
    expect(later.scene.timelines).toEqual(moving.scene.timelines);
  });

  it('P15-12 the same work has the same name, and any other work has another one', () => {
    const names = new Set<string>(), name = (s: Scene, op: DetailOp) => keyAfter(s.nodes.find((n) => n.id === op.node)!, op)!;
    const from = begun().scene;
    const works: [DetailWork, Spot][] = [
      [{ do: 'extrude', amount: 0.2 }, TOP], [{ do: 'extrude', amount: 0.3 }, TOP], [{ do: 'extrude', amount: 0.2 }, EVERYTHING], [{ do: 'inset', amount: 0.2 }, TOP], [{ do: 'smooth' }, EVERYTHING],
      [{ do: 'look', look: { color: '#00ff00' } }, EVERYTHING], [{ do: 'move', by: [0, 1, 0] }, TOP],
    ];
    for (const [work, target] of works) names.add(name(from, step(work, 'box', target)));
    expect(names.size).toBe(works.length);
    // Two shapes that are the same are worked out once, whatever they are called and wherever they stand.
    expect(name(scene(), step({ do: 'begin' }))).toBe(name(scene(), step({ do: 'begin' }, 'other')));
    // The order in which a file lists the fields means nothing. The size of the shape and the engine's version do.
    expect(name(from, { by: '1', work: { amount: 0.2, do: 'extrude' }, target: { parts: TOP.parts!, mode: 'face' }, node: 'box', do: 'engine' })).toBe(name(from, step({ do: 'extrude', amount: 0.2 }, 'box', TOP)));
    names.add(name(updateNode(from, 'box', { scale: [2, 1, 1] }), step({ do: 'extrude', amount: 0.2 }, 'box', TOP)));
    names.add(name(from, { ...step({ do: 'extrude', amount: 0.2 }, 'box', TOP), by: '2' }));
    expect(names.size).toBe(works.length + 2);
    // Nothing to begin with, or nothing to go on from.
    expect([keyAfter(from.nodes[0]!, step({ do: 'begin' })), keyAfter(scene().nodes[0]!, step({ do: 'smooth' }))]).toEqual([null, null]);
  });

  it('P15-11 a roughness that is picked replaces the one that a style gave', () => {
    const making = begun();
    making.commit('Use a style', updateNode(making.scene, 'box', { finish: { roughness: 0.1, share: 1 } }));
    const finish = () => making.scene.nodes.find((n) => n.id === 'box')!.finish;
    making.commit('Colour', step({ do: 'look', look: { color: '#00ff00' } }));
    expect(finish()).toEqual({ roughness: 0.1, share: 1 });
    making.commit('Roughen', step({ do: 'look', look: { roughness: 0.9 } }));
    expect(finish()).toBeUndefined();
  });

  it('P15-27 a scene is built without the files, and says from which step each can be made again', () => {
    const making = begun();
    making.commit('Smooth Box', step({ do: 'smooth' }));
    making.commit('Extrude Box', step({ do: 'extrude', amount: 0.2 }, 'box', TOP));
    const recipe = parseRecipe(JSON.parse(JSON.stringify(making.recipe)))!;
    expect(build(recipe.steps).at(-1)!.scene).toEqual(making.scene);
    const { origins } = detailsIn(recipe), way: string[] = [];
    for (let key = detailOf(assetOf(making.scene)); key; key = detailOf(origins.get(key)!.node.asset)) way.push(origins.get(key)!.op.work.do);
    expect(way).toEqual(['extrude', 'smooth', 'begin']);
  });

  it('P15-17 the last result, one before every tenth step and nothing else of a shape is kept', () => {
    const making = begun(), files = [fileOf(making)];
    for (let i = 1; i < 30; i++) { making.commit('Move', step({ do: 'move', by: [0, i / 100, 0] }, 'box', TOP)); files.push(fileOf(making)); }
    const kept = detailFilesIn(making.recipe).filter((f) => f.startsWith('models/')), places = kept.map((f) => files.indexOf(f)).sort((a, b) => a - b);
    expect(places).toEqual([8, 18, 28, 29]);
    expect(detailFilesIn(making.recipe)).toHaveLength(8); // Each with what it can be edited from.
    expect(filesIn(making.recipe)).toEqual([]); // Only files that nobody can make again have to be there.
  });

  it('P15-28 another version keeps the files that it needs', () => {
    const making = begun();
    making.commit('Smooth Box', step({ do: 'smooth' }));
    const there = fileOf(making), recipe = making.recipe;
    const here = begun();
    const both = { ...here.recipe, others: [{ id: 'v2', name: 'Two', steps: recipe.steps }] };
    expect(detailFilesIn(both)).toEqual(expect.arrayContaining([there, fileOf(here)]));
    // One that came along with a change has no step here, so its file is the only way back to it.
    const moved = new Making(startWith(scene()));
    moved.commit('Bring in', making.scene);
    expect(detailFilesIn(moved.recipe)).toContain(there);
    moved.commit('Extrude', step({ do: 'extrude', amount: 0.2 }, 'box', TOP));
    expect(detailFilesIn(moved.recipe)).toEqual(expect.arrayContaining([there, fileOf(moved)]));
  });

  it('a step that holds anything but the known work is refused', () => {
    const { recipe } = begun(), withOp = (op: object) => ({ ...recipe, steps: [recipe.steps[0], { ...recipe.steps[1], op: { ...recipe.steps[1]!.op, ...op } }] });
    expect(parseRecipe(withOp({}))).not.toBeNull();
    for (const op of [{ work: { do: 'run', code: 'import os' } }, { work: { do: 'smooth', code: 'x' } }, { target: { mode: 'face', all: true, path: '/' } }, { work: { do: 'simplify', share: 0 } }]) expect(parseRecipe(withOp(op))).toBeNull();
  });
});

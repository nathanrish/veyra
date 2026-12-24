import { describe as group, expect, it } from 'vitest';
import {
  addCamera, addCounter, addMovement, addNode, addThing, addTimeline, centreOf, edgesOf, find, meshOf, middleIn, normalOf, parseScene, partsIn, removeNode, removeRow, setKeys, setKind,
  setReaction, setRole, shortened, updateCamera, updateCounter, updateNode, updateTimeline, type Mesh, type Mode, type Scene,
} from '../src/index.ts';
import { build, differences, facesOf, folded, Making, parseRecipe, same, shapeOp, spentIds, startWith, type Op, type Step, type Work } from '../src/recipe.ts';

const RED = '#ff0000', BLUE = '#0000ff';
const scene = (): Scene => parseScene({
  formatVersion: 1,
  nodes: [
    { id: 'box', name: 'Box', shape: { type: 'box' } },
    { id: 'floor', name: 'Floor', position: [0, -1, 0], shape: { type: 'plane' } },
  ],
});
const node = (s: Scene, id = 'box') => s.nodes.find((n) => n.id === id)!;
const meshIn = (s: Scene, id = 'box') => meshOf(node(s, id));
/** Works on the parts that a test points at. */
function shape(making: Making, work: Work, mode: Mode, pick: (mesh: Mesh) => string[], id = 'box') {
  const mark = making.commit(work.do, shapeOp(making.scene, id, { mode, chosen: pick(meshIn(making.scene, id)) }, work));
  if (mark) throw new Error(mark.text);
}
/** The faces that look a certain way, the one furthest along first. */
const facing = (mesh: Mesh, axis: number, sign: number) => {
  const height = (f: number) => mesh.faces[f]!.reduce((sum, c) => sum + mesh.corners[c]![axis]!, 0) / mesh.faces[f]!.length * sign;
  return mesh.faces.map((_, f) => f).filter((f) => normalOf(mesh, f)[axis]! * sign > 0.99).sort((a, b) => height(b) - height(a)).map(String);
};
const RIGHT = 0, TOP = 1;
const insert = (steps: readonly Step[], at: number, op: Op, id = 's900'): Step[] => [...steps.slice(0, at), { id, label: 'New', op }, ...steps.slice(at)];
const saved = (making: Making) => JSON.parse(JSON.stringify(making.recipe));
const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The side of a box pulled out, then the top of that arm. */
function arm(): Making {
  const making = new Making(startWith(scene()));
  shape(making, { do: 'extrude', amount: 1 }, 'face', (m) => [facing(m, RIGHT, 1)[0]!]);
  shape(making, { do: 'extrude', amount: 0.5 }, 'face', (m) => [facing(m, TOP, 1).find((f) => m.faces[Number(f)]!.every((c) => m.corners[c]![0] >= 0.5 - 1e-6))!]);
  return making;
}

group('recipes', () => {
  it('P10-03 every way of changing a scene makes one step, and the steps give the same scene again', () => {
    const making = new Making(startWith(scene()));
    const step = (label: string, change: (s: Scene, spent: Set<string>) => Scene | Op) => {
      const next = change(making.scene, spentIds(making.recipe)), before = making.recipe.steps.length;
      expect(making.commit(label, next), label).toBeNull();
      expect(making.recipe.steps, label).toHaveLength(before + 1);
      if (!('do' in next)) expect(same(making.scene, next), label).toBe(true);
      const again = build(parseRecipe(saved(making))!.steps);
      expect(again.filter((r) => r.mark), label).toEqual([]);
      expect(same(again.at(-1)!.scene, making.scene), label).toBe(true);
      parseScene(making.scene);
    };
    step('name', (s) => ({ ...s, name: 'Demo' }));
    step('background', (s) => ({ ...s, background: RED }));
    step('move', (s) => updateNode(s, 'box', { position: [1, 0, 0] }));
    step('colour', (s) => updateNode(s, 'box', { shape: { ...node(s).shape!, color: RED } }));
    step('add', (s, spent) => addNode(s, { id: 'ball', name: 'Ball', parent: 'box', shape: { type: 'sphere' } }, spent).scene);
    step('lamp', (s, spent) => addThing(s, 'lamp', [2, 0, 0], spent).scene);
    step('door', (s, spent) => addThing(s, 'door', [4, 0, 0], spent).scene);
    step('car', (s, spent) => addThing(s, 'car', [-4, 0, 0], spent).scene);
    for (const is of ['drawer', 'fan', 'switch', 'ball', 'cloth', 'glass'] as const) step(is, (s, spent) => addThing(s, is, [0, 0, 4], spent).scene);
    step('widest', (s) => ({ ...s, nodes: s.nodes.map((n) => (n.kind?.is === 'door' ? { ...n, kind: { ...n.kind, widest: 60 } } : n)) }));
    step('camera', (s, spent) => addCamera(s, { position: [1, 1, 1], target: [0, 0, 0], fov: 40 }, spent).scene);
    step('aim', (s) => updateCamera(s, 'camera-1', { lookAt: 'box' }));
    step('stop', (s) => ({ ...s, journey: [...s.journey, { camera: 'camera-1', arrive: { seconds: 0, ease: 'inOut' }, next: { event: 'tap' } }] }));
    step('stop 2', (s) => ({ ...s, journey: [{ camera: 'camera-1', arrive: { seconds: 2, ease: 'in' }, next: { event: 'click', node: 'box' } }, ...s.journey] }));
    step('turn stops round', (s) => ({ ...s, journey: [...s.journey].reverse() }));
    step('change a stop', (s) => ({ ...s, journey: s.journey.map((x, i) => (i ? x : { ...x, arrive: { ...x.arrive, seconds: 9 } })) }));
    step('animation', (s, spent) => addTimeline(s, spent).scene);
    step('key', (s) => setKeys(s, 'animation-1', { node: 'box' }, 1, { 'position.x': 3 }, { 'position.x': 0 }));
    step('key 2', (s) => setKeys(s, 'animation-1', { node: 'box' }, 0.5, { 'position.x': 2, 'rotation.y': 9 }, {}));
    step('row', (s) => removeRow(s, 'animation-1', { target: { node: 'box' }, group: 'rotation' }));
    step('length', (s) => updateTimeline(s, 'animation-1', { duration: 5, loop: true }));
    step('spin', (s, spent) => addMovement(s, 'ball', 'spin', spent).scene);
    step('counter', (s, spent) => addCounter(s, spent).scene);
    step('counter name', (s) => updateCounter(s, 'counter-1', { name: 'Coins', start: 2 }));
    step('rule', (s) => setReaction(s, s.interactions.length, { when: { event: 'click', node: 'ball' }, do: [{ action: 'count', counter: 'counter-1', by: 1 }, { action: 'view', camera: 'camera-1', arrive: { seconds: 0, ease: 'inOut' } }] }));
    step('rule 2', (s) => setReaction(s, s.interactions.length, { when: { event: 'load' }, do: [{ action: 'play', timeline: 'animation-1' }] }));
    step('change a rule', (s) => setReaction(s, 1, { ...s.interactions[1]!, do: [{ action: 'hide', node: 'box' }] }));
    step('player', (s) => setRole(s, 'ball', 'player'));
    step('speed', (s) => ({ ...s, player: { ...s.player!, speed: 7 } }));
    step('solid', (s) => setRole(s, 'floor', 'solid'));
    step('kind', (s) => setKind(s, 'floor', 'door') as Scene);
    step('no kind', (s) => setKind(s, 'floor', null) as Scene);
    step('page', (s) => ({ ...s, page: { description: 'Hi', sections: [{ heading: 'One', text: '', side: 'left' }, { heading: 'Two', text: '', side: 'left' }] } }));
    step('section', (s) => ({ ...s, page: { ...s.page, sections: s.page.sections.slice(1) } }));
    step('model', (s) => ({ ...addNode(s, { id: 'robot', asset: 'asset-1' }).scene, assets: [{ id: 'asset-1', file: 'assets/robot.glb' }] }));
    const face = (mode: Mode = 'face') => ({ mode, chosen: ['4'].map((f) => (mode === 'edge' ? edgesOf(meshIn(making.scene))[4]! : f)) });
    const works: Work[] = [
      { do: 'extrude', amount: 0.3 }, { do: 'inset', amount: 0.1 }, { do: 'paint', color: BLUE }, { do: 'move', by: [0, 0.2, 0] }, { do: 'move', turn: { around: [0, 1, 0], degrees: 20 } },
      { do: 'move', size: { by: [1.5, 1, 1.5] } }, { do: 'delete' },
    ];
    for (const work of works) step(work.do, (s) => shapeOp(s, 'box', face(), work));
    step('fill', (s) => shapeOp(s, 'box', { mode: 'face', chosen: [] }, { do: 'fill' }));
    step('bevel', (s) => shapeOp(s, 'box', face('edge'), { do: 'bevel', amount: 0.02 }));
    step('round', (s) => shapeOp(s, 'floor', { mode: 'corner', chosen: ['0'] }, { do: 'move', by: [0.1, 0, 0] }));
    const copyId = 'node-900';
    step('copy', () => ({ do: 'copy', id: 'ball', as: { ball: copyId } }));
    step('delete counter', () => ({ do: 'remove', list: 'counters', id: 'counter-1' }));
    step('delete camera', () => ({ do: 'remove', list: 'cameras', id: 'camera-1' }));
    step('delete animation', () => ({ do: 'remove', list: 'timelines', id: 'animation-1' }));
    step('delete box', () => ({ do: 'remove', list: 'nodes', id: 'box' }));
  });

  it('P10-04 a step can be turned off, deleted, moved, changed, or have one put before it, and the later ones follow', () => {
    const making = new Making(startWith(scene()));
    making.commit('red', updateNode(making.scene, 'box', { shape: { ...node(making.scene).shape!, color: RED } }));
    making.commit('aside', updateNode(making.scene, 'box', { position: [2, 0, 0] }));
    making.commit('copy', { do: 'copy', id: 'box', as: { box: 'node-5' } });
    making.commit('up', updateNode(making.scene, 'box', { position: [2, 3, 0] }));
    const { steps } = making.recipe;
    const after = (changed: readonly Step[]) => { const results = build(changed); expect(results.some((r) => r.mark)).toBe(false); return results.at(-1)!.scene; };
    const [start, red, aside, copy, up] = steps as [Step, Step, Step, Step, Step];
    const off = after([start, { ...red, off: true }, aside, copy, up]);
    expect([node(off).shape!.color, node(off, 'node-5').shape!.color]).toEqual(['#cccccc', '#cccccc']);
    expect(same(off, after([start, aside, copy, up]))).toBe(true);
    const moved = after([start, aside, copy, red, up]);
    expect([node(moved).shape!.color, node(moved, 'node-5').shape!.color]).toEqual([RED, '#cccccc']);
    const further = after([start, red, { ...aside, op: { do: 'change', edits: [{ at: ['nodes', 'box', 'position', '0'], to: 5 }] } }, copy, up]);
    expect([node(further).position, node(further, 'node-5').position]).toEqual([[5, 3, 0], [6, 0, 0]]);
    const taller = after(insert(steps, 1, { do: 'change', edits: [{ at: ['nodes', 'box', 'scale', '1'], to: 4 }] }));
    expect([node(taller).scale[1], node(taller, 'node-5').scale[1]]).toEqual([4, 4]);
    // The same, by looking back and making the change there.
    making.lookAt(0);
    making.commit('taller', updateNode(making.scene, 'box', { scale: [1, 4, 1] }));
    expect(making.look).toBe(1);
    expect(same(making.finished, taller)).toBe(true);
  });

  it('P10-05 a later step hits the same part when faces are added, taken away or numbered anew before it', () => {
    const { recipe } = arm();
    const before: [string, Op][] = [
      ['inset the front', shapeOp(scene(), 'box', { mode: 'face', chosen: ['0'] }, { do: 'inset', amount: 0.2 })],
      ['delete the bottom', shapeOp(scene(), 'box', { mode: 'face', chosen: ['5'] }, { do: 'delete' })],
      ['bevel all edges', shapeOp(scene(), 'box', { mode: 'edge', chosen: [] }, { do: 'bevel', amount: 0.1 })],
    ];
    for (const [name, op] of before) {
      const results = build(insert(recipe.steps, 1, op));
      expect(results.map((r) => r.mark), name).toEqual([undefined, undefined, undefined, undefined]);
      const mesh = meshIn(results.at(-1)!.scene);
      const [highest] = facing(mesh, TOP, 1);
      const corners = mesh.faces[Number(highest)]!.map((c) => mesh.corners[c]!);
      expect(Math.min(...corners.map((c) => c[1])), name).toBeGreaterThan(0.85); // It went up from the arm,
      expect(Math.min(...corners.map((c) => c[0])), name).toBeGreaterThanOrEqual(0.5 - 1e-6); // and not from the box.
    }
  });

  it('P10-05 in 1,000 random recipes with an earlier change, no step hits a part of another origin', { timeout: 60_000 }, () => {
    const next = random(20261224);
    const some = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let kept = 0, marked = 0;
    for (let n = 0; n < 1000; n++) {
      const making = new Making(startWith(scene()));
      const works: Work['do'][] = [];
      for (let i = 0; i < 5; i++) {
        const mesh = meshIn(making.scene);
        const work = some<Work>([{ do: 'extrude', amount: 0.3 }, { do: 'inset', amount: 0.08 }, { do: 'move', by: [0.05, 0.08, 0.03] }, { do: 'bevel', amount: 0.04 }, { do: 'paint', color: RED }]);
        const mode: Mode = work.do === 'bevel' ? 'edge' : work.do === 'move' ? some<Mode>(['face', 'edge', 'corner']) : 'face';
        if (making.commit(work.do, shapeOp(making.scene, 'box', { mode, chosen: [some(partsIn(mesh, mode))] }, work)) === null) works.push(work.do);
      }
      // A thin line round one face adds and renumbers faces, and hardly moves any. So whatever a step hits has to stay where it was.
      const early = shapeOp(scene(), 'box', { mode: 'face', chosen: [String(Math.floor(next() * 6))] }, some<Work>([{ do: 'inset', amount: 0.001 }, { do: 'extrude', amount: 0.001 }]));
      const results = build(insert(making.recipe.steps, 1, early));
      making.recipe.steps.slice(1).forEach((step, i) => {
        const now = results[i + 2]!;
        if (now.mark) { marked++; return; }
        // Marked steps before it leave another shape, so only compare what nothing else has changed.
        if (results.slice(0, i + 2).some((r) => r.mark)) return;
        kept++;
        const { target } = step.op as Op & { do: 'shape' };
        const hit = (s: Scene) => {
          const mesh = meshIn(s), chosen = find(mesh, target) as string[];
          return { at: target.mode === 'face' ? centreOf(mesh, Number(chosen[0])) : middleIn(mesh, [1, 1, 1], { mode: target.mode, chosen }), out: target.mode === 'face' ? normalOf(mesh, Number(chosen[0])) : [0, 0, 0] };
        };
        const [was, is] = [hit(making.results[i]!.scene), hit(results[i + 1]!.scene)];
        const off = Math.hypot(...was.at.map((v, a) => v - is.at[a]!)), turned = Math.hypot(...was.out.map((v, a) => v - is.out[a]!));
        // Where the thin line parted two corners that were one, an earlier move took only one of them along. A cut beside the line gets no wider than it.
        const many = (work: string) => making.recipe.steps.slice(1, i + 1).filter((x) => (x.op as Op & { do: 'shape' }).work.do === work).length;
        expect(off, `recipe ${n}, step ${i + 1}, ${step.op.do} ${JSON.stringify(step.op)}`).toBeLessThan(0.02 + many('move') * 0.1 + many('bevel') * 0.08);
        expect(turned, `recipe ${n}, step ${i + 1}`).toBeLessThan(0.5);
      });
    }
    expect(kept).toBeGreaterThan(4000);
    expect(marked).toBeLessThan(500);
  });

  it('P10-05 symmetry never swaps two equal parts', () => {
    const making = new Making(startWith(updateNode(scene(), 'box', { rotation: [0, 180, 0] })));
    shape(making, { do: 'extrude', amount: 0.5 }, 'face', (m) => facing(m, RIGHT, 1));
    shape(making, { do: 'extrude', amount: 0.5 }, 'face', (m) => facing(m, RIGHT, -1));
    shape(making, { do: 'paint', color: RED }, 'face', (m) => facing(m, RIGHT, 1).slice(0, 1));
    const steps = making.recipe.steps.map((s, i) => (i === 1 ? { ...s, op: { ...s.op, work: { do: 'extrude', amount: 0.1 } } as Op } : s));
    const mesh = meshIn(build(steps).at(-1)!.scene);
    const red = mesh.paint!.findIndex((c) => c === RED);
    expect(normalOf(mesh, red)[0]).toBeCloseTo(1);
    expect(Math.max(...mesh.corners.map((c) => c[0]))).toBeCloseTo(0.6);
    expect(Math.min(...mesh.corners.map((c) => c[0]))).toBeCloseTo(-1);
  });

  it('P10-06 with 100 steps an early change is quick, and a late one quicker', () => {
    const making = new Making(startWith(scene()));
    for (let i = 0; i < 99; i++) shape(making, i % 3 ? { do: 'extrude', amount: 0.1 } : { do: 'inset', amount: 0.02 }, 'face', (m) => [String((i * 7) % Math.min(m.faces.length, 60))]);
    expect(meshIn(making.scene).faces.length).toBeGreaterThan(350);
    const time = (at: number) => {
      const best = [1, 2, 3].map((n) => {
        const steps = making.recipe.steps.map((s, i) => (i === at ? { ...s, op: { ...s.op, work: { ...(s.op as { work: Work }).work, amount: 0.05 + n / 1000 } } as Op } : s));
        const began = performance.now();
        build(steps);
        return performance.now() - began;
      });
      return Math.min(...best);
    };
    const [early, late] = [time(2), time(95)];
    expect(early).toBeLessThan(300);
    expect(late).toBeLessThan(50);
  });

  it('P10-08 changing an early step is one thing to undo, and undoing it brings everything back', () => {
    const making = arm();
    for (let i = 0; i < 37; i++) making.commit('move', updateNode(making.scene, 'floor', { position: [i + 1, 0, 0] }));
    const { recipe, scene: before } = making;
    making.revise('Change', recipe.steps.map((s, i) => (i === 2 ? { ...s, off: true as const } : s)));
    expect(making.scene).not.toBe(before);
    expect(making.undo()).toBe(true);
    expect(making.recipe).toBe(recipe);
    expect(making.scene).toBe(before);
    making.redo();
    expect(making.recipe.steps[2]!.off).toBe(true);
    // Dragging a number makes many changes, and one thing to undo.
    making.undo();
    for (const amount of [0.1, 0.2, 0.3]) making.revise('Drag', recipe.steps.map((s, i) => (i === 1 ? { ...s, op: { ...s.op, work: { do: 'extrude', amount } } as Op } : s)), { mergeKey: 'drag' });
    making.undo();
    expect(making.recipe).toBe(recipe);
  });

  it('P10-09 a step whose part is gone, or could be several, is marked with the parts that may be meant', () => {
    const making = arm();
    shape(making, { do: 'bevel', amount: 0.05 }, 'edge', (m) => { const [f] = facing(m, TOP, 1); const [a, b] = m.faces[Number(f)]!; return [a! < b! ? `${a}-${b}` : `${b}-${a}`]; });
    const lost = build(making.recipe.steps.filter((_, i) => i !== 1));
    expect(lost.slice(1).map((r) => r.mark?.why)).toEqual(['gone', 'gone']);
    expect(lost[1]!.mark!.text).toMatch(/not there any more/);
    expect(lost[1]!.mark!.maybe.length).toBeGreaterThan(0);
    // The top edge of the front has a corner in its middle, so pulling the front out makes two tops, equally near to where the one was.
    const cut: Mesh = {
      corners: [[-1, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], [-1, 1, 1], [-1, 1, -1], [0, 1, -1], [1, 1, -1]], faces: [[0, 1, 2, 3, 4], [4, 3, 6, 5], [3, 2, 7, 6]],
    };
    const pulled = new Making(startWith(updateNode(scene(), 'box', { shape: { ...node(scene()).shape!, mesh: cut } })));
    shape(pulled, { do: 'extrude', amount: 1 }, 'face', () => ['0']);
    const target = { mode: 'face' as const, faces: [{ name: `s2.side.${shortened('f0')}.${shortened('one')}`, out: [0, 1, 0] as [number, number, number], at: [0, 1, 1.5] as [number, number, number] }] };
    const [, , unsure] = build([...pulled.recipe.steps, { id: 's3', label: 'x', op: { do: 'shape', node: 'box', target, work: { do: 'inset', amount: 0.1 } } }]);
    expect(unsure!.mark!.why).toBe('unclear');
    expect(unsure!.mark!.maybe).toHaveLength(2);
  });

  it('P10-10 steps that do not need a marked one are still done', () => {
    const making = arm();
    making.commit('floor', updateNode(making.scene, 'floor', { shape: { ...node(making.scene, 'floor').shape!, color: RED } }));
    const results = build(making.recipe.steps.filter((_, i) => i !== 1));
    expect(results.map((r) => !!r.mark)).toEqual([false, true, false]);
    expect(node(results.at(-1)!.scene, 'floor').shape!.color).toBe(RED);
    parseScene(results.at(-1)!.scene);
  });

  it('P10-10 nothing is left pointing at a thing whose step was taken out', () => {
    const making = new Making(startWith(scene()));
    making.commit('add', addNode(making.scene, { id: 'ball', shape: { type: 'sphere' } }).scene);
    making.commit('inside', addNode(making.scene, { id: 'hat', parent: 'ball', shape: { type: 'box' } }).scene);
    making.commit('rule', setReaction(making.scene, 0, { when: { event: 'click', node: 'ball' }, do: [{ action: 'hide', node: 'box' }] }));
    making.commit('rule', setReaction(making.scene, 0, { when: { event: 'click', node: 'ball' }, do: [{ action: 'hide', node: 'floor' }] }));
    making.commit('animate', addMovement(making.scene, 'ball', 'bob').scene);
    making.commit('name', { ...making.scene, name: 'Still' });
    const results = build(making.recipe.steps.filter((_, i) => i !== 1));
    expect(results.map((r) => !!r.mark)).toEqual([false, true, true, true, true, false]);
    parseScene(results.at(-1)!.scene);
    expect(results.at(-1)!.scene).toMatchObject({ name: 'Still', interactions: [], timelines: [] });
  });

  it('P10-04 an id that was given out once is never given to another thing', () => {
    const making = new Making(startWith(scene()));
    const add = () => { const { scene: s, id } = addNode(making.scene, { shape: { type: 'box' } }, spentIds(making.recipe)); making.commit('add', s); return id; };
    const first = add();
    making.commit('delete', { do: 'remove', list: 'nodes', id: first });
    expect(add()).not.toBe(first);
  });

  it('P10-04 typing in one field is one step, and so is moving one part further', () => {
    const making = new Making(startWith(scene()));
    for (const x of [1, 12, 12.5]) making.commit('move', updateNode(making.scene, 'box', { position: [x, 0, 0] }), 'x');
    expect(making.recipe.steps).toHaveLength(2);
    expect(making.recipe.steps[1]!.op).toEqual({ do: 'change', edits: [{ at: ['nodes', 'box', 'position', '0'], to: 12.5 }] });
    for (const by of [0.1, 0.2]) making.commit('part', shapeOp(making.scene, 'box', { mode: 'face', chosen: ['4'] }, { do: 'move', by: [0, by, 0] }), 'y');
    expect(making.recipe.steps).toHaveLength(3);
    expect(Math.max(...meshIn(making.scene).corners.map((c) => c[1]))).toBeCloseTo(0.8);
    making.undo();
    expect(making.recipe.steps).toHaveLength(2);
  });

  it('P10-20 the same steps give the same scene each time, and a damaged recipe is not used', () => {
    const making = arm();
    const recipe = parseRecipe(saved(making))!;
    expect(JSON.stringify(build(recipe.steps).at(-1)!.scene)).toBe(JSON.stringify(making.scene));
    const bad = (change: (r: ReturnType<typeof saved>) => void) => { const r = saved(making); change(r); return parseRecipe(r); };
    expect(bad((r) => { r.steps.shift(); })).toBeNull();
    expect(bad((r) => { r.steps[1].op.do = 'run'; })).toBeNull();
    expect(bad((r) => { r.steps[2].id = r.steps[1].id; })).toBeNull();
    expect(bad((r) => { r.next = 2; })).toBeNull();
    expect(bad((r) => { r.steps[0].op.scene.nodes[0].parent = 'nobody'; })).toBeNull();
  });

  it('P10-20 a step from a stranger cannot bring in what a scene may not hold', () => {
    const making = new Making(startWith(scene()));
    const doing = (at: string[], to: unknown, more = {}) => making.commit('x', { do: 'change', edits: [{ at, to, ...more }] });
    expect(doing(['interactions', 'k'], { when: { event: 'load' }, do: [{ action: 'openLink', url: 'javascript:alert(1)' }] }, { after: null })?.why).toBe('misfit');
    expect(doing(['nodes', 'box', 'shape', 'color'], 'red')?.why).toBe('misfit');
    expect(doing(['assets', 'a'], { id: 'a', file: 'https://elsewhere/x.glb' }, { after: null })?.why).toBe('misfit');
    expect(doing(['__proto__', 'x'], 1)?.why).toBe('gone');
    expect(doing(['nodes', 'box', '__proto__'], { x: 1 })?.why).toBe('misfit');
    expect(making.recipe.steps).toHaveLength(1);
  });

  it('P10-21 1,000 steps stay small, and folding early ones changes neither the scene nor what later ones hit', () => {
    const making = arm();
    for (let i = 0; i < 997; i++) making.commit('Move Floor', updateNode(making.scene, 'floor', { position: [i + 1, i / 2, 0], rotation: [0, i, 0] }));
    expect(making.recipe.steps).toHaveLength(1000);
    expect(JSON.stringify(making.recipe).length).toBeLessThan(5e6 / 10);
    for (const upTo of [1, 900]) {
      const less = parseRecipe(JSON.parse(JSON.stringify(folded(making.recipe, making.results, upTo))))!;
      const results = build(less.steps);
      expect(less.steps).toHaveLength(1000 - upTo);
      expect(results.some((r) => r.mark)).toBe(false);
      expect(same(results.at(-1)!.scene, making.scene)).toBe(true);
    }
  });

  it('P10-21 folding keeps apart reactions that have no ids', () => {
    const making = new Making(startWith(scene()));
    const rule = (id: string) => ({ when: { event: 'click' as const, node: id }, do: [{ action: 'hide' as const, node: id }] });
    making.commit('one', setReaction(making.scene, 0, rule('box')));
    making.commit('two', setReaction(making.scene, 1, rule('floor')));
    making.commit('drop', setReaction(making.scene, 0, null));
    making.commit('change', setReaction(making.scene, 0, { ...rule('floor'), do: [{ action: 'show', node: 'box' }] }));
    const { scene: before } = making;
    making.fold(3);
    expect(making.recipe.steps).toHaveLength(2);
    expect(making.marks).toEqual([]);
    expect(making.scene).toEqual(before);
    expect(making.undoLabel).toBeNull();
  });

  it('P10-04 an edit names only what changed', () => {
    const a = scene();
    expect(differences(a, a, 's2')).toEqual([]);
    expect(differences(a, updateNode(a, 'box', { visible: false }), 's2')).toEqual([{ at: ['nodes', 'box', 'visible'], to: false }]);
    expect(differences(a, removeNode(a, 'floor'), 's2')).toEqual([{ at: ['nodes', 'floor'], gone: true }]);
    const making = arm();
    expect(facesOf(making.recipe.steps[1]!.op)).toHaveLength(1);
  });
});

import { describe, expect, it } from 'vitest';
import { addNode, addThing, parseScene, updateNode } from '@veyra/core';
import { Making, shapeOp, startWith, type Op } from '@veyra/core/recipe';
import { merging } from '@veyra/core/versions';
import { detailOf, fieldsOf, isAbout, nameOfItem, valuesOfItem, withField } from '../src/history.ts';

const making = () => new Making(startWith(parseScene({ formatVersion: 1, nodes: [{ id: 'box', name: 'Box', shape: { type: 'box' } }] })));
const last = (m: Making) => m.recipe.steps.at(-1)!;

describe('the history in words', () => {
  it('P10-01 says what a step did, where and how much', () => {
    const m = making();
    const did = (op: Op) => { m.commit('x', op); const words = detailOf(last(m)); m.undo(); return words; };
    const on = (chosen: string[], work: Parameters<typeof shapeOp>[3], mode: 'face' | 'edge' = 'face') => did(shapeOp(m.scene, 'box', { mode, chosen }, work));
    expect(on(['4'], { do: 'extrude', amount: 0.4 })).toBe('top, 0.4');
    expect(on(['0'], { do: 'extrude', amount: -0.25 })).toBe('front, 0.25');
    expect(on(['0', '4'], { do: 'inset', amount: 0.1 })).toBe('2 faces, 0.1');
    expect(on([], { do: 'bevel', amount: 0.1 })).toBe('everything, 0.1');
    expect(on(['6-7'], { do: 'round', amount: 0.1 }, 'edge')).toBe('one edge, 0.1');
    expect(on(['2'], { do: 'move', by: [0.5, 0, 0], turn: { around: [0, 1, 0], degrees: 15 }, size: { by: [0.8, 0.8, 0.8] } })).toBe('right, X 0.5, 15°, 80%');
    expect(on(['5'], { do: 'paint', color: '#ff0000' })).toBe('bottom, #ff0000');
    m.commit('Move', updateNode(m.scene, 'box', { position: [2, 0, 1.5] }));
    expect(detailOf(last(m))).toBe('X 2, Z 1.5');
  });

  it('P10-04 offers the values that a step set, and puts new ones in their place', () => {
    const m = making();
    m.commit('Add', addNode(m.scene, { id: 'ball', name: 'Ball', position: [1, 2, 3], shape: { type: 'sphere', color: '#00ff00' } }).scene);
    const fields = fieldsOf(last(m).op);
    expect(fields.map((f) => f.label)).toEqual(expect.arrayContaining(['Name', 'Position Y', 'Scale X', 'Colour']));
    const y = fields.find((f) => f.label === 'Position Y')!;
    m.commit('Moved', updateNode(m.scene, 'ball', { visible: false }));
    m.revise('Change', m.recipe.steps.map((s, i) => (i === 1 ? { ...s, op: withField(s.op, y.at, 9) } : s)));
    expect(m.scene.nodes[1]).toMatchObject({ position: [1, 9, 3], visible: false });
    // A thing of many parts offers only its own values, not those of every wheel.
    m.commit('Add car', addThing(m.scene, 'car', [0, 0, 0]).scene);
    expect(fieldsOf(last(m).op).filter((f) => f.label === 'Position X')).toHaveLength(1);
  });

  it('P10-01 knows which steps have to do with an object', () => {
    const m = making();
    m.commit('Add', addNode(m.scene, { id: 'ball', shape: { type: 'sphere' } }).scene);
    m.commit('Rule', { ...m.scene, interactions: [{ when: { event: 'click', node: 'ball' }, do: [{ action: 'hide', node: 'box' }] }] });
    m.commit('Move box', updateNode(m.scene, 'box', { position: [1, 0, 0] }));
    const about = (id: string) => m.recipe.steps.flatMap((s, i) => (isAbout(s, id) ? [i] : []));
    expect(about('ball')).toEqual([0, 1, 2]);
    expect(about('box')).toEqual([0, 2, 3]);
  });

  it('P10-14 says what each version has, where they differ', () => {
    const base = parseScene({ formatVersion: 1, nodes: [{ id: 'box', name: 'Box', shape: { type: 'box' } }] });
    const here = updateNode(base, 'box', { position: [2, 0, 0] }), there = updateNode(base, 'box', { visible: false, scale: [1, 3, 1] });
    const [item] = merging(base, here, there).items;
    expect(nameOfItem(item!, here, there)).toBe('Box');
    expect([valuesOfItem(item!, 'here', here, there), valuesOfItem(item!, 'there', here, there)]).toEqual(['Position X 2, Scale Y 1, Visible on', 'Position X 0, Scale Y 3, Visible off']);
    const gone = { ...base, nodes: [] };
    expect(valuesOfItem(merging(base, gone, there).items[0]!, 'here', gone, there)).toBe('Deleted');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addNode, duplicateNode, History, parseScene, removeNode, updateNode, type Scene } from '../src/index.ts';

const robot = () => parseScene(JSON.parse(readFileSync('apps/demo/public/scene.json', 'utf8')));
/** An edit is only safe if the result opens again. */
const valid = (scene: Scene) => expect(parseScene(JSON.parse(JSON.stringify(scene)))).toEqual(scene);

const family = () => {
  let s = parseScene({ formatVersion: 1, nodes: [] });
  let id: string;
  ({ scene: s, id } = addNode(s, { name: 'Group' }));
  const group = id;
  ({ scene: s, id } = addNode(s, { name: 'Box', parent: group, shape: { type: 'box' } }));
  const box = id;
  ({ scene: s, id } = addNode(s, { name: 'Ball', parent: box, shape: { type: 'sphere' } }));
  return { s, group, box, ball: id };
};

describe('edits', () => {
  it('adds nodes with defaults and free ids', () => {
    const { s } = family();
    expect(s.nodes.map((n) => n.id)).toEqual(['node-1', 'node-2', 'node-3']);
    expect(s.nodes[1]!.shape!.color).toBe('#cccccc');
    valid(s);
  });
  it('P2-20 removes everything that referred to a node, and nothing else', () => {
    const before = robot();
    const after = removeNode(before, 'robot');
    valid(after);
    expect(after.assets).toEqual([]);
    expect(JSON.stringify(after)).not.toContain('"robot"');
    expect(after.timelines.find((t) => t.id === 'stage-colour')).toBe(before.timelines.find((t) => t.id === 'stage-colour'));
    expect(after.interactions.some((i) => i.when.event === 'click' && i.when.node === 'stage')).toBe(true);
  });
  it('removes contents at any depth', () => {
    const { s, group } = family();
    expect(removeNode(s, group).nodes).toEqual([]);
  });
  it('duplicates contents under the copy', () => {
    const { s, group } = family();
    const { scene, id } = duplicateNode(s, group);
    valid(scene);
    expect(scene.nodes).toHaveLength(6);
    expect(new Set(scene.nodes.map((n) => n.id)).size).toBe(6);
    const box = scene.nodes.find((n) => n.parent === id)!;
    expect(scene.nodes.filter((n) => n.parent === box.id)).toHaveLength(1);
  });
  it('keeps the identity of nodes it did not touch', () => {
    const { s, box } = family();
    const next = updateNode(s, box, { position: [1, 2, 3] });
    expect(next.nodes.map((n, i) => n === s.nodes[i])).toEqual([true, false, true]);
    valid(next);
  });
});

describe('History', () => {
  it('undoes and redoes to the exact same scenes', () => {
    const { s, box } = family();
    const h = new History(s);
    const moved = updateNode(s, box, { position: [1, 0, 0] });
    h.commit('Move', moved);
    expect([h.undoLabel, h.redoLabel]).toEqual(['Move', null]);
    h.undo(); expect(h.scene).toBe(s); expect(h.redoLabel).toBe('Move');
    h.redo(); expect(h.scene).toBe(moved);
    expect(h.redo()).toBe(false);
  });
  it('joins edits with one merge key until sealed', () => {
    const { s, box } = family();
    const h = new History(s);
    for (const x of [1, 2, 3]) h.commit('Move', updateNode(h.scene, box, { position: [x, 0, 0] }), 'box.x');
    h.seal();
    h.commit('Move', updateNode(h.scene, box, { position: [4, 0, 0] }), 'box.x');
    h.undo(); expect(h.scene.nodes[1]!.position[0]).toBe(3);
    h.undo(); expect(h.scene).toBe(s);
  });
  it('drops the redo steps after a new edit, and forgets the oldest past the limit', () => {
    const { s, box } = family();
    const h = new History(s, 2);
    for (const x of [1, 2, 3]) h.commit('Move', updateNode(h.scene, box, { position: [x, 0, 0] }));
    h.undo(); h.commit('Hide', updateNode(h.scene, box, { visible: false }));
    expect(h.redoLabel).toBe(null);
    expect([h.undo(), h.undo(), h.undo()]).toEqual([true, true, false]);
  });
});

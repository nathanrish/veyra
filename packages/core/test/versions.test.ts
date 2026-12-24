import { describe as group, expect, it } from 'vitest';
import {
  addCamera, addCounter, addMovement, addNode, addThing, addTimeline, canJoin, centreOf, join, meshOf, parseScene, partsIn, removeNode, setKind, setReaction, setRole, updateCamera, updateCounter, updateNode, withDescendants, type Scene, type SceneEvent,
} from '../src/index.ts';
import { build, Making, MOST_VERSIONS, packRecipe, parseRecipe, same, shapeOp, spentIds, startWith, type Op, type Step } from '../src/recipe.ts';
import { broughtIn, deleteVersion, mergingWith, openOf, openVersion, renameVersion, startVersion, versionsOf, type Item, type Side } from '../src/versions.ts';

const RED = '#ff0000', BLUE = '#0000ff', GREEN = '#00ff00';
const BOX = { shape: { type: 'box' as const } };
const scene = (): Scene => parseScene({
  formatVersion: 1, nodes: [{ id: 'a', name: 'A', ...BOX }, { id: 'b', name: 'B', position: [2, 0, 0], ...BOX }, { id: 'c', name: 'C', position: [4, 0, 0], ...BOX }],
});
const node = (s: Scene, id: string) => s.nodes.find((n) => n.id === id)!;
const paint = (s: Scene, id: string, color: string): Scene => updateNode(s, id, { shape: { ...node(s, id).shape!, color } });
const move = (s: Scene, id: string, x: number): Scene => updateNode(s, id, { position: [x, 0, 0] });

/** Two versions, called here and there. The one called here is open at the end. */
function two(here: (m: Making) => void, there: (m: Making) => void, before: (m: Making) => void = () => {}): { m: Making; there: string } {
  const m = new Making(startWith(scene()));
  before(m);
  const mine = openOf(m.recipe).id;
  m.alter('new', startVersion(m.recipe, m.recipe.steps.length - 1, 'There'));
  const other = openOf(m.recipe).id;
  there(m);
  m.alter('open', openVersion(m.recipe, mine));
  here(m);
  return { m, there: other };
}
const doing = (...changes: ((s: Scene, spent: Set<string>) => Scene | Op)[]) => (m: Making) => {
  for (const change of changes) { const mark = m.commit('x', change(m.scene, spentIds(m.recipe))); if (mark) throw new Error(mark.text); }
};
const read = (m: Making) => parseRecipe(JSON.parse(JSON.stringify(packRecipe(m.recipe))))!;
function merge(m: Making, there: string, picks: Record<string, Side> = {}) {
  const { scene: merged, items, problem } = mergingWith(m.recipe, there, picks);
  expect(problem).toBeNull();
  expect(items.filter((i) => i.ask && !i.pick).map((i) => i.key)).toEqual([]);
  expect(m.commit('Merge', merged, null, (r) => broughtIn(r, there))).toBeNull();
  expect(same(m.scene, merged), 'the step gives the scene that was shown').toBe(true);
  parseScene(m.scene);
}
const lines = (items: readonly Item[]) => items.map((i) => `${i.key} ${i.by}${i.ask ? ' ask' : ''}`);

group('versions', () => {
  it('P10-12 a version begins at any step, and neither changes the other', () => {
    const m = new Making(startWith(scene()));
    doing((s) => move(s, 'a', 1), (s) => move(s, 'a', 2), (s) => move(s, 'a', 3))(m);
    const { steps } = m.recipe;
    m.alter('new', startVersion(m.recipe, 1, 'Second'));
    expect(node(m.scene, 'a').position[0]).toBe(1);
    expect(versionsOf(m.recipe).map((v) => [v.name, v.steps.length])).toEqual([['Original', 4], ['Second', 2]]);
    doing((s) => paint(s, 'a', RED))(m);
    expect(m.recipe.others![0]!.steps).toBe(steps);
    const second = m.recipe.steps, id = openOf(m.recipe).id;
    m.alter('open', openVersion(m.recipe, 'v1'));
    expect([node(m.scene, 'a').position[0], node(m.scene, 'a').shape!.color]).not.toContain(RED);
    m.revise('change', m.recipe.steps.filter((_, i) => i !== 1));
    expect(m.recipe.others![0]!.steps).toBe(second);
    m.alter('rename', renameVersion(m.recipe, id, 'Bold'));
    m.alter('rename', renameVersion(m.recipe, 'v1', 'Plain'));
    expect(versionsOf(m.recipe).map((v) => v.name)).toEqual(['Plain', 'Bold']);
  });

  it('P10-12 any version can be deleted but the last, and undo brings it back', () => {
    const { m, there } = two(doing((s) => move(s, 'a', 1)), doing((s) => paint(s, 'b', RED)));
    const before = m.recipe;
    m.alter('delete', deleteVersion(m.recipe, 'v1'));
    expect([openOf(m.recipe).id, m.recipe.others, m.recipe.agreed]).toEqual([there, undefined, undefined]);
    expect(node(m.scene, 'b').shape!.color).toBe(RED);
    expect(deleteVersion(m.recipe, there)).toBe(m.recipe);
    m.undo();
    expect(m.recipe).toBe(before);
    expect(node(m.scene, 'a').position[0]).toBe(1);
    let many = m.recipe;
    for (let i = 0; i < 20; i++) many = startVersion(many, 0, `${i}`);
    expect(versionsOf(many)).toHaveLength(MOST_VERSIONS);
  });

  it('P10-12 an id given out in one version is not given to something else in another', () => {
    const { m } = two(doing((s, spent) => addNode(s, BOX, spent).scene), doing((s, spent) => addNode(s, BOX, spent).scene));
    expect(m.scene.nodes.at(-1)!.id).toBe('node-2');
  });

  it('P10-14 what only one version changed is taken over, and what both changed waits for an answer', () => {
    const { m, there } = two(doing((s) => move(s, 'a', 9), (s) => paint(s, 'c', RED)), doing((s) => paint(s, 'b', BLUE), (s) => paint(s, 'c', GREEN), (s) => addNode(s, { id: 'd', ...BOX }).scene));
    const { items, scene: shown } = mergingWith(m.recipe, there);
    expect(lines(items)).toEqual(['nodes/a here', 'nodes/b there', 'nodes/c both ask', 'nodes/d there']);
    expect(node(shown, 'c').shape!.color).toBe(RED);
    const steps = m.recipe.steps.length, before = m.scene;
    merge(m, there, { 'nodes/c': 'there' });
    expect(m.recipe.steps).toHaveLength(steps + 1);
    expect([node(m.scene, 'a').position[0], node(m.scene, 'b').shape!.color, node(m.scene, 'c').shape!.color, m.scene.nodes.length]).toEqual([9, BLUE, GREEN, 4]);
    // Nothing is left to bring in, in this direction, and the other version now lacks only what is new here.
    expect(lines(mergingWith(m.recipe, there).items)).toEqual(['nodes/a here']);
    m.undo();
    expect(m.scene).toBe(before);
    expect(mergingWith(m.recipe, there).items).toHaveLength(4);
  });

  it('P10-14 what was kept at one merge is not asked again at the next, in either direction', () => {
    const { m, there } = two(doing((s) => paint(s, 'c', RED)), doing((s) => paint(s, 'c', GREEN)));
    merge(m, there, { 'nodes/c': 'here' });
    expect(lines(mergingWith(m.recipe, there).items)).toEqual(['nodes/c here']);
    m.alter('open', openVersion(m.recipe, there));
    doing((s) => move(s, 'a', 5))(m);
    expect(lines(mergingWith(m.recipe, 'v1').items)).toEqual(['nodes/a here', 'nodes/c there']);
  });

  it('P10-14 a third version knows what it shares with each of the others', () => {
    const { m, there } = two(doing((s) => move(s, 'a', 1)), doing((s) => move(s, 'b', 7)));
    m.alter('new', startVersion(m.recipe, m.recipe.steps.length - 1, 'Third'));
    doing((s) => paint(s, 'c', RED))(m);
    expect(lines(mergingWith(m.recipe, there).items)).toEqual(['nodes/a here', 'nodes/b there', 'nodes/c here']);
    expect(lines(mergingWith(m.recipe, 'v1').items)).toEqual(['nodes/c here']);
  });

  it('P10-14 changing an early step in one version counts as a change of that version only', () => {
    const { m, there } = two(() => {}, (x) => x.revise('taller', x.recipe.steps.map((s, i) => (i === 1 ? { ...s, op: { do: 'change', edits: [{ at: ['nodes', 'a', 'scale', '1'], to: 5 }] } } : s))), doing((s) => updateNode(s, 'a', { scale: [1, 2, 1] }), (s) => paint(s, 'b', RED)));
    expect(lines(mergingWith(m.recipe, there).items)).toEqual(['nodes/a there']);
    merge(m, there);
    expect(node(m.scene, 'a').scale[1]).toBe(5);
  });

  it('P10-14 a door is one thing with its parts', () => {
    const { m, there } = two(
      doing((s) => updateNode(s, s.nodes.find((n) => n.kind)!.id, { position: [1, 0, 1] })),
      doing((s) => paint(s, (s.nodes.find((n) => n.kind)!.kind as { leaf: string }).leaf, RED), (s) => ({ ...addNode(s, { id: 'shelf' }).scene }), (s) => addNode(s, { id: 'book', parent: 'shelf', ...BOX }).scene),
      doing((s, spent) => addThing(s, 'door', [0, 0, 3], spent).scene),
    );
    const { items } = mergingWith(m.recipe, there);
    expect(items.map((i) => [i.by, i.nodes.length > 1])).toEqual([['both', true], ['there', true]]);
  });

  it('P10-14 a shape made in the other version comes along, and later steps on it still hit after reopening', () => {
    const top = (s: Scene) => { const mesh = meshOf(node(s, 'a')); return partsIn(mesh, 'face').sort((x, y) => centreOf(mesh, Number(y))[1]! - centreOf(mesh, Number(x))[1]!)[0]!; };
    const pull = (s: Scene): Op => shapeOp(s, 'a', { mode: 'face', chosen: [top(s)] }, { do: 'extrude', amount: 0.5 });
    const { m, there } = two(doing((s) => move(s, 'b', 3)), doing(pull, pull));
    merge(m, there);
    doing(pull)(m);
    const again = build(read(m).steps);
    expect(again.filter((r) => r.mark)).toEqual([]);
    expect(JSON.stringify(again.at(-1)!.scene)).toBe(JSON.stringify(m.scene));
  });

  it('P10-15 deleting what the other version began to use is asked, and either answer gives a sound scene', () => {
    const rule = { when: { event: 'click' as const, node: 'b' }, do: [{ action: 'hide' as const, node: 'lamp' }] };
    const lamp = (s: Scene) => addNode(s, { id: 'lamp', light: { type: 'lamp' } }).scene;
    for (const deleter of ['here', 'there'] as const) {
      const remove = doing(() => ({ do: 'remove', list: 'nodes', id: 'lamp' })), use = doing((s) => setReaction(s, 0, rule as never), (s, spent) => addMovement(s, 'lamp', 'bob', spent).scene);
      for (const pick of ['here', 'there'] as const) {
        const { m, there } = deleter === 'here' ? two(remove, use, doing(lamp)) : two(use, remove, doing(lamp));
        const asks = mergingWith(m.recipe, there).items.filter((i) => i.ask);
        expect(asks.map((i) => i.key)).toEqual(['nodes/lamp']);
        merge(m, there, { 'nodes/lamp': pick });
        const left = pick !== deleter;
        expect([m.scene.nodes.some((n) => n.id === 'lamp'), m.scene.interactions.some((x) => 'node' in x.when)]).toEqual([left, left]);
      }
    }
  });

  it('P10-15 two objects put into each other, or a player that became a door, are one question', () => {
    const nested = two(doing((s) => updateNode(s, 'a', { parent: 'b' })), doing((s) => updateNode(s, 'b', { parent: 'a' })));
    const [ask] = mergingWith(nested.m.recipe, nested.there).items;
    expect([ask!.ask, ask!.nodes]).toEqual([true, ['a', 'b']]);
    merge(nested.m, nested.there, { [ask!.key]: 'there' });
    expect([node(nested.m.scene, 'a').parent, node(nested.m.scene, 'b').parent]).toEqual([null, 'a']);
    const played = two(doing((s) => setRole(s, 'a', 'player')), doing((s) => setKind(s, 'a', 'door') as Scene));
    const { items } = mergingWith(played.m.recipe, played.there);
    expect(items.map((i) => i.ask)).toEqual([true]);
    merge(played.m, played.there, { [items[0]!.key]: 'there' });
    expect([played.m.scene.player, node(played.m.scene, 'a').kind?.is]).toEqual([undefined, 'door']);
  });

  it('P10-15 two versions that are too much for one scene are not merged, and the reason is said', () => {
    const lamps = (n: number) => doing(...Array.from({ length: n }, () => (s: Scene, spent: Set<string>) => addNode(s, { light: { type: 'lamp' } }, spent).scene));
    const { m, there } = two(lamps(5), lamps(5));
    expect(mergingWith(m.recipe, there).problem).toBe('Together they do not fit in one scene: it has more than 8 lamps.');
  });

  it('P10-14 P10-15 300 random pairs merge into a sound scene that opens again, and merging twice changes nothing', { timeout: 60_000 }, () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const some = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)]!;
    const random = (m: Making): void => {
      const spent = spentIds(m.recipe), s = m.scene, id = s.nodes.length ? some(s.nodes).id : null;
      const step = (to: Scene | Op | string): void => { if (typeof to !== 'string') m.commit('x', to); };
      if (!id) return step(addNode(s, BOX, spent).scene);
      const plain = !node(s, id).light;
      const free = s.nodes.filter((n) => !withDescendants(s, id).has(n.id) && !n.light);
      const when: SceneEvent = { event: 'click', node: id };
      const choices: (() => void)[] = [
        () => step(updateNode(s, id, { position: [chance(), 0, 0] })), () => step(addNode(s, { ...BOX, parent: plain ? id : null }, spent).scene),
        () => step({ do: 'remove', list: 'nodes', id }), () => step(removeNode(s, id)), () => step(updateNode(s, id, { parent: free.length ? some(free).id : null })),
        () => step(addThing(s, some(['door', 'car', 'lamp', 'drawer', 'switch', 'fan', 'ball', 'cloth', 'glass']), [0, 0, 0], spent).scene), () => step(addCamera(s, { position: [1, 1, 1], target: [0, 0, 0], fov: 40 }, spent).scene),
        () => s.cameras.length && step({ do: 'remove', list: 'cameras', id: some(s.cameras).id }), () => s.cameras.length && step(updateCamera(s, some(s.cameras).id, { lookAt: id })),
        () => s.cameras.length && step({ ...s, journey: [...s.journey, { camera: some(s.cameras).id, arrive: { seconds: 0, ease: 'inOut' }, next: when }] }),
        () => step(addMovement(s, id, 'spin', spent).scene), () => step(addTimeline(s, spent).scene), () => s.timelines.length && step({ do: 'remove', list: 'timelines', id: some(s.timelines).id }),
        () => step(addCounter(s, spent).scene), () => s.counters.length && step(updateCounter(s, some(s.counters).id, { start: Math.floor(chance() * 9) })), () => s.counters.length && step({ do: 'remove', list: 'counters', id: some(s.counters).id }),
        () => step(setReaction(s, s.interactions.length, { when, do: s.counters.length ? [{ action: 'count', counter: some(s.counters).id, by: 1 }] : [{ action: 'hide', node: some(s.nodes).id }] })),
        () => s.interactions.length && step(setReaction(s, Math.floor(chance() * s.interactions.length), null)),
        () => plain && step(setRole(s, id, some(['player', 'solid', 'none']))), () => plain && s.player?.node !== id && step(setKind(s, id, some(['door', 'drawer', 'ball', 'glass', null]), spent)),
        () => { const [on, to] = [s.nodes.filter((n) => n.kind?.is === 'switch'), s.nodes.filter(canJoin)]; if (on.length && to.length) step(join(s, some(on).id, [some(to).id])); },
        () => step({ ...s, background: some([RED, BLUE, GREEN]) }),
        () => m.recipe.steps.length > 2 && m.revise('drop', m.recipe.steps.filter((_, i) => i !== m.recipe.steps.length - 2)),
      ];
      some(choices)();
    };
    const many = (n: number) => (m: Making) => { for (let i = 0; i < n; i++) random(m); };
    let asked = 0, merged = 0;
    for (let i = 0; i < 300; i++) {
      const { m, there } = two(many(6), many(6), many(6));
      const picks: Record<string, Side> = {};
      let result = mergingWith(m.recipe, there);
      for (let open; (open = result.items.find((x) => x.ask && !x.pick)); result = mergingWith(m.recipe, there, picks)) { picks[open.key] = some(['here', 'there']); asked++; }
      if (result.problem) { expect(result.problem).toMatch(/more than/); continue; }
      merged++;
      const before = m.scene;
      merge(m, there, picks);
      // What only this version changed stays as it is, unless it stands in something that was deleted by choice.
      const inside = (n: string | null): boolean => !!n && (result.items.some((x) => x.pick === 'there' && x.nodes.includes(n)) || inside(node(before, n)?.parent ?? null));
      for (const x of result.items.filter((x) => x.by === 'here' && !x.ask)) for (const n of x.nodes) if (node(m.scene, n) || !inside(n)) expect(node(m.scene, n)?.position).toEqual(node(before, n)?.position);
      const after = m.scene, twice = mergingWith(m.recipe, there);
      expect(twice.items.filter((x) => x.by !== 'here' || x.ask)).toEqual([]);
      expect(same(twice.scene, after)).toBe(true);
      const again = read(m);
      expect(JSON.stringify(build(again.steps).at(-1)!.scene)).toBe(JSON.stringify(after));
      expect(lines(mergingWith(again, there).items)).toEqual(lines(twice.items));
    }
    expect(merged).toBeGreaterThan(280);
    expect(asked).toBeGreaterThan(100);
  });

  it('P10-21 1,000 steps and ten versions stay under 5 MB, and read back the same', () => {
    const m = new Making(startWith(scene()));
    for (let i = 0; i < 910; i++) m.commit('Move A', updateNode(m.scene, 'a', { position: [i + 1, i / 2, 0], rotation: [0, i, 0] }));
    for (let v = 0; v < 9; v++) {
      m.alter('new', startVersion(m.recipe, m.recipe.steps.length - 1, `Version ${v}`));
      for (let i = 0; i < 10; i++) m.commit('Move B', updateNode(m.scene, 'b', { position: [i + 1, v, 0], rotation: [0, i, 0] }));
    }
    expect(new Set(versionsOf(m.recipe).flatMap((v): readonly Step[] => v.steps)).size).toBe(1001);
    const text = JSON.stringify(packRecipe(m.recipe));
    expect(text.length).toBeLessThan(5e6 / 10);
    const again = parseRecipe(JSON.parse(text))!;
    expect(versionsOf(again).map((v) => [v.id, v.name, v.steps.length])).toEqual(versionsOf(m.recipe).map((v) => [v.id, v.name, v.steps.length]));
    expect(JSON.stringify(packRecipe(again))).toBe(text);
    expect(same(build(versionsOf(again)[4]!.steps).at(-1)!.scene, build(versionsOf(m.recipe)[4]!.steps).at(-1)!.scene)).toBe(true);
    m.fold(900);
    expect(same(m.scene, build(versionsOf(again)[9]!.steps).at(-1)!.scene)).toBe(true);
    expect(parseRecipe(JSON.parse(JSON.stringify(packRecipe(m.recipe))))).not.toBeNull();
  });

  it('P10-20 damaged versions are not used', () => {
    const { m } = two(doing((s) => move(s, 'a', 1)), doing((s) => move(s, 'a', 2)));
    const bad = (change: (r: any) => void) => { const r = JSON.parse(JSON.stringify(packRecipe(m.recipe))); change(r); return parseRecipe(r); };
    expect(bad(() => {})).not.toBeNull();
    expect(bad((r) => { r.others[0].steps[0] = [0, 99]; })).toBeNull();
    expect(bad((r) => { r.others[0].steps[0] = [-1, 1]; })).toBeNull();
    expect(bad((r) => { r.others[0].steps.shift(); })).toBeNull();
    expect(bad((r) => { r.others[0].id = r.open.id; })).toBeNull();
    expect(bad((r) => { r.agreed[0].of = ['v1', 'v99']; })).toBeNull();
    expect(bad((r) => { r.others = Array(12).fill(r.others[0]); })).toBeNull();
  });
});

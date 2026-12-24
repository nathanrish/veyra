import { describe, expect, it } from 'vitest';
import { addThing, countLamps, duplicateNode, hasKinds, parseScene, removeNode, setKind, thingOf, updateNode, usesPhysics, type Kind, type Scene } from '../src/index.ts';

const empty = () => parseScene({ formatVersion: 1, nodes: [] });
/** An edit is only safe if the result opens again. */
const valid = (scene: Scene) => expect(parseScene(JSON.parse(JSON.stringify(scene)))).toEqual(scene);
const kindOf = (scene: Scene, id: string) => scene.nodes.find((n) => n.id === id)!.kind;
const refusal = (node: object, more: object[] = []) => { try { parseScene({ formatVersion: 1, nodes: [{ id: 'a', ...node }, ...more] }); return ''; } catch (e) { return (e as Error).message; } };

describe('ready-made things', () => {
  it('P9-01 can be added again and again, each with its own parts and name', () => {
    let scene = empty();
    for (const is of ['door', 'car', 'lamp', 'door', 'car', 'lamp'] as const) scene = addThing(scene, is, [1, 0, 2]).scene;
    valid(scene);
    expect(scene.nodes.filter((n) => n.kind).map((n) => n.name)).toEqual(['Door', 'Car', 'Floor lamp', 'Door 2', 'Car 2', 'Floor lamp 2']);
    expect(countLamps(scene.nodes)).toBe(2);
    expect(JSON.stringify(scene).length).toBeLessThan(90_000);
    for (const n of scene.nodes) if (n.kind?.is === 'car') for (const w of n.kind.wheels) expect(thingOf(scene, w)!.id).toBe(n.id);
  });
  it('P9-06 a copy works its own parts, and losing a part it needs makes it an object again', () => {
    let { scene, id } = addThing(empty(), 'door', [0, 0, 0]);
    const copy = duplicateNode(scene, id);
    valid(copy.scene);
    const leaf = (kindOf(copy.scene, copy.id) as Extract<Kind, { is: 'door' }>).leaf!;
    expect(thingOf(copy.scene, leaf)!.id).toBe(copy.id);
    const without = removeNode(copy.scene, leaf);
    valid(without);
    expect(kindOf(without, copy.id)).toBeUndefined();
    expect(kindOf(without, id)).toBeDefined();

    ({ scene, id } = addThing(empty(), 'car', [0, 0, 0]));
    const { wheels } = kindOf(scene, id) as Extract<Kind, { is: 'car' }>;
    const three = removeNode(scene, wheels[0]!);
    valid(three);
    expect(kindOf(three, id)).toMatchObject({ is: 'car', wheels: wheels.slice(1) });
    const two = removeNode(three, wheels[1]!);
    valid(two);
    expect(kindOf(two, id)).toBeUndefined();
  });
});

describe('the kind of a thing', () => {
  it('P9-06 can be changed and taken away, with the reactions only it could have', () => {
    const scene = parseScene({
      formatVersion: 1, nodes: [{ id: 'slab', shape: { type: 'box' } }, { id: 'cart' }, ...[1, 2, 3].map((i) => ({ id: `w${i}`, name: `Wheel ${i}`, parent: 'cart', shape: { type: 'cylinder' } }))],
      counters: [{ id: 'c', name: 'Opened' }], interactions: [{ when: { event: 'open', node: 'slab' }, do: [{ action: 'count', counter: 'c', by: 1 }] }],
    });
    const door = setKind(scene, 'slab', 'door') as Scene;
    valid(door);
    expect(kindOf(door, 'slab')).toEqual({ is: 'door', hinge: 'left', widest: 90 });
    const plain = setKind(updateNode(door, 'slab', {}), 'slab', null) as Scene;
    expect(kindOf(plain, 'slab')).toBeUndefined();
    expect(plain.interactions).toEqual([]);
    const car = setKind(scene, 'cart', 'car') as Scene;
    valid(car);
    expect(kindOf(car, 'cart')).toMatchObject({ wheels: ['w1', 'w2', 'w3'] });
    const lamp = setKind(scene, 'slab', 'lamp') as Scene;
    valid(lamp);
    expect(countLamps(lamp.nodes)).toBe(1);
  });
  it('P9-06 says why something cannot be made into a kind', () => {
    const scene = parseScene({ formatVersion: 1, nodes: [{ id: 'g' }, { id: 'b', shape: { type: 'box' } }, ...Array.from({ length: 8 }, (_, i) => ({ id: `l${i}`, light: { type: 'lamp' } }))] });
    expect(setKind(scene, 'g', 'door')).toMatch(/something that swings/);
    expect(setKind(scene, 'b', 'car')).toMatch(/at least 3 parts/);
    expect(setKind(scene, 'b', 'lamp')).toMatch(/up to 8 lamps/);
  });
  it('P9-25 a made-up or damaged one is refused, and says where', () => {
    expect(refusal({ kind: { is: 'rocket' } })).toMatch(/nodes\.0\.kind/);
    expect(refusal({ kind: { is: 'door', script: 'alert(1)' } })).toMatch(/nodes\.0\.kind/);
    expect(refusal({ kind: { is: 'door', widest: Infinity } })).toMatch(/nodes\.0\.kind\.widest/);
    expect(refusal({ kind: { is: 'door', widest: 111 } })).toMatch(/nodes\.0\.kind\.widest/);
    expect(refusal({ kind: { is: 'door', leaf: 'gone' } })).toMatch(/door "a" is missing its part "gone"/);
    expect(refusal({ kind: { is: 'door', leaf: '<script>' } })).toMatch(/nodes\.0\.kind\.leaf/);
    expect(refusal({ kind: { is: 'car', wheels: ['b', 'c'] } }, [{ id: 'b' }, { id: 'c' }])).toMatch(/nodes\.0\.kind\.wheels/);
    expect(refusal({ kind: { is: 'car', wheels: ['b', 'b', 'c'] } }, [{ id: 'b' }, { id: 'c' }])).toMatch(/uses a wheel twice/);
    expect(refusal({ light: { type: 'lamp' }, kind: { is: 'lamp' } })).toMatch(/light "a" cannot be a lamp/);
  });
  it('P9-24 only a car needs physics, and only kinds need their code', () => {
    const has = (is: 'door' | 'car' | 'lamp') => addThing(empty(), is, [0, 0, 0]).scene;
    expect([hasKinds(empty()), hasKinds(has('door'))]).toEqual([false, true]);
    expect([usesPhysics(has('door')), usesPhysics(has('lamp')), usesPhysics(has('car'))]).toEqual([false, false, true]);
  });
});

import { describe, expect, it } from 'vitest';
import { addThing, canPlay, countLamps, duplicateNode, happensTo, hasKinds, join, nearestToJoin, parseScene, partsOfKind, removeNode, setKind, thingOf, updateNode, usesPhysics, type Kind, type Scene } from '../src/index.ts';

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
  it('P9-20 P9-21 P9-22 the other ready-made things open again, and copy with parts of their own', () => {
    let scene = empty();
    for (const is of ['drawer', 'switch', 'fan', 'ball', 'cloth', 'glass'] as const) {
      const made = addThing(scene, is, [0, 0, 0]), copy = duplicateNode(made.scene, made.id);
      valid(copy.scene);
      const [first, second] = [made.id, copy.id].map((id) => partsOfKind(kindOf(copy.scene, id)));
      expect(second).toHaveLength(first!.length);
      expect(second!.some((part) => first!.includes(part))).toBe(false);
      scene = copy.scene;
    }
  });
  it('P9-20 a chest keeps the drawers that are left, and is an object without any', () => {
    const { scene, id } = addThing(empty(), 'drawer', [0, 0, 0]);
    const [a, b, c] = partsOfKind(kindOf(scene, id)) as [string, string, string];
    const two = removeNode(scene, b);
    valid(two);
    expect(partsOfKind(kindOf(two, id))).toEqual([a, c]);
    expect(kindOf(removeNode(removeNode(two, a), c), id)).toBeUndefined();
  });
});

describe('switches', () => {
  it('P9-20 take the nearest thing that is free, lamps and fans before doors', () => {
    let scene = empty();
    const add = (is: 'door' | 'lamp' | 'fan' | 'switch' | 'ball', x: number) => { const made = addThing(scene, is, [x, 0, 0]); scene = made.scene; return made.id; };
    const door = add('door', 1), lamp = add('lamp', 5), fan = add('fan', 8), one = add('switch', 0);
    add('ball', 0.5);
    for (const wanted of [lamp, fan, door]) {
      const next = nearestToJoin(scene, one)!.id;
      expect(next).toBe(wanted);
      scene = join(scene, one, [...partsOfKind(kindOf(scene, one)).slice(1), next]);
    }
    expect(nearestToJoin(scene, one)).toBeNull();
    valid(scene);
    const less = removeNode(scene, lamp);
    valid(less);
    expect(kindOf(less, one)).toMatchObject({ is: 'switch', works: [fan, door] });
    const lever = partsOfKind(kindOf(less, one))[0]!, without = removeNode(less, lever);
    valid(without);
    expect(kindOf(without, one)).toEqual({ is: 'switch', works: [fan, door] });
  });
  it('P9-20 a copy of a switch works the same things', () => {
    const lamp = addThing(empty(), 'lamp', [0, 0, 0]), { scene, id } = addThing(lamp.scene, 'switch', [1, 0, 0]);
    const copy = duplicateNode(join(scene, id, [lamp.id]), id);
    valid(copy.scene);
    expect(kindOf(copy.scene, copy.id)).toMatchObject({ works: [lamp.id] });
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
  it('P9-20 P9-21 P9-22 finds the parts of the other kinds by their names', () => {
    const scene = parseScene({
      formatVersion: 1,
      nodes: [
        { id: 'desk' }, { id: 'd1', name: 'Drawer 1', parent: 'desk', shape: { type: 'box' } }, { id: 'h', name: 'Drawer handle', parent: 'd1', shape: { type: 'box' } }, { id: 'd2', name: 'Drawer 2', parent: 'desk', shape: { type: 'box' } },
        { id: 'mill' }, { id: 'hub', name: 'Hub', parent: 'mill' }, { id: 'b1', name: 'Blade 1', parent: 'hub', shape: { type: 'box' } }, { id: 'b2', name: 'Blade 2', parent: 'hub', shape: { type: 'box' } },
        { id: 'frame' }, { id: 'pane', name: 'Glass', parent: 'frame', shape: { type: 'plane' } }, { id: 'rag', name: 'Red curtain', parent: 'frame', shape: { type: 'plane' } }, { id: 'ball', shape: { type: 'sphere' } },
      ],
    });
    const made = (id: string, is: Kind['is']) => { const next = setKind(scene, id, is) as Scene; valid(next); return kindOf(next, id); };
    expect(made('desk', 'drawer')).toMatchObject({ drawers: ['d1', 'd2'] });
    expect(made('mill', 'fan')).toMatchObject({ blades: 'hub' });
    expect(made('frame', 'glass')).toMatchObject({ pane: 'pane' });
    expect(made('frame', 'cloth')).toMatchObject({ sheet: 'rag' });
    expect(made('ball', 'ball')).toEqual({ is: 'ball', bounce: 0.7 });
    expect(setKind(scene, 'frame', 'drawer')).toMatch(/"drawer" in its name/);
    expect(setKind(scene, 'desk', 'fan')).toMatch(/"Blades"/);
    expect(setKind(scene, 'frame', 'ball')).toMatch(/needs a shape/);
    expect(setKind(scene, 'desk', 'cloth')).toMatch(/something that hangs/);
    expect(setKind(scene, 'desk', 'glass')).toMatch(/something that breaks/);
    expect(setKind(scene, 'ball', 'character')).toMatch(/model with a skeleton/);
  });
  it('P9-22 what only glass does goes when it is no longer glass', () => {
    const breaks = [{ when: { event: 'break', node: 'g' }, do: [{ action: 'count', counter: 'c', by: 1 }] }];
    const scene = parseScene({ formatVersion: 1, nodes: [{ id: 'g', shape: { type: 'box' }, kind: { is: 'glass' } }], counters: [{ id: 'c', name: 'Broken' }], interactions: breaks });
    expect((setKind(scene, 'g', 'door') as Scene).interactions).toEqual([]);
    expect([happensTo(kindOf(scene, 'g'), 'break'), happensTo(kindOf(scene, 'g'), 'open'), happensTo({ is: 'drawer', drawers: [], front: 'front', reach: 1 }, 'open')]).toEqual([true, false, true]);
    expect([canPlay(undefined), canPlay({ is: 'character' }), canPlay({ is: 'ball', bounce: 1 })]).toEqual([true, true, false]);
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
    expect(refusal({ kind: { is: 'fan', axle: 'w' } })).toMatch(/nodes\.0\.kind\.axle/);
    expect(refusal({ kind: { is: 'fan', speed: 1e9 } })).toMatch(/nodes\.0\.kind\.speed/);
    expect(refusal({ kind: { is: 'ball', bounce: 2 } })).toMatch(/nodes\.0\.kind\.bounce/);
    expect(refusal({ kind: { is: 'cloth', wind: -1 } })).toMatch(/nodes\.0\.kind\.wind/);
    expect(refusal({ kind: { is: 'glass', pane: 'gone' } })).toMatch(/glass "a" is missing its part "gone"/);
    expect(refusal({ kind: { is: 'switch', works: ['gone'] } })).toMatch(/switch "a" is missing its part "gone"/);
    expect(refusal({ kind: { is: 'switch', works: Array(17).fill('a') } })).toMatch(/nodes\.0\.kind\.works/);
    expect(refusal({ shape: { type: 'box' }, kind: { is: 'character' } })).toMatch(/character "a" needs a model/);
    expect(refusal({ light: { type: 'lamp' }, kind: { is: 'lamp' } })).toMatch(/light "a" cannot be a lamp/);
  });
  it('P9-24 only what moves by itself needs physics, and only kinds need their code', () => {
    const has = (is: Exclude<Kind['is'], 'character'>) => addThing(empty(), is, [0, 0, 0]).scene;
    expect([hasKinds(empty()), hasKinds(has('door'))]).toEqual([false, true]);
    expect([usesPhysics(has('door')), usesPhysics(has('lamp')), usesPhysics(has('car'))]).toEqual([false, false, true]);
    expect([usesPhysics(has('ball')), usesPhysics(has('glass')), usesPhysics(has('cloth')), usesPhysics(has('fan'))]).toEqual([true, true, false, false]);
  });
});

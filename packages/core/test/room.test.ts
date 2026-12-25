import { describe, expect, it } from 'vitest';
import { addThing, parseScene, type Scene } from '../src/index.ts';
import { asGuest, canHaveGone, changeBetween, changed, figureOf, Flood, isOfRoom, LONGEST_NAME, nameIn, saidByGuest, withGuests } from '../src/room.ts';

const game = parseScene({
  formatVersion: 1, name: 'Game', background: '#102030', player: { node: 'hero' }, counters: [{ id: 'coins', name: 'Coins' }],
  nodes: [
    { id: 'floor', shape: { type: 'box' }, body: 'solid' }, { id: 'hero', position: [0, 1, 0], shape: { type: 'sphere' } }, { id: 'eye', parent: 'hero', shape: { type: 'sphere' } },
    { id: 'coin', shape: { type: 'cylinder' } }, { id: 'crate', shape: { type: 'box' }, body: 'falling' },
  ],
  interactions: [{ when: { event: 'touch', node: 'coin' }, do: [{ action: 'hide', node: 'coin' }, { action: 'count', counter: 'coins', by: 1 }] }],
});
const wire = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

describe('a scene with guests in it', () => {
  it('P13-01 gives every guest a figure of their own, copied from the player or made for a scene without one', () => {
    const mine = asGuest(game, 2, [1, 3]);
    expect(mine.player).toEqual({ ...game.player, node: figureOf(2) });
    expect(mine.nodes.filter((n) => n.parent === figureOf(2)).map((n) => n.shape?.type)).toEqual(['sphere']);
    for (const g of [1, 2, 3]) expect(mine.nodes.some((n) => n.id === figureOf(g))).toBe(true);
    const places = [1, 2, 3].map((g) => mine.nodes.find((n) => n.id === figureOf(g))!.position);
    expect(Math.hypot(places[0]![0] - places[1]![0], places[0]![2] - places[1]![2])).toBeGreaterThan(0.9);
    const still = asGuest(parseScene({ formatVersion: 1, nodes: [{ id: 'box', shape: { type: 'box' } }] }), 1, [], -0.5);
    expect(still.player?.node).toBe(figureOf(1));
    expect(still.nodes.find((n) => n.id === 'box')!.body).toBe('solid');
    expect(still.nodes.find((n) => n.id === 'room-ground')).toMatchObject({ body: 'solid', shape: { opacity: 0 } });
    // Each is a scene like any other.
    for (const s of [mine, still, withGuests(game, [1, 8])]) expect(() => parseScene(wire({ ...s, interactions: [] }))).not.toThrow();
  });

  it('P13-09 leaves what opens, falls and counts to the author', () => {
    let scene: Scene = game;
    for (const is of ['door', 'lamp', 'car', 'ball', 'drawer', 'glass', 'fan'] as const) scene = addThing(scene, is, [5, 0, 5]).scene;
    const mine = asGuest(scene, 1, []);
    expect(new Set(mine.nodes.flatMap((n) => (n.kind ? [n.kind.is] : [])))).toEqual(new Set(['lamp', 'fan']));
    expect(mine.nodes.some((n) => n.body === 'falling')).toBe(false);
    expect(mine.nodes.find((n) => n.name === 'Leaf')!.body).toBe('solid');
    expect(mine.interactions).toEqual([{ when: { event: 'touch', node: 'coin' }, do: [] }]);
    expect(withGuests(scene, [])).toBe(scene);
    expect(withGuests(scene, [1]).nodes.filter((n) => isOfRoom(n.id)).map((n) => n.body)).toEqual(['solid', undefined]);
  });

  it('P13-05 a change is told in a few words, and gives the same scene', () => {
    const crate = game.nodes[4]!, moved: Scene = { ...game, background: '#ffffff', nodes: [game.nodes[0]!, { ...crate, position: [1, 2, 3] }, ...game.nodes.slice(1, 3), { ...crate, id: 'new' }] };
    const change = changeBetween(game, moved)!;
    expect(change).toMatchObject({ set: { background: '#ffffff' }, gone: ['coin'], nodes: [{ id: 'crate' }, { id: 'new' }] });
    const without = { ...moved, interactions: [] }, there = changed(game, wire(changeBetween(game, without)!));
    expect(there).toEqual(without);
    expect(there.nodes[0]).toBe(game.nodes[0]);
    expect(there.counters).toBe(game.counters);
    const { player: _, ...film } = without;
    expect(changed(there, wire(changeBetween(there, film as Scene)!))).toEqual(film);
    expect(changeBetween(game, wire(game))).toBeNull();
  });

  it('P13-16 a change that would make a bad scene is refused', () => {
    expect(() => changed(game, { gone: ['hero'] })).toThrow();
    expect(() => changed(game, { nodes: [{ ...game.nodes[0]!, shape: { ...game.nodes[0]!.shape!, color: 'url(https://example.com)' } }] })).toThrow();
    expect(() => changed(game, { set: { assets: [{ id: 'a', file: 'https://example.com/a.glb' }] } })).toThrow();
  });
});

describe('what a guest says', () => {
  it('P13-15 only movement, touches and names are understood', () => {
    const good = [{ say: 'at', n: 1, at: [0, 1, 2], facing: 0.5 }, { say: 'did', event: { event: 'touch', node: 'coin' } }, { say: 'use', node: 'door' }, { say: 'here' }, { say: 'bye' }, { say: 'hello', name: 'Ann' }, { say: 'need', file: 'a.glb' }];
    for (const words of good) expect(saidByGuest(JSON.stringify(words))).toEqual(words);
    const bad = [{ say: 'scene', change: {} }, { say: 'at', n: 1, at: [0, null, 2], facing: 0 }, { say: 'at', n: 1, at: [0, 1e9, 2], facing: 0 }, { say: 'did', event: { event: 'win' } }, { say: 'did' }, { say: 'use', node: '<b>' }, null, 3, []];
    for (const words of bad) expect(saidByGuest(JSON.stringify(words))).toBeNull();
    expect(saidByGuest(JSON.stringify({ say: 'hello', name: 'x'.repeat(5_000_000) }))).toBeNull();
    expect(saidByGuest(new ArrayBuffer(8))).toBeNull();
    expect(saidByGuest('{')).toBeNull();
    // Nothing else comes along with it.
    expect(saidByGuest('{"say":"use","node":"door","as":2}')).toEqual({ say: 'use', node: 'door' });
  });

  it('P13-15 a leap and a flood are noticed', () => {
    expect(canHaveGone([0, 0, 0], [0.4, 0, 0], 0.1, 4)).toBe(true);
    expect(canHaveGone([0, 0, 0], [100, 0, 0], 0.1, 4)).toBe(false);
    expect(canHaveGone([0, 0, 0], [0, 100, 0], 0.1, 4)).toBe(false);
    expect(canHaveGone([0, 0, 0], [0, -30, 0], 1, 4)).toBe(true);
    const flood = new Flood();
    expect(Array.from({ length: 100 }, (_, i) => flood.over(i * 10)).some(Boolean)).toBe(false);
    const other = new Flood();
    expect(Array.from({ length: 1000 }, (_, i) => other.over(i)).some(Boolean)).toBe(true);
  });

  it('P13-18 names become short plain text', () => {
    expect(nameIn('  Ann \n Lee ', 'Guest 1')).toBe('Ann Lee');
    expect(nameIn('<b>Ann</b>', 'Guest 1')).toBe('<b>Ann</b>'); // Shown as text, never as markup.
    expect([...nameIn('é'.repeat(500), 'Guest 1')]).toHaveLength(LONGEST_NAME);
    expect(nameIn('\u202Eevil\u200B', 'Guest 1')).toBe('evil');
    for (const none of ['', '   ', '\u200B', undefined, 7]) expect(nameIn(none, 'Guest 3')).toBe('Guest 3');
  });
});

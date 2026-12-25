import { describe, expect, it } from 'vitest';
import { edgesOf, faultOf, parseScene, withDescendants, type Scene } from '../src/index.ts';
import { Making, parseRecipe, same, shapeOp, startWith } from '../src/recipe.ts';
import { atPace, CLEARLY, colourDistance, contrastOf, HABITS, inWords, learn, lookOf, nameOfColour, parseStyle, READABLE, styled, type HabitName, type Look, type Style } from '../src/style.ts';
import { bevel, meshFor } from '../src/mesh.ts';

const random = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SAND = '#d9b98a', BRICK = '#a8503a', INK = '#25313f';
const near = (hex: string, rnd: () => number) => `#${[1, 3, 5].map((i) => Math.min(255, Math.max(0, parseInt(hex.slice(i, i + 2), 16) + Math.round((rnd() - 0.5) * 10))).toString(16).padStart(2, '0')).join('')}`;

/** One of several scenes by the same hand: warm sun from the left, rough, slightly rounded, slow. */
function byHand(seed: number, change: object = {}): Scene {
  const rnd = random(seed * 7919), soft = bevel(meshFor('box'), edgesOf(meshFor('box')), 0.05, true).mesh;
  return parseScene({
    formatVersion: 1, name: `Secret ${seed}`, background: near('#f1e6d2', rnd), camera: { position: [0, 2, 6], target: [0, 0, 0], fov: 30 + rnd() * 2 },
    nodes: [
      { id: 'sky', light: { type: 'ambient', color: '#fff4e0', ground: '#caa97e', intensity: 1.2 } },
      { id: 'sun', name: 'Sun', position: [-5 - rnd(), 4, 3], light: { type: 'sun', color: '#ffdca8', intensity: 2.8 + rnd() * 0.2 } },
      { id: 'floor', name: 'Hidden floor', scale: [20, 0.2, 20], shape: { type: 'box', color: near(SAND, rnd), roughness: 0.9, mesh: soft } },
      ...[BRICK, INK, SAND].map((c, i) => ({ id: `box-${i}`, position: [i * 2, 1, 0], shape: { type: 'box', color: near(c, rnd), roughness: 0.85 + rnd() * 0.1, mesh: soft } })),
    ],
    timelines: [{ id: 't', duration: 6, tracks: [{ node: 'box-0', property: 'position.y', keys: [{ t: 0, v: 1 }, { t: 2.8 + rnd() * 0.4, v: 2 }, { t: 6, v: 1 }] }] }],
    ...change,
  });
}
const mine = (n = 5) => Array.from({ length: n }, (_, i) => byHand(i + 1));
const STYLE = learn(mine());

const TYPES = ['box', 'sphere', 'cylinder'] as const;
/** A scene of any kind, with a game, an animation and a journey in it. */
function anyScene(seed: number): Scene {
  const rnd = random(seed * 104729 + 3), some = () => `#${Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0')}`, by = (n: number) => (rnd() - 0.5) * n;
  const shapes = Array.from({ length: 3 + Math.floor(rnd() * 9) }, (_, i) => ({
    id: `n${i}`, name: `Thing ${i}`, position: [by(8), rnd() * 3, by(8)], rotation: [0, by(180), 0], scale: [0.2 + rnd() * 3, 0.2 + rnd() * 2, 0.2 + rnd() * 3],
    shape: { type: TYPES[Math.floor(rnd() * 3)], color: some(), roughness: rnd(), metalness: rnd() > 0.8 ? 1 : 0, glow: rnd() > 0.9 ? 1 : 0 },
    ...(rnd() > 0.7 ? { body: 'solid' } : {}), ...(i > 1 && rnd() > 0.7 ? { parent: 'n0' } : {}),
  }));
  return parseScene({
    formatVersion: 1, background: some(), camera: { position: [by(4), 3, 7], target: [0, 1, 0], fov: 20 + rnd() * 50 },
    cameras: [{ id: 'c', position: [4, 2, 4], target: [0, 0, 0], fov: 50 }],
    journey: [{ camera: 'c', arrive: { seconds: 0 }, next: { event: 'tap' } }, { camera: 'c', arrive: { seconds: 1 }, next: { event: 'after', seconds: 2 } }],
    nodes: [{ id: 'sky', light: { type: 'ambient', intensity: 1 } }, { id: 'sun', position: [3, 6, 4], light: { type: 'sun', intensity: 2 } }, ...shapes],
    timelines: [{ id: 't', duration: 3, tracks: [{ node: 'n0', property: 'color', keys: [{ t: 0, v: some() }, { t: 1, v: some() }] }, { node: 'n1', property: 'position.x', keys: [{ t: 0, v: 0 }, { t: 3, v: 2 }] }] }],
    counters: [{ id: 'points', name: 'Points' }],
    interactions: [{ when: { event: 'click', node: 'n0' }, do: [{ action: 'count', counter: 'points', by: 1 }] }],
    ...(rnd() > 0.5 ? { player: { node: 'n1' } } : {}),
  });
}
const scenes = Array.from({ length: 50 }, (_, i) => anyScene(i + 1));
const AMOUNTS = [0.3, 0.5, 1];
const things = (s: Scene) => s.nodes.filter((n) => n.shape);

describe('learning a style', () => {
  it('P12-01 P12-02 five scenes with the same recipe give its habits in words, with how many have it', () => {
    const { habits } = STYLE, said = (name: HabitName) => inWords(name, habits[name]);
    expect(said('light')).toEqual({ habit: 'Clear warm light from the left', evidence: 'In 5 of 5 scenes' });
    expect(said('surface')).toEqual({ habit: 'Rough surfaces', evidence: 'In 5 of 5 scenes' });
    expect(said('edges')).toEqual({ habit: 'Slightly rounded edges', evidence: 'In 5 of 5 scenes' });
    expect(said('pace').habit).toMatch(/^Slow moves, about (2\.\d|3(\.\d)?) s each$/);
    expect(said('pace').evidence).toBe('In 5 of 5 scenes');
    expect(said('lens').habit).toMatch(/^A normal lens, 3\d°$/);
    expect(habits.colours.value).toHaveLength(3);
    for (const c of [SAND, BRICK, INK]) expect(Math.min(...habits.colours.value!.map((v) => colourDistance(v, c)))).toBeLessThan(0.05);
    expect(said('colours').evidence).toBe('In 5 of 5 scenes');
    expect(() => learn(mine(2))).toThrow('at least 3');
  });

  it('P12-02 three scenes with three different lights have no habit for light', () => {
    const lit = [[-5, 4, 3], [5, 4, 3], [0, 3, -6]].map((position, i) => { const s = byHand(i + 1); return { ...s, nodes: s.nodes.map((n) => (n.id === 'sun' ? { ...n, position: position as [number, number, number] } : n)) }; });
    const { habits } = learn(lit);
    expect(habits.light.value).toBeNull();
    expect(inWords('light', habits.light)).toEqual({ habit: 'No habit', evidence: 'Your scenes differ here' });
    expect(habits.surface.in).toBe(3);
  });

  it('P12-03 a locked habit stays when learning again, and one that is off stays off', () => {
    const before: Style = { ...STYLE, name: 'Mine', habits: { ...STYLE.habits, colours: { ...STYLE.habits.colours, value: ['#00ff00'], locked: true, own: true }, light: { ...STYLE.habits.light, off: true } } };
    const again = learn(scenes.slice(0, 4), before);
    expect(again.habits.colours).toEqual(before.habits.colours);
    expect(again.habits.light.off).toBe(true);
    expect(again.name).toBe('Mine');
    expect(lookOf(again)).not.toHaveProperty('light');
    expect(inWords('colours', again.habits.colours).evidence).toBe('Chosen by you');
  });

  it('P12-04 the same scenes in any order give the same style, and one odd scene does not take over', () => {
    expect(learn(mine().reverse())).toEqual(STYLE);
    expect(learn(mine())).toEqual(STYLE);
    const calm = mine(9), neon = byHand(99, {
      background: '#ff00ff', nodes: [{ id: 'sun', position: [9, 1, -3], light: { type: 'sun', color: '#00ffff', intensity: 20 } }, ...[0, 1, 2, 3].map((i) => ({ id: `x${i}`, scale: [50, 50, 50], shape: { type: 'box', color: ['#00ff00', '#ff00ff', '#ffff00', '#00ffff'][i], roughness: 0 } }))], timelines: [],
    });
    const plain = learn(calm), { habits } = learn([...calm, neon]);
    for (const name of HABITS) expect(habits[name], name).toMatchObject({ value: plain.habits[name].value, of: 10 });
  });
});

describe('giving a scene the look', () => {
  const look = lookOf(STYLE);
  it('P12-07 things that clearly differ still do, and the same thing stands out', () => {
    for (const before of scenes) for (const amount of AMOUNTS) {
      const after = styled(before, look, amount), [a, b] = [things(before), things(after)];
      a.forEach((x, i) => a.slice(i + 1).forEach((y, j) => {
        if (colourDistance(x.shape!.color, y.shape!.color) >= CLEARLY) expect(colourDistance(b[i]!.shape!.color, b[i + 1 + j]!.shape!.color)).toBeGreaterThan(0.055);
      }));
      const out = (s: Scene) => { const all = things(s).map((n) => colourDistance(n.shape!.color, s.background)); return all.indexOf(Math.max(...all)); };
      // An animation may hold the colour that stands out most.
      const keys = (s: Scene) => s.timelines[0]!.tracks[0]!.keys.map((k) => colourDistance(String(k.v), s.background));
      if (Math.max(...keys(before)) < Math.max(...things(before).map((n) => colourDistance(n.shape!.color, before.background)))) expect(out(after)).toBe(out(before));
    }
  });

  it('P12-06 a plain scene takes the colours of the style exactly, and a floor does not count as what stands out', () => {
    const plain = parseScene({ formatVersion: 1, background: '#4a4d54', nodes: [{ id: 'floor', scale: [60, 60, 1], shape: { type: 'plane', color: '#5d6169' } }, { id: 'box', shape: { type: 'box', color: '#f2f2f0' } }] });
    const after = styled(plain, { colours: ['#d9a066', '#2f4858', '#8a3b2e'], background: '#f3e3c7' }, 1);
    expect([after.background, ...things(after).map((n) => n.shape!.color)]).toEqual(['#f3e3c7', '#2f4858', '#d9a066']);
  });

  it('P12-08 only what belongs to the look changes', () => {
    /** The scene without everything that a style may touch. */
    const bare = (s: Scene) => ({
      ...s, background: '', camera: s.camera.target, cameras: s.cameras.map(({ position, fov, ...c }) => c), journey: s.journey.map((j) => ({ ...j, arrive: j.arrive.seconds > 0 })),
      nodes: s.nodes.map(({ shape, light, position, ...n }) => ({ ...n, position: light ? null : position, shape: shape && [shape.type, shape.opacity, shape.metalness, shape.glow], light: light?.type })),
      timelines: s.timelines.map((t) => ({ ...t, tracks: t.tracks.map((k) => ({ ...k, keys: k.property === 'color' ? k.keys.map((x) => x.t) : k.keys })) })),
    });
    for (const before of scenes) {
      const after = parseScene(JSON.parse(JSON.stringify(styled(before, look, 1))));
      expect(bare(after)).toEqual(bare(before));
      expect(styled(before, look, 0)).toBe(before);
      if (before.player) expect(after.camera).toEqual(before.camera);
      for (const [i, n] of after.nodes.entries()) {
        if (!n.shape?.mesh) continue;
        expect(faultOf(n.shape.mesh)).toBeNull();
        for (const axis of [0, 1, 2]) expect(Math.max(...n.shape.mesh.corners.map((c) => c[axis]!))).toBeCloseTo(0.5, 3);
        expect(before.nodes[i]!.body, 'what others bump into keeps its shape').toBeUndefined();
      }
    }
  });

  it('P12-09 what could be read can still be read', () => {
    const sign = parseScene({ formatVersion: 1, background: '#888888', nodes: [{ id: 'board', shape: { type: 'box', color: '#101820' } }, { id: 'sign', shape: { type: 'box', color: '#f4f4f4' } }, { id: 'mark', shape: { type: 'box', color: '#ffee00' } }] });
    const flat: Look = { colours: ['#777777', '#7a7a7a', '#808080'], background: '#7f7f7f' };
    for (const s of [sign, ...scenes]) for (const to of [flat, look]) for (const amount of AMOUNTS) {
      const [a, b] = [things(s), things(styled(s, to, amount))].map((l) => l.map((n) => n.shape!.color)) as [string[], string[]];
      a.forEach((x, i) => a.forEach((y, j) => { if (contrastOf(x, y) >= READABLE) expect(contrastOf(b[i]!, b[j]!)).toBeGreaterThanOrEqual(READABLE); }));
    }
  });

  it('P12-05 it reaches one thing and what is inside it, or everything', () => {
    const s = parseScene({ formatVersion: 1, nodes: [{ id: 'sun', position: [3, 6, 4], light: { type: 'sun' } }, { id: 'group' }, ...['in', 'out'].map((id) => ({ id, parent: id === 'in' ? 'group' : null, shape: { type: 'box', color: '#3366ff' } }))] });
    const one = styled(s, look, 1, { only: 'group' });
    expect(one.nodes.map((n, i) => n === s.nodes[i])).toEqual([true, true, false, true]);
    expect(one).toMatchObject({ background: s.background, camera: s.camera });
    const all = styled(s, look, 1);
    expect(all.nodes[3]!.shape!.color).not.toBe('#3366ff');
    expect(inWords('light', learn([all, all, all]).habits.light).habit).toBe('Clear warm light from the left');
    expect(withDescendants(s, 'group').size).toBe(2);
  });

  it('P12-10 a model gets its surfaces from the style, and nothing else about it changes', () => {
    const s = parseScene({ formatVersion: 1, assets: [{ id: 'a', file: 'a.glb' }], nodes: [{ id: 'm', asset: 'a' }] });
    expect(styled(s, look, 0.5).nodes[0]).toEqual({ ...s.nodes[0], finish: { roughness: 0.883, share: 0.5 } });
    expect(() => parseScene({ formatVersion: 1, nodes: [{ id: 'm', finish: { roughness: 1 } }] })).toThrow('no model');
  });

  it('P12-06 it is one step, which can be changed later and follows what is changed before it', () => {
    const making = new Making(startWith(byHand(1, { nodes: [{ id: 'box', shape: { type: 'box', color: '#3366ff' } }, { id: 'ball', shape: { type: 'sphere', color: '#ffcc00' } }], timelines: [] })));
    const start = making.scene;
    expect(making.commit('Use', { do: 'style', look, amount: 0.5 })).toBeNull();
    const top = (s: Scene) => s.nodes[0]!.shape!.mesh!.faces.length;
    expect(top(making.scene)).toBeGreaterThan(6);
    // A later step finds the faces that the style made, also after the file was read again.
    expect(making.commit('Paint', shapeOp(making.scene, 'box', { mode: 'face', chosen: ['0'] }, { do: 'paint', color: '#ffffff' }))).toBeNull();
    const again = new Making(parseRecipe(JSON.parse(JSON.stringify(making.recipe)))!);
    expect(again.marks).toEqual([]);
    expect(same(again.scene, making.scene)).toBe(true);
    const [first, use, ...rest] = making.recipe.steps;
    making.revise('More', [first!, { ...use!, op: { do: 'style', look, amount: 1 } }, ...rest]);
    expect(making.marks).toEqual([]);
    for (const _ of [1, 2, 3]) making.undo();
    expect(making.scene).toBe(start);
    expect(new Making(startWith(start)).commit('Use', { do: 'style', look, amount: 1, only: 'gone' })?.why).toBe('gone');
  });

  it('P12-05 new movements take as long as the author usually takes', () => {
    const slow = atPace({ id: 't', duration: 2, loop: true, tracks: [{ node: 'n', property: 'position.y', keys: [0, 1, 2].map((t) => ({ t, v: t, ease: 'linear' as const })) }] }, 3);
    expect([slow.duration, slow.tracks[0]!.keys.map((k) => k.t)]).toEqual([6, [0, 3, 6]]);
  });
});

describe('a style as a file', () => {
  it('P12-13 it holds nothing of the scenes, and a damaged one is refused with the reason', () => {
    const file = JSON.stringify(STYLE);
    expect(parseStyle(JSON.parse(file))).toEqual(STYLE);
    for (const word of ['Secret', 'Hidden', 'Sun', 'box-', 'corners', 'nodes', 'position']) expect(file).not.toContain(word);
    const broken = (change: (s: any) => void) => () => { const s = JSON.parse(file); change(s); parseStyle(s); };
    expect(broken((s) => { delete s.habits.light; })).toThrow(/damaged.*light/);
    expect(broken((s) => { s.habits.pace.value = Infinity; })).toThrow(/damaged.*pace/);
    expect(broken((s) => { s.habits.lens.value = 900; })).toThrow(/damaged.*lens/);
    expect(broken((s) => { s.habits.colours.value = ['red']; })).toThrow(/damaged.*colours/);
    expect(broken((s) => { s.habits.colours.value = Array(500).fill('#ffffff'); })).toThrow(/damaged.*colours/);
    expect(broken((s) => { s.script = 'alert(1)'; })).toThrow(/damaged/);
    expect(broken((s) => { s.veyraStyle = 2; })).toThrow('newer');
    for (const other of [null, 3, [], {}, { formatVersion: 1 }]) expect(() => parseStyle(other)).toThrow('not a Veyra style');
  });

  it('P12-14 colours have names that differ', () => {
    expect(['#ffffff', '#000000', '#ff0000', '#ff8c1a', '#ffd400', '#1f9d3a', '#2447e8', '#8a2be2', '#ff8fb1', '#7a4a22', '#dfe7ff', '#12142b'].map(nameOfColour))
      .toEqual(['white', 'black', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'pale blue', 'dark blue']);
  });
});

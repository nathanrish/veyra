import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addTimeline, easeAt, moveKeys, nearestRotation, parseScene, removeKeys, removeRow, removeTimeline, restValues,
  removeNode, rowsOf, setEase, setKeys, setReaction, updateTimeline, valuesAt, type Scene,
} from '../src/index.ts';

const robot = () => parseScene(JSON.parse(readFileSync('apps/demo/public/scene.json', 'utf8')));
const valid = (scene: Scene) => expect(parseScene(JSON.parse(JSON.stringify(scene)))).toEqual(scene);
const stage = { node: 'stage' };
const position = { target: stage, group: 'position' };

const setup = () => {
  const { scene, id } = addTimeline(robot());
  const rest = restValues(scene, 'stage');
  const get = (s: Scene) => s.timelines.find((t) => t.id === id)!;
  return { scene, id, rest, get, record: (s: Scene, t: number, v: object) => setKeys(s, id, stage, t, v, rest) };
};

describe('recording', () => {
  it('P2-03 adds a starting key with the resting value', () => {
    const { scene, get, record, rest } = setup();
    const s = record(scene, 1, { 'position.y': 3, color: '#000000' });
    valid(s);
    expect(get(s).tracks.map((t) => t.keys.map((k) => [k.t, k.v]))).toEqual([
      [[0, -0.15], [1, 3]], [[0, '#f0412e'], [1, '#000000']],
    ]);
    expect(valuesAt(get(s), stage, 1, rest)['position.y']).toBe(3);
    expect(valuesAt(get(s), stage, 1, rest)['position.x']).toBe(0);
  });
  it('replaces the key at the same moment and keeps its easing', () => {
    const { scene, get, record, id } = setup();
    let s = setEase(record(scene, 1, { 'position.y': 3 }), id, position, 1, 'hold');
    s = record(s, 1.001, { 'position.y': 4 });
    expect(get(s).tracks[0]!.keys.at(-1)).toEqual({ t: 1, v: 4, ease: 'hold' });
  });
  it('P2-21 keeps keys in order and inside the animation', () => {
    const { scene, get, record } = setup();
    let s = record(scene, 2, { 'position.y': 1 });
    s = record(s, 1, { 'position.y': 2 }); s = record(s, 99, { 'position.y': 5 });
    valid(s);
    expect(get(s).tracks[0]!.keys.map((k) => k.t)).toEqual([0, 1, 2]);
  });
  it('P2-06 P2-07 works for the camera and for parts', () => {
    const { scene, id, get } = setup();
    let s = setKeys(scene, id, { node: 'camera' }, 1, { fov: 60, 'target.y': 2 }, restValues(scene, 'camera'));
    s = setKeys(s, id, { node: 'robot', part: 'Head' }, 1, { 'rotation.y': 30 }, { 'rotation.y': 0 });
    valid(s);
    expect(rowsOf(get(s)).map((r) => [r.target.part ?? r.target.node, r.group])).toEqual([['camera', 'fov'], ['camera', 'target'], ['Head', 'rotation']]);
  });
});

describe('keys', () => {
  const three = () => {
    const t = setup();
    let s = t.record(t.scene, 1, { 'position.x': 1, 'position.y': 1 });
    s = t.record(s, 2, { 'position.y': 2 });
    return { ...t, s };
  };
  it('are listed once per moment', () => {
    const { s, get } = three();
    expect(rowsOf(get(s))).toEqual([{ target: stage, group: 'position', times: [0, 1, 2] }]);
  });
  it('P2-11 move together and stop at their neighbours', () => {
    const { s, id, get } = three();
    const far = moveKeys(s, id, position, 1, 5);
    expect(far.time).toBe(1.99);
    valid(far.scene);
    expect(get(far.scene).tracks.every((t) => t.keys.some((k) => k.t === 1.99))).toBe(true);
    expect(moveKeys(s, id, position, 0, -1).time).toBe(0);
    expect(moveKeys(s, id, position, 0.5, 1).scene).toBe(s);
  });
  it('can be removed until the row is gone', () => {
    const { s, id, get } = three();
    let next = removeKeys(s, id, position, 1);
    expect(rowsOf(get(next))[0]!.times).toEqual([0, 2]);
    expect(easeAt(get(next), position, 1)).toBe(null);
    for (const t of [0, 2]) next = removeKeys(next, id, position, t);
    expect(get(next).tracks).toEqual([]);
    expect(get(removeRow(s, id, position)).tracks).toEqual([]);
    valid(next);
  });
});

describe('animations', () => {
  it('P2-13 never shorten past their last key', () => {
    const { scene, id, get, record } = setup();
    expect(get(updateTimeline(record(scene, 1.5, { 'position.y': 1 }), id, { duration: 0.2 })).duration).toBe(1.5);
  });
  it('P2-20 take their reactions with them when removed', () => {
    const s = removeTimeline(robot(), 'jump');
    valid(s);
    expect(s.interactions.map((i) => i.when.event)).toEqual(['load', 'click', 'click', 'hoverStart']);
  });
  it('get distinct names', () => {
    const { scene } = addTimeline(robot());
    expect(addTimeline(scene).scene.timelines.slice(-2).map((t) => t.name)).toEqual(['Animation 5', 'Animation 6']);
  });
});

describe('nearestRotation', () => {
  it.each([
    [[0, 170, 0], [180, 10, 180], [0, 170, 0]], // How a handle reports a turn past 90 degrees.
    [[0, 350, 0], [0, 5, 0], [0, 365, 0]],
    [[0, 0, 0], [10, 20, 30], [10, 20, 30]],
    [[0, 720, 0], [0, 0, 0], [0, 720, 0]],
  ])('from %j, %j becomes %j', (before, after, expected) => {
    expect(nearestRotation(before, after)).toEqual(expected);
  });
});

describe('any series of edits', () => {
  // A small repeatable generator, so a failure can be replayed from its seed.
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  it('P2-21 leaves a scene that passes validation', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed);
      const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
      let scene = robot();
      for (let step = 0; step < 60; step++) {
        const timeline = pick(scene.timelines);
        const node = pick(scene.nodes);
        const row = timeline && pick(rowsOf(timeline));
        const time = next() * 5 - 1;
        const edits: (() => Scene)[] = [
          () => addTimeline(scene).scene,
          () => setReaction(scene, scene.interactions.length, {
            when: node ? { event: 'click', node: node.id } : { event: 'load' },
            do: timeline ? [{ action: 'play', timeline: timeline.id }] : [{ action: 'openLink', url: 'https://example.com' }],
          }),
          () => (next() < 0.1 && node ? removeNode(scene, node.id) : scene),
          ...(timeline ? [
            () => (next() < 0.2 ? removeTimeline(scene, timeline.id) : scene),
            () => updateTimeline(scene, timeline.id, { duration: next() * 6 }),
            ...(node ? [
              () => setKeys(scene, timeline.id, { node: node.id }, time, { 'position.x': next(), 'rotation.y': next() * 720 }, restValues(scene, node.id)),
              () => (node.shape ? setKeys(scene, timeline.id, { node: node.id }, time, { color: '#112233', opacity: next() }, restValues(scene, node.id)) : scene),
            ] : []),
            () => setKeys(scene, timeline.id, { node: 'camera' }, time, { fov: 30, 'target.y': next() }, restValues(scene, 'camera')),
          ] : []),
          ...(timeline && row ? [
            () => moveKeys(scene, timeline.id, row, pick(row.times), time).scene,
            () => removeKeys(scene, timeline.id, row, pick(row.times)),
            () => setEase(scene, timeline.id, row, pick(row.times), 'hold'),
          ] : []),
        ];
        scene = pick(edits)();
        try { valid(scene); } catch (e) { throw new Error(`seed ${seed}, step ${step}: ${(e as Error).message}`); }
      }
    }
  });
});

describe('the page', () => {
  it('P3-03 lets scrolling play animations and nothing else', () => {
    const scene = robot();
    const scroll = (action: object) => () => parseScene({ ...scene, interactions: [{ when: { event: 'scroll' }, do: [action] }] });
    expect(scroll({ action: 'play', timeline: 'jump' })).not.toThrow();
    expect(scroll({ action: 'hide', node: 'stage' })).toThrow(/scrolling can only play/);
  });
});

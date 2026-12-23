import { describe, expect, it } from 'vitest';
import { addMovement, parseScene } from '../src/index.ts';

describe('ready-made movements', () => {
  const scene = parseScene({ formatVersion: 1, nodes: [{ id: 'a', position: [1, 2, 3], rotation: [0, 30, 0], scale: [1, 2, 3], shape: { type: 'box', color: '#ffffff' } }] });
  it.each([['spin', { 'rotation.y': [30, 390] }], ['bob', { 'position.y': [2, 2.4, 2] }], ['pulse', { 'scale.x': [1, 1.2, 1], 'scale.y': [2, 2.4, 2], 'scale.z': [3, 3.6, 3] }]] as const)(
    'P8-06 %s starts from where the thing is, and ends there', (movement, expected) => {
      const { scene: next, id } = addMovement(scene, 'a', movement);
      expect(parseScene(JSON.parse(JSON.stringify(next)))).toEqual(next);
      const [timeline] = next.timelines;
      expect(timeline).toMatchObject({ id, loop: true });
      expect(Object.fromEntries(timeline!.tracks.map((t) => [t.property, t.keys.map((k) => Number(Number(k.v).toFixed(6)))]))).toEqual(expected);
      expect(next.interactions).toEqual([{ when: { event: 'load' }, do: [{ action: 'play', timeline: id }] }]);
      expect(next.nodes).toEqual(scene.nodes);
    });
});

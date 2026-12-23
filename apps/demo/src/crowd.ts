/** A scene of many separately animated shapes: the worst case for the player, since nothing is batched. */
export function crowdScene(count: number): unknown {
  const types = ['box', 'sphere', 'cylinder'];
  const colors = ['#2447e8', '#f0412e', '#fbf7ee', '#15172b'];
  const side = Math.ceil(Math.sqrt(count));
  const items = Array.from({ length: count }, (_, i) => ({
    id: `item-${i}`,
    x: ((i % side) - (side - 1) / 2) * 0.62,
    z: (Math.floor(i / side) - (side - 1) / 2) * 0.62,
    phase: (i * 7) % 10,
    i,
  }));
  return {
    formatVersion: 1,
    name: `${count} moving shapes`,
    background: '#ffc62e',
    camera: { position: [0, 8, 11], target: [0, 0, 0], fov: 42 },
    nodes: [
      { id: 'sky', light: { type: 'ambient', ground: '#ffb300', intensity: 1.9 } },
      { id: 'sun', position: [3.5, 6, 4.5], light: { type: 'sun', intensity: 2.6 } },
      { id: 'floor', rotation: [-90, 0, 0], position: [0, -0.3, 0], scale: [60, 60, 1], shape: { type: 'plane', color: '#ffc62e' } },
      ...items.map(({ id, x, z, i }) => ({
        id, position: [x, 0, z], scale: [0.42, 0.42, 0.42], shape: { type: types[i % 3], color: colors[i % 4] },
      })),
    ],
    timelines: [{
      id: 'dance', duration: 2, loop: true,
      tracks: items.flatMap(({ id, phase }) => {
        const peak = 0.1 + phase * 0.18;
        return [
          { node: id, property: 'position.y', keys: [{ t: 0, v: 0, ease: 'out' }, { t: peak, v: 0.9, ease: 'inOut' }, { t: 2, v: 0 }] },
          { node: id, property: 'rotation.y', keys: [{ t: 0, v: 0 }, { t: 2, v: 360 }] },
        ];
      }),
    }],
    interactions: [{ when: { event: 'load' }, do: [{ action: 'play', timeline: 'dance' }] }],
  };
}

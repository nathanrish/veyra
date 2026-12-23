import type { SceneNode } from '@veyra/core';
import robotScene from '../../../apps/demo/public/scene.json';

/** The ready-made scenes. Raise a scene's version when it changes, so old saved changes are not laid over it. */
export interface Ready {
  id: string; name: string; hint: string; version: number;
  /** Checked when it is opened, like any other scene. */
  scene: object;
  /** The ground and the like: they can be recoloured, but not dragged away. */
  still: string[];
  /** Where new shapes appear. */
  spot: [number, number, number];
}

type Vec = [number, number, number];
type Extra = Partial<Pick<SceneNode, 'rotation' | 'body'>> & { parent?: string };
const node = (id: string, name: string, position: Vec, extra: object = {}) => ({ id, name, position, ...extra });
const shape = (type: 'box' | 'sphere' | 'cylinder') => (id: string, name: string, color: string, position: Vec, scale: Vec | number, extra: Extra = {}) =>
  node(id, name, position, { scale: typeof scale === 'number' ? [scale, scale, scale] : scale, shape: { type, color }, ...extra });
const box = shape('box'), ball = shape('sphere'), drum = shape('cylinder');
const lights = (sky = 1.6, sun = 2.4, ground = '#b9c4ea') => [
  { id: 'sky', name: 'Sky light', light: { type: 'ambient', ground, intensity: sky } },
  { id: 'sun', name: 'Sunlight', position: [3, 6, 4], light: { type: 'sun', intensity: sun } },
];

const key = (t: number, v: number, ease = 'inOut') => ({ t, v, ease });
const track = (of: string, property: string, ...keys: object[]) => ({ node: of, property, keys });
const timeline = (id: string, duration: number, loop: boolean, ...tracks: object[]) => ({ id, name: id, duration, loop, tracks });
const spin = (of: string, seconds: number, axis = 'y') => timeline(`${of}-spin`, seconds, true, track(of, `rotation.${axis}`, key(0, 0, 'linear'), key(seconds, 360)));
const atOnce = (...ids: string[]) => ({ when: { event: 'load' }, do: ids.map((id) => ({ action: 'play', timeline: id })) });
const onClick = (of: string, id: string) => ({ when: { event: 'click', node: of }, do: [{ action: 'play', timeline: id }] });
/** Works on the place that holds a thing, so the thing's own size stays free to change. */
const pop = (of: string) => timeline(`${of}-pop`, 0.7, false, track(`${of}-place`, 'scale', key(0, 1), key(0.2, 1.4), key(0.45, 0.85), key(0.7, 1)));
const onPop = (of: string) => onClick(`${of}-place`, `${of}-pop`);

const RED = '#f0412e', BLUE = '#2447e8', YELLOW = '#ffc62e', WHITE = '#ffffff', GREEN = '#1f9d6b', PINK = '#ff8fb1';

// Carousel

const horses = [RED, YELLOW, WHITE, PINK, GREEN, '#7b61ff'];
const carousel = () => {
  const nodes: object[] = [
    ...lights(), drum('floor', 'Ground', '#c9d6ff', [0, -0.1, 0], [40, 0.2, 40]), drum('base', 'Platform', BLUE, [0, 0.15, 0], [5, 0.3, 5]),
    node('ride', 'Ride', [0, 0, 0]), drum('column', 'Column', WHITE, [0, 1.7, 0], [0.7, 3, 0.7], { parent: 'ride' }),
    drum('roof', 'Roof', RED, [0, 3.25, 0], [5.2, 0.35, 5.2], { parent: 'ride' }), drum('roof-top', 'Upper roof', YELLOW, [0, 3.6, 0], [3, 0.4, 3], { parent: 'ride' }),
    ball('knob', 'Knob', BLUE, [0, 4.05, 0], 0.6, { parent: 'ride' }),
  ];
  const timelines: object[] = [spin('ride', 14)];
  const interactions: object[] = [];
  horses.forEach((color, i) => {
    const angle = (i / horses.length) * Math.PI * 2;
    const id = `horse-${i + 1}`;
    nodes.push(
      drum(`pole-${i + 1}`, `Pole ${i + 1}`, WHITE, [Math.sin(angle) * 1.8, 1.7, Math.cos(angle) * 1.8], [0.08, 2.9, 0.08], { parent: 'ride' }),
      node(id, `Horse ${i + 1}`, [Math.sin(angle) * 1.8, 1.2, Math.cos(angle) * 1.8], { parent: 'ride', rotation: [0, (angle * 180) / Math.PI, 0] }),
      box(`${id}-body`, `Horse ${i + 1} body`, color, [0, 0, 0], [0.75, 0.34, 0.28], { parent: id }),
      box(`${id}-neck`, `Horse ${i + 1} neck`, color, [0.36, 0.3, 0], [0.2, 0.5, 0.2], { parent: id, rotation: [0, 0, -18] }),
      box(`${id}-head`, `Horse ${i + 1} head`, color, [0.54, 0.5, 0], [0.4, 0.2, 0.2], { parent: id }),
    );
    const high = i % 2 ? 1.5 : 0.95, low = i % 2 ? 0.95 : 1.5;
    timelines.push(
      timeline(`${id}-bob`, 2.4, true, track(id, 'position.y', key(0, high), key(1.2, low), key(2.4, high))),
      timeline(`${id}-flip`, 0.9, false, track(id, 'rotation.z', key(0, 0), key(0.9, 360))),
    );
    interactions.push(onClick(id, `${id}-flip`));
  });
  return {
    background: '#dfe7ff', camera: { position: [5.6, 4.2, 9.2], target: [0, 1.7, 0], fov: 38 }, nodes, timelines,
    interactions: [atOnce('ride-spin', ...horses.map((_, i) => `horse-${i + 1}-bob`)), ...interactions],
  };
};

// Planets

const PLANETS = [
  { id: 'red', name: 'Red planet', color: RED, far: 1.7, size: 0.4, year: 6 }, { id: 'blue', name: 'Blue planet', color: '#5b8cff', far: 2.7, size: 0.65, year: 10 },
  { id: 'green', name: 'Green planet', color: '#35c48a', far: 3.8, size: 0.5, year: 16 }, { id: 'pink', name: 'Pink planet', color: PINK, far: 5, size: 0.95, year: 26 },
];
const planets = () => ({
  background: '#12142b', camera: { position: [0, 6, 10.5], target: [0, 0, 0], fov: 40 },
  nodes: [
    ...lights(1.1, 2.6, '#3b2f63'), node('star-place', "Star's place", [0, 0, 0]), { ...ball('star', 'Star', YELLOW, [0, 0, 0], 1.7, { parent: 'star-place' }), shape: { type: 'sphere', color: YELLOW, glow: 0.6 } },
    ...PLANETS.flatMap((p, i) => [
      node(`${p.id}-orbit`, `${p.name}'s orbit`, [0, 0, 0], { rotation: [0, i * 100, 0] }),
      node(`${p.id}-place`, `${p.name}'s place`, [p.far, 0, 0], { parent: `${p.id}-orbit` }),
      ball(p.id, p.name, p.color, [0, 0, 0], p.size, { parent: `${p.id}-place` }),
    ]),
    node('moon-orbit', "Moon's orbit", [0, 0, 0], { parent: 'blue-place' }), ball('moon', 'Moon', WHITE, [0.62, 0, 0], 0.2, { parent: 'moon-orbit' }),
    drum('ring', 'Ring', YELLOW, [0, 0, 0], [1.8, 0.03, 1.8], { parent: 'pink-place', rotation: [18, 0, 12] }),
  ],
  timelines: [
    ...PLANETS.map((p, i) => timeline(`${p.id}-year`, p.year, true, track(`${p.id}-orbit`, 'rotation.y', key(0, i * 100, 'linear'), key(p.year, i * 100 + 360)))),
    spin('moon-orbit', 3), pop('star'), ...PLANETS.map((p) => pop(p.id)),
  ],
  interactions: [atOnce('moon-orbit-spin', ...PLANETS.map((p) => `${p.id}-year`)), onPop('star'), ...PLANETS.map((p) => onPop(p.id))],
});

// Wave

const BARS = 13;
const wave = () => {
  const bars = Array.from({ length: BARS }, (_, i) => ({ id: `bar-${i + 1}`, x: (i - (BARS - 1) / 2) * 0.62, late: i / BARS }));
  const color = (i: number) => [BLUE, '#4f6bff', '#8a7bff', PINK, RED, '#ff8a3d', YELLOW][Math.abs(((i + 6) % 12) - 6)]!;
  const height = (phase: number) => 1.7 + 1.2 * Math.sin(phase * Math.PI * 2);
  return {
    background: '#fff1d6', camera: { position: [4.5, 4.2, 9.5], target: [0, 1.3, 0], fov: 40 },
    nodes: [...lights(1.7, 2.3, '#f3d9b0'), box('floor', 'Ground', '#ffe3b0', [0, -0.1, 0], [40, 0.2, 40]),
      ...bars.map(({ id, x }, i) => box(id, `Bar ${i + 1}`, color(i), [x, 1.7, 0], [0.5, 0.5, 1.6]))],
    timelines: [
      ...bars.map(({ id, late }) => timeline(`${id}-wave`, 3, true,
        track(id, 'position.y', ...Array.from({ length: 13 }, (_, k) => key(k / 4, height(k / 12 - late), 'linear'))))),
      ...bars.map(({ id }) => timeline(`${id}-roll`, 1, false, track(id, 'rotation.x', key(0, 0), key(1, 360)))),
    ],
    interactions: [atOnce(...bars.map(({ id }) => `${id}-wave`)), ...bars.map(({ id }) => onClick(id, `${id}-roll`))],
  };
};

// Tumble

const tumble = () => {
  const bricks = [4, 3, 4, 3, 4].flatMap((count, row) => Array.from({ length: count }, (_, i) => ({ row, x: (i - (count - 1) / 2) * 0.82 })));
  const colors = [BLUE, YELLOW, WHITE, PINK, GREEN];
  return {
    background: '#e3f4ec', camera: { position: [6.5, 4.6, 9.5], target: [-0.6, 1.2, 0], fov: 38 },
    nodes: [
      ...lights(1.6, 2.4, '#b5dcc9'), box('floor', 'Ground', '#bfe5d3', [0, -0.25, 0], [30, 0.5, 30], { body: 'solid' }),
      box('ramp', 'Ramp', '#ffffff', [-4.1, 1.5, 0], [5, 0.2, 1.7], { rotation: [0, 0, -30], body: 'solid' }),
      box('gate', 'Gate', RED, [-4.45, 2.35, 0], [0.16, 1.1, 1.7], { rotation: [0, 0, -30], body: 'solid' }),
      ball('ball', 'Big ball', RED, [-5.3, 2.95, 0], 1.1, { body: 'falling' }),
      ...bricks.map(({ row, x }, i) => box(`brick-${i + 1}`, `Brick ${i + 1}`, colors[row]!, [1.2, 0.25 + row * 0.5, x], [0.6, 0.5, 0.78], { body: 'falling' })),
    ],
    interactions: [{ when: { event: 'click', node: 'gate' }, do: [{ action: 'hide', node: 'gate' }] }],
  };
};

// Coin run

const COINS: Vec[] = [[0, 0.7, -1], [-2, 0.7, -3], [2.4, 1.7, -4.6], [0, 2.7, -8], [-3, 0.7, -9.5]];
const coinRun = () => {
  const coins = COINS.map((at, i) => ({ id: `coin-${i + 1}`, at }));
  return {
    background: '#cfe8ff', camera: { position: [0, 6.2, 11], target: [0, 0.4, 0], fov: 40 },
    nodes: [
      ...lights(1.6, 2.4), box('floor', 'Ground', '#8fb4ff', [0, -0.25, -3], [9, 0.5, 16], { body: 'solid' }),
      box('ledge', 'Low ledge', WHITE, [2.4, 0.5, -4.6], [2.4, 1, 2], { body: 'solid' }), box('bridge', 'High ledge', YELLOW, [0, 1, -8], [2.6, 2, 2], { body: 'solid' }),
      box('crate', 'Crate', '#c98a4b', [-1.6, 0.5, -6], 1, { body: 'falling' }),
      node('hero', 'Runner', [0, 0.65, 3]), ball('hero-body', 'Body', RED, [0, -0.05, 0], [0.8, 1.2, 0.8], { parent: 'hero' }),
      ball('eye-left', 'Left eye', WHITE, [-0.16, 0.25, 0.3], 0.2, { parent: 'hero' }), ball('eye-right', 'Right eye', WHITE, [0.16, 0.25, 0.3], 0.2, { parent: 'hero' }),
      ...coins.map(({ id, at }, i) => node(id, `Coin ${i + 1}`, at)),
      ...coins.map(({ id }, i) => drum(`${id}-face`, `Coin ${i + 1} face`, YELLOW, [0, 0, 0], [0.7, 0.12, 0.7], { parent: id, rotation: [90, 0, 0] })),
    ],
    player: { node: 'hero', speed: 4.5, jump: 1.6 },
    counters: [{ id: 'coins', name: 'Coins' }],
    timelines: coins.map(({ id }) => spin(id, 2.5)),
    interactions: [
      atOnce(...coins.map(({ id }) => `${id}-spin`)),
      ...coins.map(({ id }) => ({ when: { event: 'touch', node: id }, do: [{ action: 'hide', node: id }, { action: 'count', counter: 'coins', by: 1 }] })),
      { when: { event: 'counter', counter: 'coins', is: 'atLeast', value: COINS.length }, do: [{ action: 'end', result: 'win', message: 'You found every coin.' }] },
      { when: { event: 'timer', seconds: 60 }, do: [{ action: 'end', result: 'lose', message: 'Time ran out.' }] },
    ],
  };
};

const ready = (id: string, name: string, hint: string, scene: object, still: string[], spot: Vec, version = 1): Ready =>
  ({ id, name, hint, still, spot, version, scene: { formatVersion: 1, name, ...scene } });

export const SCENES: Ready[] = [
  ready('carousel', 'Carousel', 'Tap a horse to make it flip.', carousel(), ['floor', 'base'], [3.6, 0.5, 2.6]),
  ready('tumble', 'Tumble', 'Tap the red gate to let the ball go.', tumble(), ['floor'], [-0.6, 4, 0]),
  ready('coin-run', 'Coin run', 'Find all five coins in a minute.', coinRun(), ['floor'], [1.5, 4, 1]),
  ready('planets', 'Planets', 'Tap a planet, or the star.', planets(), [], [-3, 1.5, 3]),
  ready('wave', 'Wave', 'Tap a bar to make it roll.', wave(), ['floor'], [0, 0.5, 2.6]),
  ready('robot', 'Robot', 'Tap the robot, or press Space.', robotScene, ['floor', 'stage'], [1.6, 0.5, 1.2]),
];

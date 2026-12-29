// The ten props of the proof. For each: what is asked for, what has to be true afterwards, and actions written by hand.
//
// The checks were written before any model was tried. They look at the scene only, and go by shape and place where they can,
// because a model gives its parts other names than we would.
//
// The actions were written by Claude while building phase 18, step by step, with every result checked. They show what the fixed
// actions can do. They are NOT what a model did by itself, and passing with them says nothing about a model.

const near = (a, b, within) => Math.abs(a - b) <= within;
const nearly = (a, b, share = 0.03) => near(a, b, Math.abs(b) * share);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const strongest = (hex) => { const v = rgb(hex), most = Math.max(...v); return most - Math.min(...v) < 15 ? 'none' : ['red', 'green', 'blue'][v.indexOf(most)]; };
const warmth = (hex) => { const [r, , b] = rgb(hex); return (r - b) / 255; };
const same = (now, before, axes, share) => axes.every((a) => nearly(now.size[a], before.size[a], share));
const plan = ({ size }, a, b) => size[a] * size[b];

/** Flat parts that lie level and take up most of the width. */
const boards = (thing) => thing.parts.filter((p) => p.size[1] < 0.08 && p.size[0] > thing.size[0] * 0.6 && p.size[2] > thing.size[2] * 0.4).sort((a, b) => a.min[1] - b.min[1]);
/** Wide, flat parts that hang on a post. */
const signs = (thing) => thing.parts.filter((p) => p.size[0] > thing.size[1] * 0.12 && p.size[0] > p.size[1] * 1.5 && p.size[2] < p.size[0] * 0.3 && p.middle[1] > thing.size[1] * 0.35);
const wheels = (thing) => { const car = thing.works('car')[0]; return thing.parts.filter((p) => car?.kind.wheels.includes(p.id) || (p.path.some((n) => /wheel|tyre|tire/i.test(n.name)) && p.path.length === 1)); };
/** How much of the front wall of a box-like part is open, as a share. */
function opening(thing) {
  const walls = thing.parts.filter((p) => p.size[1] > thing.size[1] * 0.4 && p.size[0] > thing.size[0] * 0.3), z = Math.max(...walls.map((p) => p.max[2]));
  const front = walls.filter((p) => p.max[2] > z - 0.02), { min, size } = thing.room(front) ?? { min: [0, 0, 0], size: [0, 0, 0] };
  let open = 0, tried = 0, low = Infinity, sum = [0, 0];
  for (let i = 1; i < 60; i++) for (let j = 1; j < 60; j++) {
    const at = [min[0] + size[0] * i / 60, min[1] + size[1] * j / 60, z - 0.003];
    // Below a pointed roof there is no wall, so only what has wall on both sides of it counts.
    const wall = (x) => thing.solid([x, at[1], at[2]], front);
    if (!wall(min[0] + 0.004) || !wall(min[0] + size[0] - 0.004)) continue;
    tried++;
    if (!thing.solid(at, front)) { open++; low = Math.min(low, at[1]); sum = [sum[0] + at[0], sum[1] + at[1]]; }
  }
  return { share: tried ? open / tried : 0, low, middle: sum.map((v) => v / (open || 1)), z };
}
/** How many blades somebody in front of the fan counts, and how evenly they stand. */
function blades(thing) {
  const fan = thing.works('fan')[0], axis = ['x', 'y', 'z'].indexOf(fan?.kind.axle ?? 'z'), turning = thing.parts.filter((p) => p.id === fan?.kind.blades || p.path.some((n) => n.id === fan?.kind.blades));
  if (!turning.length) return { count: 0, even: false };
  const { middle, size, min } = thing.room(turning), [a, b] = [0, 1, 2].filter((x) => x !== axis);
  // The box around three blades is not centred on the axle, so its middle is that of the smallest part in it.
  const hub = turning.reduce((m, p) => (Math.max(p.size[a], p.size[b]) < Math.max(m.size[a], m.size[b]) ? p : m)), centre = turning.length > 1 ? hub.middle : middle;
  const reach = Math.max(...turning.flatMap((p) => p.corners.map((c) => Math.hypot(c[a] - centre[a], c[b] - centre[b]))));
  const hit = Array.from({ length: 720 }, (_, i) => {
    const at = [0, 0, 0], way = [0, 0, 0], turn = i / 720 * 2 * Math.PI;
    at[a] = centre[a] + Math.cos(turn) * reach * 0.7; at[b] = centre[b] + Math.sin(turn) * reach * 0.7; at[axis] = min[axis] - size[axis] - 1; way[axis] = 1;
    return turning.some((p) => meets(p, at, way));
  });
  const starts = hit.flatMap((h, i) => (h && !hit[(i + 719) % 720] ? [i] : [])), gaps = starts.map((s, i) => ((starts[(i + 1) % starts.length] ?? 0) - s + 720) % 720 || 720);
  return { count: starts.length, even: gaps.every((g) => near(g, 720 / starts.length, 40)) };
}
import { crossings } from './thing.mjs';
const meets = (part, at, way) => crossings(part, at, way) > 0;

/** What has to be true of every prop, at every point. */
export function sound(thing, { fewest, reach: [least, most] }) {
  // What opens may stand a little free.
  const free = /leaf|door|drawer/i, loose = thing.parts.filter((p) => thing.loose.includes(p.id) && !p.path.some((n) => free.test(n.name)));
  const long = Math.max(...thing.size);
  return [
    [`has at least ${fewest} parts`, thing.parts.length >= fewest],
    ['every part has a name that says what it is', thing.parts.every((p) => p.name && !/^(box|cylinder|sphere|ball|plane|part|object|shape|cube)?[\s\d]*$/i.test(p.name))],
    [`nothing floats${loose.length ? `: ${loose.map((p) => p.name).join(', ')}` : ''}`, !loose.length],
    ['no surface has a hole in it', thing.parts.every((p) => !p.open || p.type === 'plane')],
    ['stands on the ground', near(thing.min[1], 0, Math.max(0.005, thing.size[1] * 0.02))],
    [`is of a sensible size (${long.toFixed(2)} m)`, long >= least && long <= most],
  ];
}

const add = (name, type, inside, position, scale, more = {}) => ['add_part', { name, type, inside, position, scale, ...more }];
const group = (name, inside, more = {}) => ['add_part', { name, type: 'group', ...(inside ? { inside } : {}), ...more }];
const check = (part) => ({ calls: [['check', { part }]] });
const WOOD = { color: '#a9713f', roughness: 0.7 }, DARK = { color: '#7d4f2a', roughness: 0.75 }, IRON = { color: '#3b3e44', roughness: 0.45, metalness: 0.9 };

export const PROPS = [
  {
    name: 'Table', ask: 'A simple wooden dining table with four legs.', fewest: 5, reach: [0.8, 3], leaveOut: 'Tabletop',
    right: (t) => {
      const [top] = boards(t).slice(-1), legs = t.parts.filter((p) => p.min[1] < 0.02 && p.size[1] > t.size[1] * 0.5 && p.size[0] < t.size[0] * 0.3);
      return [['has a flat top at table height', !!top && top.max[1] > 0.6 && top.max[1] < 0.9 && near(top.max[1], t.max[1], 0.005)], ['four legs reach from the ground to the top', legs.length === 4 && !!top && legs.every((l) => l.max[1] >= top.min[1] - 0.003)]];
    },
    build: [{ say: 'A top of 1.4 by 0.8 m on four square legs.', calls: [
      group('Table'), add('Tabletop', 'box', 'Table', [0, 0.73, 0], [1.4, 0.04, 0.8], WOOD),
      ...[['Left front', -1, 1], ['Right front', 1, 1], ['Left back', -1, -1], ['Right back', 1, -1]].map(([n, x, z]) => add(`${n} leg`, 'box', 'Table', [x * 0.64, 0.3575, z * 0.34], [0.07, 0.715, 0.07], DARK)),
    ] }, check('Table'), { say: 'Your table is 1.4 m long, 0.8 m wide and 0.75 m high.' }],
    changes: [
      { ask: 'Make it 20 cm taller.', right: (t, was) => [['is 20 cm taller', near(t.size[1], was.size[1] + 0.2, 0.01)], ['is as long and wide as before', same(t, was, [0, 2])]],
        do: [{ calls: [['change_part', { part: 'Tabletop', position: [0, 0.93, 0] }], ...['Left front', 'Right front', 'Left back', 'Right back'].map((n, i) => ['change_part', { part: `${n} leg`, position: [i % 2 ? 0.64 : -0.64, 0.4575, i < 2 ? 0.34 : -0.34], scale: [0.07, 0.915, 0.07] }])] }, check('Table'), { say: 'It is 0.95 m high now.' }] },
      { ask: 'Round off the edges of the top.', right: (t, was) => { const top = boards(t).at(-1), old = boards(was).at(-1); return [['the top has softer edges', !!top && top.corners.length > old.corners.length + 8], ['the top is as large as before', !!top && same(top, old, [0, 1, 2])]]; },
        do: [{ calls: [['edit_shape', { part: 'Tabletop', do: 'round', on: 'edges', where: 'all', amount: 0.012 }]] }, check('Table'), { say: 'The edges of the top are round now.' }] },
    ],
  },
  {
    name: 'Mug', ask: 'A white coffee mug with a handle.', fewest: 2, reach: [0.07, 0.25], leaveOut: 'Handle',
    right: (t) => {
      const body = t.parts.reduce((m, p) => (p.size[0] * p.size[1] * p.size[2] > m.size[0] * m.size[1] * m.size[2] ? p : m)), [x, , z] = body.middle, high = (s) => body.min[1] + body.size[1] * s;
      const grip = t.room(t.called(/handle|grip/i));
      return [['is hollow', !t.solid([x, high(0.6), z]) && !t.solid([x, high(0.95), z])], ['has a bottom', t.solid([x, high(0.02), z])], ['has a handle at its side', !!grip && Math.max(grip.max[0] - body.max[0], body.min[0] - grip.min[0], grip.max[2] - body.max[2], body.min[2] - grip.min[2]) > 0.01],
        ['fingers fit through the handle', !!grip && grip.volume < grip.size[0] * grip.size[1] * grip.size[2] * 0.6]];
    },
    build: [{ calls: [
      group('Mug'), add('Cup', 'cylinder', 'Mug', [0, 0.05, 0], [0.09, 0.1, 0.09], { color: '#f4f2ee', roughness: 0.25 }), add('Handle', 'cylinder', 'Mug', [0.064, 0.052, 0], [0.05, 0.014, 0.062], { rotation: [90, 0, 0], color: '#f4f2ee', roughness: 0.25 }),
    ] }, { calls: [['cut', { part: 'Cup', with: 'cylinder', position: [0, 0.058, 0], scale: [0.08, 0.1, 0.08] }], ['cut', { part: 'Handle', with: 'cylinder', position: [0.064, 0.052, 0], rotation: [90, 0, 0], scale: [0.032, 0.05, 0.043] }]] }, check('Mug'), { say: 'A white mug, 10 cm high, with a round handle.' }],
    changes: [
      { ask: 'Make the handle wider, so that more fingers fit.', right: (t, was) => { const [now, old] = [t, was].map((x) => x.room(x.called(/handle|grip/i))); return [['the handle is larger', !!now && Math.max(now.size[0] / old.size[0], now.size[1] / old.size[1], now.size[2] / old.size[2]) > 1.1], ['fingers fit through it', !!now && now.volume < now.size[0] * now.size[1] * now.size[2] * 0.6], ['the mug is as high as before', nearly(t.size[1], was.size[1])]]; },
        do: [{ calls: [['change_part', { part: 'Handle', position: [0.0715, 0.052, 0], scale: [0.065, 0.014, 0.07] }]] }, check('Mug'), { say: 'The handle is 1.5 cm wider now.' }] },
      { ask: 'Paint the outside blue.', right: (t, was) => [['there is blue on it', t.parts.some((p) => p.colors.some((c) => strongest(c) === 'blue'))], ['its form is the same', same(t, was, [0, 1, 2], 0.01)]],
        do: [{ calls: [['edit_shape', { part: 'Cup', do: 'paint', on: 'faces', where: 'outside', color: '#2f5fc4' }], ['change_part', { part: 'Handle', color: '#2f5fc4' }]] }, { say: 'The outside is blue, and the inside is still white.' }] },
    ],
  },
  {
    name: 'Bookshelf', ask: 'A bookshelf, 1.8 m high, with five shelves.', fewest: 7, reach: [1.7, 1.9], leaveOut: 'Shelf 3',
    right: (t) => [['has five level boards', boards(t).length === 5], ['they are evenly spaced', even(boards(t))], ['has two sides', t.parts.filter((p) => p.size[1] > t.size[1] * 0.9 && p.size[0] < 0.08).length >= 2]],
    build: [{ calls: [group('Bookshelf'), ...[-1, 1].map((x) => add(x < 0 ? 'Left side' : 'Right side', 'box', 'Bookshelf', [x * 0.39, 0.9, 0], [0.02, 1.8, 0.3], WOOD)), ...[0, 1, 2, 3, 4].map((i) => add(`Shelf ${i + 1}`, 'box', 'Bookshelf', [0, 0.06 + i * 0.43125, 0], [0.77, 0.02, 0.29], WOOD))] }, check('Bookshelf'), { say: 'A bookshelf with five shelves, 80 cm wide.' }],
    changes: [
      { ask: 'Add one more shelf, and keep them evenly spaced.', right: (t, was) => [['has one board more', boards(t).length === boards(was).length + 1], ['they are evenly spaced', even(boards(t))], ['is as large as before', same(t, was, [0, 1, 2])]],
        do: [{ calls: [...[2, 3, 4].map((n) => ['change_part', { part: `Shelf ${n}`, position: [0, 0.06 + (n - 1) * 0.345, 0] }]), add('Shelf 6', 'box', 'Bookshelf', [0, 1.44, 0], [0.77, 0.02, 0.29], WOOD)] }, check('Bookshelf'), { say: 'There are six shelves now, 34.5 cm apart.' }] },
      { ask: 'Close it with a back panel.', right: (t, was) => { const back = t.since(was).find((p) => p.size[2] < 0.05 && p.size[0] > t.size[0] * 0.8 && p.size[1] > t.size[1] * 0.8); return [['has a panel over the whole back', !!back], ['it is at the back', !!back && back.middle[2] < t.middle[2] - t.size[2] * 0.25], ['is as wide and high as before', same(t, was, [0, 1])]]; },
        do: [{ calls: [add('Back panel', 'box', 'Bookshelf', [0, 0.91, -0.145], [0.77, 1.76, 0.008], DARK)] }, check('Bookshelf'), { say: 'The back is closed.' }] },
    ],
  },
  {
    name: 'Lantern', ask: 'A lantern with a door that opens and a candle that gives light inside.', fewest: 8, reach: [0.15, 0.7], leaveOut: 'Door',
    right: (t) => { const door = t.works('door')[0], leaf = door && t.parts.filter((p) => p.id === door.kind.leaf || p.path.some((n) => n.id === door.kind.leaf)), [light] = t.lights; return [
      ['has a door that opens', !!leaf?.length], ['the door is at its outside', !!leaf?.length && (() => { const { middle } = t.room(leaf); return Math.hypot(middle[0] - t.middle[0], middle[2] - t.middle[2]) > Math.min(t.size[0], t.size[2]) * 0.25; })()],
      ['has a light inside', !!light], ['has a roof over it', t.parts.some((p) => p.min[1] > t.size[1] * 0.5 && plan(p, 0, 2) > plan(t, 0, 2) * 0.5)]]; },
    build: [{ calls: [
      group('Lantern'), add('Base', 'box', 'Lantern', [0, 0.015, 0], [0.2, 0.03, 0.2], IRON),
      ...[['Left front', -1, 1], ['Right front', 1, 1], ['Left back', -1, -1], ['Right back', 1, -1]].map(([n, x, z]) => add(`${n} post`, 'box', 'Lantern', [x * 0.085, 0.15, z * 0.085], [0.02, 0.25, 0.02], IRON)),
      add('Roof', 'box', 'Lantern', [0, 0.292, 0], [0.22, 0.04, 0.22], IRON), add('Carrying ring', 'cylinder', 'Lantern', [0, 0.332, 0], [0.05, 0.01, 0.05], { ...IRON, rotation: [90, 0, 0] }),
      add('Left pane', 'box', 'Lantern', [-0.085, 0.15, 0], [0.004, 0.25, 0.155], GLASS()), add('Right pane', 'box', 'Lantern', [0.085, 0.15, 0], [0.004, 0.25, 0.155], GLASS()), add('Back pane', 'box', 'Lantern', [0, 0.15, -0.085], [0.155, 0.25, 0.004], GLASS()),
      add('Candle', 'cylinder', 'Lantern', [0, 0.07, 0], [0.05, 0.09, 0.05], { color: '#f3ead6', roughness: 0.6 }), add('Flame', 'sphere', 'Lantern', [0, 0.135, 0], [0.02, 0.045, 0.02], { color: '#ffd27a', glow: 3 }),
      group('Door', 'Lantern', { position: [0, 0, 0.085] }), group('Leaf', 'Door'), add('Door frame', 'box', 'Leaf', [0, 0.15, 0], [0.146, 0.236, 0.01], IRON), add('Door pane', 'box', 'Leaf', [0, 0.15, 0], [0.125, 0.215, 0.004], GLASS()), add('Door knob', 'sphere', 'Leaf', [0.063, 0.15, 0.01], [0.014, 0.014, 0.014], { color: '#c79a4a', metalness: 1, roughness: 0.3 }),
    ] }, { calls: [
      ['edit_shape', { part: 'Roof', do: 'resize', on: 'faces', where: 'top', times: [0.35, 1, 0.35] }], ['cut', { part: 'Carrying ring', with: 'cylinder', position: [0, 0.332, 0], rotation: [90, 0, 0], scale: [0.034, 0.05, 0.034] }],
      ['cut', { part: 'Door frame', with: 'box', position: [0, 0.15, 0], scale: [0.114, 0.204, 0.05] }], ['make_it_work', { part: 'Door', is: 'door', hinge: 'left', widest: 110 }], ['make_it_work', { part: 'Flame', is: 'lamp' }],
    ] }, check('Lantern'), { calls: [['take_pictures', { part: 'Lantern', from: ['front', 'corner'] }]] }, { say: 'An iron lantern with glass panes. Its door swings open on the left, and the candle gives light.' }],
    changes: [
      { ask: 'Let the door open the other way.', right: (t, was) => { const [now, old] = [t, was].map((x) => x.works('door')[0]?.kind); return [['the hinges are on the other side', !!now && now.hinge !== old.hinge], ['nothing else changed', same(t, was, [0, 1, 2])]]; },
        do: [{ calls: [['make_it_work', { part: 'Door', is: 'door', hinge: 'right' }], ['change_part', { part: 'Door knob', position: [-0.063, 0.15, 0.01] }]] }, { say: 'The hinges are on the right now, and the knob is on the left.' }] },
      { ask: 'Make its light warmer and brighter.', right: (t, was) => { const [now, old] = [t, was].map((x) => x.lights[0]?.light); return [['the light is warmer', !!now && warmth(now.color) > warmth(old.color) + 0.05], ['the light is brighter', !!now && now.intensity >= old.intensity * 1.2]]; },
        do: [{ calls: [['change_part', { part: 'Lamp light', color: '#ff9c3f', brightness: 14 }], ['change_part', { part: 'Flame', color: '#ffb052' }]] }, { say: 'The candle glows more orange and gives nearly twice as much light.' }] },
    ],
  },
  {
    name: 'Chest of drawers', ask: 'A chest of three drawers that can be pulled out.', fewest: 8, reach: [0.6, 1.8], leaveOut: 'Drawer 2',
    right: (t) => { const list = drawers(t); return [['has three drawers that slide', list.length === 3], ['they are above each other', list.every((d, i) => !i || d.min[1] > list[i - 1].middle[1])], ['each has a front and something to pull', list.every((d) => d.parts.length >= 2)], ['has a top', t.parts.some((p) => near(p.max[1], t.max[1], 0.005) && plan(p, 0, 2) > plan(t, 0, 2) * 0.8)]]; },
    build: [{ calls: [
      group('Chest'), ...[-1, 1].map((x) => add(x < 0 ? 'Left side' : 'Right side', 'box', 'Chest', [x * 0.39, 0.44, 0], [0.02, 0.89, 0.45], WOOD)), add('Top', 'box', 'Chest', [0, 0.89, 0], [0.82, 0.02, 0.47], WOOD), add('Bottom', 'box', 'Chest', [0, 0.06, 0], [0.77, 0.02, 0.44], WOOD), add('Back', 'box', 'Chest', [0, 0.47, -0.217], [0.77, 0.83, 0.01], DARK),
      group('Drawer 1', 'Chest', { position: [0, 0.206, 0] }), add('Front', 'box', 'Drawer 1', [0, 0, 0.215], [0.752, 0.26, 0.02], WOOD), add('Tray', 'box', 'Drawer 1', [0, -0.01, 0], [0.73, 0.2, 0.416], DARK), add('Knob', 'sphere', 'Drawer 1', [0, 0, 0.235], [0.03, 0.03, 0.03], IRON),
    ] }, { calls: [['cut', { part: 'Tray', with: 'box', position: [0, 0.01, 0], scale: [0.71, 0.2, 0.396] }]] },
    { calls: [2, 3].map((n) => ['copy_part', { part: 'Drawer 1', name: `Drawer ${n}`, position: [0, 0.206 + (n - 1) * 0.27, 0] }]) }, { calls: [['make_it_work', { part: 'Chest', is: 'drawer', reach: 0.7 }], ['check', { part: 'Chest' }]] }, { say: 'A chest with three drawers. Each slides out when somebody presses it.' }],
    changes: [
      { ask: 'Paint the fronts of the drawers dark green.', right: (t, was) => [['every drawer has green on it', drawers(t).length === 3 && drawers(t).every((d) => d.parts.some((p) => p.colors.some((c) => strongest(c) === 'green')))], ['the rest is not green', t.parts.filter((p) => !drawers(t).some((d) => d.parts.includes(p))).every((p) => p.colors.every((c) => strongest(c) !== 'green'))], ['its form is the same', same(t, was, [0, 1, 2], 0.01)]],
        do: [{ calls: [1, 2, 3].map((n) => ['change_part', ({ part }) => ({ part: part('Front', `Drawer ${n}`), color: '#2c5a3a' })]) }, { say: 'The three fronts are dark green.' }] },
      { ask: 'Make the whole chest 40 cm wider.', right: (t, was) => [['is 40 cm wider', near(t.size[0], was.size[0] + 0.4, 0.02)], ['is as high and deep as before', same(t, was, [1, 2])], ['the drawers are wider too', drawers(t).length === 3 && drawers(t).every((d, i) => d.size[0] > drawers(was)[i].size[0] + 0.3)]],
        do: [{ calls: [
          ['change_part', { part: 'Left side', position: [-0.59, 0.44, 0] }], ['change_part', { part: 'Right side', position: [0.59, 0.44, 0] }], ['change_part', { part: 'Top', scale: [1.22, 0.02, 0.47] }], ['change_part', { part: 'Bottom', scale: [1.17, 0.02, 0.44] }], ['change_part', { part: 'Back', scale: [1.17, 0.83, 0.01] }],
          ...[1, 2, 3].flatMap((n) => [['change_part', ({ part }) => ({ part: part('Front', `Drawer ${n}`), scale: [1.152, 0.26, 0.02] })], ['change_part', ({ part }) => ({ part: part('Tray', `Drawer ${n}`), scale: [1.13, 0.2, 0.416] })]]),
        ] }, check('Chest'), { say: 'It is 1.22 m wide now, with its drawers.' }] },
    ],
  },
  {
    name: 'Barrel', ask: 'A wooden barrel with two iron hoops.', fewest: 3, reach: [0.4, 1.6], leaveOut: 'Upper hoop',
    right: (t) => { const wide = (s) => Math.max(...[0.02, -0.02].map((d) => across(t, s + d))); return [['is wider in the middle than at its ends', wide(0.5) > wide(0.04) * 1.05 && wide(0.5) > wide(0.96) * 1.05], ['has two metal hoops around it', hoops(t).length === 2]]; },
    build: [{ calls: [group('Barrel'), add('Staves', 'cylinder', 'Barrel', [0, 0.075, 0], [0.46, 0.15, 0.46], WOOD)] },
      { calls: [['edit_shape', { part: 'Staves', do: 'resize', on: 'faces', where: 'top', times: [0.54 / 0.46, 1, 0.54 / 0.46] }], ...[[0.54, 0.585], [0.585, 0.6], [0.6, 0.585], [0.585, 0.54], [0.54, 0.46]].flatMap(([a, b]) => [['edit_shape', { part: 'Staves', do: 'extrude', on: 'faces', where: 'top', amount: 0.15 }], ['edit_shape', { part: 'Staves', do: 'resize', on: 'faces', where: 'top', times: [b / a, 1, b / a] }]]),
        ['edit_shape', { part: 'Staves', do: 'inset', on: 'faces', where: 'top', amount: 0.02 }], ['edit_shape', { part: 'Staves', do: 'extrude', on: 'faces', where: 'last', amount: -0.025 }],
        add('Lower hoop', 'cylinder', 'Barrel', [0, 0.16, 0], [0.562, 0.045, 0.562], IRON), add('Upper hoop', 'cylinder', 'Barrel', [0, 0.74, 0], [0.562, 0.045, 0.562], IRON)] }, check('Barrel'), { say: 'A barrel, 90 cm high, with a sunken lid and two iron hoops.' }],
    changes: [
      { ask: 'Put another iron hoop around the middle.', right: (t, was) => [['has three metal hoops', hoops(t).length === hoops(was).length + 1], ['the new one is in the middle', hoops(t).some((h) => near(h.middle[1], t.middle[1], t.size[1] * 0.06))]],
        do: [{ calls: [add('Middle hoop', 'cylinder', 'Barrel', [0, 0.45, 0], [0.612, 0.045, 0.612], IRON)] }, check('Barrel'), { say: 'There is a third hoop around the middle.' }] },
      { ask: 'Lay it on its side.', right: (t, was) => [['lies down', near(t.size[1], Math.max(was.size[0], was.size[2]), 0.03) && near(Math.max(t.size[0], t.size[2]), was.size[1], 0.03)], ['has all its parts', t.parts.length === was.parts.length]],
        do: [{ calls: [['change_part', { part: 'Barrel', rotation: [0, 0, 90], position: [0, 0.306, 0] }]] }, check('Barrel'), { say: 'It lies on its side, on the ground.' }] },
    ],
  },
  {
    name: 'Birdhouse', ask: 'A wooden birdhouse with a pointed roof and a round hole in the front.', fewest: 3, reach: [0.15, 0.8], leaveOut: 'House',
    right: (t) => { const { share } = opening(t); return [['has a hole in the front', share > 0.004 && share < 0.4], ['the roof is higher in the middle', across(t, 0.97) < across(t, 0.8) * 0.8], ['it is hollow behind the hole', (() => { const o = opening(t); return !t.solid([o.middle[0], o.middle[1], o.z - 0.03]); })()]]; },
    build: [{ calls: [group('Birdhouse'), add('House', 'box', 'Birdhouse', [0, 0.1, 0], [0.16, 0.2, 0.16], WOOD)] }, { calls: [['edit_shape', { part: 'House', do: 'extrude', on: 'faces', where: 'top', amount: 0.07 }], ['edit_shape', { part: 'House', do: 'resize', on: 'faces', where: 'top', times: [0.02, 1, 1] }]] },
      { calls: [['cut', { part: 'House', with: 'box', position: [0, 0.1, 0], scale: [0.14, 0.18, 0.14] }], ['cut', { part: 'House', with: 'cylinder', position: [0, 0.12, 0.08], rotation: [90, 0, 0], scale: [0.035, 0.05, 0.035] }],
        add('Left roof', 'box', 'Birdhouse', [-0.0499, 0.2329, 0], [0.135, 0.012, 0.21], { ...DARK, rotation: [0, 0, 41.2] }), add('Right roof', 'box', 'Birdhouse', [0.0499, 0.2329, 0], [0.135, 0.012, 0.21], { ...DARK, rotation: [0, 0, -41.2] })] }, check('Birdhouse'), { say: 'A hollow birdhouse with a pointed roof and a hole of 3.5 cm.' }],
    changes: [
      { ask: 'Make the hole bigger.', right: (t, was) => [['the hole is bigger', opening(t).share > opening(was).share * 1.25], ['there is still only wall around it', opening(t).share < 0.5], ['is as large as before', same(t, was, [0, 1, 2])]],
        do: [{ calls: [['look_at_history', { part: 'House' }]] }, { calls: [['change_step', ({ step }) => ({ step: step('Cut House'), scale: [0.05, 0.05, 0.05] })]] }, check('Birdhouse'), { say: 'The hole is 5 cm wide now.' }] },
      { ask: 'Add a perch below the hole.', right: (t, was) => { const perch = t.room(t.since(was)), hole = opening(was); return [['has something new that sticks out in front', !!perch && perch.max[2] > hole.z + 0.015], ['it is thin', !!perch && perch.size[1] < 0.04], ['it is below the hole', !!perch && perch.max[1] < hole.low + 0.004 && near(perch.middle[0], hole.middle[0], 0.02)]]; },
        do: [{ calls: [add('Perch', 'cylinder', 'Birdhouse', [0, 0.08, 0.1], [0.01, 0.055, 0.01], { ...DARK, rotation: [90, 0, 0] })] }, check('Birdhouse'), { say: 'There is a perch below the hole.' }] },
    ],
  },
  {
    name: 'Desk fan', ask: 'A desk fan with three blades that turn.', fewest: 5, reach: [0.2, 0.8], leaveOut: 'Blade 2',
    right: (t) => { const b = blades(t); return [['has blades that turn', t.works('fan').length === 1 && b.count > 0], ['there are three, evenly around', b.count === 3 && b.even], ['stands on a foot', t.parts.some((p) => p.min[1] < 0.01 && p.size[1] < t.size[1] * 0.3)]]; },
    build: [{ calls: [group('Desk fan'), add('Foot', 'cylinder', 'Desk fan', [0, 0.015, 0], [0.18, 0.03, 0.18], WHITE()), add('Pole', 'cylinder', 'Desk fan', [0, 0.15, 0], [0.025, 0.25, 0.025], IRON), add('Motor', 'cylinder', 'Desk fan', [0, 0.28, 0], [0.07, 0.1, 0.07], { ...WHITE(), rotation: [90, 0, 0] }),
      group('Blades', 'Desk fan', { position: [0, 0.28, 0.07] }), add('Hub', 'cylinder', 'Blades', [0, 0, 0], [0.04, 0.045, 0.04], { ...IRON, rotation: [90, 0, 0] }), group('Blade 1', 'Blades'), add('Vane', 'box', 'Blade 1', [0, 0.07, 0], [0.05, 0.11, 0.005], { color: '#4aa3c7', roughness: 0.4, rotation: [0, 20, 0] })] },
    { calls: [2, 3].map((n) => ['copy_part', { part: 'Blade 1', name: `Blade ${n}`, rotation: [0, 0, (n - 1) * 120] }]) }, { calls: [['make_it_work', { part: 'Desk fan', is: 'fan', axle: 'z', speed: 2 }], ['check', { part: 'Desk fan' }]] }, { say: 'A fan with three blue blades, 40 cm high.' }],
    changes: [
      { ask: 'Give it four blades instead of three.', right: (t) => [['has four blades, evenly around', blades(t).count === 4 && blades(t).even]],
        do: [{ calls: [['change_part', { part: 'Blade 2', rotation: [0, 0, 90] }], ['change_part', { part: 'Blade 3', rotation: [0, 0, 180] }], ['copy_part', { part: 'Blade 1', name: 'Blade 4', rotation: [0, 0, 270] }]] }, check('Desk fan'), { say: 'It has four blades now.' }] },
      { ask: 'Let it spin faster.', right: (t, was) => [['turns faster', (t.works('fan')[0]?.kind.speed ?? 0) >= was.works('fan')[0].kind.speed * 1.2], ['looks the same', same(t, was, [0, 1, 2], 0.01) && blades(t).count === blades(was).count]],
        do: [{ calls: [['make_it_work', { part: 'Desk fan', is: 'fan', speed: 4 }]] }, { say: 'It turns twice as fast.' }] },
    ],
  },
  {
    name: 'Signpost', ask: 'A wooden signpost, about 2.2 m high, with one arrow-shaped sign that points to the right.', fewest: 2, reach: [1.9, 2.6], leaveOut: 'Sign',
    right: (t) => { const [sign] = signs(t), post = pole(t); return [['has one sign on a post', signs(t).length === 1 && !!post], ['the sign points to the right', !!sign && pointed(sign) > 0 && sign.middle[0] > post.middle[0]]]; },
    build: [{ calls: [group('Signpost'), add('Post', 'box', 'Signpost', [0, 1.1, 0], [0.1, 2.2, 0.1], DARK), add('Sign', 'box', 'Signpost', [0.3, 1.9, 0.06], [0.7, 0.2, 0.03], WOOD)] }, { calls: [['edit_shape', { part: 'Sign', do: 'extrude', on: 'faces', where: 'right', amount: 0.12 }], ['edit_shape', { part: 'Sign', do: 'resize', on: 'faces', where: 'right', times: [1, 0.05, 1] }]] }, check('Signpost'), { say: 'A signpost with a pointed board. There is no text on it, because I cannot write on surfaces.' }],
    changes: [
      { ask: 'Add a second sign below it that points the other way.', right: (t, was) => { const [low, high] = signs(t).sort((a, b) => a.middle[1] - b.middle[1]); return [['has two signs', signs(t).length === 2], ['the new one is below', !!high && low.max[1] < high.min[1] + 0.02], ['it points the other way', !!high && pointed(low) * pointed(high) < 0], ['is as high as before', nearly(t.size[1], was.size[1])]]; },
        do: [{ calls: [['copy_part', { part: 'Sign', name: 'Lower sign', position: [-0.3, 1.6, 0.06], rotation: [0, 180, 0] }]] }, check('Signpost'), { say: 'There is a second sign that points to the left.' }] },
      { ask: 'Shorten the post by 50 cm, with the signs still near its top.', right: (t, was) => [['is 50 cm shorter', near(t.size[1], was.size[1] - 0.5, 0.03)], ['both signs are still there', signs(t).length === 2], ['they are near the top', signs(t).every((s) => s.middle[1] > t.size[1] * 0.55)]],
        do: [{ calls: [['change_part', { part: 'Post', position: [0, 0.85, 0], scale: [0.1, 1.7, 0.1] }], ['change_part', { part: 'Sign', position: [0.3, 1.4, 0.06] }], ['change_part', { part: 'Lower sign', position: [-0.3, 1.1, 0.06] }]] }, check('Signpost'), { say: 'It is 1.7 m high now, and the signs moved down with it.' }] },
    ],
  },
  {
    name: 'Toy car', ask: 'A small wooden toy car with four wheels that can be driven.', fewest: 6, reach: [0.1, 0.5], leaveOut: 'Front left wheel',
    right: (t) => { const w = wheels(t); return [['can be driven', t.works('car').length === 1], ['has four round wheels on the ground', w.length === 4 && w.every((p) => near(p.min[1], t.min[1], 0.004) && nearly(p.size[1], p.size[2], 0.06))], ['left and right are alike', w.length === 4 && near(w.reduce((s, p) => s + p.middle[0] - t.middle[0], 0), 0, 0.004)], ['is longer than wide', t.size[2] > t.size[0]]]; },
    build: [{ calls: [group('Toy car'), add('Body', 'box', 'Toy car', [0, 0.06, 0], [0.1, 0.045, 0.22], { color: '#c8452f', roughness: 0.5 }), add('Cabin', 'box', 'Toy car', [0, 0.1, -0.01], [0.085, 0.045, 0.11], WOOD),
      ...[['Front left', 1, 1], ['Front right', -1, 1], ['Back left', 1, -1], ['Back right', -1, -1]].map(([n, x, z]) => add(`${n} wheel`, 'cylinder', 'Toy car', [x * 0.055, 0.025, z * 0.07], [0.05, 0.02, 0.05], { ...DARK, rotation: [0, 0, 90] }))] },
    { calls: [['edit_shape', { part: 'Cabin', do: 'resize', on: 'faces', where: 'top', times: [0.85, 1, 0.75] }], ['edit_shape', { part: 'Body', do: 'round', on: 'edges', where: 'all', amount: 0.006 }], ['make_it_work', { part: 'Toy car', is: 'car', topSpeed: 2 }], ['check', { part: 'Toy car' }]] }, { say: 'A red toy car, 22 cm long, that can be driven.' }],
    changes: [
      { ask: 'Give it bigger wheels.', right: (t, was) => { const [now, old] = [wheels(t), wheels(was)]; return [['the wheels are bigger', now.length === 4 && now.every((p) => p.size[1] > old[0].size[1] * 1.15)], ['all are alike and on the ground', now.length === 4 && now.every((p) => nearly(p.size[1], now[0].size[1]) && near(p.min[1], t.min[1], 0.004))], ['can still be driven', t.works('car').length === 1]]; },
        do: [{ calls: [...[['Front left', 1, 1], ['Front right', -1, 1], ['Back left', 1, -1], ['Back right', -1, -1]].map(([n, x, z]) => ['change_part', { part: `${n} wheel`, position: [x * 0.055, 0.035, z * 0.07], scale: [0.07, 0.02, 0.07] }]), ['change_part', { part: 'Body', position: [0, 0.07, 0] }], ['change_part', { part: 'Cabin', position: [0, 0.11, -0.01] }]] }, check('Toy car'), { say: 'The wheels are 7 cm high now, and the car sits a little higher.' }] },
      { ask: 'Put a roof rack on it.', right: (t, was) => { const rack = t.since(was), room = t.room(rack); return [['has something new on the roof', !!room && room.max[1] > was.max[1] && room.min[1] > was.max[1] - 0.03], ['it is not wider or longer than the car', same(t, was, [0, 2])], ['it is made of bars', rack.length >= 3], ['can still be driven', t.works('car').length === 1 && wheels(t).length === 4]]; },
        do: [{ calls: [group('Roof rack', 'Toy car'), ...[-1, 1].map((x) => add(x < 0 ? 'Right rail' : 'Left rail', 'box', 'Roof rack', [x * 0.03, 0.1385, -0.01], [0.006, 0.014, 0.075], IRON)), ...[-1, 0, 1].map((z) => add(`Bar ${z + 2}`, 'box', 'Roof rack', [0, 0.1435, -0.01 + z * 0.03], [0.07, 0.004, 0.005], IRON))] }, check('Toy car'), { say: 'There is a small iron rack on the roof.' }] },
    ],
  },
];

function GLASS() { return { color: '#cfe4ea', roughness: 0.05, opacity: 0.3 }; }
function WHITE() { return { color: '#eceff1', roughness: 0.35 }; }
function even(list) { const gaps = list.slice(1).map((b, i) => b.middle[1] - list[i].middle[1]); return gaps.length > 0 && gaps.every((g) => nearly(g, gaps.reduce((s, v) => s + v, 0) / gaps.length, 0.1)); }
/** The drawers of a chest from the bottom up, each with everything that slides with it. */
function drawers(thing) {
  const ids = thing.works('drawer').flatMap((n) => n.kind.drawers ?? []);
  return ids.map((id) => thing.parts.filter((p) => p.path.some((n) => n.id === id))).filter((l) => l.length).map((parts) => ({ parts, ...thing.room(parts) })).sort((a, b) => a.min[1] - b.min[1]);
}
/** How wide a thing is at a height, given as a share of its own. */
function across(thing, share) {
  const y = thing.min[1] + thing.size[1] * share, found = [];
  for (const { corners, triangles } of thing.parts) for (const t of triangles) t.forEach((from, i) => {
    const [a, b] = [corners[from], corners[t[(i + 1) % 3]]];
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) found.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
  });
  return found.length ? Math.max(...found) - Math.min(...found) : 0;
}
/** Low metal rings or discs around something. */
function hoops(thing) { return thing.parts.filter((p) => p.metalness > 0.5 && p.size[1] < thing.size[1] * 0.2 && p.size[0] > thing.size[0] * 0.7); }
function pole(thing) { return thing.parts.find((p) => p.size[1] > thing.size[1] * 0.7 && p.size[0] < p.size[1] * 0.2); }
/** 1 if a board gets lower towards the right, -1 if towards the left. */
function pointed(sign) {
  const high = (x) => { const at = sign.corners.filter((c) => Math.abs(c[0] - x) < sign.size[0] * 0.03).map((c) => c[1]); return Math.max(...at) - Math.min(...at); };
  const [left, right] = [high(sign.min[0]), high(sign.max[0])];
  return right < left * 0.6 ? 1 : left < right * 0.6 ? -1 : 0;
}

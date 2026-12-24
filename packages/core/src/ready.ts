import type { Kind, SceneNode } from './format.ts';
import { bevel, edgesOf, meshFor, moveCorners, type Mesh } from './mesh.ts';

/** The parts of the things that come ready-made. The first one is the thing itself, and the rest are inside it. */

export type Part = Partial<Omit<SceneNode, 'shape' | 'light' | 'id'>> & { id: string; shape?: Partial<SceneNode['shape']>; light?: Partial<SceneNode['light']> };
type Vec3 = [number, number, number];

/** A box of a real size with softened edges. Narrowed, its top is smaller than its foot. */
function block([w, h, d]: Vec3, edge: number, narrowed = 1): Mesh {
  const box = meshFor('box');
  const sized = moveCorners(box, new Set(box.corners.keys()), ([x, y, z]) => [x * w * (y > 0 ? narrowed : 1), y * h, z * d * (y > 0 ? narrowed : 1)]);
  return bevel(sized, edgesOf(sized), edge).mesh;
}

const WOOD = '#a8683c', FRAME = '#efe9df', METAL = '#c9ccd2', DARK = '#23262d', PAINT = '#e2452f';

/** Wide enough for the box that a new scene begins with. */
const DOOR = { width: 1.3, height: 2.2, thick: 0.06, gap: 0.025, frame: 0.1 };

function door(): Part[] {
  const { width, height, thick, gap, frame } = DOOR;
  const post = width / 2 + gap + frame / 2;
  const wood = { color: FRAME, roughness: 0.6 };
  const panel = (id: string, y: number, h: number): Part => ({ id, name: 'Panel', parent: 'leaf', position: [0, y, 0], shape: { type: 'box', mesh: block([width * 0.68, h, thick + 0.02], 0.008), color: '#b97a4b', roughness: 0.5 } });
  const knob = (id: string, side: number): Part => ({ id, name: 'Handle', parent: 'leaf', position: [width / 2 - 0.1, -0.08, side * (thick / 2 + 0.04)], scale: [0.08, 0.08, 0.08], shape: { type: 'sphere', color: METAL, metalness: 1, roughness: 0.25 } });
  return [
    { id: 'door', kind: { is: 'door', leaf: 'leaf', hinge: 'left', widest: 90 } },
    { id: 'left', name: 'Left post', parent: 'door', position: [-post, (height + gap) / 2, 0], scale: [frame, height + gap, frame], shape: { type: 'box', ...wood }, body: 'solid' },
    { id: 'right', name: 'Right post', parent: 'door', position: [post, (height + gap) / 2, 0], scale: [frame, height + gap, frame], shape: { type: 'box', ...wood }, body: 'solid' },
    { id: 'top', name: 'Top', parent: 'door', position: [0, height + gap + frame / 2, 0], scale: [width + 2 * (gap + frame), frame, frame], shape: { type: 'box', ...wood }, body: 'solid' },
    { id: 'leaf', name: 'Leaf', parent: 'door', position: [0, height / 2 + 0.01, 0], shape: { type: 'box', mesh: block([width, height - 0.02, thick], 0.008), color: WOOD, roughness: 0.5 } },
    panel('upper', height * 0.24, height * 0.36), panel('lower', -height * 0.24, height * 0.36), knob('front-handle', 1), knob('back-handle', -1),
  ];
}

/** Faces +Z, as the player does. */
function car(): Part[] {
  const radius = 0.36;
  const body = (id: string, name: string, position: Vec3, mesh: Mesh, look: object): Part => ({ id, name, parent: 'car', position, shape: { type: 'box', mesh, ...look } });
  const paint = { color: PAINT, roughness: 0.22, metalness: 0.15 };
  const light = (id: string, name: string, x: number, z: number, color: string): Part => ({ id, name, parent: 'car', position: [x, 0.66, z], scale: [0.34, 0.14, 0.06], shape: { type: 'box', color, glow: 1.2 } });
  const wheels = ([['front-left', 1, 1], ['front-right', -1, 1], ['back-left', 1, -1], ['back-right', -1, -1]] as const).flatMap(([id, x, z]): Part[] => [
    { id, name: `${id[0]!.toUpperCase()}${id.slice(1).replace('-', ' ')} wheel`, parent: 'car', position: [x * 0.78, radius, z * 1.12], rotation: [0, 0, 90], scale: [radius * 2, 0.26, radius * 2], shape: { type: 'cylinder', color: DARK, roughness: 0.85 } },
    // Not round, so that a turning wheel can be seen to turn.
    ...[0, 90].map((turn): Part => ({ id: `${id}-hub-${turn}`, name: 'Hub', parent: id, rotation: [0, turn, 0], scale: [0.66, 1.06, 0.16], shape: { type: 'box', color: METAL, metalness: 0.9, roughness: 0.3 } })),
  ]);
  return [
    { id: 'car', kind: { is: 'car', wheels: ['front-left', 'front-right', 'back-left', 'back-right'], topSpeed: 10 } },
    body('body', 'Body', [0, 0.63, 0], block([1.62, 0.5, 3.5], 0.1), paint),
    body('cabin', 'Windows', [0, 1.1, -0.2], block([1.42, 0.5, 1.8], 0.06, 0.78), { color: '#1d2836', roughness: 0.08, metalness: 0.5 }),
    body('roof', 'Roof', [0, 1.36, -0.2], block([1.16, 0.07, 1.46], 0.025), paint),
    body('bumper', 'Skirt', [0, 0.44, 0], block([1.5, 0.16, 3.62], 0.05), { color: DARK, roughness: 0.7 }),
    light('lamp-left', 'Headlight', 0.54, 1.74, '#fff3cf'), light('lamp-right', 'Headlight', -0.54, 1.74, '#fff3cf'),
    light('tail-left', 'Tail light', 0.54, -1.74, '#ff2d1f'), light('tail-right', 'Tail light', -0.54, -1.74, '#ff2d1f'),
    ...wheels,
  ];
}

function lamp(): Part[] {
  const metal = { color: DARK, roughness: 0.4, metalness: 0.6 };
  return [
    { id: 'lamp', kind: { is: 'lamp', on: true } },
    { id: 'foot', name: 'Foot', parent: 'lamp', position: [0, 0.03, 0], scale: [0.5, 0.06, 0.5], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'pole', name: 'Pole', parent: 'lamp', position: [0, 0.8, 0], scale: [0.05, 1.5, 0.05], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'globe', name: 'Globe', parent: 'lamp', position: [0, 1.7, 0], scale: [0.42, 0.42, 0.42], shape: { type: 'sphere', color: '#ffdca3', roughness: 0.4, glow: 1.6 } },
    { id: 'light', name: 'Lamp light', parent: 'lamp', position: [0, 1.7, 0], light: { type: 'lamp', color: '#ffd9a0', intensity: 9 } },
  ];
}

/** A chest with three drawers. Its front faces +Z. */
function chest(): Part[] {
  const w = 0.9, h = 0.84, d = 0.46, thick = 0.03, foot = 0.08;
  const wood = { color: WOOD, roughness: 0.5 }, pale = { color: '#d9b48a', roughness: 0.7 };
  const board = (id: string, name: string, position: Vec3, scale: Vec3): Part => ({ id, name, parent: 'chest', position, scale, shape: { type: 'box', ...wood }, body: 'solid' });
  const room = (h - 2 * thick) / 3, tall = room - 0.02, wide = w - 2 * thick - 0.02;
  const drawer = (n: number): Part[] => {
    const id = `drawer-${n}`, y = foot + thick + room * (n - 0.5);
    const side = (part: string, name: string, position: Vec3, scale: Vec3): Part => ({ id: `${id}-${part}`, name, parent: id, position, scale, shape: { type: 'box', ...pale } });
    return [
      { id, name: ['Lower', 'Middle', 'Upper'][n - 1] + ' drawer', parent: 'chest', position: [0, y, d / 2 - 0.011], shape: { type: 'box', mesh: block([wide, tall, 0.022], 0.006), color: '#b97a4b', roughness: 0.5 } },
      side('floor', 'Floor', [0, -tall * 0.38, -d * 0.45], [wide - 0.04, 0.01, d * 0.85]), side('left', 'Side', [-wide / 2 + 0.025, -tall * 0.08, -d * 0.45], [0.012, tall * 0.6, d * 0.85]),
      side('right', 'Side', [wide / 2 - 0.025, -tall * 0.08, -d * 0.45], [0.012, tall * 0.6, d * 0.85]), side('back', 'Back', [0, -tall * 0.08, -d * 0.87], [wide - 0.04, tall * 0.6, 0.012]),
      { id: `${id}-knob`, name: 'Knob', parent: id, position: [0, 0, 0.03], scale: [0.05, 0.05, 0.05], shape: { type: 'sphere', color: METAL, metalness: 1, roughness: 0.25 } },
    ];
  };
  const middle = foot + h / 2;
  return [
    { id: 'chest', kind: { is: 'drawer', drawers: ['drawer-3', 'drawer-2', 'drawer-1'], front: 'front', reach: 0.75 } },
    board('left', 'Side', [-w / 2 + thick / 2, middle, 0], [thick, h, d]), board('right', 'Side', [w / 2 - thick / 2, middle, 0], [thick, h, d]),
    board('top', 'Top', [0, foot + h + thick / 2, 0], [w + 0.04, thick, d + 0.04]), board('bottom', 'Bottom', [0, foot + thick / 2, 0], [w - 2 * thick, thick, d]),
    board('back', 'Back', [0, middle, -d / 2 + 0.006], [w - 2 * thick, h, 0.012]), board('base', 'Base', [0, foot / 2, -0.02], [w - 0.08, foot, d - 0.08]),
    ...[1, 2, 3].flatMap(drawer),
  ];
}

function wallSwitch(): Part[] {
  const metal = { color: DARK, roughness: 0.4, metalness: 0.6 };
  return [
    { id: 'switch', kind: { is: 'switch', lever: 'lever', works: [] } },
    { id: 'foot', name: 'Foot', parent: 'switch', position: [0, 0.02, 0], scale: [0.36, 0.04, 0.36], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'post', name: 'Post', parent: 'switch', position: [0, 0.5, 0], scale: [0.06, 1, 0.06], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'plate', name: 'Plate', parent: 'switch', position: [0, 1.1, 0], shape: { type: 'box', mesh: block([0.24, 0.34, 0.05], 0.012), color: FRAME, roughness: 0.5 } },
    { id: 'lever', name: 'Lever', parent: 'switch', position: [0, 1.1, 0.032], shape: { type: 'box', mesh: block([0.11, 0.19, 0.05], 0.01), color: PAINT, roughness: 0.4 } },
  ];
}

function fan(): Part[] {
  const metal = { color: DARK, roughness: 0.4, metalness: 0.6 }, middle = 1.25;
  return [
    { id: 'fan', kind: { is: 'fan', blades: 'blades', axle: 'z', speed: 2, on: true } },
    { id: 'foot', name: 'Foot', parent: 'fan', position: [0, 0.03, -0.1], scale: [0.5, 0.06, 0.5], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'pole', name: 'Pole', parent: 'fan', position: [0, 0.62, -0.1], scale: [0.05, 1.2, 0.05], shape: { type: 'cylinder', ...metal }, body: 'solid' },
    { id: 'motor', name: 'Motor', parent: 'fan', position: [0, middle, -0.08], rotation: [90, 0, 0], scale: [0.18, 0.2, 0.18], shape: { type: 'cylinder', ...metal } },
    { id: 'blades', name: 'Blades', parent: 'fan', position: [0, middle, 0.06] },
    { id: 'hub', name: 'Hub', parent: 'blades', rotation: [90, 0, 0], scale: [0.12, 0.08, 0.12], shape: { type: 'cylinder', color: METAL, metalness: 0.9, roughness: 0.3 } },
    ...[0, 120, 240].flatMap((turn, i): Part[] => [
      { id: `arm-${i}`, name: 'Arm', parent: 'blades', rotation: [0, 0, turn] },
      { id: `blade-${i}`, name: 'Blade', parent: `arm-${i}`, position: [0, 0.21, 0], rotation: [0, 24, 0], shape: { type: 'box', mesh: block([0.17, 0.34, 0.012], 0.005), color: '#7fb4d6', roughness: 0.35 } },
    ]),
  ];
}

function ball(): Part[] {
  const size = 0.44;
  // A stripe, so that a rolling ball can be seen to roll.
  const stripe = (id: string, rotation: Vec3): Part => ({ id, name: 'Stripe', parent: 'ball', rotation, scale: [1.012, 0.09, 1.012], shape: { type: 'cylinder', color: '#f6f1e7', roughness: 0.5 } });
  return [{ id: 'ball', scale: [size, size, size], shape: { type: 'sphere', color: PAINT, roughness: 0.45 }, kind: { is: 'ball', bounce: 0.7 } }, stripe('one', [0, 0, 0]), stripe('two', [90, 0, 0])];
}

/** Cloth that hangs in folds, seen from both sides. */
function folds(w: number, h: number, count: number, deep: number): Mesh {
  const across = count * 8, down = 6, thick = 0.006;
  const corners: Vec3[] = [], faces: number[][] = [];
  for (const side of [1, -1]) for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) {
    const fold = Math.cos((i / across) * count * 2 * Math.PI) * deep * (0.75 + 0.25 * (j / down));
    corners.push([(i / across - 0.5) * w, (0.5 - j / down) * h, fold + (side * thick) / 2]);
  }
  const at = (side: number, i: number, j: number) => side * (across + 1) * (down + 1) + j * (across + 1) + i;
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    faces.push([at(0, i, j), at(0, i, j + 1), at(0, i + 1, j + 1), at(0, i + 1, j)], [at(1, i, j), at(1, i + 1, j), at(1, i + 1, j + 1), at(1, i, j + 1)]);
  }
  const rim = [
    ...Array.from({ length: across }, (_, i) => [i, 0]), ...Array.from({ length: down }, (_, j) => [across, j]),
    ...Array.from({ length: across }, (_, i) => [across - i, down]), ...Array.from({ length: down }, (_, j) => [0, down - j]),
  ] as [number, number][];
  rim.forEach(([i, j], n) => { const [k, l] = rim[(n + 1) % rim.length]!; faces.push([at(0, i, j), at(0, k, l), at(1, k, l), at(1, i, j)]); });
  return { corners, faces };
}

function curtain(): Part[] {
  const w = 1.8, h = 2.1, top = 2.25, metal = { color: METAL, metalness: 0.9, roughness: 0.3 };
  const end = (id: string, x: number): Part => ({ id, name: 'Knob', parent: 'curtain', position: [x, top, 0], scale: [0.09, 0.09, 0.09], shape: { type: 'sphere', ...metal } });
  const post = (id: string, x: number): Part => ({ id, name: 'Post', parent: 'curtain', position: [x, top / 2, 0], scale: [0.04, top, 0.04], shape: { type: 'cylinder', ...metal }, body: 'solid' });
  return [
    { id: 'curtain', kind: { is: 'cloth', sheet: 'sheet', wind: 0 } },
    { id: 'rod', name: 'Rod', parent: 'curtain', position: [0, top, 0], rotation: [0, 0, 90], scale: [0.035, w + 0.24, 0.035], shape: { type: 'cylinder', ...metal } },
    end('left', -w / 2 - 0.12), end('right', w / 2 + 0.12), post('left-post', -w / 2 - 0.12), post('right-post', w / 2 + 0.12),
    { id: 'sheet', name: 'Curtain', parent: 'curtain', position: [0, top - h / 2, 0], shape: { type: 'box', mesh: folds(w, h, 9, 0.045), color: '#c8553d', roughness: 0.9 } },
  ];
}

function pane(): Part[] {
  const w = 1.4, h = 2, frame = 0.07, look = { color: FRAME, roughness: 0.6 };
  const bar = (id: string, name: string, position: Vec3, scale: Vec3): Part => ({ id, name, parent: 'window', position, scale, shape: { type: 'box', ...look }, body: 'solid' });
  return [
    { id: 'window', kind: { is: 'glass', pane: 'pane', strength: 5 } },
    bar('left', 'Left', [-(w - frame) / 2, h / 2, 0], [frame, h, 0.09]), bar('right', 'Right', [(w - frame) / 2, h / 2, 0], [frame, h, 0.09]),
    bar('top', 'Top', [0, h - frame / 2, 0], [w - 2 * frame, frame, 0.09]), bar('bottom', 'Bottom', [0, frame / 2, 0], [w - 2 * frame, frame, 0.09]),
    { id: 'pane', name: 'Glass', parent: 'window', position: [0, h / 2, 0], scale: [w - 2 * frame, h - 2 * frame, 0.014], shape: { type: 'box', color: '#a9d6e5', opacity: 0.32, roughness: 0.05 }, body: 'solid' },
  ];
}

/** A character is a model with a skeleton, so it can only be brought along. */
export type ReadyMade = Exclude<Kind['is'], 'character'>;

export const READY: Record<ReadyMade, { name: string; parts: () => Part[]; /** Half its width, for finding it a free place. */ half: number; /** How far above the ground its middle is. */ lift?: number }> = {
  door: { name: 'Door', parts: door, half: 0.9 }, car: { name: 'Car', parts: car, half: 2 }, lamp: { name: 'Floor lamp', parts: lamp, half: 0.4 },
  drawer: { name: 'Chest of drawers', parts: chest, half: 0.6 }, switch: { name: 'Switch', parts: wallSwitch, half: 0.3 }, fan: { name: 'Fan', parts: fan, half: 0.5 },
  ball: { name: 'Ball', parts: ball, half: 0.3, lift: 0.22 }, cloth: { name: 'Curtain', parts: curtain, half: 1.1 }, glass: { name: 'Window', parts: pane, half: 0.8 },
};

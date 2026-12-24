import { freeId, type Spent, updateNode, withDescendants } from './edit.ts';
import { FEWEST_WHEELS, MOST_LAMPS, parseScene, type Kind, type Scene, type SceneNode } from './format.ts';
import { bevel, edgesOf, meshFor, middleOf, moveCorners, type Mesh } from './mesh.ts';

/** Things that work by themselves: made ready, or made out of something that is already there. */

export type KindName = Kind['is'];
type Part = Partial<Omit<SceneNode, 'shape' | 'light' | 'id'>> & { id: string; shape?: Partial<SceneNode['shape']>; light?: Partial<SceneNode['light']> };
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

const READY: Record<KindName, { name: string; parts: () => Part[]; /** Half its width, for finding it a free place. */ half: number }> = {
  door: { name: 'Door', parts: door, half: 0.9 }, car: { name: 'Car', parts: car, half: 2 }, lamp: { name: 'Floor lamp', parts: lamp, half: 0.4 },
};
export const nameOfKind = (is: KindName): string => READY[is].name;
export const roomFor = (is: KindName): number => READY[is].half;

export const countLamps = (nodes: Iterable<SceneNode>): number => [...nodes].filter((n) => n.light?.type === 'lamp').length;

/** Adds a ready-made thing. The scene has to have room for its lamps. */
export function addThing(scene: Scene, is: KindName, position: Vec3, spent?: Spent): { scene: Scene; id: string } {
  const { name, parts } = READY[is];
  const made = parts();
  const taken: { id: string }[] = [...scene.nodes];
  const ids = new Map(made.map((part) => {
    const id = freeId(taken, 'node', spent);
    taken.push({ id });
    return [part.id, id];
  }));
  const to = (id: string) => ids.get(id)!;
  const first = made[0]!;
  const names = new Set(scene.nodes.map((n) => n.name));
  let called = name;
  for (let n = 2; names.has(called); n++) called = `${name} ${n}`;
  const nodes = parseScene({
    formatVersion: 1,
    nodes: made.map((part) => ({
      ...part, id: to(part.id), ...(part.parent ? { parent: to(part.parent) } : {}),
      ...(part === first ? { position, name: called, kind: renamed(part.kind!, to) } : {}),
    })),
  }).nodes;
  return { id: to(first.id), scene: { ...scene, nodes: [...scene.nodes, ...nodes] } };
}

const renamed = (kind: Kind, to: (id: string) => string): Kind =>
  (kind.is === 'door' ? { ...kind, leaf: to(kind.leaf!) } : kind.is === 'car' ? { ...kind, wheels: kind.wheels.map(to) } : kind);

/** The thing that a node is, or is a part of. */
export function thingOf(scene: Scene, id: string | null): SceneNode | null {
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));
  for (let n = id ? nodes.get(id) : undefined; n; n = n.parent ? nodes.get(n.parent) : undefined) if (n.kind) return n;
  return null;
}

/** Makes something into a thing that works, or with null into a plain one again. Answers in words when it cannot be done. */
export function setKind(scene: Scene, id: string, is: KindName | null, spent?: Spent): Scene | string {
  const node = scene.nodes.find((n) => n.id === id)!;
  if ((node.kind?.is ?? null) === is) return scene;
  const { kind: _, ...plain } = node;
  // Only a door can open.
  const base: Scene = {
    ...scene, nodes: scene.nodes.map((n) => (n === node ? plain : n)),
    interactions: scene.interactions.filter(({ when }) => !(when.event === 'open' && when.node === id)),
  };
  if (!is) return base;
  const inside = [...withDescendants(scene, id)].filter((x) => x !== id).map((x) => scene.nodes.find((n) => n.id === x)!);
  const named = (word: RegExp) => inside.filter((n) => !n.light && word.test(n.name ?? ''));
  if (is === 'door') {
    const leaf = named(/\bleaf\b/i)[0];
    if (!leaf && !node.shape && !node.asset) return 'A door needs something that swings. Name a part inside it "Leaf", or choose a shape.';
    return updateNode(base, id, { kind: { is, ...(leaf ? { leaf: leaf.id } : {}), hinge: 'left', widest: 90 } });
  }
  if (is === 'car') {
    const wheels = named(/wheel/i).slice(0, 8);
    if (wheels.length < FEWEST_WHEELS) return `A car needs at least ${FEWEST_WHEELS} parts inside it with "wheel" in their names.`;
    return updateNode(base, id, { kind: { is, wheels: wheels.map((n) => n.id), topSpeed: 10 } });
  }
  const lit = updateNode(base, id, { kind: { is, on: true } });
  if (countLamps(inside)) return lit;
  if (countLamps(scene.nodes) >= MOST_LAMPS) return `A scene can have up to ${MOST_LAMPS} lamps.`;
  // At the top of it, in units of its own.
  const top: Vec3 = node.shape ? middleOf(node.shape.mesh ?? meshFor(node.shape.type), (node.shape.mesh ?? meshFor(node.shape.type)).corners.keys()) : [0, 0.5, 0];
  const [light] = parseScene({ formatVersion: 1, nodes: [{ id: freeId(scene.nodes, 'node', spent), name: 'Lamp light', position: top, light: { type: 'lamp', color: node.shape?.color ?? '#ffd9a0', intensity: 8 } }] }).nodes;
  return {
    ...lit, nodes: [...lit.nodes.map((n) => (n.id === id && n.shape && !n.shape.glow ? { ...n, shape: { ...n.shape, glow: 1.5 } } : n)), { ...light!, parent: id }],
  };
}

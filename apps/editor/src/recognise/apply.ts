import { addNode, countLamps, freeId, MOST_LAMPS, MOST_PARTS, parseScene, removeNode, type Kind, type KindName, type Scene, type SceneNode, type Spent } from '@veyra/core';
import type { Guess } from './rules.ts';

/** Makes an imported model work as what it is: what moves becomes an object of its own, inside the model. */

const CALLED: Record<KindName, string> = { door: 'Leaf', drawer: 'Drawer', car: 'Wheel', fan: 'Blades', switch: 'Lever', cloth: 'Cloth', glass: 'Glass', lamp: 'Light', ball: 'Ball', character: 'Character' };
/** One of these has one part. A model with more of them, like a double door, has that many inside it. */
const ALONE = new Set<KindName>(['door', 'fan', 'cloth', 'glass']);

/** The parts that were taken out of a model before. */
export const takenOut = (scene: Scene, id: string): SceneNode[] => {
  const node = scene.nodes.find((n) => n.id === id);
  return node?.asset ? scene.nodes.filter((n) => n.parent === id && n.asset === node.asset && n.parts) : [];
};

/** The plain model again, with everything back in its place. */
export function plain(scene: Scene, id: string): Scene {
  let next = scene;
  for (const part of takenOut(scene, id)) next = removeNode(next, part.id);
  return { ...next, nodes: next.nodes.map((n) => { if (n.id !== id) return n; const { kind: _, without: __, ...rest } = n; return rest; }) };
}

/** The scene with that model as what the guess says. Its loose pieces have been split already, so every part is a thing in the file. Or in words why not. */
export function working(scene: Scene, id: string, guess: Guess, spent?: Spent): Scene | string {
  const from = plain(scene, id), node = from.nodes.find((n) => n.id === id);
  if (!node?.asset) return 'Only an imported model can be taken apart.';
  if (guess.parts.length > MOST_PARTS) return 'It has too many parts.';
  const { parts, is } = guess;
  const called = (i: number) => (parts.length > 1 ? `${CALLED[is]} ${i + 1}` : CALLED[is]);
  let next = from;
  const ids = parts.map((part, i) => {
    const kind = ALONE.has(is) && parts.length > 1 ? kindOf(guess, part) : undefined;
    const made = addNode(next, { name: called(i), parent: id, asset: node.asset!, parts: [part.place], ...(kind ? { kind } : {}) }, spent);
    next = made.scene;
    return made.id;
  });
  const one = parts.length === 1 ? parts[0] : undefined;
  const kind: Kind | null = ALONE.has(is) ? (parts.length > 1 ? null : { ...kindOf(guess, one ?? guess), ...(one ? { [PART[is]!]: ids[0]! } : {}) } as Kind)
    : is === 'drawer' ? { is, drawers: ids, front: guess.front ?? 'front', reach: 0.75 }
      : is === 'car' ? { is, wheels: ids, topSpeed: 10 }
        : is === 'switch' ? { is, ...(ids[0] ? { lever: ids[0] } : {}), works: [] }
          : is === 'lamp' ? { is, on: true } : is === 'ball' ? { is, bounce: 0.7 } : { is: 'character' };
  next = { ...next, nodes: next.nodes.map((n) => (n.id === id ? { ...n, ...(kind ? { kind } : {}), ...(parts.length ? { without: parts.map((p) => p.place) } : {}) } : n)) };
  if (is !== 'lamp') return next;
  if (countLamps(from.nodes) >= MOST_LAMPS) return `A scene can have up to ${MOST_LAMPS} lamps.`;
  const [light] = parseScene({ formatVersion: 1, nodes: [{ id: freeId(next.nodes, 'node', spent), name: 'Lamp light', position: guess.bulb ?? [0, 0.5, 0], light: { type: 'lamp', color: '#ffd9a0', intensity: 8 } }] }).nodes;
  return { ...next, nodes: [...next.nodes, { ...light!, parent: id }] };
}

const PART: Partial<Record<KindName, string>> = { door: 'leaf', fan: 'blades', cloth: 'sheet', glass: 'pane' };

function kindOf({ is }: Guess, { hinge = 'left', axle = 'y' }: Pick<Guess, 'hinge' | 'axle'>): Kind {
  switch (is) {
    case 'door': return { is, hinge, widest: 90 };
    case 'fan': return { is, axle, speed: axle === 'y' ? 2 : 0.5, on: true };
    case 'cloth': return { is, wind: 0 };
    default: return { is: 'glass', strength: 5 };
  }
}

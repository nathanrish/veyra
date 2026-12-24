import { freeId, type Spent, withDescendants } from './edit.ts';
import { FEWEST_WHEELS, happensTo, MOST_DRAWERS, MOST_LAMPS, parseScene, withParts, type Kind, type Scene, type SceneNode } from './format.ts';
import { meshFor, middleOf } from './mesh.ts';
import { READY, type ReadyMade } from './ready.ts';

/** Things that work by themselves: made ready, or made out of something that is already there. */

export type KindName = Kind['is'];
export type { ReadyMade };
type Vec3 = [number, number, number];

export const nameOfKind = (is: ReadyMade): string => READY[is].name;
export const roomFor = (is: ReadyMade): number => READY[is].half;

export const countLamps = (nodes: Iterable<SceneNode>): number => [...nodes].filter((n) => n.light?.type === 'lamp').length;

/** Adds a ready-made thing. The scene has to have room for its lamps. */
export function addThing(scene: Scene, is: ReadyMade, [x, y, z]: Vec3, spent?: Spent): { scene: Scene; id: string } {
  const { name, parts, lift = 0 } = READY[is];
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
      ...(part === first ? { position: [x, y + lift, z], name: called, kind: withParts(part.kind!, to) } : {}),
    })),
  }).nodes;
  return { id: to(first.id), scene: { ...scene, nodes: [...scene.nodes, ...nodes] } };
}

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
  const kindless: Scene = { ...scene, nodes: scene.nodes.map((n) => (n === node ? plain : n)) };
  const inside = [...withDescendants(scene, id)].filter((x) => x !== id).map((x) => scene.nodes.find((n) => n.id === x)!);
  const named = (word: RegExp) => inside.filter((n) => !n.light && word.test(n.name ?? ''));
  const drawn = !!(node.shape || node.asset);
  const as = (kind: Kind | undefined): Scene => ({
    ...kindless,
    nodes: kind ? kindless.nodes.map((n) => (n.id === id ? { ...n, kind } : n)) : kindless.nodes,
    // Only some things can open or break.
    interactions: scene.interactions.filter(({ when }) => !((when.event === 'open' || when.event === 'break') && when.node === id && !happensTo(kind, when.event))),
  });
  switch (is) {
    case null: return as(undefined);
    case 'door': {
      const leaf = named(/\bleaf\b/i)[0];
      if (!leaf && !drawn) return 'A door needs something that swings. Name a part inside it "Leaf", or choose a shape.';
      return as({ is, ...(leaf ? { leaf: leaf.id } : {}), hinge: 'left', widest: 90 });
    }
    case 'drawer': {
      const all = named(/drawer/i), ids = new Set(all.map((n) => n.id));
      const drawers = all.filter((n) => !n.parent || !ids.has(n.parent)).slice(0, MOST_DRAWERS); // Not the handles on them.
      if (!drawers.length && !drawn) return 'A chest of drawers needs at least one part inside it with "drawer" in its name.';
      return as({ is, drawers: drawers.map((n) => n.id), front: 'front', reach: 0.75 });
    }
    case 'car': {
      const wheels = named(/wheel/i).slice(0, 8);
      if (wheels.length < FEWEST_WHEELS) return `A car needs at least ${FEWEST_WHEELS} parts inside it with "wheel" in their names.`;
      return as({ is, wheels: wheels.map((n) => n.id), topSpeed: 10 });
    }
    case 'switch': {
      const lever = named(/lever|rocker|button|toggle/i)[0];
      if (!lever && !drawn && !inside.length) return 'A switch needs something to press. Put a shape inside it first.';
      return as({ is, ...(lever ? { lever: lever.id } : {}), works: [] });
    }
    case 'fan': {
      const holder = named(/\b(blades|rotor|propeller|sails)\b/i)[0];
      const blades = named(/\bblade\b/i);
      // Several blades turn as one when the same group holds them.
      const held = blades.length > 1 ? inside.find((n) => blades.every((b) => withDescendants(scene, n.id).has(b.id))) : blades[0];
      if (!holder && !held && !drawn) return 'A fan needs a part inside it called "Blades", or a shape that spins.';
      return as({ is, ...(holder ?? held ? { blades: (holder ?? held)!.id } : {}), axle: 'y', speed: 2, on: true });
    }
    case 'ball': return drawn ? as({ is, bounce: 0.7 }) : 'A ball needs a shape. Choose one that is round.';
    case 'cloth': {
      const sheet = named(/cloth|curtain|sheet|fabric|flag|banner/i)[0];
      if (!sheet && !drawn) return 'Cloth needs something that hangs. Name a part inside it "Cloth", or choose a shape.';
      return as({ is, ...(sheet ? { sheet: sheet.id } : {}), wind: 0 });
    }
    case 'glass': {
      const pane = named(/glass|pane/i)[0];
      if (!pane && !drawn) return 'Glass needs something that breaks. Name a part inside it "Glass", or choose a shape.';
      return as({ is, ...(pane ? { pane: pane.id } : {}), strength: 5 });
    }
    case 'character': return node.asset ? as({ is }) : 'A character is a model with a skeleton. Import one, then choose this.';
    case 'lamp': {
      const lit = as({ is, on: true });
      if (countLamps(inside)) return lit;
      if (countLamps(scene.nodes) >= MOST_LAMPS) return `A scene can have up to ${MOST_LAMPS} lamps.`;
      // At the top of it, in units of its own.
      const mesh = node.shape && (node.shape.mesh ?? meshFor(node.shape.type));
      const top: Vec3 = mesh ? middleOf(mesh, mesh.corners.keys()) : [0, 0.5, 0];
      const [light] = parseScene({ formatVersion: 1, nodes: [{ id: freeId(scene.nodes, 'node', spent), name: 'Lamp light', position: top, light: { type: 'lamp', color: node.shape?.color ?? '#ffd9a0', intensity: 8 } }] }).nodes;
      return {
        ...lit, nodes: [...lit.nodes.map((n) => (n.id === id && n.shape && !n.shape.glow ? { ...n, shape: { ...n.shape, glow: 1.5 } } : n)), { ...light!, parent: id }],
      };
    }
  }
}

// Switches

/** Whether a switch can work a thing. */
export const canJoin = ({ kind }: SceneNode): boolean => kind?.is === 'lamp' || kind?.is === 'fan' || kind?.is === 'door' || kind?.is === 'drawer';

export function join(scene: Scene, id: string, works: string[]): Scene {
  return { ...scene, nodes: scene.nodes.map((n) => (n.id === id && n.kind?.is === 'switch' ? { ...n, kind: { ...n.kind, works } } : n)) };
}

/** The nearest thing for a switch to work that no other switch does yet. Doors come last, since one with a switch does not open by itself. */
export function nearestToJoin(scene: Scene, id: string): SceneNode | null {
  const [x, , z] = scene.nodes.find((n) => n.id === id)!.position;
  const taken = new Set(scene.nodes.flatMap((n) => (n.kind?.is === 'switch' ? n.kind.works : [])));
  const far = (n: SceneNode) => (n.kind?.is === 'door' || n.kind?.is === 'drawer' ? 1000 : 0) + Math.hypot(n.position[0] - x, n.position[2] - z);
  return scene.nodes.filter((n) => canJoin(n) && !taken.has(n.id)).sort((a, b) => far(a) - far(b))[0] ?? null;
}

import { parseScene, type Scene, type SceneNode } from './format.ts';

/**
 * Edits are pure functions from one valid scene to the next. Untouched parts keep their identity,
 * so the view can tell what changed by comparing references, and undo costs almost no memory.
 */

export type NewNode = Omit<Parameters<typeof completeNode>[0], 'id'> & { id?: string };

/** Runs one node through the format, which fills in defaults. */
function completeNode(node: { id: string } & Partial<Omit<SceneNode, 'id' | 'shape' | 'light'>> & {
  shape?: { type: NonNullable<SceneNode['shape']>['type']; color?: string; opacity?: number };
  light?: { type: NonNullable<SceneNode['light']>['type']; color?: string; ground?: string; intensity?: number };
}): SceneNode {
  const { asset, parent, ...rest } = node;
  const complete = parseScene({ formatVersion: 1, nodes: [rest] }).nodes[0]!;
  return { ...complete, parent: parent ?? null, ...(asset ? { asset } : {}) };
}

export function freeId(taken: Iterable<{ id: string }>, prefix: string): string {
  const used = new Set([...taken].map((x) => x.id));
  for (let i = 1; ; i++) if (!used.has(`${prefix}-${i}`)) return `${prefix}-${i}`;
}

export function addNode(scene: Scene, node: NewNode): { scene: Scene; id: string } {
  const id = node.id ?? freeId(scene.nodes, 'node');
  return { id, scene: { ...scene, nodes: [...scene.nodes, completeNode({ ...node, id })] } };
}

export function updateNode(scene: Scene, id: string, change: Partial<Omit<SceneNode, 'id'>>): Scene {
  return { ...scene, nodes: scene.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) };
}

/** The node and everything inside it. */
export function withDescendants(scene: Scene, id: string): Set<string> {
  const found = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const n of scene.nodes) {
      if (n.parent && found.has(n.parent) && !found.has(n.id)) { found.add(n.id); grew = true; }
    }
  }
  return found;
}

/** Removes a node, its contents, and every animation, reaction and model file only they used. */
export function removeNode(scene: Scene, id: string): Scene {
  const gone = withDescendants(scene, id);
  const nodes = scene.nodes.filter((n) => !gone.has(n.id));
  const used = new Set(nodes.map((n) => n.asset));
  return {
    ...scene,
    nodes,
    assets: scene.assets.filter((a) => used.has(a.id)),
    timelines: scene.timelines.map((t) => (
      t.tracks.some((track) => gone.has(track.node)) ? { ...t, tracks: t.tracks.filter((track) => !gone.has(track.node)) } : t
    )),
    interactions: scene.interactions
      .filter((it) => !('node' in it.when && gone.has(it.when.node)))
      .map((it) => (it.do.some((a) => 'node' in a && gone.has(a.node))
        ? { ...it, do: it.do.filter((a) => !('node' in a && gone.has(a.node))) } : it))
      .filter((it) => it.do.length > 0),
  };
}

/** Copies a node and its contents, one unit to the side. Animations stay with the original. */
export function duplicateNode(scene: Scene, id: string): { scene: Scene; id: string } {
  const ids = withDescendants(scene, id);
  const renamed = new Map<string, string>();
  const copies: SceneNode[] = [];
  const originals = scene.nodes.filter((n) => ids.has(n.id));
  for (const n of originals) renamed.set(n.id, freeId([...scene.nodes, ...[...renamed.values()].map((v) => ({ id: v }))], 'node'));
  for (const n of originals) {
    const copy = { ...n, id: renamed.get(n.id)! };
    if (n.id === id) {
      copy.position = [n.position[0] + 1, n.position[1], n.position[2]];
      copy.name = `${n.name ?? n.id} copy`;
    } else copy.parent = renamed.get(n.parent!)!;
    copies.push(copy);
  }
  return { id: renamed.get(id)!, scene: { ...scene, nodes: [...scene.nodes, ...copies] } };
}

/** Undo and redo. Each step keeps the scene before it, which is the exact inverse of the edit. */
export class History {
  #past: { scene: Scene; label: string }[] = [];
  #future: { scene: Scene; label: string }[] = [];
  #current: Scene;
  #mergeKey: string | null = null;

  constructor(scene: Scene, readonly limit = 200) { this.#current = scene; }

  get scene(): Scene { return this.#current; }
  get undoLabel(): string | null { return this.#past.at(-1)?.label ?? null; }
  get redoLabel(): string | null { return this.#future.at(-1)?.label ?? null; }

  /** Edits in a row with the same merge key, such as typing in one field, undo as one step. */
  commit(label: string, next: Scene, mergeKey: string | null = null): void {
    if (next === this.#current) return;
    if (mergeKey === null || mergeKey !== this.#mergeKey) {
      this.#past.push({ scene: this.#current, label });
      if (this.#past.length > this.limit) this.#past.shift();
    }
    this.#future = [];
    this.#mergeKey = mergeKey;
    this.#current = next;
  }

  /** Ends a run of merged edits, so the next one becomes its own step. */
  seal(): void { this.#mergeKey = null; }

  undo(): boolean { return this.#move(this.#past, this.#future); }
  redo(): boolean { return this.#move(this.#future, this.#past); }

  #move(from: { scene: Scene; label: string }[], to: { scene: Scene; label: string }[]): boolean {
    const step = from.pop();
    if (!step) return false;
    to.push({ scene: this.#current, label: step.label });
    this.#current = step.scene;
    this.#mergeKey = null;
    return true;
  }
}

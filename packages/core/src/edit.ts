import { FEWEST_WHEELS, parseScene, type Action, type Counter, type Kind, type Scene, type SceneNode, type Shot, type Stop } from './format.ts';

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

/** Ids that are not free, although nothing has them now. A step of a recipe may still speak of what had them. */
export type Spent = Iterable<string>;

export function freeId(taken: Iterable<{ id: string }>, prefix: string, spent: Spent = []): string {
  const used = new Set([...[...taken].map((x) => x.id), ...spent]);
  for (let i = 1; ; i++) if (!used.has(`${prefix}-${i}`)) return `${prefix}-${i}`;
}

export function addNode(scene: Scene, node: NewNode, spent?: Spent): { scene: Scene; id: string } {
  const id = node.id ?? freeId(scene.nodes, 'node', spent);
  return { id, scene: { ...scene, nodes: [...scene.nodes, completeNode({ ...node, id })] } };
}

export function updateNode(scene: Scene, id: string, change: Partial<Omit<SceneNode, 'id'>>): Scene {
  return { ...scene, nodes: scene.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) };
}

/** Whether an author has left something where it was. */
export const sameStand = (a: SceneNode, b: SceneNode): boolean => {
  const same = (x: readonly number[], y: readonly number[]) => x.every((v, i) => v === y[i]);
  return a.parent === b.parent && same(a.position, b.position) && same(a.rotation, b.rotation) && same(a.scale, b.scale);
};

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
  const nodes = scene.nodes.flatMap((n) => (gone.has(n.id) ? [] : withoutParts(n, gone)));
  const used = new Set(nodes.map((n) => n.asset));
  return {
    ...(scene.player && gone.has(scene.player.node) ? withoutPlayer(scene) : scene),
    nodes,
    assets: scene.assets.filter((a) => used.has(a.id)),
    timelines: scene.timelines.map((t) => (
      t.tracks.some((track) => gone.has(track.node)) ? { ...t, tracks: t.tracks.filter((track) => !gone.has(track.node)) } : t
    )),
    cameras: scene.cameras.some((c) => c.lookAt && gone.has(c.lookAt))
      ? scene.cameras.map((c) => (c.lookAt && gone.has(c.lookAt) ? lookingAhead(c) : c)) : scene.cameras,
    journey: stillLeading(scene.journey, (next) => 'node' in next && gone.has(next.node)),
    interactions: scene.interactions
      .filter((it) => !('node' in it.when && gone.has(it.when.node)))
      .flatMap((it) => without(it, (a) => 'node' in a && gone.has(a.node))),
  };
}

/** A thing that has lost a part it cannot work without is only itself again. */
function withoutParts(node: SceneNode, gone: ReadonlySet<string>): SceneNode {
  const { kind, ...plain } = node;
  if (kind?.is === 'door' && kind.leaf && gone.has(kind.leaf)) return plain;
  if (kind?.is !== 'car' || !kind.wheels.some((w) => gone.has(w))) return node;
  const wheels = kind.wheels.filter((w) => !gone.has(w));
  return wheels.length < FEWEST_WHEELS ? plain : { ...node, kind: { ...kind, wheels } };
}

/** A reaction less some of its steps, or nothing if none are left. */
function without<T extends { do: Action[] }>(it: T, drop: (a: Action) => boolean): T[] {
  if (!it.do.some(drop)) return [it];
  const rest = it.do.filter((a) => !drop(a));
  return rest.length ? [{ ...it, do: rest }] : [];
}

/** Stops whose way on has gone wait for a tap instead, so the journey can still be finished. */
function stillLeading(journey: Stop[], gone: (next: Stop['next']) => boolean): Stop[] {
  return journey.some((s) => gone(s.next)) ? journey.map((s) => (gone(s.next) ? { ...s, next: { event: 'tap' } } : s)) : journey;
}

function lookingAhead({ lookAt: _, ...shot }: Shot): Shot { return shot; }

function withoutPlayer({ player: _, ...scene }: Scene): Scene { return scene; }

export type Role = 'none' | 'player' | NonNullable<SceneNode['body']>;

export const roleOf = (scene: Scene, id: string): Role =>
  (scene.player?.node === id ? 'player' : scene.nodes.find((n) => n.id === id)?.body ?? 'none');

/** Gives a node its part in the game. A new player takes over from the old one and its settings. */
export function setRole(scene: Scene, id: string, role: Role): Scene {
  const base = scene.player?.node === id && role !== 'player' ? withoutPlayer(scene) : scene;
  return {
    ...base,
    ...(role === 'player' ? { player: { speed: 4, jump: 1.2, camera: 'follow' as const, ...scene.player, node: id } } : {}),
    nodes: scene.nodes.map((n) => {
      if (n.id !== id) return n;
      const { body: _, ...rest } = n;
      return role === 'none' || role === 'player' ? rest : { ...rest, body: role };
    }),
  };
}

export function addCounter(scene: Scene, spent?: Spent): { scene: Scene; id: string } {
  const id = freeId(scene.counters, 'counter', spent);
  const names = new Set(scene.counters.map((c) => c.name));
  let name = 'Points';
  for (let n = 2; names.has(name); n++) name = `Points ${n}`;
  return { id, scene: { ...scene, counters: [...scene.counters, { id, name, start: 0, show: true }] } };
}

export function updateCounter(scene: Scene, id: string, change: Partial<Omit<Counter, 'id'>>): Scene {
  return { ...scene, counters: scene.counters.map((c) => (c.id === id ? { ...c, ...change } : c)) };
}

/** Removes a counter and the rules that use it. */
export function removeCounter(scene: Scene, id: string): Scene {
  return {
    ...scene,
    counters: scene.counters.filter((c) => c.id !== id),
    journey: stillLeading(scene.journey, (next) => 'counter' in next && next.counter === id),
    interactions: scene.interactions
      .filter((it) => !('counter' in it.when && it.when.counter === id))
      .flatMap((it) => without(it, (a) => 'counter' in a && a.counter === id)),
  };
}

export function addCamera(scene: Scene, camera: Omit<Shot, 'id'>, spent?: Spent): { scene: Scene; id: string } {
  const id = freeId(scene.cameras, 'camera', spent);
  return { id, scene: { ...scene, cameras: [...scene.cameras, { ...camera, name: camera.name ?? freeName(scene.cameras, 'Camera'), id }] } };
}

export function updateCamera(scene: Scene, id: string, change: Partial<Omit<Shot, 'id'>>): Scene {
  return {
    ...scene,
    cameras: scene.cameras.map((c) => {
      if (c.id !== id) return c;
      const next = { ...c, ...change };
      return next.lookAt === undefined ? lookingAhead(next) : next;
    }),
  };
}

/** Where a camera is used: the numbers of its stops as an author counts them, and how many reaction steps show it. */
export function usesOfCamera(scene: Scene, id: string): { stops: number[]; steps: number } {
  return {
    stops: scene.journey.flatMap((s, i) => (s.camera === id ? [i + 1] : [])),
    steps: scene.interactions.flatMap((it) => it.do).filter((a) => a.action === 'view' && a.camera === id).length,
  };
}

/** Removes a camera, its stops, and the reaction steps that show it. */
export function removeCamera(scene: Scene, id: string): Scene {
  return {
    ...scene,
    cameras: scene.cameras.filter((c) => c.id !== id),
    journey: scene.journey.filter((s) => s.camera !== id),
    interactions: scene.interactions.flatMap((it) => without(it, (a) => a.action === 'view' && a.camera === id)),
  };
}

/** The first name of its kind that is free, such as "Camera 2". */
function freeName(taken: Iterable<{ name?: string }>, kind: string): string {
  const names = new Set([...taken].map((x) => x.name));
  for (let n = 1; ; n++) if (!names.has(`${kind} ${n}`)) return `${kind} ${n}`;
}

function renamedParts(kind: Kind, renamed: ReadonlyMap<string, string>): Kind {
  const to = (id: string) => renamed.get(id) ?? id;
  if (kind.is === 'door') return kind.leaf ? { ...kind, leaf: to(kind.leaf) } : kind;
  return kind.is === 'car' ? { ...kind, wheels: kind.wheels.map(to) } : kind;
}

/** Copies a node, its contents and their reactions, one unit to the side. Animations stay with the original. */
export function duplicateNode(scene: Scene, id: string, idFor?: (original: string) => string): { scene: Scene; id: string } {
  const ids = withDescendants(scene, id);
  const renamed = new Map<string, string>();
  const copies: SceneNode[] = [];
  const originals = scene.nodes.filter((n) => ids.has(n.id));
  for (const n of originals) renamed.set(n.id, idFor?.(n.id) ?? freeId([...scene.nodes, ...[...renamed.values()].map((v) => ({ id: v }))], 'node'));
  for (const n of originals) {
    const copy = { ...n, id: renamed.get(n.id)! };
    if (n.id === id) {
      copy.position = [n.position[0] + 1, n.position[1], n.position[2]];
      copy.name = `${n.name ?? n.id} copy`;
    } else copy.parent = renamed.get(n.parent!)!;
    if (copy.kind) copy.kind = renamedParts(copy.kind, renamed);
    copies.push(copy);
  }
  const renameIn = <T extends object>(x: T): T => ('node' in x && renamed.has(x.node as string) ? { ...x, node: renamed.get(x.node as string) } : x);
  const reactions = scene.interactions
    .filter((it) => 'node' in it.when && ids.has(it.when.node))
    .map((it) => ({ when: renameIn(it.when), do: it.do.map(renameIn) }));
  return { id: renamed.get(id)!, scene: { ...scene, nodes: [...scene.nodes, ...copies], interactions: [...scene.interactions, ...reactions] } };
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

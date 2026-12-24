import { CAMERA, findBrokenReferences, findMisfits, MOST_CAMERAS, MOST_COUNTERS, partsOfKind, type Scene, type SceneNode } from './format.ts';
import { carryKeys, keysOf, MOST_VERSIONS, REMOVE, resultsOf, same, settleKeys, type Listed, type Recipe, type Step, type Version } from './recipe.ts';

/**
 * Several versions of one scene, and bringing the changes of one into another. Each version is a list of steps.
 * Merging works on whole things, never inside a shape, because nobody could check the result of that.
 */

// Keeping versions

const FIRST = { id: 'v1', name: 'Original' };
export const openOf = (recipe: Recipe): Omit<Version, 'steps'> => recipe.open ?? FIRST;
/** Every version, the oldest first. */
export const versionsOf = (recipe: Recipe): Version[] =>
  [{ ...openOf(recipe), steps: recipe.steps }, ...(recipe.others ?? [])].sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

type Agreed = NonNullable<Recipe['agreed']>[number];
const between = (a: string, b: string) => ({ of }: Agreed): boolean => of.includes(a) && of.includes(b);
/** What two versions had in common last. */
export const agreedOn = (recipe: Recipe, a: string, b: string): readonly Step[] => recipe.agreed?.find(between(a, b))?.steps ?? [];
const agreeing = (recipe: Recipe, a: string, b: string, steps: readonly Step[]): Agreed[] =>
  [...(recipe.agreed ?? []).filter((x) => !between(a, b)(x)), { of: [a, b], steps }];

function sharedStart(a: readonly Step[], b: readonly Step[]): readonly Step[] {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(0, i);
}

/** Begins a version with the steps up to one of them, and opens it. The one that was open stays as it is. */
export function startVersion(recipe: Recipe, upTo: number, name: string): Recipe {
  if ((recipe.others?.length ?? 0) + 1 >= MOST_VERSIONS) return recipe;
  const from = openOf(recipe), id = `v${recipe.next}`, steps = recipe.steps.slice(0, upTo + 1);
  let next: Recipe = { ...recipe, next: recipe.next + 1, open: { id, name }, steps, others: [...(recipe.others ?? []), { ...from, steps: recipe.steps }] };
  for (const { id: other } of recipe.others ?? []) next = { ...next, agreed: agreeing(next, id, other, sharedStart(steps, agreedOn(recipe, from.id, other))) };
  return { ...next, agreed: agreeing(next, id, from.id, steps) };
}

export function openVersion(recipe: Recipe, id: string): Recipe {
  const wanted = recipe.others?.find((v) => v.id === id);
  if (!wanted) return recipe;
  const { steps, ...open } = wanted;
  return { ...recipe, open, steps, others: [...recipe.others!.filter((v) => v !== wanted), { ...openOf(recipe), steps: recipe.steps }] };
}

export function renameVersion(recipe: Recipe, id: string, name: string): Recipe {
  if (openOf(recipe).id === id) return { ...recipe, open: { id, name } };
  return { ...recipe, others: recipe.others?.map((v) => (v.id === id ? { ...v, name } : v)) };
}

/** Deletes a version. If it is the open one, the oldest of the others opens. The last one stays. */
export function deleteVersion(recipe: Recipe, id: string): Recipe {
  const rest = versionsOf(recipe).filter((v) => v.id !== id);
  if (!rest.length) return recipe;
  const { others, agreed, ...left } = openOf(recipe).id === id ? openVersion(recipe, rest[0]!.id) : recipe;
  const kept = agreed?.filter(({ of }) => !of.includes(id)) ?? [];
  const now = others!.filter((v) => v.id !== id);
  return { ...left, ...(now.length ? { others: now, agreed: kept } : {}) };
}

/** Notes that the open version now knows all that another one holds. */
export function broughtIn(recipe: Recipe, from: string): Recipe {
  const { steps } = recipe.others!.find((v) => v.id === from)!;
  return { ...recipe, agreed: agreeing(recipe, openOf(recipe).id, from, steps) };
}

// Comparing and merging

export type Side = 'here' | 'there';
/** One thing that is not the same in two versions. */
export interface Item {
  key: string;
  /** What it is: an object with all that belongs to it, one item of a list, or something that a scene has once. */
  list: 'nodes' | 'cameras' | 'counters' | 'timelines' | 'interactions' | 'scene';
  /** The id of it, or its name for something that a scene has once. */
  id: string;
  /** Which version changed it since they parted. */
  by: Side | 'both';
  /** Whether each version has it. */
  in: Record<Side, boolean>;
  /** Everything that belongs to it, by id. */
  nodes: string[];
  /** Whether the author has to pick, and what was picked. */
  ask: boolean;
  pick?: Side;
}
export interface Merging {
  /** The scene that comes out. While something is not picked, it is as it is here. */
  scene: Scene;
  items: Item[];
  /** Why the two cannot be put together, or null. */
  problem: string | null;
}

/** What a scene has once, and is taken over whole. */
const ONCE = ['name', 'background', 'camera', 'journey', 'page', 'player'] as const;
const KEYED = ['nodes', 'cameras', 'counters', 'timelines', 'interactions'] as const;
type Keyed = (typeof KEYED)[number];
type Things = Map<string, unknown>;

const key = (list: Keyed | 'scene', id: string): string => `${list}/${id}`;
const split = (k: string): [string, string] => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };

/** A scene as single things by their keys. */
function thingsIn(scene: Scene | null): Things {
  const things: Things = new Map();
  if (!scene) return things;
  for (const list of KEYED) { const keys = keysOf(list, scene[list])!; scene[list].forEach((x, i) => things.set(key(list, keys[i]!), x)); }
  for (const name of ONCE) if (scene[name] !== undefined) things.set(key('scene', name), scene[name]);
  return things;
}

/** Everything that the things of a scene name, but the scene does not have. */
function missingFrom(scene: Scene): Set<string> {
  const has = new Set<string>([key('nodes', CAMERA), ...(['nodes', 'cameras', 'counters', 'timelines'] as const).flatMap((list) => scene[list].map((x) => key(list, x.id)))]);
  const gone = new Set<string>();
  const need = (list: Listed, id: string | null | undefined): void => { if (id && !has.has(key(list, id))) gone.add(key(list, id)); };
  const named = (x: object): void => {
    if ('node' in x) need('nodes', x.node as string);
    if ('counter' in x) need('counters', x.counter as string);
    if ('timeline' in x) need('timelines', x.timeline as string);
    if ('camera' in x) need('cameras', x.camera as string | null);
  };
  for (const n of scene.nodes) { need('nodes', n.parent); for (const part of partsOfKind(n.kind)) need('nodes', part); }
  for (const c of scene.cameras) need('nodes', c.lookAt);
  for (const s of scene.journey) { need('cameras', s.camera); named(s.next); }
  for (const t of scene.timelines) for (const track of t.tracks) need('nodes', track.node);
  if (scene.player) need('nodes', scene.player.node);
  for (const { when, do: actions } of scene.interactions) { named(when); for (const a of actions) if (a.action !== 'view' || a.camera !== null) named(a); }
  return gone;
}

/** Nodes that stand inside themselves, after one version put A into B and the other B into A. */
function circle(nodes: readonly SceneNode[]): string[] {
  const parents = new Map(nodes.map((n) => [n.id, n.parent]));
  for (const { id } of nodes) {
    const seen: string[] = [];
    for (let p: string | null | undefined = id; p; p = parents.get(p)) {
      if (seen.includes(p)) return seen.slice(seen.indexOf(p));
      seen.push(p);
    }
  }
  return [];
}

/** Puts what only the other list has after the one it follows there. */
function woven(here: readonly string[], there: readonly string[]): string[] {
  const all = [...here];
  there.forEach((k, i) => { if (!all.includes(k)) all.splice(i ? all.indexOf(there[i - 1]!) + 1 : 0, 0, k); });
  return all;
}

/** Things that belong together, because taking only some of them over would make no sense. */
class Groups {
  #up = new Map<string, string>();
  of(k: string): string { let top = k; for (let u = this.#up.get(top); u !== undefined; u = this.#up.get(top)) top = u; return top; }
  join(a: string, b: string): boolean { const [x, y] = [this.of(a), this.of(b)]; if (x !== y) this.#up.set(y, x); return x !== y; }
}

/**
 * Brings what changed in one version into another. What only one of them changed is taken over. For what both
 * changed, and for what one deleted and the other began to use, the author picks a side.
 * @param base The scene that both knew last, or null if they share nothing.
 */
export function merging(base: Scene | null, here: Scene, there: Scene, picks: Readonly<Record<string, Side>> = {}): Merging {
  const sides = { here: thingsIn(here), there: thingsIn(there) };
  const before = thingsIn(base);
  const groups = new Groups();
  const nodeOf = (things: Things, id: string) => things.get(key('nodes', id)) as SceneNode | undefined;
  for (const { nodes } of [here, there]) for (const n of nodes) {
    if (!n.parent) continue;
    // A part belongs to its thing, and what was added inside something new belongs to that.
    const things = nodes === here.nodes ? sides.here : sides.there;
    let inThing = false;
    for (let p = nodeOf(things, n.parent); p && !inThing; p = p.parent ? nodeOf(things, p.parent) : undefined) inThing = !!p.kind;
    if (inThing || (!before.has(key('nodes', n.id)) && !before.has(key('nodes', n.parent)))) groups.join(key('nodes', n.parent), key('nodes', n.id));
  }
  for (const n of base?.nodes ?? []) {
    if (n.parent && [sides.here, sides.there].some((s) => !nodeOf(s, n.id) && !nodeOf(s, n.parent!))) groups.join(key('nodes', n.parent), key('nodes', n.id));
  }

  const all = woven([...sides.here.keys()], [...sides.there.keys()]);
  const asked = new Set(Object.keys(picks));
  // What turns out to need an answer can only grow, so this ends.
  for (;;) {
    const members = new Map<string, string[]>();
    for (const k of all) { const top = groups.of(k); if (!members.has(top)) members.set(top, []); members.get(top)!.push(k); }
    const items = new Map<string, Item>();
    for (const [top, keys] of members) {
      const equal = (a: Things, b: Things) => keys.every((k) => same(a.get(k), b.get(k)));
      if (equal(sides.here, sides.there)) continue;
      const by = equal(sides.there, before) ? 'here' : equal(sides.here, before) ? 'there' : 'both';
      const [list, id] = split(top) as [Item['list'], string];
      const known = keys.find((k) => asked.has(k));
      items.set(top, {
        key: top, list, id, by, in: { here: keys.some((k) => sides.here.has(k)), there: keys.some((k) => sides.there.has(k)) },
        nodes: keys.flatMap((k) => (k.startsWith('nodes/') ? [split(k)[1]] : [])), ask: by === 'both' || known !== undefined,
        ...(known !== undefined && picks[known] ? { pick: picks[known] } : {}),
      });
    }
    const sideOf = (k: string): Side => { const item = items.get(groups.of(k)); return !item ? 'here' : item.ask ? item.pick ?? 'here' : (item.by as Side); };
    const put = new Map<string, unknown>(all.flatMap((k) => { const x = sides[sideOf(k)].get(k); return x === undefined ? [] : [[k, x] as [string, unknown]]; }));

    const together = (): Scene => assembled(here, there, all, put);
    let scene = together();
    const round = circle(scene.nodes);
    if (round.length) {
      let more = false;
      for (const id of round) more = groups.join(key('nodes', round[0]!), key('nodes', id)) || more;
      if (more) continue;
      return { scene: here, items: [...items.values()], problem: 'Some objects would be inside each other.' };
    }
    // A player that is a door or a car would not work, so who plays and what that is go together.
    let carrier = scene.player && nodeOf(put, scene.player.node);
    while (carrier && carrier.kind?.is !== 'door' && carrier.kind?.is !== 'car') carrier = carrier.parent ? nodeOf(put, carrier.parent) : undefined;
    if (carrier && [key('nodes', scene.player!.node), key('scene', 'player')].map((k) => groups.join(key('nodes', carrier.id), k)).some(Boolean)) continue;

    // What is named but was deleted comes back for a moment, and is then deleted with everything that names it.
    const back = new Set<string>();
    for (let gone = missingFrom(scene); gone.size; gone = missingFrom(scene)) {
      for (const k of gone) { back.add(k); put.set(k, sides.here.get(k) ?? sides.there.get(k)); }
      scene = together();
    }
    const unasked = [...back].map((k) => groups.of(k)).filter((top) => items.has(top) && !items.get(top)!.ask);
    if (unasked.length) { for (const top of unasked) asked.add(top); continue; }
    for (const k of back) {
      const [list, id] = split(k) as [Listed, string];
      if (!scene[list].some((x) => x.id === id)) continue;
      const next = REMOVE[list](scene, id);
      if (next.interactions !== scene.interactions) settleKeys(next.interactions, carryKeys('interactions', scene.interactions, next.interactions, ''));
      scene = next;
    }
    const [wrong] = [
      ...(scene.cameras.length > MOST_CAMERAS ? [`it has more than ${MOST_CAMERAS} cameras`] : []), ...(scene.counters.length > MOST_COUNTERS ? [`it has more than ${MOST_COUNTERS} counters`] : []),
      ...findBrokenReferences(scene), ...findMisfits(scene),
    ];
    return { scene, items: [...items.values()], problem: wrong ? `Together they do not fit in one scene: ${wrong}.` : null };
  }
}

function assembled(here: Scene, there: Scene, all: readonly string[], put: ReadonlyMap<string, unknown>): Scene {
  const list = <T>(name: Keyed): T[] => all.flatMap((k) => (k.startsWith(`${name}/`) && put.has(k) ? [put.get(k) as T] : []));
  const once = <K extends (typeof ONCE)[number]>(name: K): Scene[K] => put.get(key('scene', name)) as Scene[K];
  const nodes = list<SceneNode>('nodes');
  const used = new Set(nodes.map((n) => n.asset));
  const interactions = list<Scene['interactions'][number]>('interactions');
  settleKeys(interactions, all.flatMap((k) => (k.startsWith('interactions/') && put.has(k) ? [split(k)[1]] : [])));
  const journey = once('journey'), page = once('page'), player = once('player');
  settleKeys(journey, keysOf('journey', journey)!);
  settleKeys(page.sections, keysOf('sections', page.sections)!);
  return {
    formatVersion: here.formatVersion, name: once('name'), background: once('background'), camera: once('camera'),
    cameras: list('cameras'), journey, page, timelines: list('timelines'), counters: list('counters'), interactions,
    // A shape from another version comes without the names of its faces, which that version's steps gave them.
    nodes: nodes.map((n) => (n.shape?.mesh && !here.nodes.includes(n) ? { ...n, shape: { ...n.shape, mesh: { ...n.shape.mesh } } } : n)),
    assets: [...here.assets, ...there.assets.filter((a) => !here.assets.some((b) => b.id === a.id))].filter((a) => used.has(a.id)),
    ...(player ? { player } : {}),
  };
}

/** Compares the open version with another one, and says what bringing that in would do. */
export function mergingWith(recipe: Recipe, id: string, picks?: Readonly<Record<string, Side>>): Merging {
  const other = recipe.others!.find((v) => v.id === id)!;
  const finished = (steps: readonly Step[]): Scene => resultsOf(steps).at(-1)!.scene;
  const agreed = agreedOn(recipe, openOf(recipe).id, id);
  return merging(agreed.length ? finished(agreed) : null, finished(recipe.steps), finished(other.steps), picks);
}

import * as z from 'zod/mini';
import { duplicateNode, removeCamera, removeCounter, removeNode, withDescendants } from './edit.ts';
import { lastKeyTime, removeTimeline } from './animate.ts';
import { detailAsset, detailOf, detailSource, keyAfter, MOST_DESCRIBED, withDetail, type DetailOp } from './detailed.ts';
import { findBrokenReferences, findMisfits, parseScene, type Scene, type SceneNode } from './format.ts';
import { paintFaces, ShapeError, type Mesh } from './mesh.ts';
import { describe, find, meshOf, moveParts, namedWork, namesOf, operate, setNames, type Lost, type Movement3, type Parts, type Signs } from './parts.ts';
import { lookSchema, styled, type Look } from './style.ts';

/**
 * How a scene was made: every change to it, in order. Doing the steps again gives the scene, so an early one
 * can be changed and the later ones follow. Steps speak of things by id, and of parts of shapes by description.
 */

/** One value that a step sets, takes away or puts in a list. */
export interface Edit {
  /** The way to it: names, and in a list the id of the item. "kind=door" only fits while the kind is a door. */
  at: string[];
  to?: unknown;
  gone?: true;
  /** For a new item in a list: the one before it, or null at the start. */
  after?: string | null;
  /** For a list: its items in their new order. */
  order?: string[];
}
const LISTS = ['nodes', 'cameras', 'counters', 'timelines'] as const;
export type Listed = (typeof LISTS)[number];
export type Work =
  | { do: 'extrude' | 'inset' | 'bevel' | 'round'; amount: number }
  | { do: 'delete' | 'fill' }
  | { do: 'paint'; color: string | null }
  | ({ do: 'move'; /** How much the things around it enlarge it. */ within?: [number, number, number] } & Movement3);
export type Op =
  | { do: 'start'; scene: Scene; keys?: Record<string, string[]>; names?: Record<string, string[]> }
  | { do: 'change'; edits: Edit[] }
  | { do: 'remove'; list: Listed; id: string }
  | { do: 'copy'; id: string; as: Record<string, string> }
  | { do: 'shape'; node: string; target: Signs; work: Work }
  | DetailOp
  /** Gives everything the look of a style, or one thing and what is inside it. */
  | { do: 'style'; look: Look; amount: number; only?: string };
export const MOST_VERSIONS = 10;
/** Only a file made to do harm has more. */
const MOST_STEPS = 20_000;
export interface Step { id: string; label: string; op: Op; off?: true }
/** Another version of the same scene. Versions share the steps that they have in common. */
export interface Version { id: string; name: string; steps: readonly Step[] }
/** Numbers of steps are never given out twice, also not in two versions, because the names of faces hold them. */
export interface Recipe {
  version: 1;
  next: number;
  /** The steps of the open version. */
  steps: readonly Step[];
  /** Which version is open. Missing while there has only been one. */
  open?: Omit<Version, 'steps'>;
  others?: readonly Version[];
  /** For two versions, the steps that both of them know: where they parted, or what was brought in last. */
  agreed?: readonly { of: readonly [string, string]; steps: readonly Step[] }[];
}

/** Why a step was left out. */
export interface Mark { why: 'gone' | 'unclear' | 'misfit'; text: string; /** Parts that may be meant. */ maybe: string[] }
export interface Result { scene: Scene; mark?: Mark }

class Misfit extends Error {
  constructor(readonly mark: Mark) { super(mark.text); }
}
const gone = (text = 'What it changes is not there any more.'): Misfit => new Misfit({ why: 'gone', text, maybe: [] });

// Lists

/** Reactions, stops and page sections have no ids. While they are edited they have keys, kept beside the scene. */
const keysBeside = new WeakMap<object, string[]>();
/** Lists that came from another version, and bring their keys along. */
const settled = new WeakSet<object>();
const KEYLESS = ['interactions', 'journey', 'sections'];
type List = readonly unknown[];

export function keysOf(name: string, list: List): string[] | null {
  if (KEYLESS.includes(name)) {
    if (!keysBeside.has(list)) keysBeside.set(list, list.map((_, i) => `b${i}`));
    return keysBeside.get(list)!;
  }
  if (name === 'tracks') return (list as Scene['timelines'][number]['tracks']).map((t) => [t.node, t.part ?? '', t.property].join('/'));
  if (name === 'keys') return (list as { t: number }[]).map((k) => String(k.t));
  return name === 'assets' || LISTS.includes(name as Listed) ? (list as { id: string }[]).map((x) => x.id) : null;
}

const keyless = (scene: Scene): Record<string, List> => ({ interactions: scene.interactions, journey: scene.journey, sections: scene.page.sections });

/** Gives the items of a changed list the keys they had, and new ones to new items. */
export function carryKeys(name: string, before: List, after: List, step: string): string[] {
  if (before === after || settled.has(after)) return keysOf(name, after)!;
  const old = keysOf(name, before)!;
  const keys: (string | undefined)[] = after.map(() => undefined);
  const free = new Set(before.keys());
  const pair = (alike: (a: unknown, b: unknown) => boolean) => after.forEach((item, i) => {
    if (keys[i] !== undefined) return;
    for (const j of free) if (alike(before[j], item)) { keys[i] = old[j]!; free.delete(j); return; }
  });
  const inner = (x: unknown) => Object.values(x as object).filter((v) => typeof v === 'object' && v !== null);
  pair((a, b) => a === b);
  pair(same);
  pair((a, b) => inner(a).some((v) => inner(b).includes(v)));
  const left = keys.flatMap((k, i) => (k === undefined ? [i] : []));
  if (left.length === free.size) for (const [n, j] of [...free].entries()) keys[left[n]!] = old[j]!;
  let made = 0;
  const all = keys.map((k) => k ?? `${step}.${made++}`);
  keysBeside.set(after, all);
  return all;
}

/** Fixes the keys of a list, so that the same item can be found in both versions later. */
export function settleKeys(list: List, keys: string[]): void { keysBeside.set(list, keys); settled.add(list); }

// Comparing

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isTuple = (x: unknown): x is number[] => Array.isArray(x) && x.length > 0 && x.length <= 4 && x.every((v) => typeof v === 'number');

/** Whether two values are equal. Something undefined counts as missing. */
export function same(a: unknown, b: unknown, within = 0): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= within;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i], within));
  if (!isRecord(a) || !isRecord(b)) return false;
  return Object.keys(a).every((k) => same(a[k], b[k], within)) && Object.keys(b).every((k) => b[k] === undefined || a[k] !== undefined);
}

/** Things that only make sense whole. */
const WHOLE = ['mesh', 'when', 'do', 'next'];

/** The edits that lead from one scene to another. */
export function differences(before: Scene, after: Scene, step: string): Edit[] {
  const edits: Edit[] = [];
  const compare = (a: unknown, b: unknown, name: string, at: string[]): void => {
    if (a === b) return;
    if (!WHOLE.includes(name)) {
      if (isTuple(a) && isTuple(b) && a.length === b.length) return b.forEach((v, i) => { if (v !== a[i]) edits.push({ at: [...at, String(i)], to: v }); });
      if (Array.isArray(a) && Array.isArray(b)) {
        const old = keysOf(name, a);
        if (old) return compareLists(a, b, old, KEYLESS.includes(name) ? carryKeys(name, a, b, step) : keysOf(name, b)!, at);
      }
      if (isRecord(a) && isRecord(b) && a.is === b.is && !(name === 'light' && a.type !== b.type)) {
        const here = a.is === undefined ? at : [...at.slice(0, -1), `${at.at(-1)}=${a.is as string}`];
        for (const k of Object.keys(a)) if (a[k] !== undefined && b[k] === undefined) edits.push({ at: [...here, k], gone: true });
        for (const k of Object.keys(b)) {
          if (b[k] === undefined) continue;
          if (a[k] === undefined) edits.push({ at: [...here, k], to: b[k] }); else compare(a[k], b[k], k, [...here, k]);
        }
        return;
      }
    }
    if (!same(a, b)) edits.push({ at, to: b });
  };
  const compareLists = (a: List, b: List, old: string[], now: string[], at: string[]): void => {
    for (const k of old) if (!now.includes(k)) edits.push({ at: [...at, k], gone: true });
    now.forEach((k, i) => {
      const j = old.indexOf(k);
      if (j < 0) edits.push({ at: [...at, k], to: b[i], after: now[i - 1] ?? null });
      else compare(a[j], b[i], '', [...at, k]);
    });
    const [was, is] = [old.filter((k) => now.includes(k)), now.filter((k) => old.includes(k))];
    if (was.some((k, i) => k !== is[i])) edits.push({ at, order: now });
  };
  compare(before, after, '', []);
  return edits;
}

// Doing a step

/** Gives back a copy with one edit made. Whatever the edit does not touch keeps its identity. */
function edited(value: unknown, name: string, way: readonly string[], edit: Edit, step: string): unknown {
  const [head, ...rest] = way;
  if (Array.isArray(value)) {
    const keys = keysOf(name, value);
    const keep = (list: unknown[], now: string[]) => { if (KEYLESS.includes(name)) keysBeside.set(list, now); return list; };
    if (head === undefined) {
      if (!keys || !edit.order) throw gone();
      const place = keys.flatMap((k, i) => (edit.order!.includes(k) ? [i] : []));
      const order = edit.order.filter((k) => keys.includes(k));
      const now = [...keys];
      place.forEach((i, n) => { now[i] = order[n]!; });
      return keep(now.map((k) => value[keys.indexOf(k)]), now);
    }
    const i = keys ? keys.indexOf(head) : /^\d$/.test(head) && Number(head) < value.length ? Number(head) : -1;
    if (rest.length || (!edit.gone && i >= 0)) {
      if (i < 0) throw gone();
      const list = [...value];
      list[i] = rest.length ? edited(value[i], '', rest, edit, step) : edit.to;
      return keep(list, keys ?? []);
    }
    if (!keys) throw gone();
    if (edit.gone) {
      if (i < 0) throw gone();
      return keep(value.filter((_, j) => j !== i), keys.filter((_, j) => j !== i));
    }
    const after = edit.after === null ? -1 : keys.indexOf(edit.after ?? '');
    const spot = edit.after !== null && after < 0 ? value.length : after + 1;
    return keep([...value.slice(0, spot), edit.to, ...value.slice(spot)], [...keys.slice(0, spot), head, ...keys.slice(spot)]);
  }
  if (!isRecord(value) || head === undefined) throw gone();
  const [key, is] = head.split('=') as [string, string | undefined];
  const old = Object.hasOwn(value, key) ? value[key] : undefined;
  if (is !== undefined && !(isRecord(old) && old.is === is)) throw gone();
  if (rest.length) {
    if (old === undefined) throw gone();
    return { ...value, [key]: edited(old, key, rest, edit, step) };
  }
  if (!edit.gone) return edit.order ? { ...value, [key]: edited(old, key, [], edit, step) } : { ...value, [key]: edit.to };
  const { [key]: _, ...others } = value;
  return others;
}

/** Keys stand in the order of their times, and an animation lasts until its last one. */
function tidied(scene: Scene, before: Scene): Scene {
  if (scene.timelines === before.timelines) return scene;
  return {
    ...scene,
    timelines: scene.timelines.map((t) => {
      if (before.timelines.includes(t)) return t;
      const inOrder = { ...t, tracks: t.tracks.map((track) => (track.keys.some((k, i) => i && k.t < track.keys[i - 1]!.t) ? { ...track, keys: [...track.keys].sort((a, b) => a.t - b.t) } : track)) };
      const end = lastKeyTime(inOrder);
      return end > t.duration ? { ...inOrder, duration: end } : inOrder;
    }),
  };
}

/** Looks only at what a step has changed, so that long recipes stay quick. A step can come from a stranger's file. */
function checked(scene: Scene, before: Scene): Scene {
  const fresh = <T>(now: readonly T[], old: readonly T[]): T[] => { if (now === old) return []; const known = new Set(old); return now.filter((x) => !known.has(x)); };
  const meshes = new Set(before.nodes.map((n) => n.shape?.mesh));
  const misfits = findMisfits({
    ...scene,
    nodes: fresh(scene.nodes, before.nodes).map((n) => (n.shape?.mesh && meshes.has(n.shape.mesh) ? { ...n, shape: { ...n.shape, mesh: undefined } } : n)),
    timelines: fresh(scene.timelines, before.timelines), interactions: fresh(scene.interactions, before.interactions),
    cameras: fresh(scene.cameras, before.cameras), journey: fresh(scene.journey, before.journey),
  });
  if (misfits.length) throw new Misfit({ why: 'misfit', text: 'The values it sets do not fit any more.', maybe: [] });
  const [broken] = findBrokenReferences(scene);
  if (!broken) return scene;
  if (broken.includes('missing')) throw gone('It uses something that is not there any more.');
  throw new Misfit({ why: 'misfit', text: `It does not fit any more: ${broken}.`, maybe: [] });
}

function carryAll(before: Scene, after: Scene, step: string): Scene {
  const [a, b] = [keyless(before), keyless(after)];
  for (const name of KEYLESS) carryKeys(name, a[name]!, b[name]!, step);
  return after;
}

export const REMOVE: Record<Listed, (scene: Scene, id: string) => Scene> = { nodes: removeNode, cameras: removeCamera, counters: removeCounter, timelines: removeTimeline };

/** What a piece of work on a shape made, so that doing it again on the same shape costs nothing. */
const worked = new WeakMap<Op, { mesh: Mesh; scale: readonly number[]; made: { mesh: Mesh; faces: number[] } }>();

function work(op: Op & { do: 'shape' }, mesh: Mesh, scale: [number, number, number], step: string): { mesh: Mesh; faces: number[] } {
  const known = worked.get(op);
  if (known?.mesh === mesh && known.scale.every((v, i) => v === scale[i])) return known.made;
  const { work: w, target } = op;
  const chosen = find(mesh, target);
  if (!Array.isArray(chosen)) throw new Misfit({ ...chosen, text: chosen.why === 'gone' ? 'The part it works on is not there any more.' : 'Several parts fit equally well.' });
  const parts: Parts = { mode: target.mode, chosen };
  const faces = target.mode === 'face' ? chosen.map(Number) : [];
  const kept = (now: Mesh) => { setNames(now, namesOf(mesh)); return { mesh: now, faces }; };
  const made = w.do === 'paint' ? kept(paintFaces(mesh, faces, w.color))
    : w.do === 'move' ? kept(moveParts(mesh, scale.map((v, i) => v * (w.within?.[i] ?? 1)) as typeof scale, parts, w))
      : namedWork(mesh, step, (m) => operate(m, scale, parts, w.do, 'amount' in w ? w.amount : 0));
  worked.set(op, { mesh, scale, made });
  return made;
}

/** The faces that a step on a shape made or worked on. */
export const facesOf = (op: Op): number[] => worked.get(op)?.made.faces ?? [];

function perform({ id, op }: Step, before: Scene): Scene {
  switch (op.do) {
    case 'start': return op.scene;
    case 'change': {
      const changed = op.edits.reduce<unknown>((scene, edit) => edited(scene, '', edit.at, edit, id), before) as Scene;
      return checked(tidied(changed, before), before);
    }
    case 'remove': {
      if (!before[op.list].some((x) => x.id === op.id)) throw gone('What it deletes is not there any more.');
      return carryAll(before, REMOVE[op.list](before, op.id), id);
    }
    case 'copy': {
      if (!before.nodes.some((n) => n.id === op.id)) throw gone('What it copies is not there any more.');
      const { scene } = duplicateNode(before, op.id, (original) => op.as[original] ?? `${op.as[op.id]!.slice(0, 30)}_${original.slice(-30)}`);
      const inside = withDescendants(before, op.id);
      const old = keysOf('interactions', before.interactions)!;
      keysBeside.set(scene.interactions, [...old, ...before.interactions.flatMap(({ when }, i) => ('node' in when && inside.has(when.node) ? [`${id}.${old[i]}`] : []))]);
      return checked(scene, before);
    }
    case 'style': {
      if (op.only !== undefined && !before.nodes.some((n) => n.id === op.only)) throw gone('What it styles is not there any more.');
      return checked(carryAll(before, styled(before, op.look, op.amount, { only: op.only, step: id }), id), before);
    }
    case 'shape': {
      const node = before.nodes.find((n) => n.id === op.node);
      if (!node?.shape) throw gone('The shape it works on is not there any more.');
      const { mesh } = work(op, meshOf(node), node.scale, id);
      return { ...before, nodes: before.nodes.map((n) => (n === node ? { ...n, shape: { ...n.shape!, mesh } } : n)) };
    }
    case 'engine': {
      const node = before.nodes.find((n) => n.id === op.node), key = node && keyAfter(node, op);
      if (!key) throw gone('The shape it works on is not there any more.');
      const after = withDetail(before, node, key);
      // A roughness that the author picks counts for more than one that a style has laid over it.
      const own = node.finish && op.work.do === 'look' && op.work.look.roughness !== undefined;
      return checked(own ? { ...after, nodes: after.nodes.map((n) => { if (n.id !== node.id) return n; const { finish: _, ...rest } = n; return rest; }) } : after, before);
    }
  }
}

/** The last result of each step, and the scene it began with. */
const done = new WeakMap<Step, { before: Scene | null; result: Result }>();

function doStep(step: Step, before: Scene | null): Result {
  if (step.off && before) return { scene: before };
  const known = done.get(step);
  if (known && known.before === before) return known.result;
  let result: Result;
  try { result = { scene: perform(step, before!) }; } catch (e) {
    if (e instanceof Misfit) result = { scene: before!, mark: e.mark };
    else if (e instanceof ShapeError) result = { scene: before!, mark: { why: 'misfit', text: e.message, maybe: [] } };
    else throw e;
  }
  done.set(step, { before, result });
  return result;
}

/** Does every step, and waits after each one, so that a long recipe can be done between two pictures. */
export function* building(steps: readonly Step[]): Generator<void, Result[]> {
  const results: Result[] = [];
  for (const step of steps) {
    results.push(doStep(step, results.at(-1)?.scene ?? null));
    yield;
  }
  return results;
}
export function build(steps: readonly Step[]): Result[] {
  const work = building(steps);
  for (;;) { const next = work.next(); if (next.done) return next.value; }
}

const outcomes = new WeakMap<readonly Step[], Result[]>();
/** What some steps lead to. Asking again for the same list costs nothing. */
export function resultsOf(steps: readonly Step[]): Result[] {
  if (!outcomes.has(steps)) outcomes.set(steps, build(steps));
  return outcomes.get(steps)!;
}

// Recipes

export const startWith = (scene: Scene, label = 'Start'): Recipe => ({ version: 1, next: 2, steps: [{ id: 's1', label, op: { do: 'start', scene } }] });

/** The steps of every version, each of them once. */
const allSteps = ({ steps, others = [] }: Recipe): Set<Step> => new Set([...steps, ...others.flatMap((v) => v.steps)]);

/** Every id that the recipe has ever given out. */
export function spentIds(recipe: Recipe): Set<string> {
  const spent = new Set<string>();
  for (const { op } of new Set([...allSteps(recipe), ...(recipe.agreed ?? []).flatMap((a) => a.steps)])) {
    if (op.do === 'start') for (const name of [...LISTS, 'assets'] as const) for (const { id } of op.scene[name]) spent.add(id);
    else if (op.do === 'copy') for (const id of Object.values(op.as)) spent.add(id);
    else if (op.do === 'change') for (const { at } of op.edits) if (at.length === 2) spent.add(at[1]!);
  }
  return spent;
}

/** Every imported model that a step uses, also those that are not in the scene any more. */
export function filesIn(recipe: Recipe): { id: string; file: string }[] {
  const found = new Map<string, { id: string; file: string }>();
  for (const { op } of allSteps(recipe)) {
    const assets = op.do === 'start' ? op.scene.assets : op.do === 'change' ? op.edits.flatMap(({ at, to }) => (at[0] === 'assets' && at.length === 2 && to ? [to as { id: string; file: string }] : [])) : [];
    for (const a of assets) if (!detailOf(a.id)) found.set(a.id, a);
  }
  return [...found.values()];
}

/** How a detailed shape came to be: the step that made it, and the node as it was before. */
export interface Origin { op: DetailOp; node: SceneNode; scene: Scene }
/** One before every so many steps on a shape is kept, so that nothing has to be done again from far back. */
const KEEP_EVERY = 10;
interface Details { origins: ReadonlyMap<string, Origin>; kept: ReadonlySet<string> }
const detailsKnown = new WeakMap<Recipe, Details>();

/** The detailed shapes of all versions: how each can be made again, and the keys whose files must be kept. */
export function detailsIn(recipe: Recipe): Details {
  const known = detailsKnown.get(recipe);
  if (known) return known;
  const origins = new Map<string, Origin>(), kept = new Set<string>();
  const keep = (asset: string | undefined): void => { const key = detailOf(asset); if (key) kept.add(key); };
  for (const { steps } of [recipe, ...(recipe.others ?? [])]) {
    // What came with the first scene or from another version has no step here that could make it again.
    for (const { op } of steps) {
      if (op.do === 'start') op.scene.assets.forEach((a) => keep(a.id));
      else if (op.do === 'change') for (const { at, to } of op.edits) if (at[0] === 'assets' && at.length === 2 && to) keep(at[1]);
    }
    if (!steps.some((s) => s.op.do === 'engine')) continue;
    const results = resultsOf(steps), counts = new Map<string, number>();
    steps.forEach(({ op, off }, i) => {
      if (op.do !== 'engine' || off) return;
      const { scene } = results[i - 1]!, node = scene.nodes.find((n) => n.id === op.node);
      if (results[i]!.mark) return keep(node?.asset);
      const count = (counts.get(op.node) ?? 0) + 1;
      counts.set(op.node, count);
      if (count % KEEP_EVERY === 0) keep(node!.asset);
      const key = keyAfter(node!, op)!;
      if (!origins.has(key)) origins.set(key, { op, node: node!, scene });
    });
    results.at(-1)!.scene.assets.forEach((a) => keep(a.id));
  }
  detailsKnown.set(recipe, { origins, kept });
  return { origins, kept };
}
/** The files of the detailed shapes that belong to a project. Any of them can be missing, because all can be made again. */
export const detailFilesIn = (recipe: Recipe): string[] => [...detailsIn(recipe).kept].flatMap((key) => [detailAsset(key).file, detailSource(key)]);

/** Makes one step of all steps up to this one. What later steps speak of keeps its names. */
export function folded(recipe: Recipe, results: readonly Result[], upTo: number): Recipe {
  const { scene } = results[upTo]!;
  const keys = Object.fromEntries(Object.entries(keyless(scene)).filter(([, list]) => list.length).map(([name, list]) => [name, keysOf(name, list)!]));
  const names = Object.fromEntries(scene.nodes.filter((n) => n.shape?.mesh).map((n) => [n.id, namesOf(n.shape!.mesh!)]));
  const first: Step = { id: recipe.steps[0]!.id, label: 'Start', op: { do: 'start', scene, keys, names } };
  return { ...recipe, steps: [first, ...recipe.steps.slice(upTo + 1)] };
}

const vec = z.tuple([z.number(), z.number(), z.number()]);
const paintColor = z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/));
/** The parts of a move, which Veyra's own shapes and detailed ones share. */
const move = z.strictObject({
  do: z.literal('move'), within: z.optional(vec), by: z.optional(vec), turn: z.optional(z.strictObject({ around: vec, degrees: z.number() })),
  size: z.optional(z.strictObject({ by: vec, along: z.optional(z.tuple([z.number(), z.number(), z.number(), z.number()])) })),
});
const sized = z.strictObject({ do: z.enum(['extrude', 'inset', 'bevel', 'round']), amount: z.number() });
const plainWork = z.strictObject({ do: z.enum(['delete', 'fill']) });
const paint = z.strictObject({ do: z.literal('paint'), color: z.nullable(paintColor) });
const share = z.number().check(z.gte(0), z.lte(1));
const breadth = z.number().check(z.gt(0), z.lte(1000));
const word = z.string().check(z.maxLength(200));
const words = z.record(word, z.array(word));
const sign = z.strictObject({ name: word, out: vec, at: vec });
const stepSchema = z.strictObject({
  id: z.string().check(z.regex(/^s\d+$/)), label: word, off: z.optional(z.literal(true)),
  op: z.discriminatedUnion('do', [
    z.strictObject({ do: z.literal('start'), scene: z.unknown(), keys: z.optional(words), names: z.optional(words) }),
    z.strictObject({ do: z.literal('change'), edits: z.array(z.strictObject({ at: z.array(word), to: z.optional(z.unknown()), gone: z.optional(z.literal(true)), after: z.optional(z.nullable(word)), order: z.optional(z.array(word)) })) }),
    z.strictObject({ do: z.literal('remove'), list: z.enum(LISTS), id: word }),
    z.strictObject({ do: z.literal('copy'), id: word, as: z.record(word, word) }),
    z.strictObject({ do: z.literal('style'), look: lookSchema, amount: z.number().check(z.gte(0), z.lte(1)), only: z.optional(word) }),
    z.strictObject({
      do: z.literal('shape'), node: word,
      target: z.strictObject({
        mode: z.enum(['face', 'edge', 'corner']), all: z.optional(z.boolean()), none: z.optional(z.boolean()), faces: z.array(sign),
        meet: z.optional(z.array(z.strictObject({ of: z.array(z.int()), at: vec }))),
      }),
      work: z.discriminatedUnion('do', [sized, plainWork, paint, move]),
    }),
    z.strictObject({
      do: z.literal('engine'), node: word, by: word,
      target: z.strictObject({
        mode: z.enum(['face', 'edge', 'corner']), all: z.optional(z.literal(true)),
        parts: z.optional(z.array(z.array(z.number()).check(z.minLength(3), z.maxLength(6))).check(z.maxLength(MOST_DESCRIBED))),
      }),
      work: z.discriminatedUnion('do', [
        sized, plainWork, paint, move, z.strictObject({ do: z.enum(['begin', 'smooth', 'divide']) }), z.strictObject({ do: z.literal('simplify'), share: z.number().check(z.gt(0), z.lte(1)) }),
        z.strictObject({ do: z.literal('cut'), with: z.strictObject({ type: z.enum(['box', 'cylinder', 'sphere']), position: vec, rotation: vec, scale: z.tuple([breadth, breadth, breadth]) }) }),
        z.strictObject({ do: z.literal('look'), look: z.strictObject({
          color: z.optional(paintColor), opacity: z.optional(share), roughness: z.optional(share), metalness: z.optional(share), glow: z.optional(z.number().check(z.gte(0), z.lte(5))),
        }) }),
      ]),
    }),
  ]),
});
/** Steps that stood in the file before are named by where they stand and how many follow: [first, count]. */
const listSchema = z.array(z.union([z.tuple([z.int(), z.int()]), stepSchema])).check(z.minLength(1));
const versionId = z.string().check(z.regex(/^v\d+$/));
const recipeSchema = z.strictObject({
  version: z.literal(1),
  next: z.int(),
  steps: z.array(stepSchema).check(z.minLength(1)),
  open: z.optional(z.strictObject({ id: versionId, name: word })),
  others: z.optional(z.array(z.strictObject({ id: versionId, name: word, steps: listSchema })).check(z.maxLength(MOST_VERSIONS - 1))),
  agreed: z.optional(z.array(z.strictObject({ of: z.tuple([versionId, versionId]), steps: listSchema })).check(z.maxLength(MOST_VERSIONS * MOST_VERSIONS))),
});

type Packed = (Step | [number, number])[];
/** A recipe for a file, where a step that several versions share stands only once. */
export function packRecipe(recipe: Recipe): object {
  if (!recipe.others && !recipe.agreed) return recipe;
  const place = new Map(recipe.steps.map((s, i) => [s, i]));
  const pack = (steps: readonly Step[]): Packed => {
    const packed: Packed = [];
    for (const step of steps) {
      const at = place.get(step), last = packed.at(-1);
      if (at === undefined) { place.set(step, place.size); packed.push(step); } else if (Array.isArray(last) && last[0] + last[1] === at) last[1]++; else packed.push([at, 1]);
    }
    return packed;
  };
  return { ...recipe, others: recipe.others?.map((v) => ({ ...v, steps: pack(v.steps) })), agreed: recipe.agreed?.map((a) => ({ ...a, steps: pack(a.steps) })) };
}

/** Reads a recipe from a file, or answers null when it is damaged. Its steps are checked as they are done. */
export function parseRecipe(input: unknown): Recipe | null {
  const { success, data } = recipeSchema.safeParse(input);
  if (!success) return null;
  const { open, others, agreed } = data;
  const all: Step[] = [];
  let whole = true;
  const read = (packed: readonly (z.output<typeof stepSchema> | [number, number])[]): Step[] => {
    const steps: Step[] = [];
    for (const x of packed) {
      if (Array.isArray(x)) {
        if (x[0] < 0 || x[1] < 1 || x[0] + x[1] > all.length || steps.length + x[1] > MOST_STEPS) whole = false; else steps.push(...all.slice(x[0], x[0] + x[1]));
        continue;
      }
      const step = x.op.do === 'start' ? readStart(x as Step) : (x as Step);
      if (!step) { whole = false; continue; }
      all.push(step);
      steps.push(step);
    }
    const [first, ...later] = steps;
    whole &&= first?.op.do === 'start' && !first.off && later.every((s) => s.op.do !== 'start') && new Set(steps.map((s) => s.id)).size === steps.length;
    return steps;
  };
  const recipe: Recipe = {
    version: 1, next: data.next, steps: read(data.steps), ...(open ? { open } : {}),
    ...(others ? { others: others.map((v) => ({ ...v, steps: read(v.steps) })) } : {}),
    ...(agreed ? { agreed: agreed.map((a) => ({ ...a, steps: read(a.steps) })) } : {}),
  };
  const ids = [open?.id ?? 'v1', ...(others ?? []).map((v) => v.id)];
  if (!whole || new Set(ids).size < ids.length || all.some((s) => Number(s.id.slice(1)) >= data.next)) return null;
  if (ids.some((id) => id !== 'v1' && Number(id.slice(1)) >= data.next) || agreed?.some(({ of }) => of[0] === of[1] || of.some((id) => !ids.includes(id)))) return null;
  return recipe;
}
/** Reads the scene that a history begins with, and the names that later steps use for what is in it. */
function readStart(step: Step): Step | null {
  const op = step.op as Op & { do: 'start' }, { keys, names } = op;
  let scene: Scene;
  try { scene = parseScene(op.scene); } catch { return null; }
  for (const [name, list] of Object.entries(keyless(scene))) {
    const known = keys?.[name];
    if (known && known.length === list.length && new Set(known).size === known.length) keysBeside.set(list, known);
  }
  for (const n of scene.nodes) {
    const known = names?.[n.id];
    if (known && n.shape?.mesh?.faces.length === known.length) setNames(n.shape.mesh, known);
  }
  return { ...step, op: { ...op, scene } };
}

// Working on a recipe

interface Moment { recipe: Recipe; results: Result[]; look: number | null }

/** A recipe being worked on, with undo and redo. Changing an early step is one thing to undo, like any other change. */
export class Making {
  #now: Moment;
  #past: (Moment & { label: string })[] = [];
  #future: (Moment & { label: string })[] = [];
  #mergeKey: string | null = null;

  constructor(recipe: Recipe, results: Result[] = resultsOf(recipe.steps), readonly limit = 200) { outcomes.set(recipe.steps, results); this.#now = { recipe, results, look: null }; }

  get recipe(): Recipe { return this.#now.recipe; }
  get results(): readonly Result[] { return this.#now.results; }
  /** The step being looked back at, or null at the end. */
  get look(): number | null { return this.#now.look; }
  /** The scene on screen: the finished one, or the one after the step looked back at. */
  get scene(): Scene { return this.#now.results[this.#now.look ?? this.#now.results.length - 1]!.scene; }
  get finished(): Scene { return this.#now.results.at(-1)!.scene; }
  get marks(): number[] { return this.#now.results.flatMap((r, i) => (r.mark ? [i] : [])); }
  get undoLabel(): string | null { return this.#past.at(-1)?.label ?? null; }
  get redoLabel(): string | null { return this.#future.at(-1)?.label ?? null; }

  lookAt(step: number | null): void {
    this.#mergeKey = null;
    this.#now = { ...this.#now, look: step !== null && step < this.#now.results.length - 1 ? Math.max(step, 0) : null };
  }

  /**
   * Adds a step after the one on screen, given as what it does or as the scene it leads to. Later steps are done
   * again. Steps in a row with the same merge key, such as typing in one field, become one. What else belongs
   * to the same thing to undo can be done to the recipe with it. Answers with what is wrong.
   */
  commit(label: string, to: Scene | Op, mergeKey: string | null = null, also: (recipe: Recipe) => Recipe = (r) => r): Mark | null {
    const { recipe, results, look } = this.#now;
    const at = look ?? results.length - 1;
    const last = recipe.steps[at]!;
    const merged = mergeKey !== null && mergeKey === this.#mergeKey && at > 0 ? mergedOp(last, results[at - 1]!.scene, to) : null;
    const id = merged ? last.id : `s${recipe.next}`;
    const op = merged ?? ('do' in to ? to : { do: 'change' as const, edits: differences(this.scene, to, id) });
    if (op.do === 'change' && !op.edits.length && !merged) {
      const noted = also(recipe);
      if (noted !== recipe) this.alter(label, noted);
      return null;
    }
    const step: Step = { id, label, op };
    const { mark } = doStep(step, results[merged ? at - 1 : at]!.scene);
    if (mark) return mark;
    const steps = [...recipe.steps.slice(0, merged ? at : at + 1), step, ...recipe.steps.slice(at + 1)];
    const place = merged ? at : at + 1;
    this.#go(label, { recipe: also({ ...recipe, next: merged ? recipe.next : recipe.next + 1, steps }), results: resultsOf(steps), look: look === null ? null : place }, !!merged);
    this.#mergeKey = mergeKey;
    return null;
  }

  /** What commit() would add: the work, joined with that of the last step where the merge key allows it, and the scene it is done in. */
  plan(op: DetailOp, mergeKey: string | null = null): { op: DetailOp; scene: Scene } {
    const { recipe, results, look } = this.#now, at = look ?? results.length - 1;
    const merged = mergeKey !== null && mergeKey === this.#mergeKey && at > 0 ? mergedOp(recipe.steps[at]!, results[at - 1]!.scene, op) : null;
    return merged ? { op: merged as DetailOp, scene: results[at - 1]!.scene } : { op, scene: this.scene };
  }

  /** Puts other steps in place of these. Their results can be given if they were worked out before. */
  revise(label: string, steps: readonly Step[], { mergeKey = null, results = resultsOf(steps), look = this.#now.look }: { mergeKey?: string | null; results?: Result[]; look?: number | null } = {}): void {
    // Undoing this shows the same part of the history as doing it, so that the effect can be seen.
    this.#now = { ...this.#now, look };
    this.#go(label, { recipe: { ...this.#now.recipe, steps }, results, look: look !== null && look < steps.length - 1 ? look : null }, mergeKey !== null && mergeKey === this.#mergeKey);
    this.#mergeKey = mergeKey;
  }

  /** Changes which versions there are, or which one is open. */
  alter(label: string, recipe: Recipe, mergeKey: string | null = null): void {
    this.#go(label, { recipe, results: resultsOf(recipe.steps), look: recipe.steps === this.recipe.steps ? this.look : null }, mergeKey !== null && mergeKey === this.#mergeKey);
    this.#mergeKey = mergeKey;
  }

  /** Folds early steps into one. What came before cannot be undone after this. */
  fold(upTo: number): void {
    const recipe = folded(this.#now.recipe, this.#now.results, upTo);
    this.#now = { recipe, results: resultsOf(recipe.steps), look: null };
    this.#past = [];
    this.#future = [];
    this.#mergeKey = null;
  }

  /** Ends a run of merged steps, so the next one stands by itself. */
  seal(): void { this.#mergeKey = null; }
  undo(): boolean { return this.#move(this.#past, this.#future); }
  redo(): boolean { return this.#move(this.#future, this.#past); }

  #go(label: string, next: Moment, merged: boolean): void {
    if (!merged) {
      this.#past.push({ ...this.#now, label });
      if (this.#past.length > this.limit) this.#past.shift();
    }
    this.#future = [];
    outcomes.set(next.recipe.steps, next.results);
    this.#now = next;
  }
  #move(from: (Moment & { label: string })[], to: (Moment & { label: string })[]): boolean {
    const entry = from.pop();
    if (!entry) return false;
    const { label, ...moment } = entry;
    to.push({ ...this.#now, label });
    this.#now = moment;
    this.#mergeKey = null;
    return true;
  }
}

/** One step for two in a row, or null if they do not add up to one. */
function mergedOp({ id, op }: Step, before: Scene, to: Scene | Op): Op | null {
  if (!('do' in to)) return op.do === 'change' ? { do: 'change', edits: differences(before, to, id) } : null;
  if (op.do === 'engine' && to.do === 'engine' && op.node === to.node) {
    const [a, b] = [op.work, to.work];
    if (!same(op.target, to.target) && a.do !== 'move') return null;
    if (a.do === 'look' && b.do === 'look') return { ...op, work: { do: 'look', look: { ...a.look, ...b.look } } };
    if (a.do === 'paint' && b.do === 'paint') return { ...op, work: b };
    const work = a.do === 'move' && b.do === 'move' ? movedOn(a, b) : null;
    return work && { ...op, work };
  }
  if (op.do !== 'shape' || to.do !== 'shape' || op.node !== to.node) return null;
  const [a, b] = [op.work, to.work];
  if (a.do === 'paint' && b.do === 'paint') return { ...op, work: b };
  const work = a.do === 'move' && b.do === 'move' ? movedOn(a, b) : null;
  return work && { ...op, work };
}
type Moving = Extract<Work, { do: 'move' }>;
/** Two moves of the same parts in one. */
function movedOn(a: Moving, b: Moving): Moving | null {
  if (!a.by || !b.by || a.turn || b.turn || a.size || b.size) return null;
  return { ...a, by: a.by.map((v, i) => Math.round((v + b.by![i]!) * 1e5) / 1e5) as [number, number, number] };
}

/** A step of work on chosen parts of a shape. */
export function shapeOp(scene: Scene, node: string, parts: Parts, work: Work): Op {
  const shape = scene.nodes.find((n) => n.id === node)!;
  return { do: 'shape', node, target: describe(meshOf(shape), parts), work };
}

export type { Lost };

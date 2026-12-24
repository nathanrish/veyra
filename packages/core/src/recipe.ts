import * as z from 'zod/mini';
import { duplicateNode, removeCamera, removeCounter, removeNode, withDescendants } from './edit.ts';
import { lastKeyTime, removeTimeline } from './animate.ts';
import { findBrokenReferences, findMisfits, parseScene, type Scene } from './format.ts';
import { paintFaces, ShapeError, type Mesh } from './mesh.ts';
import { describe, find, meshOf, moveParts, namedWork, namesOf, operate, setNames, type Lost, type Movement3, type Parts, type Signs } from './parts.ts';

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
  | { do: 'shape'; node: string; target: Signs; work: Work };
export interface Step { id: string; label: string; op: Op; off?: true }
/** Numbers of steps are never given out twice, because the names of faces hold them. */
export interface Recipe { version: 1; next: number; steps: readonly Step[] }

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
const KEYLESS = ['interactions', 'journey', 'sections'];
type List = readonly unknown[];

function keysOf(name: string, list: List): string[] | null {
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
function carryKeys(name: string, before: List, after: List, step: string): string[] {
  if (before === after) return keysOf(name, before)!;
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

const REMOVE: Record<Listed, (scene: Scene, id: string) => Scene> = { nodes: removeNode, cameras: removeCamera, counters: removeCounter, timelines: removeTimeline };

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
    case 'shape': {
      const node = before.nodes.find((n) => n.id === op.node);
      if (!node?.shape) throw gone('The shape it works on is not there any more.');
      const { mesh } = work(op, meshOf(node), node.scale, id);
      return { ...before, nodes: before.nodes.map((n) => (n === node ? { ...n, shape: { ...n.shape!, mesh } } : n)) };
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

// Recipes

export const startWith = (scene: Scene, label = 'Start'): Recipe => ({ version: 1, next: 2, steps: [{ id: 's1', label, op: { do: 'start', scene } }] });

/** Every id that the recipe has ever given out. */
export function spentIds({ steps }: Recipe): Set<string> {
  const spent = new Set<string>();
  for (const { op } of steps) {
    if (op.do === 'start') for (const name of [...LISTS, 'assets'] as const) for (const { id } of op.scene[name]) spent.add(id);
    else if (op.do === 'copy') for (const id of Object.values(op.as)) spent.add(id);
    else if (op.do === 'change') for (const { at } of op.edits) if (at.length === 2) spent.add(at[1]!);
  }
  return spent;
}

/** Every model file that a step uses, also those that are not in the scene any more. */
export function filesIn({ steps }: Recipe): { id: string; file: string }[] {
  const found = new Map<string, { id: string; file: string }>();
  for (const { op } of steps) {
    const assets = op.do === 'start' ? op.scene.assets : op.do === 'change' ? op.edits.flatMap(({ at, to }) => (at[0] === 'assets' && at.length === 2 && to ? [to as { id: string; file: string }] : [])) : [];
    for (const a of assets) found.set(a.id, a);
  }
  return [...found.values()];
}

/** Makes one step of all steps up to this one. What later steps speak of keeps its names. */
export function folded(recipe: Recipe, results: readonly Result[], upTo: number): Recipe {
  const { scene } = results[upTo]!;
  const keys = Object.fromEntries(Object.entries(keyless(scene)).filter(([, list]) => list.length).map(([name, list]) => [name, keysOf(name, list)!]));
  const names = Object.fromEntries(scene.nodes.filter((n) => n.shape?.mesh).map((n) => [n.id, namesOf(n.shape!.mesh!)]));
  const first: Step = { id: recipe.steps[0]!.id, label: 'Start', op: { do: 'start', scene, keys, names } };
  return { ...recipe, steps: [first, ...recipe.steps.slice(upTo + 1)] };
}

const vec = z.tuple([z.number(), z.number(), z.number()]);
const word = z.string().check(z.maxLength(200));
const words = z.record(word, z.array(word));
const sign = z.strictObject({ name: word, out: vec, at: vec });
const recipeSchema = z.strictObject({
  version: z.literal(1),
  next: z.int(),
  steps: z.array(z.strictObject({
    id: z.string().check(z.regex(/^s\d+$/)), label: word, off: z.optional(z.literal(true)),
    op: z.discriminatedUnion('do', [
      z.strictObject({ do: z.literal('start'), scene: z.unknown(), keys: z.optional(words), names: z.optional(words) }),
      z.strictObject({ do: z.literal('change'), edits: z.array(z.strictObject({ at: z.array(word), to: z.optional(z.unknown()), gone: z.optional(z.literal(true)), after: z.optional(z.nullable(word)), order: z.optional(z.array(word)) })) }),
      z.strictObject({ do: z.literal('remove'), list: z.enum(LISTS), id: word }),
      z.strictObject({ do: z.literal('copy'), id: word, as: z.record(word, word) }),
      z.strictObject({
        do: z.literal('shape'), node: word,
        target: z.strictObject({
          mode: z.enum(['face', 'edge', 'corner']), all: z.optional(z.boolean()), none: z.optional(z.boolean()), faces: z.array(sign),
          meet: z.optional(z.array(z.strictObject({ of: z.array(z.int()), at: vec }))),
        }),
        work: z.discriminatedUnion('do', [
          z.strictObject({ do: z.enum(['extrude', 'inset', 'bevel', 'round']), amount: z.number() }),
          z.strictObject({ do: z.enum(['delete', 'fill']) }),
          z.strictObject({ do: z.literal('paint'), color: z.nullable(z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/))) }),
          z.strictObject({
            do: z.literal('move'), within: z.optional(vec), by: z.optional(vec), turn: z.optional(z.strictObject({ around: vec, degrees: z.number() })),
            size: z.optional(z.strictObject({ by: vec, along: z.optional(z.tuple([z.number(), z.number(), z.number(), z.number()])) })),
          }),
        ]),
      }),
    ]),
  })).check(z.minLength(1)),
});

/** Reads a recipe from a file, or answers null when it is damaged. Its steps are checked as they are done. */
export function parseRecipe(input: unknown): Recipe | null {
  const { success, data } = recipeSchema.safeParse(input);
  if (!success) return null;
  const [first, ...others] = data.steps;
  if (first!.op.do !== 'start' || first!.off || others.some((s) => s.op.do === 'start')) return null;
  if (new Set(data.steps.map((s) => s.id)).size < data.steps.length || data.steps.some((s) => Number(s.id.slice(1)) >= data.next)) return null;
  let scene: Scene;
  try { scene = parseScene(first!.op.scene); } catch { return null; }
  const { keys, names } = first!.op;
  for (const [name, list] of Object.entries(keyless(scene))) {
    const known = keys?.[name];
    if (known && known.length === list.length && new Set(known).size === known.length) keysBeside.set(list, known);
  }
  for (const n of scene.nodes) {
    const known = names?.[n.id];
    if (known && n.shape?.mesh?.faces.length === known.length) setNames(n.shape.mesh, known);
  }
  return { ...data, steps: [{ ...first!, op: { ...first!.op, scene } }, ...others] as Step[] };
}

// Working on a recipe

interface Moment { recipe: Recipe; results: Result[]; look: number | null }

/** A recipe being worked on, with undo and redo. Changing an early step is one thing to undo, like any other change. */
export class Making {
  #now: Moment;
  #past: (Moment & { label: string })[] = [];
  #future: (Moment & { label: string })[] = [];
  #mergeKey: string | null = null;

  constructor(recipe: Recipe, results: Result[] = build(recipe.steps), readonly limit = 200) { this.#now = { recipe, results, look: null }; }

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
   * again. Steps in a row with the same merge key, such as typing in one field, become one. Answers with what is wrong.
   */
  commit(label: string, to: Scene | Op, mergeKey: string | null = null): Mark | null {
    const { recipe, results, look } = this.#now;
    const at = look ?? results.length - 1;
    const last = recipe.steps[at]!;
    const merged = mergeKey !== null && mergeKey === this.#mergeKey && at > 0 ? mergedOp(last, results[at - 1]!.scene, to) : null;
    const id = merged ? last.id : `s${recipe.next}`;
    const op = merged ?? ('do' in to ? to : { do: 'change' as const, edits: differences(this.scene, to, id) });
    if (op.do === 'change' && !op.edits.length && !merged) return null;
    const step: Step = { id, label, op };
    const { mark } = doStep(step, results[merged ? at - 1 : at]!.scene);
    if (mark) return mark;
    const steps = [...recipe.steps.slice(0, merged ? at : at + 1), step, ...recipe.steps.slice(at + 1)];
    const place = merged ? at : at + 1;
    this.#go(label, { recipe: { ...recipe, next: merged ? recipe.next : recipe.next + 1, steps }, results: build(steps), look: look === null ? null : place }, !!merged);
    this.#mergeKey = mergeKey;
    return null;
  }

  /** Puts other steps in place of these. Their results can be given if they were worked out before. */
  revise(label: string, steps: readonly Step[], { mergeKey = null, results = build(steps), look = this.#now.look }: { mergeKey?: string | null; results?: Result[]; look?: number | null } = {}): void {
    // Undoing this shows the same part of the history as doing it, so that the effect can be seen.
    this.#now = { ...this.#now, look };
    this.#go(label, { recipe: { ...this.#now.recipe, steps }, results, look: look !== null && look < steps.length - 1 ? look : null }, mergeKey !== null && mergeKey === this.#mergeKey);
    this.#mergeKey = mergeKey;
  }

  /** Folds early steps into one. What came before cannot be undone after this. */
  fold(upTo: number): void {
    const recipe = folded(this.#now.recipe, this.#now.results, upTo);
    this.#now = { recipe, results: build(recipe.steps), look: null };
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
  if (op.do !== 'shape' || to.do !== 'shape' || op.node !== to.node) return null;
  const [a, b] = [op.work, to.work];
  if (a.do === 'paint' && b.do === 'paint') return { ...op, work: b };
  if (a.do !== 'move' || b.do !== 'move' || !a.by || !b.by || a.turn || b.turn || a.size || b.size) return null;
  return { ...op, work: { ...a, by: a.by.map((v, i) => Math.round((v + b.by![i]!) * 1e5) / 1e5) as [number, number, number] } };
}

/** A step of work on chosen parts of a shape. */
export function shapeOp(scene: Scene, node: string, parts: Parts, work: Work): Op {
  const shape = scene.nodes.find((n) => n.id === node)!;
  return { do: 'shape', node, target: describe(meshOf(shape), parts), work };
}

export type { Lost };

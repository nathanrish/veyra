import { detailAsset, detailOf, detailSource, type DetailOp, type SceneNode } from '@veyra/core';
import type { Origin } from '@veyra/core/recipe';
import { readModel, type Model } from '@veyra/player/models';
import { BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineSegments, Mesh } from 'three';
import { LIMITS } from '../limits.ts';
import { meshOf } from '../shaping.ts';
import { Engine, type Answer } from './engine.ts';
import { glbOf } from './glb.ts';
import { DetailedShape } from './shape.ts';

/** Shapes to choose parts of that stay at hand for undo. Each can be asked for again. */
const MOST_SHAPES = 8;
/** Results that stay in memory for undo, besides those that the project keeps anyway. */
const MOST_RESULTS = 24;
const MB = 1024 * 1024;

export type Done = { shape: DetailedShape; faces: number[] };
export type Refused = { why: string; tooMuch?: true };
export const wasRefused = (x: Done | Refused): x is Refused => 'why' in x;

/** A step that worked once does not any more, because the shape it works on has changed. */
export class CannotRepeat extends Error { constructor(readonly op: DetailOp, readonly why: string) { super('A step does not fit any more.'); } }

/** Works on detailed shapes with the engine, and turns what comes back into the files of the project. */
export class Details {
  readonly engine: Engine;
  #shapes = new Map<string, DetailedShape>();
  /** What the engine has at hand now. */
  #held = new Set<string>();
  /** The keys whose results were made in this session, the oldest first. */
  #made: string[] = [];

  constructor(private files: Map<string, ArrayBuffer>, private models: Map<string, Model>, onChange: () => void, onStop: () => void) {
    this.engine = new Engine(onChange, () => { this.#held.clear(); onStop(); });
  }

  /** The shape with this key, if it is at hand. */
  shape(key: string): DetailedShape | null {
    const shape = this.#shapes.get(key);
    if (shape) { this.#shapes.delete(key); this.#shapes.set(key, shape); }
    return shape ?? null;
  }
  /** Fetches a shape from the engine, which makes it again if it has to. */
  async open(key: string, origins: ReadonlyMap<string, Origin>): Promise<DetailedShape> {
    const known = this.shape(key);
    if (known) return known;
    await this.#bring(key, origins);
    return this.#take(key, await this.#ask(key, { name: 'look', input: { key } }, origins));
  }

  /** Does one step. What it leads to is stored under its key, and the history can show it from then on. */
  async step(op: DetailOp, node: SceneNode, key: string, origins: ReadonlyMap<string, Origin>, hint?: readonly number[]): Promise<Done | Refused> {
    const before = detailOf(node.asset);
    if (before) await this.#bring(before, origins);
    const answer = await this.#ask(before, request(op, node, key, hint), origins);
    const no = refusal(answer);
    if (no) return no;
    const shape = await this.#take(key, answer);
    return wasTooLarge(this.files.get(detailAsset(key).file)!, shape) ?? { shape, faces: answer.faces ?? [] };
  }

  /** Whether the engine is needed to show a shape. */
  isMissing(key: string): boolean { return !this.files.has(detailAsset(key).file); }
  /** Reads the model of a shape, or makes it again when it is missing. */
  async restore(key: string, origins: ReadonlyMap<string, Origin>): Promise<void> {
    const { id, file } = detailAsset(key), bytes = this.files.get(file);
    if (bytes) this.models.set(id, await readModel(bytes, 'This shape')); else await this.#asModel(key, await this.open(key, origins));
  }
  /** Whether making a shape again can give a slightly different one, because simplifying never gives the same twice. */
  mayDiffer(key: string, origins: ReadonlyMap<string, Origin>): boolean {
    for (let at: string | null = key; at && !this.files.has(detailSource(at));) {
      const origin = origins.get(at);
      if (origin?.op.work.do === 'simplify') return true;
      at = detailOf(origin?.node.asset);
    }
    return false;
  }

  /** Stores what the engine can go on from later, which no picture needs and nobody waits for. */
  async keepSource(key: string): Promise<boolean> {
    if (this.files.has(detailSource(key)) || !this.#held.has(key)) return false;
    const { file } = await this.engine.ask({ name: 'save', input: { key } });
    if (!file) return false;
    this.files.set(detailSource(key), file.buffer);
    return true;
  }

  /** Lets go of the results that neither the project nor a few steps of undo need. */
  prune(kept: ReadonlySet<string>, now: ReadonlySet<string>): void {
    const spare = this.#made.filter((key) => !kept.has(key) && !now.has(key));
    for (const key of spare.slice(0, Math.max(spare.length - MOST_RESULTS, 0))) {
      const { id, file } = detailAsset(key);
      this.files.delete(file);
      this.files.delete(detailSource(key));
      this.models.get(id)?.root.traverse((o) => { if (o instanceof Mesh) (o.geometry as BufferGeometry).dispose(); });
      this.models.delete(id);
      this.#made.splice(this.#made.indexOf(key), 1);
    }
  }
  forget(): void { this.#shapes.clear(); this.#made = []; }

  /** Gives the engine a shape: from its file, or by doing the step again that made it. */
  async #bring(key: string, origins: ReadonlyMap<string, Origin>): Promise<void> {
    if (this.#held.has(key)) return;
    const file = this.files.get(detailSource(key));
    if (file) {
      const answer = await this.engine.ask({ name: 'load', input: { key }, file });
      if (!answer.cannot) { this.#held.add(key); return; }
    }
    const origin = origins.get(key);
    if (!origin) throw new Error('What this shape was made from is missing, so it cannot be changed any more.');
    const before = detailOf(origin.node.asset);
    if (before) await this.#bring(before, origins);
    const answer = await this.#ask(before, { ...request(origin.op, origin.node, key), look: undefined }, origins);
    const refused = refusal(answer);
    if (refused) throw new CannotRepeat(origin.op, refused.why);
    this.#held.add(key);
  }

  /** Asks again when the engine has let go of the shape meanwhile, which it does with the oldest ones. */
  async #ask(before: string | null, wanted: Parameters<Engine['ask']>[0], origins: ReadonlyMap<string, Origin>): Promise<Answer> {
    const answer = await this.engine.ask(wanted);
    if (!answer.unknown || !before) return answer;
    this.#held.delete(before);
    await this.#bring(before, origins);
    return this.engine.ask(wanted);
  }

  async #take(key: string, { arrays, looks }: Answer): Promise<DetailedShape> {
    const shape = new DetailedShape(key, arrays!, looks!);
    this.#held.add(key);
    this.#shapes.set(key, shape);
    for (const old of [...this.#shapes.keys()].slice(0, -MOST_SHAPES)) this.#shapes.delete(old);
    await this.#asModel(key, shape);
    return shape;
  }
  async #asModel(key: string, shape: DetailedShape): Promise<void> {
    const { id, file } = detailAsset(key);
    if (this.files.has(file) && this.models.has(id) && !isStandIn(this.models.get(id)!)) return;
    const bytes = this.files.get(file) ?? glbOf(shape);
    const model = await readModel(bytes, 'This shape');
    this.files.set(file, bytes);
    this.models.set(id, model);
    if (!this.#made.includes(key)) this.#made.push(key);
  }
}

function request({ target, work }: DetailOp, node: SceneNode, key: string, hint?: readonly number[]): Parameters<Engine['ask']>[0] {
  const most = LIMITS.triangles;
  if (work.do !== 'begin') return { name: 'do', look: key, input: { before: detailOf(node.asset), key, target, work, scale: node.scale, most, hint } };
  const { corners, faces, paint } = meshOf(node), { color, opacity, roughness, metalness, glow } = node.shape!;
  return { name: 'begin', look: key, input: { key, corners, faces, paint: paint ?? null, look: { color, opacity, roughness, metalness, glow }, most } };
}

const words = (n: number) => Math.round(n).toLocaleString('en');
function refusal({ lost, cannot, over }: Answer): Refused | null {
  if (cannot) return { why: cannot };
  if (over) return { why: `That would make ${words(over.triangles)} triangles. The most is ${words(over.most)}. Simplify the shape first.`, tooMuch: true };
  if (lost) return { why: lost.why === 'gone' ? 'The part it works on is not there any more.' : 'Several parts fit equally well.' };
  return null;
}
function wasTooLarge(file: ArrayBuffer, shape: DetailedShape): Refused | null {
  if (file.byteLength <= LIMITS.fileMB * MB) return null;
  return { why: `With ${words(shape.triangles)} triangles the shape would be ${(file.byteLength / MB).toFixed(1)} MB. The most is ${LIMITS.fileMB} MB for one model. Simplify the shape first.`, tooMuch: true };
}

// Standing in for a shape that is not there

const standIns = new WeakSet<Model>();
/** Shown where a shape should be while its model is missing: how it looked last, or the outline of the space that a plain shape fills. */
export function standIn(last?: Model): Model {
  const model = last ? { root: last.root, clips: [] } : outline();
  standIns.add(model);
  return model;
}
export const isStandIn = (model: Model): boolean => standIns.has(model);
function outline(): Model {
  const root = new Group(), ends = [-0.5, 0.5], lines: number[] = [];
  for (const a of ends) for (const b of ends) lines.push(a, b, -0.5, a, b, 0.5, a, -0.5, b, a, 0.5, b, -0.5, a, b, 0.5, a, b);
  root.add(new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(lines, 3)), new LineBasicMaterial({ color: 0x9aa3b5 })));
  return { root, clips: [] };
}

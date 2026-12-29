import { addNode, canPlay, countLamps, detailOf, freeId, MOST_LAMPS, setKind, updateNode, withDescendants, type Kind, type KindName, type Look, type SceneNode } from '@veyra/core';
import { shapeOp, type Op, type Step, type Work } from '@veyra/core/recipe';
import { Matrix4, Quaternion, Vector3, Euler } from 'three';
import * as z from 'zod';
import * as words from '../history.ts';
import { meshOf, type Vec3 } from '../shaping.ts';
import { aKind, grounded, NEEDS_GROUND, type EditorStore, type Outcome } from '../store.ts';
import { inspect, measure, surfaceOf } from './measure.ts';
import { bitsOfDetail, bitsOfMesh, pick, PLACES } from './pick.ts';
import type { Ability, Picture } from './talk.ts';

/**
 * Everything that an agent can do. Each action checks what it is given and becomes ordinary steps of the history.
 * There is deliberately no action that runs code.
 */

/** Says to the agent why something was not done. The scene is as it was. */
export class NotDone extends Error {}
export interface Answer { text: string; pictures?: Picture[] }

/** What the actions of one talk share. */
export interface Bench {
  store: EditorStore;
  /** Pictures of one thing, or of everything, seen from some directions. */
  photograph(id: string | null, from: readonly Vec3[]): string[];
  /** The steps of this request: those it put in, and those it changed, as they were before. */
  made: Set<string>;
  before: Map<string, Step>;
  /** The faces that were made last on a shape, as long as it is still that shape. */
  fresh: Map<string, { shape: unknown; faces: number[] }>;
  signal: AbortSignal;
}

const number = z.number().min(-1000).max(1000);
const triple = (what: string) => z.tuple([number, number, number]).describe(what);
const positive = z.number().min(0.001).max(1000);
const scale = z.tuple([positive, positive, positive]);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).describe('Such as #a07040');
const part = z.string().min(1).max(120).describe('The id of a part or group, such as node-7, or its name if only one has it');
const share = z.number().min(0).max(1);
const name = z.string().min(1).max(80);
const surface = {
  color: color.optional(), roughness: share.optional().describe('0 is a mirror, 1 is chalk. Wood 0.7, plastic 0.4'), metalness: share.optional().describe('1 for metal'),
  opacity: share.optional(), glow: z.number().min(0).max(5).optional().describe('How much it shines by itself. 0 for nearly everything'),
};

interface Action<I> { name: string; about: string; input: z.ZodType<I>; run: (bench: Bench, input: I) => Answer | Promise<Answer> }
const action = <I>(name: string, about: string, input: z.ZodType<I>, run: Action<I>['run']): Action<never> => ({ name, about, input, run }) as unknown as Action<never>;

const short = (n: number): number => Math.round(n * 1000) / 1000 || 0;
const list = (v: readonly number[]): string => v.map(short).join(', ');

function nodeOf({ store }: Bench, asked: string): SceneNode {
  const { nodes } = store.state.scene, byId = nodes.find((n) => n.id === asked);
  if (byId) return byId;
  const same = nodes.filter((n) => n.name === asked);
  if (same.length === 1) return same[0]!;
  throw new NotDone(same.length ? `${same.length} parts are called "${asked}": ${same.map((n) => n.id).join(', ')}. Use the id.` : `There is no part "${asked}". Look at the scene to see what there is.`);
}
const modelOf = (store: EditorStore) => (asset: string) => store.models.get(asset)?.root;
const called = (n: SceneNode): string => `"${n.name || n.id}" (${n.id})`;

/** Keeps a step for "take it back", or says why there is none. */
function kept(bench: Bench, { why, step, faces }: Outcome): { step: string; faces: number[] } {
  if (why || !step) throw new NotDone(why ?? 'It was not done.');
  bench.made.add(step);
  return { step, faces: faces ?? [] };
}
function sizeOf({ store }: Bench, id: string): string {
  const { scene } = store.state, node = scene.nodes.find((n) => n.id === id), found = node && surfaceOf(scene, node, modelOf(store));
  if (!found) return '';
  const { min, max } = found.box;
  return ` It measures ${list(max.clone().sub(min).toArray())} and goes from ${list(min.toArray())} to ${list(max.toArray())} in the scene.`;
}
function lineOf({ store }: Bench, node: SceneNode): string {
  const { scene } = store.state, { shape, light, kind, parent } = node, look = shape ?? store.lookOf(node), found = surfaceOf(scene, node, modelOf(store));
  const what = shape ? (shape.mesh ? `shaped ${shape.type}` : shape.type) : light ? `${light.type} light, ${light.color}, brightness ${short(light.intensity)}` : detailOf(node.asset) ? 'detailed shape' : node.asset ? 'imported model' : 'group';
  return [
    `${called(node)}: ${what}`, ...(kind ? [`works as ${aKind(kind.is)} ${JSON.stringify(Object.fromEntries(Object.entries(kind).filter(([k]) => k !== 'is')))}`] : []),
    ...(parent ? [`inside ${parent}`] : []), `position ${list(node.position)}`, ...(node.rotation.some(Boolean) ? [`rotation ${list(node.rotation)}`] : []), ...(node.scale.some((v) => v !== 1) ? [`scale ${list(node.scale)}`] : []),
    ...(look ? [look.color] : []), ...(node.visible === false ? ['hidden'] : []),
    ...(found ? [`in the scene from ${list(found.box.min.toArray())} to ${list(found.box.max.toArray())}`] : []),
  ].join('; ');
}

/** Something given inside the space that a part is in, as that part itself sees it, but in the size people see. */
function fromPart({ position, rotation: [x, y, z] }: SceneNode, at: Vec3, turned: Vec3 = [0, 0, 0]): { position: Vec3; rotation: Vec3 } {
  const rad = Math.PI / 180, turn = (r: Vec3) => new Quaternion().setFromEuler(new Euler(r[0] * rad, r[1] * rad, r[2] * rad));
  const back = new Matrix4().compose(new Vector3(...position), turn([x, y, z]), new Vector3(1, 1, 1)).invert();
  const place = new Vector3(...at).applyMatrix4(back), e = new Euler().setFromQuaternion(turn([x, y, z]).invert().multiply(turn(turned)));
  const exact = (v: number) => Math.round(v * 1e5) / 1e5 || 0;
  return { position: place.toArray().map(exact) as Vec3, rotation: [e.x, e.y, e.z].map((v) => exact(v / rad)) as Vec3 };
}

/** Gives a part more detail, if it has not got it yet, so that the engine can work on it. */
async function detailed(bench: Bench, node: SceneNode): Promise<void> {
  if (detailOf(node.asset)) return;
  if (!node.shape) throw new NotDone(`${called(node)} has no shape of its own.`);
  const why = await bench.store.needEngine(node.id);
  if (why) throw new NotDone(`${why} Go on without cutting, smoothing or simplifying, and tell the author what is missing because of it.`);
  bench.signal.throwIfAborted();
  kept(bench, await bench.store.engineWork(node.id, 'Add detail to', { do: 'begin' }));
}

const VIEWS = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0], corner: [1, 0.75, 1.3], 'back corner': [-1, 0.75, -1.3] } as const;
const SHAPES = ['group', 'box', 'cylinder', 'sphere', 'plane'] as const;
const WORKS = ['door', 'drawer', 'lamp', 'fan', 'switch', 'car', 'ball', 'cloth', 'glass', 'nothing'] as const satisfies readonly (KindName | 'nothing')[];
const SETTINGS = {
  hinge: z.enum(['left', 'right']).optional().describe('Door: the side its hinges are on, seen from the front'), widest: z.number().min(10).max(170).optional().describe('Door: degrees that it opens'),
  reach: z.number().min(0.1).max(1).optional().describe('Drawers: how far they come out, as a share of their depth'), front: z.enum(['front', 'back', 'left', 'right']).optional().describe('Drawers: the side they come out of'),
  speed: z.number().min(0.1).max(10).optional().describe('Fan: turns a second'), axle: z.enum(['x', 'y', 'z']).optional().describe('Fan: the axis it turns around'),
  topSpeed: z.number().min(1).max(50).optional().describe('Car'), bounce: share.optional().describe('Ball'), wind: share.optional().describe('Cloth'), strength: z.number().min(0.5).max(40).optional().describe('Glass'),
  on: z.boolean().optional().describe('Lamp or fan: whether it begins switched on'),
};

const ACTIONS: readonly Action<never>[] = [
  action('look_at_scene', 'Lists what is in the scene, or in one group: ids, names, kinds, places, sizes and colours. Look before you change something that you did not just make yourself, because the author can change everything by hand.',
    z.strictObject({ inside: part.optional().describe('Only this group and what is in it') }),
    (bench, { inside }) => {
      const { scene } = bench.store.state, only = inside === undefined ? null : withDescendants(scene, nodeOf(bench, inside).id), nodes = scene.nodes.filter((n) => !only || only.has(n.id));
      const most = 150;
      return { text: [...nodes.slice(0, most).map((n) => lineOf(bench, n)), ...(nodes.length > most ? [`and ${nodes.length - most} more. Ask for one group.`] : [])].join('\n') || 'The scene is empty.' };
    }),
  action('add_part', 'Adds one part, or a group to put parts in. A plain shape is 1 unit in each direction before its scale, with its middle at its position, so its scale is its size. A cylinder stands upright along Y. A plane is flat, faces +Z and has no thickness. Units are metres. Position and rotation are inside the group that it is in.',
    z.strictObject({ name, type: z.enum(SHAPES), inside: part.optional().describe('The group to put it in'), position: triple('x to the right, y up, z to the front').optional(), rotation: triple('Degrees around x, y and z').optional(), scale: scale.optional(), ...surface }),
    (bench, { name, type, inside, position, rotation, scale: size, ...look }) => {
      const { store } = bench, parent = inside === undefined ? undefined : nodeOf(bench, inside).id;
      if (type === 'group' && Object.values(look).some((v) => v !== undefined)) throw new NotDone('A group has no surface. Give the colour to its parts.');
      const { scene, id } = addNode(store.state.scene, { name, ...defined({ position, rotation, scale: size, parent }), ...(type === 'group' ? {} : { shape: { type, ...defined(look) } }) }, store.spent);
      const { step } = kept(bench, store.attempt(`Add ${name}`, scene));
      return { text: `Added ${called(store.state.scene.nodes.find((n) => n.id === id)!)} as step ${step}.${type === 'group' ? '' : sizeOf(bench, id)}` };
    }),
  action('change_part', 'Changes a part or group: its name, place, rotation, scale, surface, the group it is in, or whether it can be seen. Give only what changes. Scaling a group scales everything in it. For a light, color and brightness change the light.',
    z.strictObject({ part, name: name.optional(), position: triple('Inside its group').optional(), rotation: triple('Degrees').optional(), scale: scale.optional(), ...surface, inside: part.nullable().optional().describe('Another group, or null for none. Its position is then read inside that one'), visible: z.boolean().optional(), brightness: z.number().min(0).max(100).optional().describe('Lights only') }),
    async (bench, { part: asked, name, position, rotation, scale: size, inside, visible, brightness, ...rest }) => {
      const { store } = bench, node = nodeOf(bench, asked), look = defined(rest) as Partial<Look>, has = Object.keys(look).length > 0, change: Partial<SceneNode> = defined({ name, position, rotation, scale: size, visible });
      if (inside !== undefined) {
        const into = inside === null ? null : nodeOf(bench, inside);
        if (into && withDescendants(store.state.scene, node.id).has(into.id)) throw new NotDone('A group cannot be put inside itself.');
        change.parent = into?.id;
      }
      if (node.light) {
        if (Object.keys(look).some((k) => k !== 'color')) throw new NotDone('A light only has a color and a brightness.');
        if (look.color || brightness !== undefined) change.light = { ...node.light, ...(look.color ? { color: look.color } : {}), ...(brightness === undefined ? {} : { intensity: brightness }) };
      } else if (brightness !== undefined) throw new NotDone(`${called(node)} is not a light. Its light may be a part inside it.`);
      else if (has && node.shape) change.shape = { ...node.shape, ...look };
      else if (has && !detailOf(node.asset)) throw new NotDone(node.asset ? 'The surface of an imported model cannot be changed.' : 'A group has no surface. Change its parts.');
      const steps: string[] = [];
      if (Object.keys(change).length) steps.push(kept(bench, store.attempt(`Change ${node.name || node.id}`, updateNode(store.state.scene, node.id, change))).step);
      if (has && detailOf(node.asset)) steps.push(kept(bench, await store.engineWork(node.id, 'Change the surface of', { do: 'look', look })).step);
      if (!steps.length) throw new NotDone('Say what should change.');
      return { text: `Changed ${called(store.state.scene.nodes.find((n) => n.id === node.id)!)}, step ${steps.join(' and ')}.${sizeOf(bench, node.id)}` };
    }),
  action('copy_part', 'Makes a copy of a part or group with everything in it, and puts it in another place. Good for legs, wheels and shelves, also after they have been shaped.',
    z.strictObject({ part, name, position: triple('Inside the same group. Left out: where the first one is').optional(), rotation: triple('Degrees').optional() }),
    (bench, { part: asked, name, position, rotation }) => {
      const { store } = bench, node = nodeOf(bench, asked), { scene } = store.state, inside = withDescendants(scene, node.id);
      if (countLamps(scene.nodes) + countLamps(scene.nodes.filter((n) => inside.has(n.id))) > MOST_LAMPS) throw new NotDone(`A scene can have up to ${MOST_LAMPS} lamps.`);
      const as: Record<string, string> = {}, spent = store.spent;
      for (const id of inside) spent.add(as[id] = freeId([], 'node', spent));
      const id = as[node.id]!;
      kept(bench, store.attempt(`Duplicate ${node.name || node.id}`, { do: 'copy', id: node.id, as }));
      const { step } = kept(bench, store.attempt(`Place ${name}`, updateNode(store.state.scene, id, { name, position: position ?? node.position, rotation: rotation ?? node.rotation })));
      return { text: `Copied it to "${name}" (${id}), step ${step}.${sizeOf(bench, id)}` };
    }),
  action('remove_part', 'Removes a part, or a group with everything in it.', z.strictObject({ part }),
    (bench, { part: asked }) => {
      const node = nodeOf(bench, asked), { step } = kept(bench, bench.store.attempt(`Delete ${node.name || node.id}`, { do: 'remove', list: 'nodes', id: node.id }));
      return { text: `Removed ${called(node)}, step ${step}.` };
    }),
  action('edit_shape', 'Works on faces or edges of one part. "top" and the other sides are the outermost faces or edges there, as the part itself is turned. "sides" are all faces that look sideways, "upright" all edges that run up and down, "outside" all faces that look away from the middle of the part and "inside" those that look towards it, such as the inner wall of a cup, "last" the faces that the last edit_shape on this part made. '
    + 'extrude pulls faces out along the way they look, or pushes them in with a negative amount. inset makes a smaller face inside each one. bevel cuts edges off flat and round cuts them off round, both by amount. resize makes the chosen faces larger or smaller around their middle, which is how to taper: resize the top face of a box or cylinder. move and turn move them. Amounts are metres before the scale of the groups around it.',
    z.strictObject({
      part, do: z.enum(['extrude', 'inset', 'bevel', 'round', 'move', 'turn', 'resize', 'paint', 'delete', 'fill']), on: z.enum(['faces', 'edges']), where: z.enum([...PLACES, 'last']),
      near: triple('Only the one of them that is nearest to this place, given inside the group that the part is in').optional(),
      amount: number.optional().describe('For extrude, inset, bevel and round'), by: triple('For move').optional(), degrees: triple('For turn: around x, y or z, only one of them').optional(), times: scale.optional().describe('For resize, such as 0.6, 1, 0.6'), color: color.nullable().optional().describe('For paint. null gives the face the color of the part again'),
    }),
    async (bench, input) => {
      const { store } = bench, node = nodeOf(bench, input.part), detail = node.shape ? null : await store.detailAt(node.id), kind = input.on === 'faces' ? 'face' : 'edge';
      if (!node.shape && !detail) throw new NotDone(`${called(node)} has no shape that can be edited.`);
      const bits = detail ? bitsOfDetail(detail, kind, node.scale) : bitsOfMesh(meshOf(node), kind, node.scale), known = bench.fresh.get(node.id), shape = node.shape?.mesh ?? node.shape?.type ?? node.asset;
      let chosen: string[];
      if (input.where === 'last') {
        if (kind !== 'face' || known?.shape !== shape || !known?.faces.length) throw new NotDone('There are no faces that the last edit made, or the shape was changed since. Say where they are.');
        const last = new Set(known.faces.map(String));
        chosen = pick(bits.filter((b) => last.has(b.name)), 'all', input.near && fromPart(node, input.near).position);
      } else chosen = pick(bits, input.where, input.near && fromPart(node, input.near).position);
      if (!chosen.length && input.do !== 'fill') throw new NotDone(`There are no ${input.on} at "${input.where}" on ${called(node)}.`);
      const work = workOf(input), label = LABELS[input.do];
      const made = kept(bench, detail ? await store.engineWork(node.id, label, work, detail.describe(kind, input.do === 'fill' ? [] : chosen.map(Number)) ?? tooMany())
        : store.attempt(`${label} ${node.name || node.id}`, shapeOp(store.state.scene, node.id, { mode: kind, chosen: input.do === 'fill' ? [] : chosen }, work)));
      const now = store.state.scene.nodes.find((n) => n.id === node.id)!;
      bench.fresh.set(node.id, { shape: now.shape?.mesh ?? now.shape?.type ?? now.asset, faces: made.faces });
      return { text: `Did that on ${input.do === 'fill' ? 'the holes' : `${chosen.length} ${chosen.length === 1 ? kind : `${kind}s`}`} of ${called(now)}, step ${made.step}.${sizeOf(bench, node.id)}` };
    }),
  action('cut', 'Cuts a box, cylinder or ball out of one part, exactly, with Blender\'s engine: holes, hollows, slots, windows. The place and rotation of the cutter are given inside the group that the part is in, like those of a part. Let the cutter stick out by at least 0.01 where the hole should be open, and never let two sides lie exactly on each other. The part becomes a detailed shape, whose colour can no longer be animated. To change a hole later, change its step with change_step.',
    z.strictObject({ part, with: z.enum(['box', 'cylinder', 'sphere']), position: triple('The middle of the cutter'), rotation: triple('Degrees. A cylinder runs along Y: 90, 0, 0 lays it front to back, 0, 0, 90 left to right').optional(), scale: scale.describe('The size of the cutter in metres') }),
    async (bench, { part: asked, with: type, position, rotation, scale: size }) => {
      const node = nodeOf(bench, asked);
      await detailed(bench, node);
      bench.signal.throwIfAborted();
      const volume = () => { const n = bench.store.state.scene.nodes.find((x) => x.id === node.id)!; return measure(surfaceOf(bench.store.state.scene, n, modelOf(bench.store))!).volume; };
      const before = volume(), { step } = kept(bench, await bench.store.engineWork(node.id, 'Cut', { do: 'cut', with: { type, ...fromPart(node, position, rotation), scale: size } }));
      return { text: `Cut ${called(node)}, step ${step}. ${Math.round((1 - volume() / before) * 100)}% of it is gone.${sizeOf(bench, node.id)}` };
    }),
  action('refine', 'Rebuilds one part everywhere with Blender\'s engine. smooth rounds it off into a soft shape and shrinks it a little, divide puts four faces in place of each one without changing the form, simplify keeps only a share of the faces. The part becomes a detailed shape, whose colour can no longer be animated.',
    z.strictObject({ part, do: z.enum(['smooth', 'divide', 'simplify']), share: z.number().min(0.01).max(1).optional().describe('For simplify') }),
    async (bench, { part: asked, do: how, share = 0.5 }) => {
      const node = nodeOf(bench, asked);
      await detailed(bench, node);
      bench.signal.throwIfAborted();
      const { step } = kept(bench, await bench.store.engineWork(node.id, how === 'smooth' ? 'Smooth' : how === 'divide' ? 'Divide' : 'Simplify', how === 'simplify' ? { do: how, share } : { do: how }));
      return { text: `Done, step ${step}.${sizeOf(bench, node.id)}` };
    }),
  action('make_it_work', 'Makes a group or part do something when the scene plays, or changes how it does it. Parts are found by their names inside the group, so name them first: a door needs a part or group called "Leaf" that swings, drawers need "drawer" in the names of the ones that slide, a car at least 3 parts with "wheel" in their names and faces +Z, a fan a group called "Blades", a switch a "Lever", cloth a "Cloth", glass a "Glass". A lamp gets a light of its own inside, which change_part can then change. Handles belong inside the leaf or drawer that they move with.',
    z.strictObject({ part, is: z.enum(WORKS), ...SETTINGS }),
    (bench, { part: asked, is, ...settings }) => {
      const { store } = bench, node = nodeOf(bench, asked), { scene } = store.state, wanted = defined(settings), kind = is === 'nothing' ? null : is;
      if (kind && scene.player && !canPlay({ is: kind } as Kind) && withDescendants(scene, node.id).has(scene.player.node)) throw new NotDone('The player is this or is inside it.');
      let next = setKind(scene, node.id, kind, store.spent);
      if (typeof next === 'string') throw new NotDone(next);
      const has = next.nodes.find((n) => n.id === node.id)!.kind;
      const unknown = Object.keys(wanted).filter((k) => !has || !ALLOWED[has.is]?.includes(k));
      if (unknown.length) throw new NotDone(`${unknown.join(' and ')} means nothing for ${kind ? aKind(kind) : 'something that does nothing'}.`);
      if (has) next = updateNode(next, node.id, { kind: { ...has, ...wanted } as Kind });
      if (kind && NEEDS_GROUND.has(kind)) next = grounded(next, node.id).scene;
      const { step } = kept(bench, store.attempt(kind ? `Make ${node.name || node.id} ${aKind(kind)}` : `Make ${node.name || node.id} just an object`, next));
      return { text: `Done, step ${step}. ${lineOf(bench, store.state.scene.nodes.find((n) => n.id === node.id)!)}` };
    }),
  action('check', 'Measures a finished thing: its whole size, how much each part holds, and what looks wrong. It finds parts that touch nothing, parts hidden inside others, missing faces, and whether it stands on the ground. Costs little, so do it after building and after every change.',
    z.strictObject({ part }),
    (bench, { part: asked }) => {
      const { store } = bench, node = nodeOf(bench, asked), { box, parts, faults } = inspect(store.state.scene, node.id, modelOf(store));
      if (box.isEmpty()) return { text: faults.join('\n') };
      return { text: `${called(node)} measures ${list(box.max.clone().sub(box.min).toArray())}, from ${list(box.min.toArray())} to ${list(box.max.toArray())}, with ${parts.length} parts.\n${faults.length ? `What looks wrong:\n${faults.map((f) => `- ${f}`).join('\n')}` : 'Every part touches another one, no surface has a hole in it, and it stands on the ground.'}` };
    }),
  action('take_pictures', 'Shows you one thing by itself, or the whole scene, from up to four sides. Use it for what numbers cannot say, such as whether it looks like what was asked for.',
    z.strictObject({ part: part.optional().describe('Left out: the whole scene'), from: z.array(z.enum(Object.keys(VIEWS) as [keyof typeof VIEWS, ...(keyof typeof VIEWS)[]])).min(1).max(4) }),
    (bench, { part: asked, from }) => {
      const node = asked === undefined ? null : nodeOf(bench, asked), pictures = bench.photograph(node?.id ?? null, from.map((v) => [...VIEWS[v]] as Vec3));
      if (!pictures.length) throw new NotDone('There is nothing to see there.');
      return { text: `${node ? called(node) : 'The scene'} from ${from.length} ${from.length === 1 ? 'side' : 'sides'}.`, pictures: pictures.map((data, i) => ({ of: `From the ${from[i]}:`, data })) };
    }),
  action('look_at_history', 'Lists the steps that made a part, or the last 60 of the scene, with their ids and values. Use it to find the step that made what should change.',
    z.strictObject({ part: part.optional() }),
    (bench, { part: asked }) => {
      const { steps, results } = bench.store.state, id = asked === undefined ? null : nodeOf(bench, asked).id;
      const found = steps.map((s, i) => ({ s, i })).filter(({ s, i }) => i > 0 && (!id || words.isAbout(s, id))).slice(-60);
      return { text: found.map(({ s, i }) => `${s.id} "${s.label}"${words.detailOf(s) ? `: ${words.detailOf(s)}` : ''}${s.op.do === 'engine' && s.op.work.do === 'cut' ? `, at ${list(s.op.work.with.position)} from the middle of the part` : ''}${s.off ? ' (switched off)' : ''}${results[i]?.mark ? ' (does not fit any more)' : ''}`).join('\n') || 'No steps yet.' };
    }),
  action('change_step', 'Changes the numbers of an earlier step, and everything after it follows. This is the best way to change a hole, a rounding, a pull or the size that something was made with, because no trace of the old one stays. Give only what changes. For a cut, position and rotation are from the middle of the part, in its own directions. on: false switches the step off.',
    z.strictObject({ step: z.string().regex(/^s\d+$/), amount: number.optional(), share: z.number().min(0.01).max(1).optional(), color: color.optional(), position: triple('').optional(), rotation: triple('').optional(), scale: scale.optional(), by: triple('For a move').optional(), on: z.boolean().optional() }),
    async (bench, { step: id, on, ...values }) => {
      const { store } = bench, step = store.state.steps.find((s) => s.id === id), wanted = defined(values);
      if (!step || step.op.do === 'start') throw new NotDone(`There is no step ${id} that can be changed.`);
      const op = Object.entries(wanted).reduce<Op>((op, [key, value]) => withValue(op, key, value), step.op);
      if (op === step.op && on === undefined) throw new NotDone('Say what should change.');
      const worked = store.state.steps.find((s) => s.op.do === 'engine')?.op;
      const missing = worked?.do === 'engine' ? await store.needEngine(worked.node) : null;
      if (missing) throw new NotDone(`${missing} Detailed shapes cannot be worked out again without it, so earlier steps cannot be changed.`);
      bench.signal.throwIfAborted();
      const why = await store.attemptStep(id, `Change step “${step.label}”`.slice(0, 200), { op, ...(on === undefined ? {} : { off: on ? undefined : true }) });
      if (why) throw new NotDone(`It was not changed. ${why}`);
      if (!bench.made.has(id) && !bench.before.has(id)) bench.before.set(id, step);
      const node = 'node' in op ? op.node : null;
      return { text: `Changed step ${id} "${step.label}", and the later ones followed.${node ? sizeOf(bench, node) : ''}` };
    }),
  action('take_back_steps', 'Takes back the last steps that you made for this request, when something went wrong.',
    z.strictObject({ count: z.int().min(1).max(50) }),
    (bench, { count }) => {
      const mine = bench.store.state.steps.filter((s) => bench.made.has(s.id)).slice(-count);
      if (!mine.length) throw new NotDone('There are no steps of yours to take back.');
      const ids = new Set(mine.map((s) => s.id));
      bench.store.takeBack(`Take back ${mine.length} ${mine.length === 1 ? 'step' : 'steps'}`, ids, new Map());
      ids.forEach((id) => bench.made.delete(id));
      return { text: `Took back ${mine.map((s) => `"${s.label}"`).join(', ')}.` };
    }),
];

const ALLOWED: Partial<Record<KindName, string[]>> = { door: ['hinge', 'widest'], drawer: ['reach', 'front'], fan: ['speed', 'axle', 'on'], lamp: ['on'], car: ['topSpeed'], ball: ['bounce'], cloth: ['wind'], glass: ['strength'] };
const LABELS = { extrude: 'Extrude', inset: 'Inset', bevel: 'Bevel', round: 'Round', move: 'Move part of', turn: 'Turn part of', resize: 'Resize part of', paint: 'Colour faces of', delete: 'Delete faces of', fill: 'Fill holes in' } as const;

const defined = <T extends object>(x: T): { [K in keyof T]: Exclude<T[K], undefined> } => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as never;
const tooMany = (): never => { throw new NotDone('Those are too many parts for one step. Choose fewer, or all.'); };

function workOf(input: { do: keyof typeof LABELS; on: string; amount?: number; by?: Vec3; degrees?: Vec3; times?: Vec3; color?: string | null }): Work {
  const needs = (what: string): never => { throw new NotDone(`${input.do} needs ${what}.`); };
  switch (input.do) {
    case 'extrude': return { do: 'extrude', amount: input.amount || needs('an amount that is not 0') };
    case 'inset': case 'bevel': case 'round': return { do: input.do, amount: input.amount && input.amount > 0 ? input.amount : needs('an amount above 0') };
    case 'delete': case 'fill': return { do: input.do };
    case 'paint': return input.on === 'faces' ? { do: 'paint', color: input.color === undefined ? needs('a color') : input.color } : needs('faces, not edges');
    case 'move': return { do: 'move', by: input.by ?? needs('by') };
    case 'resize': return { do: 'move', size: { by: input.times ?? needs('times') } };
    case 'turn': {
      const around = (input.degrees ?? needs('degrees')).map((v) => (v ? 1 : 0)) as Vec3;
      if (around.filter(Boolean).length !== 1) needs('degrees around exactly one axis');
      return { do: 'move', turn: { around, degrees: input.degrees!.find(Boolean)! } };
    }
  }
}

/** Puts another value into a step. What a step can take depends on what it does. */
function withValue(op: Op, key: string, value: unknown): Op {
  const no = (): never => { throw new NotDone(`This step has no ${key} that can be changed.`); };
  if (op.do === 'shape' || op.do === 'engine') {
    const { work } = op;
    const put = (next: object): Op => ({ ...op, work: { ...work, ...next } }) as Op;
    if (work.do === 'cut') return key in work.with ? put({ with: { ...work.with, [key]: value } }) : no();
    if (work.do === 'look') return key === 'color' ? put({ look: { ...work.look, color: value } }) : no();
    if (work.do === 'move' && key === 'scale' && work.size) return put({ size: { ...work.size, by: value } });
    return key in work && ['amount', 'share', 'color', 'by'].includes(key) ? put({ [key]: value }) : no();
  }
  if (op.do !== 'change') return no();
  // The step that added something holds all of it. Other steps hold only what they changed.
  const at = op.edits.findIndex((e) => e.at[0] === 'nodes' && e.at.length === 2 && e.to);
  if (at >= 0) {
    const node = op.edits[at]!.to as SceneNode;
    const next = key === 'color' && node.shape ? { ...node, shape: { ...node.shape, color: value as string } } : ['position', 'rotation', 'scale'].includes(key) ? { ...node, [key]: value } : no();
    return { ...op, edits: op.edits.map((e, i) => (i === at ? { ...e, to: next } : e)) };
  }
  if (key === 'color') return op.edits.some((e) => e.at.at(-1) === 'color') ? { ...op, edits: op.edits.map((e) => (e.at.at(-1) === 'color' ? { ...e, to: value } : e)) } : no();
  const about = op.edits.find((e) => e.at[0] === 'nodes' && e.at[2] === key)?.at;
  if (!about || !Array.isArray(value)) return no();
  return { ...op, edits: [...op.edits.filter((e) => e.at[1] !== about[1] || e.at[2] !== key), ...value.map((to, i) => ({ at: ['nodes', about[1]!, key, String(i)], to }))] };
}

export const ABILITIES: readonly Ability[] = ACTIONS.map(({ name, about, input }) => {
  const { $schema: _, ...schema } = z.toJSONSchema(input as z.ZodType) as Record<string, unknown>;
  return { name, description: about, input: schema };
});

/** Does one action, if there is one of that name and what it was given makes sense. Throws NotDone with the reason otherwise. */
export async function act(bench: Bench, name: string, input: unknown): Promise<Answer> {
  const found = ACTIONS.find((a) => a.name === name);
  if (!found) throw new NotDone(`There is no action "${name}".`);
  const read = found.input.safeParse(input);
  if (!read.success) throw new NotDone(`That was not understood. ${read.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('. ')}`);
  bench.store.makeWay();
  return found.run(bench, read.data as never);
}

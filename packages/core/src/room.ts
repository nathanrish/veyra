import { withDescendants } from './edit.ts';
import { parseScene, type Kind, type Player, type Scene, type SceneEvent, type SceneNode } from './format.ts';

/** A scene that several people are in. The author's browser runs it, and each guest sees it with a figure of their own. */

/** Guests, besides the author. */
export const MOST_GUESTS = 8;
/** Figures are ordinary things with ids that no scene has. */
const FIGURE = 'room-guest-', GROUND = 'room-ground', WAITING = 'room-waiting-';
export const figureOf = (guest: number): string => `${FIGURE}${guest}`;
export const isOfRoom = (id: string): boolean => id.startsWith('room-');

/** Clearly different from each other. Each guest also has a name. */
export const GUEST_COLOURS = ['#2f6fed', '#e8590c', '#2b8a3e', '#ae3ec9', '#e0a100', '#0c8599', '#d6336c', '#5c4033'] as const;
type Vec3 = [number, number, number];

const plain = (id: string, more: Partial<SceneNode>): SceneNode => ({ id, parent: null, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, ...more }) as SceneNode;
const look = (type: 'box' | 'sphere' | 'cylinder', color: string): SceneNode['shape'] => ({ type, color, opacity: 1, roughness: 0.55, metalness: 0, glow: 0 });

/** Someone for a scene that has no player to copy. Faces +Z, as a player does, and stands on its own origin. */
function person(guest: number, at: Vec3): SceneNode[] {
  const root = figureOf(guest), color = GUEST_COLOURS[(guest - 1) % GUEST_COLOURS.length]!, part = (name: string, more: Partial<SceneNode>) => plain(`${root}-${name}`, { parent: root, ...more });
  return [
    plain(root, { position: at }),
    part('body', { position: [0, 0.45, 0], scale: [0.5, 0.9, 0.5], shape: look('cylinder', color) }),
    part('head', { position: [0, 1.1, 0], scale: [0.5, 0.5, 0.5], shape: look('sphere', '#f3d9c0') }),
    ...[-1, 1].map((side) => part(side < 0 ? 'right-eye' : 'left-eye', { position: [side * 0.1, 1.14, 0.22], scale: [0.08, 0.08, 0.08], shape: look('sphere', '#22252e') })),
  ];
}

/** Everyone begins a little apart, around the place where the player does. */
function besides([x, y, z]: Vec3, guest: number): Vec3 {
  const angle = ((guest - 1) / MOST_GUESTS) * 2 * Math.PI, far = 1.4;
  return [x + Math.sin(angle) * far, y, z + Math.cos(angle) * far];
}

/** The figure of a guest: a copy of the player, or a plain person in a scene without one. */
export function figureIn(scene: Scene, guest: number): { nodes: SceneNode[]; player: Player } {
  const root = figureOf(guest), { player } = scene;
  if (!player) {
    const { target } = scene.camera;
    return { nodes: person(guest, besides([target[0], Math.max(target[1], 0) + 0.5, target[2]], guest)), player: { node: root, speed: 4, jump: 1.2, camera: 'follow' } };
  }
  const inside = withDescendants(scene, player.node), named = (id: string) => (id === player.node ? root : `${root}-${id}`.slice(0, 64));
  const nodes = scene.nodes.filter((n) => inside.has(n.id) && !n.light).map((n): SceneNode => {
    const { body: _, kind, ...rest } = n;
    const copy = { ...rest, id: named(n.id), ...(kind?.is === 'character' ? { kind } : {}) } as SceneNode;
    // In the colour of their name, so that nobody has to guess who is who.
    if (n.id === player.node) return { ...copy, visible: true, position: besides(n.position, guest), ...(n.shape ? { shape: { ...n.shape, color: GUEST_COLOURS[(guest - 1) % GUEST_COLOURS.length]! } } : {}) };
    return { ...copy, parent: named(n.parent!) };
  });
  return { nodes, player: { ...player, node: root } };
}

/** The scene as the author plays it, with everyone in it. Guests push what can fall, and nobody walks through them. */
export function withGuests(scene: Scene, guests: readonly number[]): Scene {
  if (!guests.length) return scene;
  return { ...scene, nodes: [...scene.nodes, ...guests.flatMap((g) => figureIn(scene, g).nodes.map((n) => (n.id === figureOf(g) ? { ...n, body: 'solid' as const } : n)))] };
}

/** Works in a guest's browser too, because it is only for the eye. */
const SHOWN: readonly Kind['is'][] = ['lamp', 'fan', 'cloth', 'character'];

/**
 * The scene as a guest has it. What moves, opens, falls and counts is up to the author's browser. The guest's one
 * walks against it, so what can be bumped into is solid. "Lowest" is where the ground goes in a scene without solid things.
 */
export function asGuest(scene: Scene, me: number, others: readonly number[], lowest = 0): Scene {
  // A ball would stop a guest, whose browser cannot push it. So they walk into it, and the author's browser rolls it away.
  const solid = new Set<string>(), balls = new Set<string>();
  for (const { id, kind } of scene.nodes) {
    if (kind?.is === 'door') solid.add(kind.leaf ?? id);
    if (kind?.is === 'glass') solid.add(kind.pane ?? id);
    if (kind?.is === 'drawer') for (const d of kind.drawers.length ? kind.drawers : [id]) solid.add(d);
    if (kind?.is === 'ball') balls.add(id);
  }
  const bare = !scene.nodes.some((n) => n.body === 'solid' || n.body === 'falling');
  const mine = figureIn(scene, me);
  const nodes = scene.nodes.map((n): SceneNode => {
    const { kind, body, ...rest } = n;
    const role = balls.has(n.id) ? undefined : solid.has(n.id) || body === 'falling' || (bare && (n.shape || n.asset) && body !== 'zone') ? 'solid' : body;
    if (role === body && (!kind || SHOWN.includes(kind.is))) return n;
    return { ...rest, ...(kind && SHOWN.includes(kind.is) ? { kind } : {}), ...(role ? { body: role } : {}) } as SceneNode;
  });
  if (bare) nodes.push(plain(GROUND, { position: [0, lowest - 0.5, 0], scale: [400, 1, 400], shape: { ...look('box', '#000000')!, opacity: 0 }, body: 'solid' }));
  return {
    ...scene, journey: [], player: mine.player, nodes: [...nodes, ...mine.nodes, ...others.flatMap((g) => figureIn(scene, g).nodes)],
    // What a guest presses or touches is still noticed, and then told to the author's browser.
    interactions: scene.interactions.map(({ when }) => ({ when, do: [] })),
  };
}

/** The size of a model and where its middle is, for something that stands in for it. */
export interface Size { size: Vec3; middle: Vec3 }
/** The scene while some of its models are still on their way: a plain box stands where each will be. */
export function standingIn(scene: Scene, missing: ReadonlySet<string>, sizes: Readonly<Record<string, Size>>): Scene {
  if (!scene.nodes.some((n) => n.asset && missing.has(n.asset))) return scene;
  return { ...scene, nodes: scene.nodes.flatMap((n): SceneNode[] => {
    if (!n.asset || !missing.has(n.asset)) return [n];
    const { asset, finish: _, kind: __, parts: ___, ...rest } = n, { size, middle } = sizes[asset] ?? { size: [1, 1, 1], middle: [0, 0.5, 0] };
    return [rest as SceneNode, plain(`${WAITING}${n.id}`.slice(0, 64), { parent: n.id, position: middle, scale: size, shape: { ...look('box', '#8d929c')!, opacity: 0.45 } })];
  }) };
}

/** The second scene, with everything that is like in the first one being the same object. So whoever shows it sees what changed. */
export function kept(before: Scene | null, after: Scene): Scene {
  if (!before) return after;
  const old = new Map(before.nodes.map((n) => [n.id, n])), same = <T>(a: T, b: T): T => (alike(a, b) ? a : b);
  const nodes = after.nodes.map((n) => { const was = old.get(n.id); return was ? same(was, n) : n; });
  return { ...after, player: same(before.player, after.player), interactions: same(before.interactions, after.interactions), journey: same(before.journey, after.journey), nodes } as Scene;
}

// What has changed

type Rest = Omit<Scene, 'nodes'>;
export interface Change { /** Everything but the nodes. Null takes away. */ set?: { [K in keyof Rest]?: Rest[K] | null }; /** New and changed nodes. */ nodes?: SceneNode[]; gone?: string[]; /** All ids in order, when that differs. */ order?: string[] }

const alike = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** What has to be told to someone who has the first scene, for them to have the second. Null when it is nothing. */
export function changeBetween(before: Scene, after: Scene): Change | null {
  if (before === after) return null;
  const change: Change = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Scene>) {
    if (key !== 'nodes' && !alike(before[key], after[key])) (change.set ??= {} as Record<string, never>)[key as 'name'] = (after[key] ?? null) as string;
  }
  const old = new Map(before.nodes.map((n) => [n.id, n])), now = new Set(after.nodes.map((n) => n.id));
  const nodes = after.nodes.filter((n) => !old.has(n.id) || !alike(old.get(n.id), n)), gone = before.nodes.filter((n) => !now.has(n.id)).map((n) => n.id);
  if (nodes.length) change.nodes = nodes;
  if (gone.length) change.gone = gone;
  const order = after.nodes.map((n) => n.id), expected = [...before.nodes.filter((n) => now.has(n.id)).map((n) => n.id), ...nodes.filter((n) => !old.has(n.id)).map((n) => n.id)];
  if (!alike(order, expected)) change.order = order;
  return Object.keys(change).length ? change : null;
}

/** Makes a change. The result is checked like any scene from a stranger, and what did not change stays the same object. */
export function changed(scene: Scene, { set = {}, nodes = [], gone = [], order }: Change): Scene {
  const next: Record<string, unknown> = { ...scene, ...set };
  for (const key of Object.keys(next)) if (next[key] === null) delete next[key];
  const put = new Map(nodes.map((n) => [n.id, n])), without = new Set(gone), had = new Set(scene.nodes.map((n) => n.id));
  let all = [...scene.nodes.filter((n) => !without.has(n.id)).map((n) => put.get(n.id) ?? n), ...nodes.filter((n) => !had.has(n.id))];
  if (order) { const by = new Map(all.map((n) => [n.id, n])); all = order.flatMap((id) => by.get(id) ?? []); }
  const checked = parseScene({ ...next, nodes: all });
  const kept = new Map(scene.nodes.map((n) => [n.id, n]));
  const same = <K extends keyof Scene>(key: K): Scene[K] => (key in set || !(key in scene) ? checked[key] : scene[key]);
  return {
    ...(Object.fromEntries((Object.keys(checked) as (keyof Scene)[]).map((k) => [k, same(k)])) as unknown as Scene),
    nodes: checked.nodes.map((n) => (put.has(n.id) ? n : kept.get(n.id)!)),
  };
}

// What a guest can say

/** Where a guest is: the middle of the figure's own origin, the way it faces, and how fast it goes. */
export interface Stand { at: Vec3; facing: number }
export type FromGuest =
  | { say: 'hello'; name: string }
  | ({ say: 'at'; n: number } & Stand)
  | { say: 'did'; event: Extract<SceneEvent, { event: 'touch' | 'click' | 'key' }> }
  | { say: 'use'; node: string }
  | { say: 'need'; file: string }
  | { say: 'here' } | { say: 'bye' };

export const LONGEST_NAME = 24;
/** A name as short plain text. Marks that turn or hide other text go too. */
export function nameIn(name: unknown, instead: string): string {
  const short = typeof name === 'string' ? [...name.normalize('NFC').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim()].slice(0, LONGEST_NAME).join('').trim() : '';
  return short || instead;
}

const isId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;
const LONGEST_WORDS = 600;

/** Reads what a guest said. Whatever is not in the list above is nothing. */
export function saidByGuest(data: unknown): FromGuest | null {
  if (typeof data !== 'string' || data.length > LONGEST_WORDS) return null;
  let said: Record<string, unknown> | null;
  try { said = JSON.parse(data); } catch { return null; }
  if (typeof said !== 'object' || !said) return null;
  switch (said.say) {
    case 'here': case 'bye': return { say: said.say };
    case 'hello': return typeof said.name === 'string' ? { say: 'hello', name: said.name } : null;
    case 'use': return isId(said.node) ? { say: 'use', node: said.node } : null;
    case 'need': return typeof said.file === 'string' ? { say: 'need', file: said.file } : null;
    case 'at': {
      const { n, at, facing } = said;
      return isNumber(n) && isNumber(facing) && Array.isArray(at) && at.length === 3 && at.every(isNumber) ? { say: 'at', n, at: at as Vec3, facing } : null;
    }
    case 'did': {
      const { event, node, key } = (said.event ?? {}) as Record<string, unknown>;
      if ((event === 'touch' || event === 'click') && isId(node)) return { say: 'did', event: { event, node } };
      return event === 'key' && typeof key === 'string' && key.length <= 20 ? { say: 'did', event: { event, key } } : null;
    }
    default: return null;
  }
}

/** Counts what someone says, and answers whether it is too much. */
export class Flood {
  #since = 0;
  #count = 0;
  constructor(readonly most = 120) {}
  over(now: number): boolean {
    if (now - this.#since > 1000) { this.#since = now; this.#count = 0; }
    return ++this.#count > this.most;
  }
}

/** What the author's browser tells guests, besides what the room itself says. */
export interface Someone { guest: number; name: string; /** Their line has dropped, and they may come back. */ away?: true }
export interface People { host: string; all: Someone[] }

/** Whether someone can have come this far by themselves, with room for a jump, a fall and a slow line. */
export function canHaveGone(from: Vec3, to: Vec3, seconds: number, speed: number): boolean {
  return Math.hypot(to[0] - from[0], to[2] - from[2]) <= speed * Math.min(seconds, 2) * 1.5 + 1.5 && to[1] - from[1] <= 25 * Math.min(seconds, 1) + 1.5;
}

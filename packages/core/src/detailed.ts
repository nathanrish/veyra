import type { Scene, SceneNode } from './format.ts';
import { shortened } from './mesh.ts';
import type { Mode, Movement3 } from './parts.ts';

/**
 * Shapes with more detail than Veyra's own code can work on. An engine outside this package makes them, so here a
 * step only gives its result a name: the key. The same work on the same shape has the same key, and the
 * key names the model file that the node shows. Whether that file is there is for the owner of the files to find out.
 */

/** What a surface is like. */
export interface Look { color: string; opacity: number; roughness: number; metalness: number; glow: number }
/** The parts that work is done on, by what they are and not by number, because an engine numbers them anew each time. */
export interface Spot {
  mode: Mode;
  all?: true;
  /** The middle of each part. For a face also the way it looks, and for an edge the way it runs. */
  parts?: number[][];
}
/** What is taken out of a shape, from the middle of that shape and in the size people see. */
export interface Cutter { type: 'box' | 'cylinder' | 'sphere'; position: [number, number, number]; /** Degrees. */ rotation: [number, number, number]; scale: [number, number, number] }
export type DetailWork =
  /** Begins with the shape that the node has. */
  | { do: 'begin' }
  | { do: 'extrude' | 'inset' | 'bevel' | 'round'; amount: number }
  | { do: 'delete' | 'fill' }
  | { do: 'paint'; color: string | null }
  | { do: 'look'; look: Partial<Look> }
  | ({ do: 'move'; within?: [number, number, number] } & Movement3)
  /** Four faces in place of each one, rounded or not. */
  | { do: 'smooth' | 'divide' }
  | { do: 'simplify'; share: number }
  | { do: 'cut'; with: Cutter };
export interface DetailOp { do: 'engine'; node: string; target: Spot; work: DetailWork; /** The version of the engine that did it first. */ by: string }

/** Parts that one step can describe. More of them would make the history larger than the shape. */
export const MOST_DESCRIBED = 5000;
export const EVERYTHING: Spot = { mode: 'face', all: true };

const PREFIX = 'detail-';
/** The key of the detailed shape that a model is, or null for any other model. */
export const detailOf = (asset: string | null | undefined): string | null => (asset?.startsWith(PREFIX) ? asset.slice(PREFIX.length) : null);
export const detailAsset = (key: string): { id: string; file: string } => ({ id: PREFIX + key, file: `models/${key}.glb` });
/** What an engine goes on from. It is kept beside the model, and never published. */
export const detailSource = (key: string): string => `sources/${key}.blend`;

/** A text that does not depend on the order in which a file or a program lists the fields. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join()}]`;
  if (typeof x !== 'object' || x === null) return JSON.stringify(x) ?? 'null';
  return `{${Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join()}}`;
}

/** The key of the shape that a step makes of a node, or null when the node has nothing that the step can work on. */
export function keyAfter(node: SceneNode, { target, work, by }: DetailOp): string | null {
  const before = detailOf(node.asset);
  if (work.do === 'begin' ? !node.shape : !before) return null;
  const text = canonical(work.do === 'begin' ? [by, node.shape] : [by, before, target, work, node.scale]);
  return shortened(text) + shortened(`${text.length}${text}`);
}

/** The scene after a step: the node shows the shape that has the step's key. */
export function withDetail(scene: Scene, node: SceneNode, key: string): Scene {
  const { shape: _, ...rest } = node, asset = detailAsset(key), before = node.asset;
  const nodes = scene.nodes.map((n) => (n === node ? { ...rest, asset: asset.id } : n));
  const used = scene.assets.filter((a) => a.id !== before || nodes.some((n) => n.asset === before));
  return {
    ...scene, nodes, assets: used.some((a) => a.id === asset.id) ? used : [...used, asset],
    // A model brings its own surface, so that cannot be animated any more.
    timelines: scene.timelines.some((t) => t.tracks.some((track) => isSurface(track, node.id)))
      ? scene.timelines.map((t) => ({ ...t, tracks: t.tracks.filter((track) => !isSurface(track, node.id)) })) : scene.timelines,
  };
}
const isSurface = (track: Scene['timelines'][number]['tracks'][number], node: string): boolean =>
  track.node === node && track.part === undefined && (track.property === 'color' || track.property === 'opacity');
/** The animations that would lose something when a shape gets more detail. */
export const surfacesAnimated = (scene: Scene, node: string): string[] =>
  scene.timelines.filter((t) => t.tracks.some((track) => isSurface(track, node))).map((t) => t.name || t.id);

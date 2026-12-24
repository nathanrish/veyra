import { CAMERA, type Key, type Property, type Scene, type SceneNode, type Timeline, type Track } from './format.ts';
import { sampleTrack } from './playback.ts';
import { freeId, type Spent } from './edit.ts';

/** Edits to animations and reactions. Like the other edits, each returns a new valid scene. */

/** What a track moves: a node, a named part of a node's model, or the camera. */
export interface Target { node: string; part?: string }
export type Values = Partial<Record<Property, number | string>>;
export type Reaction = Scene['interactions'][number];

/** Two keys closer than this count as one moment. */
const SAME_MOMENT = 0.005;
/** The closest two keys can be moved together. */
const KEY_GAP = 0.01;
const AXES = ['x', 'y', 'z'] as const;

const sameMoment = (a: number, b: number) => Math.abs(a - b) < SAME_MOMENT;
/** Keeps a time within limits. Rounding comes first, so it can never round past the end. */
const timeWithin = (t: number, min: number, max: number) => Math.min(Math.max(Math.round(t * 1000) / 1000, min), max);
export const moves = (track: Track, target: Target) => track.node === target.node && track.part === target.part;

/** Position, rotation and scale as separate properties, the way tracks address them. */
export function flatten(v: Partial<Pick<SceneNode, 'position' | 'rotation' | 'scale'>> & { target?: readonly number[] }): Values {
  const values: Values = {};
  for (const [group, vector] of Object.entries(v)) {
    AXES.forEach((axis, i) => { values[`${group}.${axis}` as Property] = (vector as number[])[i]!; });
  }
  return values;
}

/** The values a node or the camera has when nothing is playing. */
export function restValues(scene: Scene, id: string): Values {
  if (id === CAMERA) {
    const { position, target, fov } = scene.camera;
    return { ...flatten({ position, target }), fov };
  }
  const node = scene.nodes.find((n) => n.id === id);
  if (!node) return {};
  const { position, rotation, scale, shape } = node;
  return { ...flatten({ position, rotation, scale }), ...(shape ? { color: shape.color, opacity: shape.opacity } : {}) };
}

/** A target's values at one moment of an animation. */
export function valuesAt(timeline: Timeline, target: Target, time: number, rest: Values): Values {
  const values = { ...rest };
  for (const track of timeline.tracks) {
    if (!moves(track, target)) continue;
    const value = sampleTrack(track, time);
    if (track.property === 'scale') for (const axis of AXES) values[`scale.${axis}`] = value;
    else values[track.property] = value;
  }
  return values;
}

/**
 * Rotations that look the same can have very different numbers. This picks the numbers closest to
 * where the object was, so an animation takes the short way instead of tumbling.
 */
export function nearestRotation(before: readonly number[], after: readonly number[]): [number, number, number] {
  const near = (angles: number[]) => angles.map((a, i) => a + 360 * Math.round((before[i]! - a) / 360));
  const distance = (angles: number[]) => angles.reduce((sum, a, i) => sum + Math.abs(a - before[i]!), 0);
  const [x, y, z] = after as [number, number, number];
  const direct = near([x, y, z]);
  const flipped = near([x + 180, 180 - y, z + 180]);
  return (distance(flipped) < distance(direct) - 1e-6 ? flipped : direct) as [number, number, number];
}

export function addTimeline(scene: Scene, spent?: Spent): { scene: Scene; id: string } {
  const id = freeId(scene.timelines, 'animation', spent);
  const names = new Set(scene.timelines.map((t) => t.name));
  let n = scene.timelines.length + 1;
  while (names.has(`Animation ${n}`)) n++;
  const timeline: Timeline = { id, name: `Animation ${n}`, duration: 2, loop: false, tracks: [] };
  return { id, scene: { ...scene, timelines: [...scene.timelines, timeline] } };
}

/** Changes a timeline's settings. A new length never cuts off keys. */
export type Movement = 'spin' | 'bob' | 'pulse';
const MOVEMENT_SECONDS: Record<Movement, number> = { spin: 4, bob: 2, pulse: 1.2 };

/** Adds an animation of a common movement, around where the node is now, that plays when the page opens. */
export function addMovement(scene: Scene, node: string, movement: Movement, spent?: Spent): { scene: Scene; id: string } {
  const { position: [, y], rotation: [, turn], scale } = scene.nodes.find((n) => n.id === node)!;
  const seconds = MOVEMENT_SECONDS[movement];
  const thereAndBack = (from: number, to: number): Key[] => [{ t: 0, v: from, ease: 'inOut' }, { t: seconds / 2, v: to, ease: 'inOut' }, { t: seconds, v: from, ease: 'inOut' }];
  const tracks: Track[] = movement === 'spin' ? [{ node, property: 'rotation.y', keys: [{ t: 0, v: turn, ease: 'linear' }, { t: seconds, v: turn + 360, ease: 'linear' }] }]
    : movement === 'bob' ? [{ node, property: 'position.y', keys: thereAndBack(y, y + 0.4) }]
      : (['x', 'y', 'z'] as const).map((axis, i) => ({ node, property: `scale.${axis}` as const, keys: thereAndBack(scale[i]!, scale[i]! * 1.2) }));
  const { scene: next, id } = addTimeline(scene, spent);
  return {
    id,
    scene: {
      ...updateTimeline(next, id, { duration: seconds, loop: true, tracks }),
      interactions: [...scene.interactions, { when: { event: 'load' }, do: [{ action: 'play', timeline: id }] }],
    },
  };
}

export function updateTimeline(scene: Scene, id: string, change: Partial<Omit<Timeline, 'id'>>): Scene {
  return {
    ...scene,
    timelines: scene.timelines.map((t) => {
      if (t.id !== id) return t;
      const next = { ...t, ...change };
      return { ...next, duration: Math.max(next.duration, lastKeyTime(next), 0.1) };
    }),
  };
}

export const lastKeyTime = (t: Timeline): number => Math.max(0, ...t.tracks.map((track) => track.keys.at(-1)!.t));

/** Removes an animation and every reaction step that played it. */
export function removeTimeline(scene: Scene, id: string): Scene {
  return {
    ...scene,
    timelines: scene.timelines.filter((t) => t.id !== id),
    interactions: scene.interactions
      .map((it) => (it.do.some((a) => 'timeline' in a && a.timeline === id)
        ? { ...it, do: it.do.filter((a) => !('timeline' in a && a.timeline === id)) } : it))
      .filter((it) => it.do.length > 0),
  };
}

/**
 * Records values at a moment. The first key of a property that is not at the start also gets a key
 * at zero with its resting value, so there is something to move from.
 */
export function setKeys(scene: Scene, timelineId: string, target: Target, time: number, values: Values, rest: Values): Scene {
  return editTracks(scene, timelineId, (tracks, { duration }) => {
    const t = timeWithin(time, 0, duration);
    const next = [...tracks];
    for (const [property, v] of Object.entries(values) as [Property, number | string][]) {
      const i = next.findIndex((track) => moves(track, target) && track.property === property);
      if (i < 0) {
        const keys: Key[] = [{ t, v, ease: 'inOut' }];
        if (t >= SAME_MOMENT) keys.unshift({ t: 0, v: rest[property] ?? v, ease: 'inOut' });
        next.push({ node: target.node, ...(target.part === undefined ? {} : { part: target.part }), property, keys });
        continue;
      }
      const track = next[i]!;
      const existing = track.keys.find((k) => sameMoment(k.t, t));
      const keys = existing
        ? track.keys.map((k) => (k === existing ? { ...k, v } : k))
        : [...track.keys, { t, v, ease: 'inOut' as const }].sort((a, b) => a.t - b.t);
      next[i] = { ...track, keys };
    }
    return next;
  });
}

/** One line of the timeline panel: everything that moves one aspect of one target, such as a head's rotation. */
export interface Row { target: Target; group: string; times: number[] }

const groupOf = (track: Track) => track.property.split('.')[0]!;
const inRow = (track: Track, row: Pick<Row, 'target' | 'group'>) => moves(track, row.target) && groupOf(track) === row.group;

export function rowsOf(timeline: Timeline): Row[] {
  const rows: Row[] = [];
  for (const track of timeline.tracks) {
    let row = rows.find((r) => inRow(track, r));
    if (!row) {
      const { node, part } = track;
      row = { target: part === undefined ? { node } : { node, part }, group: groupOf(track), times: [] };
      rows.push(row);
    }
    for (const { t } of track.keys) if (!row.times.some((x) => sameMoment(x, t))) row.times.push(t);
  }
  for (const row of rows) row.times.sort((a, b) => a - b);
  return rows;
}

type RowRef = Pick<Row, 'target' | 'group'>;

/** Moves a row's keys at one moment to another, stopping short of the keys beside them. */
export function moveKeys(scene: Scene, timelineId: string, row: RowRef, from: number, to: number): { scene: Scene; time: number } {
  const timeline = scene.timelines.find((t) => t.id === timelineId)!;
  const times = rowsOf({ ...timeline, tracks: timeline.tracks.filter((t) => inRow(t, row)) })[0]?.times ?? [];
  const at = times.findIndex((t) => sameMoment(t, from));
  if (at < 0) return { scene, time: from };
  const min = at > 0 ? times[at - 1]! + KEY_GAP : 0;
  const max = at < times.length - 1 ? times[at + 1]! - KEY_GAP : timeline.duration;
  const time = timeWithin(to, min, max);
  return {
    time,
    scene: editRowKeys(scene, timelineId, row, (keys) => keys.map((k) => (sameMoment(k.t, from) ? { ...k, t: time } : k))),
  };
}

export function removeKeys(scene: Scene, timelineId: string, row: RowRef, time: number): Scene {
  return editRowKeys(scene, timelineId, row, (keys) => keys.filter((k) => !sameMoment(k.t, time)));
}

export function removeRow(scene: Scene, timelineId: string, row: RowRef): Scene {
  return editRowKeys(scene, timelineId, row, () => []);
}

export function setEase(scene: Scene, timelineId: string, row: RowRef, time: number, ease: Key['ease']): Scene {
  return editRowKeys(scene, timelineId, row, (keys) => keys.map((k) => (sameMoment(k.t, time) ? { ...k, ease } : k)));
}

export function easeAt(timeline: Timeline, row: RowRef, time: number): Key['ease'] | null {
  for (const track of timeline.tracks) {
    const key = inRow(track, row) && track.keys.find((k) => sameMoment(k.t, time));
    if (key) return key.ease;
  }
  return null;
}

/** Replaces the reaction at a position, adds one at the end, or removes it with null. */
export function setReaction(scene: Scene, index: number, reaction: Reaction | null): Scene {
  const interactions = [...scene.interactions];
  if (reaction) interactions[index] = reaction; else interactions.splice(index, 1);
  return { ...scene, interactions };
}

function editTracks(scene: Scene, id: string, edit: (tracks: Track[], timeline: Timeline) => Track[]): Scene {
  return { ...scene, timelines: scene.timelines.map((t) => (t.id === id ? { ...t, tracks: edit(t.tracks, t) } : t)) };
}

function editRowKeys(scene: Scene, id: string, row: RowRef, edit: (keys: Key[]) => Key[]): Scene {
  return editTracks(scene, id, (tracks) => tracks
    .map((track) => (inRow(track, row) ? { ...track, keys: edit(track.keys) } : track))
    .filter((track) => track.keys.length > 0));
}

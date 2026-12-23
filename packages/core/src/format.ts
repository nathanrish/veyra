import * as z from 'zod/mini';

/** The scene format. Data only, never code: a scene from a stranger must be safe to open. */
export const FORMAT_VERSION = 1;

/** A track or camera move targets this id instead of a node. */
export const CAMERA = 'camera';

const id = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,64}$/, 'use letters, digits, _ or -'));
const finite = z.number();
const vec3 = z.tuple([finite, finite, finite]);
const color = z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/, 'use a colour such as #1d4ed8'));
const unit = z.number().check(z.gte(0), z.lte(1));

// Relative paths only, so a scene cannot make the page call another site.
const assetPath = z.string().check(
  z.regex(/^(?!\/)(?!.*\.\.)(?!.*[:\\?#%]).+\.glb$/i, 'use a relative path to a .glb file'),
);
const httpsUrl = z.string().check(
  z.refine((s) => {
    try { return new URL(s).protocol === 'https:'; } catch { return false; }
  }, 'only https links are allowed'),
);

const shape = z.strictObject({
  type: z.enum(['box', 'sphere', 'cylinder', 'plane']),
  color: z._default(color, '#cccccc'),
  opacity: z._default(unit, 1),
});

const light = z.strictObject({
  type: z.enum(['ambient', 'sun']),
  color: z._default(color, '#ffffff'),
  /** Ambient only: light arriving from below. */
  ground: z.optional(color),
  intensity: z._default(z.number().check(z.gte(0)), 1),
});

const node = z.strictObject({
  id,
  name: z.optional(z.string()),
  parent: z._default(z.nullable(id), null),
  position: z._default(vec3, [0, 0, 0]),
  /** Degrees, applied in X, Y, Z order. */
  rotation: z._default(vec3, [0, 0, 0]),
  scale: z._default(vec3, [1, 1, 1]),
  visible: z._default(z.boolean(), true),
  /** At most one of these. None makes the node a group. */
  asset: z.optional(id),
  shape: z.optional(shape),
  light: z.optional(light),
});

export const PROPERTIES = [
  'position.x', 'position.y', 'position.z',
  'rotation.x', 'rotation.y', 'rotation.z',
  'scale', 'scale.x', 'scale.y', 'scale.z',
  'color', 'opacity',
  'target.x', 'target.y', 'target.z', 'fov',
] as const;

const key = z.strictObject({
  t: z.number().check(z.gte(0)),
  v: z.union([finite, color]),
  /** How to travel from this key to the next one. */
  ease: z._default(z.enum(['linear', 'in', 'out', 'inOut', 'hold']), 'linear'),
});

const track = z.strictObject({
  node: z.string(),
  /** A named part inside the node's model, such as "Head". */
  part: z.optional(z.string()),
  property: z.enum(PROPERTIES),
  keys: z.array(key).check(z.minLength(1)),
});

const timeline = z.strictObject({
  id,
  name: z.optional(z.string()),
  duration: z.number().check(z.gt(0)),
  loop: z._default(z.boolean(), false),
  tracks: z.array(track),
});

const event = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('load') }),
  z.strictObject({ event: z.literal('click'), node: id }),
  z.strictObject({ event: z.literal('hoverStart'), node: id }),
  z.strictObject({ event: z.literal('hoverEnd'), node: id }),
  /** A KeyboardEvent.code, such as "Space" or "KeyA". */
  z.strictObject({ event: z.literal('key'), key: z.string() }),
  /** Ties animations to the page: its top is their start and its bottom is their end. Only for "play". */
  z.strictObject({ event: z.literal('scroll') }),
]);

const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('play'), timeline: id }),
  z.strictObject({ action: z.literal('pause'), timeline: id }),
  z.strictObject({ action: z.literal('playClip'), node: id, clip: z.string(), loop: z._default(z.boolean(), false) }),
  z.strictObject({ action: z.literal('show'), node: id }),
  z.strictObject({ action: z.literal('hide'), node: id }),
  z.strictObject({ action: z.literal('openLink'), url: httpsUrl }),
]);

const text = (max: number) => z._default(z.string().check(z.maxLength(max)), '');

/** What a published page says around the scene. Plain text, never markup. */
const page = z.strictObject({
  description: text(300),
  /** Each fills one screen. The visitor scrolls through them while the scene stays in place. */
  sections: z._default(z.array(z.strictObject({
    heading: text(120),
    text: text(2000),
    side: z._default(z.enum(['left', 'center', 'right']), 'left'),
  })).check(z.maxLength(20)), []),
});

const sceneSchema = z.strictObject({
  formatVersion: z.literal(FORMAT_VERSION),
  name: z._default(z.string(), 'Untitled scene'),
  background: z._default(color, '#ffffff'),
  camera: z._default(
    z.strictObject({
      position: z._default(vec3, [0, 2, 6]),
      target: z._default(vec3, [0, 0.5, 0]),
      /** Degrees across the shorter side of the screen, so portrait phones see the whole subject. */
      fov: z._default(z.number().check(z.gt(1), z.lt(170)), 40),
    }),
    { position: [0, 2, 6], target: [0, 0.5, 0], fov: 40 },
  ),
  page: z._default(page, { description: '', sections: [] }),
  assets: z._default(z.array(z.strictObject({ id, file: assetPath })), []),
  nodes: z.array(node),
  timelines: z._default(z.array(timeline), []),
  interactions: z._default(
    z.array(z.strictObject({ when: event, do: z.array(action).check(z.minLength(1)) })), [],
  ),
});

export type Scene = z.output<typeof sceneSchema>;
export type Section = Scene['page']['sections'][number];
export type SceneNode = Scene['nodes'][number];
export type Timeline = Scene['timelines'][number];
export type Track = Timeline['tracks'][number];
export type Key = Track['keys'][number];
export type Property = Track['property'];
export type SceneEvent = Scene['interactions'][number]['when'];
export type Action = Scene['interactions'][number]['do'][number];

export class SceneError extends Error {
  override name = 'SceneError';
  constructor(readonly problems: string[]) {
    super(`This scene has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  }
}

/** Checks untrusted JSON and fills in defaults. Throws SceneError listing every problem found. */
export function parseScene(input: unknown): Scene {
  const version = (input as { formatVersion?: unknown } | null)?.formatVersion;
  if (typeof version === 'number' && version > FORMAT_VERSION) {
    throw new SceneError([
      `it uses format version ${version}, but this Veyra reads up to ${FORMAT_VERSION}. Update Veyra to open it`,
    ]);
  }
  const result = sceneSchema.safeParse(input);
  if (!result.success) {
    throw new SceneError(result.error.issues.map((i) => `${i.path.join('.') || 'scene'}: ${i.message}`));
  }
  const problems = findBrokenReferences(result.data);
  if (problems.length) throw new SceneError(problems);
  return result.data;
}

/** What a schema cannot express: ids that must be unique or exist, and properties that must fit. */
function findBrokenReferences(scene: Scene): string[] {
  const problems: string[] = [];
  const unique = (kind: string, items: { id: string }[]) => {
    const seen = new Set<string>();
    for (const { id } of items) {
      if (seen.has(id)) problems.push(`${kind} id "${id}" is used twice`);
      seen.add(id);
    }
    return seen;
  };
  const assets = unique('asset', scene.assets);
  const timelines = unique('timeline', scene.timelines);
  unique('node', scene.nodes);
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));

  for (const n of scene.nodes) {
    if (n.id === CAMERA) problems.push(`node id "${CAMERA}" is reserved`);
    if ([n.asset, n.shape, n.light].filter(Boolean).length > 1) {
      problems.push(`node "${n.id}" can be a model, a shape or a light, not several`);
    }
    if (n.asset && !assets.has(n.asset)) problems.push(`node "${n.id}" uses missing asset "${n.asset}"`);
    if (n.parent && !nodes.has(n.parent)) problems.push(`node "${n.id}" has missing parent "${n.parent}"`);
    const seen = new Set([n.id]);
    for (let p = n.parent; p; p = nodes.get(p)?.parent ?? null) {
      if (seen.has(p)) { problems.push(`node "${n.id}" is inside itself`); break; }
      seen.add(p);
    }
  }

  for (const tl of scene.timelines) {
    tl.tracks.forEach((track, i) => {
      const where = `timeline "${tl.id}" track ${i + 1}`;
      const target = nodes.get(track.node);
      const cameraOnly = track.property === 'fov' || track.property.startsWith('target');
      if (track.node === CAMERA) {
        if (!cameraOnly && !track.property.startsWith('position')) {
          problems.push(`${where}: the camera has no "${track.property}"`);
        }
      } else if (!target) {
        problems.push(`${where}: missing node "${track.node}"`);
      } else {
        if (cameraOnly) problems.push(`${where}: only the camera has "${track.property}"`);
        if ((track.property === 'color' || track.property === 'opacity') && !target.shape) {
          problems.push(`${where}: "${track.property}" works on shapes only`);
        }
        if (track.part !== undefined && !target.asset) problems.push(`${where}: only models have parts`);
      }
      const wantsColor = track.property === 'color';
      track.keys.forEach((k, j) => {
        if ((typeof k.v === 'string') !== wantsColor) {
          problems.push(`${where}: key ${j + 1} needs a ${wantsColor ? 'colour' : 'number'}`);
        }
        if (k.t > tl.duration) problems.push(`${where}: key ${j + 1} is after the end`);
        if (j > 0 && k.t <= track.keys[j - 1]!.t) problems.push(`${where}: keys must be in time order`);
      });
    });
  }

  scene.interactions.forEach((it, i) => {
    const where = `interaction ${i + 1}`;
    if ('node' in it.when && !nodes.has(it.when.node)) problems.push(`${where}: missing node "${it.when.node}"`);
    for (const a of it.do) {
      if (it.when.event === 'scroll' && a.action !== 'play') problems.push(`${where}: scrolling can only play animations`);
      if ('timeline' in a && !timelines.has(a.timeline)) problems.push(`${where}: missing timeline "${a.timeline}"`);
      if ('node' in a) {
        if (!nodes.has(a.node)) problems.push(`${where}: missing node "${a.node}"`);
        else if (a.action === 'playClip' && !nodes.get(a.node)!.asset) problems.push(`${where}: only models have clips`);
      }
    }
  });
  return problems;
}

import * as z from 'zod/mini';
import { faultOf, MOST_FACES, MOST_SIDES } from './mesh.ts';

/** The scene format. Data only, never code: a scene from a stranger must be safe to open. */
export const FORMAT_VERSION = 1;

/** A track or camera move targets this id instead of a node. */
export const CAMERA = 'camera';

export const MOST_CAMERAS = 20;
export const MOST_STOPS = 40;
/** A published page, and the studio, have to hold the whole graph in memory. */
export const MOST_NODES = 2000;
export const MOST_ASSETS = 64;
export const MOST_TIMELINES = 200;
export const MOST_TRACKS = 2000;
export const MOST_KEYS = 500;
export const MOST_INTERACTIONS = 200;
export const MOST_ACTIONS = 32;
export const MOST_NAME = 120;
/** Seconds. A filmed take is at most a minute; a looping idle can be longer. */
export const LONGEST_TIMELINE = 3600;
/** Style already treats 50 as the strongest light it will copy. */
export const MOST_INTENSITY = 50;
/** A minute of a filmed shot: seven numbers for each of 30 pictures a second. */
export const MOST_TAKE_NUMBERS = 60 * 30 * 7 + 7;
export const MOST_COUNTERS = 10;
/** Every lamp is worked out for every point of the picture, so many of them are slow on a phone. */
export const MOST_LAMPS = 8;
/** Any further, and the leaf would go through its own frame. */
export const WIDEST_DOOR = 110;
export const FEWEST_WHEELS = 3;
/** Things inside one model that can be named one by one. */
export const MOST_PARTS = 256;
export const MOST_DRAWERS = 12;
/** Things that one switch can work. */
export const MOST_JOINED = 16;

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
  /** From mirror-like to rough. */
  roughness: z._default(unit, 0.55),
  /** From plastic to metal. */
  metalness: z._default(unit, 0),
  /** How brightly it shines by itself, in its own colour. */
  glow: z._default(z.number().check(z.gte(0), z.lte(5)), 0),
  /** An edited shape, in place of the plain one it began as. See mesh.ts. */
  mesh: z.optional(z.strictObject({
    corners: z.array(vec3).check(z.maxLength(MOST_FACES * 4)),
    faces: z.array(z.array(z.int().check(z.gte(0))).check(z.minLength(3), z.maxLength(MOST_SIDES))).check(z.minLength(1), z.maxLength(MOST_FACES)),
    paint: z.optional(z.array(z.nullable(color)).check(z.maxLength(MOST_FACES))),
  })),
});

const light = z.strictObject({
  /** All around, from far away in one direction, or from one place. */
  type: z.enum(['ambient', 'sun', 'lamp']),
  color: z._default(color, '#ffffff'),
  /** Ambient only: light arriving from below. */
  ground: z.optional(color),
  intensity: z._default(z.number().check(z.gte(0), z.lte(MOST_INTENSITY)), 1),
});

/** How a thing works, in the words of its owner. The physics behind them are the player's business. */
const kind = z.discriminatedUnion('is', [
  z.strictObject({
    is: z.literal('door'),
    /** What swings. Without one, the whole thing does. */
    leaf: z.optional(id),
    /** The side its hinges are on, as seen from the front. */
    hinge: z._default(z.enum(['left', 'right']), 'left'),
    /** Degrees. */
    widest: z._default(z.number().check(z.gte(10), z.lte(WIDEST_DOOR)), 90),
  }),
  z.strictObject({
    is: z.literal('car'),
    wheels: z.array(id).check(z.minLength(FEWEST_WHEELS), z.maxLength(8)),
    /** Units a second. */
    topSpeed: z._default(z.number().check(z.gte(1), z.lte(40)), 10),
  }),
  /** Works every lamp and glowing shape inside it. */
  z.strictObject({ is: z.literal('lamp'), on: z._default(z.boolean(), true) }),
  z.strictObject({
    is: z.literal('drawer'),
    /** What slides. With none, the whole thing does. */
    drawers: z._default(z.array(id).check(z.maxLength(MOST_DRAWERS)), []),
    /** The side that they open towards. */
    front: z._default(z.enum(['front', 'back', 'left', 'right']), 'front'),
    /** How far they come out, as a share of their own depth. */
    reach: z._default(z.number().check(z.gte(0.1), z.lte(1)), 0.75),
  }),
  z.strictObject({
    is: z.literal('switch'),
    /** The part that tips over. */
    lever: z.optional(id),
    /** The lamps, fans, doors and drawers that it works. */
    works: z._default(z.array(id).check(z.maxLength(MOST_JOINED)), []),
  }),
  z.strictObject({
    is: z.literal('fan'),
    /** What spins. Without them, the whole thing does. */
    blades: z.optional(id),
    /** The direction that the blades spin around. */
    axle: z._default(z.enum(['x', 'y', 'z']), 'y'),
    /** Turns a second. */
    speed: z._default(z.number().check(z.gte(0.1), z.lte(10)), 2),
    on: z._default(z.boolean(), true),
  }),
  z.strictObject({ is: z.literal('ball'), /** From a sandbag to a rubber ball. */ bounce: z._default(unit, 0.7) }),
  z.strictObject({
    is: z.literal('cloth'),
    /** What hangs, by its top edge. Without it, the whole thing does. */
    sheet: z.optional(id),
    /** From still air to a storm. */
    wind: z._default(unit, 0),
  }),
  z.strictObject({
    is: z.literal('glass'),
    /** What breaks. Without it, the whole thing does. */
    pane: z.optional(id),
    /** The slowest hit that breaks it, in units a second. */
    strength: z._default(z.number().check(z.gte(0.5), z.lte(40)), 5),
  }),
  /** A model with a skeleton. Without names, the player looks for a clip that fits. */
  z.strictObject({ is: z.literal('character'), walk: z.optional(z.string().check(z.maxLength(MOST_NAME))), stand: z.optional(z.string().check(z.maxLength(MOST_NAME))) }),
]);

const place = z.int().check(z.gte(0));

const node = z.strictObject({
  id,
  name: z.optional(z.string().check(z.maxLength(MOST_NAME))),
  parent: z._default(z.nullable(id), null),
  position: z._default(vec3, [0, 0, 0]),
  /** Degrees, applied in X, Y, Z order. */
  rotation: z._default(vec3, [0, 0, 0]),
  scale: z._default(vec3, [1, 1, 1]),
  visible: z._default(z.boolean(), true),
  /** At most one of these. None makes the node a group. */
  asset: z.optional(id),
  /** The only things of its model that it shows, by their place in the file. Whatever is inside them comes along. Without this, all of it. */
  parts: z.optional(z.array(place).check(z.minLength(1), z.maxLength(MOST_PARTS))),
  /** What it leaves out of that. */
  without: z.optional(z.array(place).check(z.minLength(1), z.maxLength(MOST_PARTS))),
  /** How rough the surfaces of its model are instead, and how far they go there. Where a texture of the model decides that, the texture stays. */
  finish: z.optional(z.strictObject({ roughness: unit, share: z._default(unit, 1) })),
  shape: z.optional(shape),
  light: z.optional(light),
  /** Its part in a game: it blocks, it drops, or it only notices being touched. */
  body: z.optional(z.enum(['solid', 'falling', 'zone'])),
  /** What it is, if it is something that works by itself. */
  kind: z.optional(kind),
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
  part: z.optional(z.string().check(z.maxLength(MOST_NAME))),
  property: z.enum(PROPERTIES),
  keys: z.array(key).check(z.minLength(1), z.maxLength(MOST_KEYS)),
});

const timeline = z.strictObject({
  id,
  name: z.optional(z.string().check(z.maxLength(MOST_NAME))),
  duration: z.number().check(z.gt(0), z.lte(LONGEST_TIMELINE)),
  loop: z._default(z.boolean(), false),
  tracks: z.array(track).check(z.maxLength(MOST_TRACKS)),
});

const fov = z._default(z.number().check(z.gt(1), z.lt(170)), 40);

/** How a hand moved a camera: for each picture its place, measured from the camera's own, and its turn as a quaternion. */
const take = z.strictObject({
  rate: z.number().check(z.gte(1), z.lte(60)),
  /** How far the shake is taken out, from 0 to 1. What was filmed stays as it is, so this can be changed afterwards. */
  steady: z._default(z.number().check(z.gte(0), z.lte(1)), 0),
  moves: z.array(z.number()).check(z.minLength(14), z.maxLength(MOST_TAKE_NUMBERS)),
});

/** One place to look from. The scene's own camera is where a visitor starts. */
const shot = z.strictObject({
  id,
  name: z.optional(z.string().check(z.maxLength(MOST_NAME))),
  position: vec3,
  target: vec3,
  /** Something to keep in the middle of the picture, instead of the fixed target. */
  lookAt: z.optional(id),
  fov,
  /** Set when the camera was carried around. It plays from the moment the camera is shown. */
  take: z.optional(take),
});

/** How the picture gets to a camera: zero seconds is a cut. */
const arrival = z.strictObject({
  seconds: z._default(z.number().check(z.gte(0), z.lte(60)), 0),
  ease: z._default(z.enum(['linear', 'in', 'out', 'inOut']), 'inOut'),
});

const clicked = z.strictObject({ event: z.literal('click'), node: id });
/** A KeyboardEvent.code, such as "Space" or "KeyA". */
const pressed = z.strictObject({ event: z.literal('key'), key: z.string().check(z.maxLength(40)) });
const counted = z.strictObject({ event: z.literal('counter'), counter: id, is: z.enum(['atLeast', 'atMost']), value: finite });
/** The page's own scrolling, from its top to its bottom. */
const scrolled = z.strictObject({ event: z.literal('scroll') });

const stop = z.strictObject({
  camera: id,
  arrive: z._default(arrival, { seconds: 0, ease: 'inOut' }),
  /** What leads on to the next stop. */
  next: z.discriminatedUnion('event', [
    z.strictObject({ event: z.literal('after'), seconds: z.number().check(z.gte(0), z.lte(3600)) }),
    /** A click or tap anywhere in the picture. */
    z.strictObject({ event: z.literal('tap') }),
    scrolled, clicked, pressed, counted,
  ]),
});

const event = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('load') }),
  clicked,
  z.strictObject({ event: z.literal('hoverStart'), node: id }),
  z.strictObject({ event: z.literal('hoverEnd'), node: id }),
  pressed,
  /** Ties animations to the page: its top is their start and its bottom is their end. Only for "play". */
  scrolled,
  z.strictObject({ event: z.literal('touch'), node: id }),
  /** A door sets off from being shut. */
  z.strictObject({ event: z.literal('open'), node: id }),
  z.strictObject({ event: z.literal('break'), node: id }),
  z.strictObject({ event: z.literal('fall') }),
  counted,
  z.strictObject({ event: z.literal('timer'), seconds: z.number().check(z.gt(0), z.lte(3600)) }),
]);

const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('play'), timeline: id }),
  z.strictObject({ action: z.literal('pause'), timeline: id }),
  z.strictObject({ action: z.literal('playClip'), node: id, clip: z.string().check(z.maxLength(MOST_NAME)), loop: z._default(z.boolean(), false) }),
  z.strictObject({ action: z.literal('show'), node: id }),
  z.strictObject({ action: z.literal('hide'), node: id }),
  z.strictObject({ action: z.literal('openLink'), url: httpsUrl }),
  z.strictObject({ action: z.literal('count'), counter: id, by: finite }),
  /** Shows a camera, or the usual view again when it is null. "back" returns by itself after that many seconds. */
  z.strictObject({
    action: z.literal('view'), camera: z.nullable(id), arrive: z._default(arrival, { seconds: 0, ease: 'inOut' }),
    back: z.optional(z.number().check(z.gt(0), z.lte(600))),
  }),
  z.strictObject({ action: z.literal('end'), result: z.enum(['win', 'lose']), message: z._default(z.string().check(z.maxLength(200)), '') }),
]);

const player = z.strictObject({
  node: id,
  /** Units a second. */
  speed: z._default(z.number().check(z.gt(0), z.lte(50)), 4),
  /** How high a jump goes. Zero means it cannot jump. */
  jump: z._default(z.number().check(z.gte(0), z.lte(20)), 1.2),
  camera: z._default(z.enum(['follow', 'fixed']), 'follow'),
});

const counter = z.strictObject({
  id,
  name: z.string().check(z.maxLength(40)),
  start: z._default(finite, 0),
  show: z._default(z.boolean(), true),
});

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
  name: z._default(z.string().check(z.maxLength(MOST_NAME)), 'Untitled scene'),
  background: z._default(color, '#ffffff'),
  camera: z._default(
    z.strictObject({
      position: z._default(vec3, [0, 2, 6]),
      target: z._default(vec3, [0, 0.5, 0]),
      /** Degrees across the shorter side of the screen, so portrait phones see the whole subject. */
      fov,
    }),
    { position: [0, 2, 6], target: [0, 0.5, 0], fov: 40 },
  ),
  cameras: z._default(z.array(shot).check(z.maxLength(MOST_CAMERAS)), []),
  /** The cameras in the order a visitor sees them. While it has stops, it takes the place of the scene's own camera. */
  journey: z._default(z.array(stop).check(z.maxLength(MOST_STOPS)), []),
  page: z._default(page, { description: '', sections: [] }),
  assets: z._default(z.array(z.strictObject({ id, file: assetPath })).check(z.maxLength(MOST_ASSETS)), []),
  nodes: z.array(node).check(z.maxLength(MOST_NODES)),
  timelines: z._default(z.array(timeline).check(z.maxLength(MOST_TIMELINES)), []),
  /** Its presence makes the scene a game. */
  player: z.optional(player),
  counters: z._default(z.array(counter).check(z.maxLength(MOST_COUNTERS)), []),
  interactions: z._default(
    z.array(z.strictObject({ when: event, do: z.array(action).check(z.minLength(1), z.maxLength(MOST_ACTIONS)) })).check(z.maxLength(MOST_INTERACTIONS)), [],
  ),
});

export type Scene = z.output<typeof sceneSchema>;
export type Player = NonNullable<Scene['player']>;
export type Counter = Scene['counters'][number];
export type Section = Scene['page']['sections'][number];
export type Shot = Scene['cameras'][number];
export type Take = NonNullable<Shot['take']>;
export type Stop = Scene['journey'][number];
export type Arrival = Stop['arrive'];
export type SceneNode = Scene['nodes'][number];
export type Kind = NonNullable<SceneNode['kind']>;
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
  if (!result.success) throw new SceneError(inWords(result.error));
  const problems = findBrokenReferences(result.data);
  if (problems.length) throw new SceneError(problems);
  return result.data;
}

/**
 * The same kind with every node that it uses changed by to(), which answers null for one that is gone.
 * Answers null when it cannot work without that one.
 */
export function withParts(kind: Kind, to: (id: string) => string | null): Kind | null {
  const all = (ids: readonly string[]) => ids.map(to).filter((id) => id !== null);
  const one = <K extends string>(key: K, id: string | undefined): { [k in K]?: string } | null => {
    if (id === undefined) return {};
    const now = to(id);
    return now === null ? null : { [key]: now } as { [k in K]: string };
  };
  const having = (part: object | null) => part && { ...kind, ...part } as Kind;
  switch (kind.is) {
    case 'door': return having(one('leaf', kind.leaf));
    case 'fan': return having(one('blades', kind.blades));
    case 'cloth': return having(one('sheet', kind.sheet));
    case 'glass': return having(one('pane', kind.pane));
    case 'car': { const wheels = all(kind.wheels); return wheels.length < FEWEST_WHEELS ? null : { ...kind, wheels }; }
    case 'drawer': { const drawers = all(kind.drawers); return kind.drawers.length && !drawers.length ? null : { ...kind, drawers }; }
    case 'switch': {
      const { lever, ...rest } = kind;
      return { ...rest, ...one('lever', lever), works: all(kind.works) };
    }
    default: return kind;
  }
}

/** The other nodes that a kind uses. */
export function partsOfKind(kind: Kind | undefined): string[] {
  const parts: string[] = [];
  if (kind) withParts(kind, (id) => { parts.push(id); return id; });
  return parts;
}

/** What can happen to a thing of a kind, for reactions to answer. */
export const happensTo = (kind: Kind | undefined, event: 'open' | 'break'): boolean => (event === 'open' ? kind?.is === 'door' || kind?.is === 'drawer' : kind?.is === 'glass');

/** Whether the player can be, or be inside of, a thing of this kind. The others move by themselves. */
export const canPlay = (kind: Kind | undefined): boolean => !kind || kind.is === 'lamp' || kind.is === 'character';

/** Shapes that were found in order. They never change, so one look is enough. */
const sound = new WeakSet<object>();

/** What does not fit the format in a scene, or in some parts of one. */
export function findMisfits(scene: Partial<Scene>): string[] {
  const result = sceneSchema.safeParse(scene);
  return result.success ? [] : inWords(result.error);
}
const inWords = (error: { issues: { path: PropertyKey[]; message: string }[] }): string[] => error.issues.map((i) => `${i.path.join('.') || 'scene'}: ${i.message}`);

/** What a schema cannot express: ids that must be unique or exist, and properties that must fit. */
export function findBrokenReferences(scene: Scene): string[] {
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
  const counters = unique('counter', scene.counters);
  const cameras = unique('camera', scene.cameras);
  const nodes = new Map(scene.nodes.map((n) => [n.id, n]));

  for (const c of scene.cameras) {
    if (c.id === CAMERA) problems.push(`camera id "${CAMERA}" is reserved`);
    if (c.lookAt !== undefined && !nodes.has(c.lookAt)) problems.push(`camera "${c.id}" looks at missing node "${c.lookAt}"`);
    if (c.take && c.lookAt !== undefined) problems.push(`camera "${c.id}" was filmed, so it cannot keep something in view`);
    if (c.take && c.take.moves.length % 7) problems.push(`camera "${c.id}": a take has seven numbers for each picture`);
  }
  scene.journey.forEach(({ camera, next }, i) => {
    const where = `journey stop ${i + 1}`;
    if (!cameras.has(camera)) problems.push(`${where}: missing camera "${camera}"`);
    if ('node' in next && !nodes.has(next.node)) problems.push(`${where}: missing node "${next.node}"`);
    if ('counter' in next && !counters.has(next.counter)) problems.push(`${where}: missing counter "${next.counter}"`);
  });

  if (scene.nodes.filter((n) => n.light?.type === 'lamp').length > MOST_LAMPS) problems.push(`it has more than ${MOST_LAMPS} lamps`);
  for (const n of scene.nodes) {
    if (n.id === CAMERA) problems.push(`node id "${CAMERA}" is reserved`);
    if ([n.asset, n.shape, n.light].filter(Boolean).length > 1) {
      problems.push(`node "${n.id}" can be a model, a shape or a light, not several`);
    }
    const fault = n.shape?.mesh && !sound.has(n.shape.mesh) && faultOf(n.shape.mesh);
    if (fault) problems.push(`the shape of "${n.id}" is damaged: ${fault}`);
    else if (n.shape?.mesh) sound.add(n.shape.mesh);
    if (n.light && n.body) problems.push(`light "${n.id}" cannot be ${n.body}`);
    if (n.light && n.kind) problems.push(`light "${n.id}" cannot be a ${n.kind.is}`);
    for (const part of partsOfKind(n.kind)) if (!nodes.has(part)) problems.push(`${n.kind!.is} "${n.id}" is missing its part "${part}"`);
    if (n.kind?.is === 'car' && new Set(n.kind.wheels).size < n.kind.wheels.length) problems.push(`car "${n.id}" uses a wheel twice`);
    if (n.kind?.is === 'character' && !n.asset) problems.push(`character "${n.id}" needs a model`);
    if ((n.parts || n.without) && !n.asset) problems.push(`"${n.id}" shows parts of a model, but has none`);
    if (n.finish && !n.asset) problems.push(`"${n.id}" has a finish for a model, but no model`);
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

  if (scene.player) {
    const node = nodes.get(scene.player.node);
    if (!node) problems.push(`the player is missing node "${scene.player.node}"`);
    else if (node.light) problems.push('a light cannot be the player');
  }

  scene.interactions.forEach((it, i) => {
    const where = `interaction ${i + 1}`;
    if ('counter' in it.when && !counters.has(it.when.counter)) problems.push(`${where}: missing counter "${it.when.counter}"`);
    if ('node' in it.when && !nodes.has(it.when.node)) problems.push(`${where}: missing node "${it.when.node}"`);
    for (const a of it.do) {
      if (it.when.event === 'scroll' && a.action !== 'play') problems.push(`${where}: scrolling can only play animations`);
      if (a.action === 'view' && a.camera !== null && !cameras.has(a.camera)) problems.push(`${where}: missing camera "${a.camera}"`);
      if ('counter' in a && !counters.has(a.counter)) problems.push(`${where}: missing counter "${a.counter}"`);
      if ('timeline' in a && !timelines.has(a.timeline)) problems.push(`${where}: missing timeline "${a.timeline}"`);
      if ('node' in a) {
        if (!nodes.has(a.node)) problems.push(`${where}: missing node "${a.node}"`);
        else if (a.action === 'playClip' && !nodes.get(a.node)!.asset) problems.push(`${where}: only models have clips`);
      }
    }
  });
  return problems;
}

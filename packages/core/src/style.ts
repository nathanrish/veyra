import * as z from 'zod/mini';
import { withDescendants } from './edit.ts';
import { CAMERA, type Scene, type SceneNode, type Timeline } from './format.ts';
import { thingOf } from './kinds.ts';
import { bevel, edgesOf, inSize, meshFor, normalOf, ShapeError, type Mesh } from './mesh.ts';
import { namedWork } from './parts.ts';

/**
 * The style of an author: habits measured in their own scenes, and giving another scene the same look.
 * Nothing here is guessed or trained. The same scenes always give the same habits.
 */

type Vec3 = [number, number, number];
export const FEWEST_SCENES = 3;
export const MOST_COLOURS = 6;

const color = z.string().check(z.regex(/^#[0-9a-f]{6}$/i, 'use a colour such as #1d4ed8'));
const between = (low: number, high: number) => z.number().check(z.gte(low), z.lte(high));

/** Where the sun stands is measured from whoever looks at the scene: 90 degrees around is their right. */
const light = z.strictObject({
  around: between(-180, 180), up: between(-90, 90), color, strength: between(0, 50),
  sky: color, ground: z.nullable(color), skyStrength: between(0, 50),
});
const VALUES = {
  colours: z.array(color).check(z.minLength(1), z.maxLength(MOST_COLOURS)),
  /** How strong the colours are, for when they have nothing else in common. */
  vividness: between(0, 0.4),
  background: color,
  /** From mirror-like to rough. */
  surface: between(0, 1),
  light,
  /** The width of a rounded edge, as a share of the shortest side. */
  edges: between(0, 0.5),
  /** Degrees. */
  lens: between(5, 120),
  /** Seconds that one move takes. */
  pace: between(0.05, 60),
};
const look = z.strictObject(Object.fromEntries(Object.entries(VALUES).map(([k, v]) => [k, z.optional(v as z.ZodMiniType)])) as { [K in keyof typeof VALUES]: z.ZodMiniOptional<(typeof VALUES)[K]> });
/** The habits that are used, without where they come from. */
export type Look = z.output<typeof look>;
export const lookSchema = look;
type Values = Required<{ [K in keyof Look]: NonNullable<Look[K]> }>;
export type HabitName = keyof Values;
export type Light = Values['light'];
export const HABITS = Object.keys(VALUES) as HabitName[];

const count = z.int().check(z.gte(0), z.lte(10_000));
const habit = <T extends z.ZodMiniType>(value: T) => z.strictObject({
  /** Null where the scenes have nothing in common. */
  value: z.nullable(value),
  /** In how many scenes, of how many. */
  in: count, of: count,
  off: z.optional(z.literal(true)), locked: z.optional(z.literal(true)),
  /** Set by hand. */
  own: z.optional(z.literal(true)),
});
const styleSchema = z.strictObject({
  veyraStyle: z.literal(1),
  name: z.string().check(z.maxLength(60)),
  habits: z.strictObject(Object.fromEntries(Object.entries(VALUES).map(([k, v]) => [k, habit(v as z.ZodMiniType)]))),
});
export interface Habit<T = unknown> { value: T | null; in: number; of: number; off?: true; locked?: true; own?: true }
export interface Style { veyraStyle: 1; name: string; habits: { [K in HabitName]: Habit<Values[K]> } }

/** Reads a style from a file that may come from anyone. Throws an error that says what is wrong with it. */
export function parseStyle(input: unknown): Style {
  if (typeof input !== 'object' || input === null || !('veyraStyle' in input)) throw new Error('This is not a Veyra style.');
  if (typeof input.veyraStyle === 'number' && input.veyraStyle > 1) throw new Error('This style was made with a newer Veyra.');
  const { success, data, error } = styleSchema.safeParse(input);
  if (!success) { const [issue] = error.issues; throw new Error(`This style is damaged. ${issue!.path.join('.') || 'style'}: ${issue!.message}`); }
  return data as Style;
}

/** What a style does, without the habits that are switched off or that there are none of. */
export const lookOf = ({ habits }: Style): Look =>
  Object.fromEntries(HABITS.flatMap((name) => (habits[name].off || habits[name].value === null ? [] : [[name, habits[name].value]]))) as Look;

// Colours, in OKLab: how far two are apart there is how different they look.

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const rgbOf = (hex: string): Vec3 => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as Vec3;

export function labOf(hex: string): Vec3 {
  const [r, g, b] = rgbOf(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function rgbFrom([light, a, b]: Vec3): Vec3 {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
/** The nearest colour that a screen can show, found by taking strength out of it. */
export function hexOf([light, a, b]: Vec3): string {
  const l = clamp(light, 0, 1), fits = (by: number) => rgbFrom([l, a * by, b * by]).every((v) => v > -1e-4 && v < 1.0001);
  let by = 1;
  if (!fits(1)) { let high = 1; by = 0; for (let i = 0; i < 14; i++) { const half = (by + high) / 2; if (fits(half)) by = half; else high = half; } }
  return `#${rgbFrom([l, a * by, b * by]).map((v) => Math.round(encoded(clamp(v, 0, 1)) * 255).toString(16).padStart(2, '0')).join('')}`;
}
const strengthOf = ([, a, b]: Vec3): number => Math.hypot(a, b);
const apart = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** How different two colours look. Black and white are 1 apart. */
export const colourDistance = (a: string, b: string): number => apart(labOf(a), labOf(b));
const brightness = (hex: string): number => { const [r, g, b] = rgbOf(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** How well one can be read on the other, from 1 to 21, as the rules for the web measure it. */
export function contrastOf(a: string, b: string): number {
  return ratio(brightness(a), brightness(b));
}
const ratio = (x: number, y: number): number => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);

const HUES: [number, string][] = [[12, 'pink'], [42, 'red'], [72, 'orange'], [115, 'yellow'], [165, 'green'], [215, 'teal'], [280, 'blue'], [325, 'purple'], [361, 'pink']];
export function nameOfColour(hex: string): string {
  const lab = labOf(hex), [l, a, b] = lab, c = strengthOf(lab);
  if (c < 0.025) return l > 0.96 ? 'white' : l > 0.8 ? 'light grey' : l > 0.5 ? 'grey' : l > 0.28 ? 'dark grey' : 'black';
  const turn = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  let name = HUES.find(([end]) => turn < end)![1];
  if (name === 'red' && l > 0.74) name = 'pink';
  if ((name === 'orange' && l < 0.66) || (name === 'yellow' && l < 0.55 && turn < 95)) name = 'brown';
  return `${l > 0.85 && c < 0.1 ? 'pale ' : l < 0.4 ? 'dark ' : c < 0.08 ? 'greyish ' : ''}${name}`;
}

// Numbers

const clamp = (v: number, low: number, high: number): number => Math.min(Math.max(v, low), high);
const mix = (a: number, b: number, by: number): number => a + (b - a) * by;
const round = (v: number, digits = 3): number => Math.round(v * 10 ** digits) / 10 ** digits || 0;
const median = (values: number[]): number | null => (values.length ? [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)]! : null);
const RAD = Math.PI / 180;
const within180 = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

// Measuring one scene

interface Used { hex: string; size: number }
/** How much of the picture a node may take up: the product of its two longest sides. */
function sizesIn(scene: Scene): (node: SceneNode) => number {
  const nodes = new Map(scene.nodes.map((n) => [n.id, n])), known = new Map<string, Vec3>();
  const scaleOf = (n: SceneNode): Vec3 => {
    if (!known.has(n.id)) { const up = n.parent ? scaleOf(nodes.get(n.parent)!) : [1, 1, 1]; known.set(n.id, n.scale.map((s, i) => Math.abs(s) * up[i]!) as Vec3); }
    return known.get(n.id)!;
  };
  return (n) => { const [, b, c] = [...scaleOf(n)].sort((x, y) => x - y); return b! * c!; };
}
function coloursIn(scene: Scene): Used[] {
  const found = new Map<string, number>(), sizeOf = sizesIn(scene);
  for (const n of scene.nodes) {
    if (!n.shape) continue;
    const { paint } = n.shape.mesh ?? {}, own = [...new Set((paint ?? [null]).map((p) => (p ?? n.shape!.color).toLowerCase()))];
    for (const hex of own) found.set(hex, (found.get(hex) ?? 0) + sizeOf(n) / own.length);
  }
  return [...found].map(([hex, size]) => ({ hex, size })).sort((a, b) => b.size - a.size || (a.hex < b.hex ? -1 : 1));
}

const isMetal = (n: SceneNode): boolean => n.shape!.metalness >= 0.5;
const roughnessIn = (nodes: readonly SceneNode[]): number | null => median(nodes.flatMap((n) => (n.shape && !isMetal(n) ? [n.shape.roughness] : [])));

const strongest = (scene: Scene, type: 'sun' | 'ambient') =>
  scene.nodes.filter((n) => n.light?.type === type).reduce<SceneNode | null>((best, n) => (!best || n.light!.intensity > best.light!.intensity ? n : best), null);
/** The side of the scene that a visitor stands on, in degrees. */
const sideOfViewer = ({ camera: { position: p, target: t } }: Scene): number => Math.atan2(p[0] - t[0], p[2] - t[2]) / RAD;
function lightIn(scene: Scene): Light | null {
  const sun = strongest(scene, 'sun'), sky = strongest(scene, 'ambient')?.light;
  if (!sun) return null;
  const [x, y, z] = sun.position, far = Math.hypot(x, z);
  return {
    around: far < 1e-3 ? 0 : round(within180(Math.atan2(x, z) / RAD - sideOfViewer(scene)), 1), up: round(Math.atan2(y, far) / RAD, 1), color: sun.light!.color, strength: Math.min(sun.light!.intensity, 50),
    sky: sky?.color ?? '#ffffff', ground: sky?.ground ?? null, skyStrength: Math.min(sky?.intensity ?? 0, 50),
  };
}

/** How wide the rounded edges of a box or a cylinder are, or 0 for sharp ones. Null for a shape that has no plain ends to tell from. */
function roundingOf({ shape, scale }: SceneNode): number | null {
  if (shape!.type !== 'box' && shape!.type !== 'cylinder') return null;
  const { mesh } = shape!;
  if (!mesh) return 0;
  const corners = mesh.corners.map((c) => c.map((v, i) => v * Math.abs(scale[i]!)) as Vec3), sized: Mesh = { ...mesh, corners };
  const low = [0, 1, 2].map((a) => Math.min(...corners.map((c) => c[a]!))), high = [0, 1, 2].map((a) => Math.max(...corners.map((c) => c[a]!)));
  const shortest = Math.min(...high.map((v, a) => v - low[a]!));
  if (shortest < 1e-6) return null;
  const beside = new Map<string, number>();
  mesh.faces.forEach((ring, f) => ring.forEach((c, i) => beside.set(`${c}>${ring[(i + 1) % ring.length]}`, f)));
  const widths: number[] = [];
  // Only the top and the bottom, which a box and a cylinder both have.
  for (const [f, ring] of mesh.faces.entries()) {
    const out = normalOf(sized, f), up = Math.sign(out[1]);
    if (Math.abs(out[1]) < 0.99 || Math.abs(corners[ring[0]!]![1] - (up > 0 ? high : low)[1]!) > 1e-3) continue;
    let soft = 0;
    ring.forEach((c, i) => {
      const next = beside.get(`${ring[(i + 1) % ring.length]}>${c}`);
      if (next === undefined) return;
      const other = normalOf(sized, next), along = out[0] * other[0] + out[1] * other[1] + out[2] * other[2];
      if (along > 0.3 && along < 0.99) soft++;
    });
    const xs = ring.map((c) => corners[c]![0]);
    widths.push(soft * 2 > ring.length ? Math.max(0, (high[0]! - low[0]! - (Math.max(...xs) - Math.min(...xs))) / 2) / shortest : 0);
  }
  const width = median(widths);
  return width === null ? null : round(Math.min(width, 0.5));
}

/** Shorter steps belong to one long movement, such as one that was acted. */
const SHORTEST_MOVE = 0.15;
const movesIn = (t: Timeline): number[] => t.tracks.flatMap(({ keys }) => keys.slice(1).map((k, i) => k.t - keys[i]!.t).filter((s) => s >= SHORTEST_MOVE));

interface Measured { colours: Used[]; values: { [K in Exclude<HabitName, 'colours'>]: Values[K] | null } }
function measure(scene: Scene): Measured {
  const colours = coloursIn(scene);
  return {
    colours,
    values: {
      vividness: median(colours.map((c) => strengthOf(labOf(c.hex))).filter((c) => c > 0.02)),
      background: scene.background.toLowerCase(),
      surface: roughnessIn(scene.nodes),
      light: lightIn(scene),
      edges: median(scene.nodes.flatMap((n) => { const by = n.shape ? roundingOf(n) : null; return by === null ? [] : [by]; })),
      lens: median([scene.camera, ...scene.cameras].map((c) => clamp(c.fov, 5, 120))),
      pace: median([...scene.timelines.flatMap(movesIn), ...scene.journey.flatMap((s) => (s.arrive.seconds > 0 ? [s.arrive.seconds] : []))].map((s) => clamp(s, 0.05, 60))),
    },
  };
}

// Finding what scenes have in common

/** How far two scenes are apart in one thing: up to 1 counts as the same habit. */
const FAR: { [K in keyof Measured['values']]: (a: Values[K], b: Values[K]) => number } = {
  vividness: (a, b) => Math.abs(a - b) / 0.045,
  background: (a, b) => colourDistance(a, b) / 0.1,
  surface: (a, b) => Math.abs(a - b) / 0.15,
  light: (a, b) => {
    const to = (l: Light): Vec3 => [Math.sin(l.around * RAD) * Math.cos(l.up * RAD), Math.sin(l.up * RAD), Math.cos(l.around * RAD) * Math.cos(l.up * RAD)];
    const [p, q] = [to(a), to(b)], angle = Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1)) / RAD;
    return Math.max(angle / 35, colourDistance(a.color, b.color) / 0.08, Math.abs(Math.log((a.strength + 0.2) / (b.strength + 0.2))) / 0.6);
  },
  edges: (a, b) => (a < 0.01 !== b < 0.01 ? 2 : Math.abs(a - b) / 0.06),
  lens: (a, b) => Math.abs(a - b) / 7,
  pace: (a, b) => Math.abs(Math.log(a / b)) / Math.log(1.6),
};

/** The value that most others are close to, if that is more than half of all scenes. One odd scene changes nothing. */
function shared<T>(values: readonly (T | null)[], far: (a: T, b: T) => number): Habit<T> {
  const none = { value: null, in: 0, of: values.length };
  // In an order of their own, so that the order of the scenes does not matter.
  const known = values.filter((v) => v !== null).map((v) => [JSON.stringify(v), v] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, v]) => v);
  let best: { value: T; in: number; sum: number } | null = null;
  for (const v of known) {
    const near = known.map((w) => far(v, w)).filter((d) => d <= 1), sum = near.reduce((a, b) => a + b, 0);
    if (!best || near.length > best.in || (near.length === best.in && sum < best.sum - 1e-9)) best = { value: v, in: near.length, sum };
  }
  return best && best.in * 2 > values.length ? { value: best.value, in: best.in, of: values.length } : none;
}

/** This close, two colours count as the same one. */
const SAME_COLOUR = 0.08;
function sharedColours(scenes: readonly Used[][]): Habit<string[]> {
  const has = (colours: Used[], hex: string) => colours.filter((c) => colourDistance(c.hex, hex) < SAME_COLOUR);
  let left = [...new Set(scenes.flatMap((s) => s.map((c) => c.hex)))].sort();
  const found: string[] = [];
  while (found.length < MOST_COLOURS) {
    let best: { hex: string; scenes: number; share: number } | null = null;
    for (const hex of left) {
      const uses = scenes.map((s) => { const all = s.reduce((sum, c) => sum + c.size, 0) || 1; return has(s, hex).reduce((sum, c) => sum + c.size, 0) / all; });
      const now = { hex, scenes: scenes.filter((s) => has(s, hex).length).length, share: uses.reduce((a, b) => a + b, 0) };
      if (!best || now.scenes > best.scenes || (now.scenes === best.scenes && now.share > best.share + 1e-9)) best = now;
    }
    if (!best || best.scenes * 2 <= scenes.length) break;
    const { hex } = best;
    found.push(hex);
    left = left.filter((other) => colourDistance(other, hex) >= SAME_COLOUR);
  }
  const using = scenes.filter((s) => found.filter((hex) => has(s, hex).length).length * 2 >= found.length).length;
  return found.length ? { value: found, in: using, of: scenes.length } : { value: null, in: 0, of: scenes.length };
}

/** Learns a style from scenes. Given the style from before, what is locked in it stays, and what is off stays off. */
export function learn(scenes: readonly Scene[], before?: Style): Style {
  if (scenes.length < FEWEST_SCENES) throw new Error(`Choose at least ${FEWEST_SCENES} scenes.`);
  const all = scenes.map(measure);
  const habits = {
    colours: sharedColours(all.map((m) => m.colours)),
    ...Object.fromEntries((Object.keys(FAR) as (keyof typeof FAR)[]).map((name) => [name, shared(all.map((m) => m.values[name]), FAR[name] as (a: unknown, b: unknown) => number)])),
  } as Style['habits'];
  if (before) for (const name of HABITS) {
    const old = before.habits[name];
    if (old.locked) Object.assign(habits, { [name]: old }); else if (old.off) habits[name].off = true;
  }
  return { veyraStyle: 1, name: before?.name ?? 'My style', habits };
}

// Saying it in words

const list = (words: string[]): string => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');
const pick = (value: number, steps: [number, string][], last: string): string => steps.find(([end]) => value < end)?.[1] ?? last;
function lightInWords({ around, up, color: c, strength }: Light): string {
  const [, , b] = labOf(c), side = Math.abs(around);
  const tint = b > 0.012 ? 'warm' : b < -0.012 ? 'cool' : 'white';
  const from = up > 72 ? 'from above' : side < 25 ? 'from the front' : side > 155 ? 'from behind' : around > 0 ? 'from the right' : 'from the left';
  return `${strength < 1.2 ? 'Soft' : strength > 3.5 ? 'Strong' : 'Clear'} ${tint} light ${from}${up < 25 ? ', low' : ''}`;
}
const WORDS: { [K in HabitName]: (value: Values[K]) => string } = {
  colours: (v) => { const names = list([...new Set(v.map(nameOfColour))]); return names[0]!.toUpperCase() + names.slice(1); },
  vividness: (v) => pick(v, [[0.06, 'Muted colours'], [0.13, 'Soft colours']], 'Strong colours'),
  background: (v) => `A ${nameOfColour(v)} background`,
  surface: (v) => pick(v, [[0.25, 'Shiny surfaces'], [0.5, 'Smooth surfaces'], [0.75, 'Matt surfaces']], 'Rough surfaces'),
  light: lightInWords,
  edges: (v) => pick(v, [[0.01, 'Sharp edges'], [0.08, 'Slightly rounded edges'], [0.2, 'Rounded edges']], 'Very round edges'),
  lens: (v) => `A ${pick(v, [[28, 'long'], [48, 'normal']], 'wide')} lens, ${round(v, 0)}°`,
  pace: (v) => `${pick(v, [[0.6, 'Quick'], [1.6, 'Steady']], 'Slow')} moves, about ${round(v, 1)} s each`,
};
/** What a habit is, and how it is known. */
export function inWords(name: HabitName, { value, in: found, of, own }: Habit): { habit: string; evidence: string } {
  if (value === null) return { habit: 'No habit', evidence: 'Your scenes differ here' };
  return { habit: (WORDS[name] as (v: unknown) => string)(value), evidence: own ? 'Chosen by you' : `In ${found} of ${of} scenes` };
}

// Giving a scene the look

/** Colours further apart than this are clearly different. */
export const CLEARLY = 0.1;
/** They may come closer together, but not closer than this. */
const STILL = 0.06;
/** What the rules for the web ask for ordinary text. */
export const READABLE = 4.5;
/** With more colours than this, as in a picture painted face by face, they stay as they are. */
const MOST_TO_CHANGE = 300;
const readable = (a: number, b: number): boolean => ratio(a, b) >= READABLE;

interface Entry { hex: string; lab: Vec3; size: number; to: Vec3 | null; /** How far it goes. */ by: number; light: number; now: string; nowLab: Vec3; nowLight: number }

/** The colour that everything stands on, like a floor or a wall, if there is one: far more of it than of all the rest. */
export function stageIn(colours: readonly { hex: string; size: number }[]): string | null {
  const all = colours.reduce((sum, c) => sum + c.size, 0), most = colours.length > 1 ? colours.find((c) => c.size > all * 0.75) : undefined;
  return most?.hex ?? null;
}

/**
 * Finds new colours. Each goes to the nearest one of the style. Where that would hide a difference, make something
 * unreadable or let something else stand out, those involved go back towards what they were, until all is well. At
 * the latest that is where they began, so this always ends.
 */
function recoloured(scene: Scene, { colours, vividness, background }: Look, amount: number, inside: ReadonlySet<string> | null): { of: (hex: string) => string; background: string } {
  const entry = (hex: string, size: number): Entry => { const lab = labOf(hex), light = brightness(hex); return { hex, lab, size, light, to: null, by: 0, now: hex, nowLab: lab, nowLight: light }; };
  const part = (movable: boolean): Entry[] => {
    const nodes = scene.nodes.filter((n) => (inside?.has(n.id) ?? true) === movable), ids = new Set(nodes.map((n) => n.id));
    const found = coloursIn({ ...scene, nodes: scene.nodes.map((n) => (ids.has(n.id) ? n : { ...n, shape: undefined })) as SceneNode[] });
    const animated = scene.timelines.flatMap((t) => t.tracks.flatMap((k) => (k.property === 'color' && ids.has(k.node) ? k.keys.map((x) => String(x.v).toLowerCase()) : [])));
    for (const hex of new Set(animated)) if (!found.some((f) => f.hex === hex)) found.push({ hex, size: 0 });
    return found.map((f) => entry(f.hex, f.size));
  };
  const moving = part(true), things = [...moving, ...(inside ? part(false) : [])], back = entry(scene.background, 0), all = [...things, back];
  const as = new Map(moving.map((e) => [e.hex, e]));
  const answer = { of: (hex: string) => { const e = as.get(hex.toLowerCase()); return !e || e.by === 0 ? hex : e.now; }, get background() { return back.by ? back.now : scene.background; } };
  if (all.length > MOST_TO_CHANGE) return answer;

  if (background !== undefined && !inside) back.to = labOf(background);
  // What stands out most against the background. A floor does not count, however different it is.
  const stage = stageIn(things), props = things.filter((e) => e.hex !== stage);
  const lead = props.reduce<Entry | null>((best, e) => (best && apart(best.lab, back.lab) >= apart(e.lab, back.lab) ? best : e), null);
  const pairs = all.flatMap((a, i) => all.slice(i + 1).flatMap((b) => {
    const far = apart(a.lab, b.lab), read = a.hex !== stage && b.hex !== stage && b !== back && readable(a.light, b.light);
    // Half of a clear difference may go, but not more. Signs are read on things, not on the floor or the sky.
    return far >= CLEARLY || read ? [{ a, b, least: far >= CLEARLY ? clamp(far / 2, STILL, 0.16) : 0, read }] : [];
  }));
  const go = (e: Entry): void => {
    e.now = e.by && e.to ? hexOf(e.lab.map((v, i) => mix(v, e.to![i]!, e.by)) as Vec3) : e.hex;
    e.nowLab = labOf(e.now);
    e.nowLight = brightness(e.now);
  };
  const settle = (far = amount): void => {
    for (const e of all) { e.by = e.to ? far : 0; go(e); }
    for (;;) {
      const wrong = new Set<Entry>();
      for (const { a, b, least, read } of pairs) if (apart(a.nowLab, b.nowLab) < least || (read && !readable(a.nowLight, b.nowLight))) wrong.add(a).add(b);
      if (lead) for (const e of props) if (e !== lead && apart(e.nowLab, back.nowLab) > apart(lead.nowLab, back.nowLab) + (apart(e.lab, back.lab) >= apart(lead.lab, back.lab) ? 1e-9 : 0)) wrong.add(e).add(lead).add(back);
      const movable = [...wrong].filter((e) => e.by);
      if (!movable.length) return;
      for (const e of movable) { e.by = e.by < 0.05 ? 0 : e.by * 0.8; go(e); }
    }
  };

  if (!colours) {
    const usual = median(moving.map((e) => strengthOf(e.lab)).filter((c) => c > 0.02));
    if (usual && vividness !== undefined) { const by = clamp(vividness / usual, 0.25, 4); for (const e of moving) e.to = [e.lab[0], e.lab[1] * by, e.lab[2] * by]; }
    settle();
    return answer;
  }
  // Several ways of giving out the colours are tried, and the one that gets furthest is taken, however much of it is wanted.
  const style = colours.map(labOf), ground = back.to ?? back.lab;
  const give = (spread: number, first: boolean): void => {
    const used = style.map(() => 0);
    const take = (e: Entry, cost: number[]) => {
      const i = cost.indexOf(Math.min(...cost)), [l, a, b] = style[i]!;
      // A second thing with the same colour gets a lighter or darker shade of it.
      e.to = used[i]!++ ? [mix(l, e.lab[0], 0.7), a, b] : [l, a, b];
    };
    const ahead = first && lead && moving.includes(lead) ? lead : null;
    if (ahead) take(ahead, style.map((p) => -apart(p, ground)));
    for (const e of moving) if (e !== ahead) take(e, style.map((p, i) => apart(p, e.lab) + used[i]! * spread));
    // Darker and lighter shades of them, until what has to differ does.
    for (let round = 0; round < 20; round++) {
      for (const e of all) { e.by = e.to ? 1 : 0; go(e); }
      const lighter = (e: Entry, by: number) => { if (e.to && e !== back) e.to = [clamp(e.to[0] + by, 0.12, 0.98), e.to[1], e.to[2]]; };
      let close = false;
      for (const { a, b, least, read } of pairs) {
        if (apart(a.nowLab, b.nowLab) >= least && (!read || readable(a.nowLight, b.nowLight))) continue;
        const [dark, bright] = a.nowLab[0] < b.nowLab[0] ? [a, b] : [b, a];
        lighter(dark, -0.02);
        lighter(bright, 0.02);
        close = true;
      }
      if (lead && props.some((e) => e !== lead && apart(e.nowLab, back.nowLab) > apart(lead.nowLab, back.nowLab))) { lighter(lead, lead.nowLab[0] < back.nowLab[0] ? -0.02 : 0.02); close = true; }
      if (!close) break;
    }
  };
  const area = moving.reduce((sum, e) => sum + Math.sqrt(e.size), 0) || 1;
  // How far everything gets, less how far the shades are from the colours of the style.
  const off = (e: Entry) => Math.min(...style.map((p) => apart(p, e.to!)));
  const reached = () => moving.reduce((sum, e) => sum + (Math.sqrt(e.size) / area) * e.by - (off(e) * 2) / moving.length, 0) + (back.to ? back.by : 0);
  let best: { score: number; to: (Vec3 | null)[] } | null = null;
  for (const [spread, first] of all.length > 60 ? [[0.12, false] as const] : [[0.12, false], [0.4, false], [0.12, true], [0.4, true]] as const) {
    give(spread, first);
    settle(1);
    const score = reached();
    if (!best || score > best.score + 0.05) best = { score, to: moving.map((e) => e.to) };
  }
  moving.forEach((e, i) => { e.to = best!.to[i]!; });
  settle();
  return answer;
}

/** Cuts the edges of a plain shape round. */
function rounded(node: SceneNode, share: number, step: string | undefined, known: Map<string, Mesh | null>): SceneNode {
  const { type } = node.shape!, sides = node.scale.map(Math.abs), width = share * Math.min(...sides);
  if (!(width > 1e-4)) return node;
  const key = `${type}/${sides}`;
  if (!known.has(key)) {
    const plain = meshFor(type);
    // Not the many small sides around a cylinder.
    const sharp = edgesOf(plain).filter((e) => { const [p, q] = plain.faces.flatMap((ring, f) => (e.split('-').every((c) => ring.includes(Number(c))) ? [normalOf(plain, f)] : [])); return !!p && !!q && p[0] * q[0] + p[1] * q[1] + p[2] * q[2] < 0.5; });
    const work = (mesh: Mesh) => inSize(mesh, node.scale, (m) => bevel(m, sharp, width, true));
    try { known.set(key, (step ? namedWork(plain, step, work) : work(plain)).mesh); } catch (e) { if (!(e instanceof ShapeError)) throw e; known.set(key, null); }
  }
  const mesh = known.get(key);
  return mesh ? { ...node, shape: { ...node.shape!, mesh } } : node;
}

/**
 * Gives a scene a look, from not at all to fully: all of it, or one thing and what is inside it. What things are,
 * where they stand and how a game goes stay the same. A step of a recipe says its name, so that later steps find the faces.
 */
export function styled(scene: Scene, to: Look, amount: number, { only, step }: { only?: string | undefined; step?: string } = {}): Scene {
  const by = clamp(amount, 0, 1);
  if (!by) return scene;
  const inside = only === undefined ? null : withDescendants(scene, only), touched = (n: SceneNode) => inside?.has(n.id) ?? true;
  const colours = recoloured(scene, to, by, inside);
  const usual = to.surface === undefined ? null : roughnessIn(scene.nodes.filter(touched));
  const player = scene.player ? withDescendants(scene, scene.player.node) : new Set<string>();
  const cut = new Map<string, Mesh | null>();
  const nodes = scene.nodes.map((n): SceneNode => {
    if (!touched(n)) return n;
    // A model has its own surfaces, and the player works out how far they go.
    if (n.asset) return to.surface === undefined ? n : { ...n, finish: { roughness: round(to.surface), share: round(by) } };
    if (!n.shape) return n;
    const { mesh } = n.shape, paint = mesh?.paint;
    const next: SceneNode = {
      ...n, shape: {
        ...n.shape, color: colours.of(n.shape.color),
        ...(usual !== null && !isMetal(n) ? { roughness: round(clamp(n.shape.roughness + (to.surface! - usual) * by, Math.min(0.02, n.shape.roughness), 1)) } : {}),
        ...(paint?.some((p) => p && colours.of(p) !== p) ? { mesh: { ...mesh!, paint: paint.map((p) => p && colours.of(p)) } } : {}),
      },
    };
    // Rounding something that others bump into would change how a game goes.
    const plain = !mesh && (n.shape.type === 'box' || n.shape.type === 'cylinder') && !n.body && !thingOf(scene, n.id) && !player.has(n.id);
    return to.edges && plain ? rounded(next, to.edges * by, step, cut) : next;
  });
  const timelines = scene.timelines.map((t) => {
    const changes = t.tracks.some((k) => k.property === 'color' && (inside?.has(k.node) ?? true));
    return !changes ? t : { ...t, tracks: t.tracks.map((k) => (k.property === 'color' && (inside?.has(k.node) ?? true) ? { ...k, keys: k.keys.map((x) => ({ ...x, v: colours.of(String(x.v)) })) } : k)) };
  });
  const next: Scene = { ...scene, nodes, timelines: timelines.every((t, i) => t === scene.timelines[i]) ? scene.timelines : timelines };
  return inside ? next : filmed(lit({ ...next, background: colours.background }, to, by), to, by);
}

const animates = (scene: Scene, id: string): boolean => scene.timelines.some((t) => t.tracks.some((k) => k.node === id));
const between2 = (a: string, b: string, by: number): string => { const [p, q] = [labOf(a), labOf(b)]; return by === 1 ? b : a.toLowerCase() === b.toLowerCase() ? a : hexOf(p.map((v, i) => mix(v, q[i]!, by)) as Vec3); };

function lit(scene: Scene, { light: to }: Look, by: number): Scene {
  if (!to) return scene;
  const sun = strongest(scene, 'sun'), sky = strongest(scene, 'ambient'), now = lightIn(scene);
  return {
    ...scene, nodes: scene.nodes.map((n): SceneNode => {
      if (n === sky) {
        const { light: l } = n;
        return { ...n, light: { ...l!, color: between2(l!.color, to.sky, by), intensity: round(mix(l!.intensity, to.skyStrength, by)), ...(to.ground ? { ground: between2(l!.ground ?? l!.color, to.ground, by) } : {}) } };
      }
      if (n !== sun) return n;
      const light = { ...n.light!, color: between2(n.light!.color, to.color, by), intensity: round(mix(n.light!.intensity, to.strength, by)) };
      if (n.parent || animates(scene, n.id)) return { ...n, light };
      const far = Math.hypot(...n.position) || 1, around = (now!.around + within180(to.around - now!.around) * by + sideOfViewer(scene)) * RAD, up = mix(now!.up, to.up, by) * RAD;
      return { ...n, light, position: [round(Math.sin(around) * Math.cos(up) * far), round(Math.sin(up) * far), round(Math.cos(around) * Math.cos(up) * far)] };
    }),
  };
}

function filmed(scene: Scene, { lens, pace }: Look, by: number): Scene {
  /** Another lens from as far away as keeps what it looks at the same size. */
  const seen = <T extends Pick<Scene['camera'], 'position' | 'target' | 'fov'>>(c: T): T => {
    const fov = round(mix(c.fov, lens!, by), 2), k = Math.tan((c.fov / 2) * RAD) / Math.tan((fov / 2) * RAD);
    return { ...c, fov, position: c.position.map((v, i) => round(c.target[i]! + (v - c.target[i]!) * k)) as Vec3 };
  };
  const next = lens === undefined ? scene : {
    // The camera of a game goes with its player, and one that is animated or was carried around has its own way.
    ...scene, camera: scene.player || animates(scene, CAMERA) ? scene.camera : seen(scene.camera),
    cameras: scene.cameras.map((c) => (c.take || c.lookAt !== undefined ? c : seen(c))),
  };
  if (pace === undefined || scene.player || !scene.journey.some((s) => s.arrive.seconds > 0)) return next;
  return { ...next, journey: scene.journey.map((s) => (s.arrive.seconds > 0 ? { ...s, arrive: { ...s.arrive, seconds: round(mix(s.arrive.seconds, pace, by), 2) } } : s)) };
}

/** The same animation, with moves that take as long as the author's usually do. */
export function atPace(timeline: Timeline, pace: number): Timeline {
  const usual = median(movesIn(timeline));
  if (!usual) return timeline;
  const by = clamp(pace / usual, 0.3, 4), at = (t: number) => round(t * by);
  return { ...timeline, duration: at(timeline.duration), tracks: timeline.tracks.map((k) => ({ ...k, keys: k.keys.map((x) => ({ ...x, t: at(x.t) })) })) };
}

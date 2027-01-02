// @ts-check
/**
 * What the review service accepts. Whoever sends it may be anyone, so everything is checked and nothing extra is kept.
 */
import * as z from 'zod/mini';

/** The most that one file may weigh. */
export const LARGEST = 100 * 1024 * 1024;
/** The free storage holds 1 GB for everybody together. */
export const ROOM = 900 * 1024 * 1024;
/** One project may hold this much of the finished files, so it cannot fill the site by itself. */
export const SHARE = 450 * 1024 * 1024;

const number = z.number().check(z.refine((n) => Number.isFinite(n) && Math.abs(n) < 1e9));
const frame = z.int().check(z.minimum(-1_000_000), z.maximum(1_000_000));
const short = (most = 80) => z.string().check(z.trim(), z.minLength(1), z.maxLength(most));
const spot = z.tuple([number, number, number]);
/** A small picture, held next to the words. */
const picture = z.string().check(z.maxLength(80_000), z.regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/));

export const KINDS = /** @type {const} */ (['model', 'shot']);
export const TRACKS = /** @type {const} */ (['3d', 'render']);
/** What each kind of file is called and served as, and which track it belongs to. */
export const TYPES = /** @type {const} */ ({
  glb: { type: 'model/gltf-binary', track: '3d' }, mp4: { type: 'video/mp4', track: 'render' },
  png: { type: 'image/png', track: 'render' }, jpg: { type: 'image/jpeg', track: 'render' },
});

/** What a file holds, as its sender knows it. zero is the frame at the file's time 0. */
const manifest = z.object({
  fps: z.number().check(z.minimum(1), z.maximum(240)),
  /** How many frames a second has in the file, where that is not how fast it plays. Blender's 23.976 is written as 24. */
  clock: z.optional(z.number().check(z.minimum(1), z.maximum(240))),
  first: frame, last: frame, zero: frame,
  camera: z.optional(short(120)), aspect: z.optional(z.number().check(z.minimum(0.1), z.maximum(10))),
  /** Everything in the file moves at once, as Blender sends it. Otherwise its animations are alternatives. */
  together: z.optional(z.boolean()), sentWith: z.optional(short(60)),
}).check(z.refine((m) => m.last >= m.first && m.last - m.first < 100_000, 'range'));

const uses = z.array(z.object({ item: short(40), version: z.int().check(z.minimum(1)), changed: z.optional(z.boolean()) })).check(z.maxLength(500));

const anchor = z.union([
  z.object({
    on: z.literal('3d'), frame, object: short(200), path: z.string().check(z.maxLength(1000)), name: z.string().check(z.maxLength(200)),
    part: z.int().check(z.minimum(0)), triangle: z.int().check(z.minimum(0)), inside: spot, mesh: z.string().check(z.maxLength(100)),
    rest: spot, facing: spot, size: number,
    view: z.object({ position: spot, target: spot, camera: z.boolean(), fov: z.number().check(z.minimum(1), z.maximum(179)), aspect: z.number().check(z.minimum(0.01), z.maximum(100)) }),
  }),
  z.object({ on: z.literal('render'), frame, x: z.number().check(z.minimum(0), z.maximum(1)), y: z.number().check(z.minimum(0), z.maximum(1)) }),
]);

export const asked = {
  project: z.object({ name: short() }),
  member: z.object({ login: z.string().check(z.trim(), z.regex(/^@?[a-z\d](?:[a-z\d-]{0,38})$/i)) }),
  key: z.object({ name: short(40) }),
  item: z.object({ kind: z.enum(KINDS), name: short(), sequence: z.optional(short(40)), first: z.optional(frame), last: z.optional(frame) }),
  change: z.object({ name: z.optional(short()), sequence: z.optional(short(40)), first: z.optional(frame), last: z.optional(frame), move: z.optional(z.enum(['up', 'down'])) }),
  version: z.object({
    /** An item to add to, or the name of one, which is made if it is not there. */
    item: z.optional(short(40)), kind: z.optional(z.enum(KINDS)), name: z.optional(short()), sequence: z.optional(short(40)),
    file: z.enum(/** @type {['glb', 'mp4', 'png', 'jpg']} */ (Object.keys(TYPES))), size: z.int().check(z.minimum(1)),
    manifest, uses: z.optional(uses), note: z.optional(short(500)),
  }),
  decision: z.object({ state: z.enum(['approved', 'changes']) }),
  picture: z.object({ picture }),
  comment: z.object({
    text: short(2000), picture: z.optional(picture),
    anchor,
  }),
  place: z.object({ version: short(40), anchor }),
  state: z.object({ state: z.enum(['open', 'fixed', 'accepted']) }),
};

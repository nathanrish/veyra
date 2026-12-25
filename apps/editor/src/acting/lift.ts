import { Quaternion, Vector3 } from 'three';
import { LIMBS, WAYS, setWay, way, type Lengths, type Pose } from './body.ts';

/**
 * From the points that the pose model finds in a picture to how the body stands. The model is good at places in
 * the picture and poor at depth, so a small network of Veyra's own puts right what it usually gets wrong. It was
 * taught with animated people whose true poses are known: see scripts/acting.
 */

/** What the pose model saw in one picture: 33 points in the picture (across, down, how sure) and 33 in metres. */
export interface Seen { t: number; image: Float32Array; world: Float32Array }
export const POINTS = 33;

/** Half the picture's height, a metre in front of the webcam. Most webcams are near this. */
export const SPREAD = Math.tan((50 / 2) * (Math.PI / 180));

const PAIRS: readonly [number, number][] = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32]];
const TWIN = [2, 3, 0, 1, 6, 7, 4, 5, 9, 8];
const SOLID = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
/** The network sees this many moments before and after, this far apart. */
const HALF = 4, APART = 1 / 15;
const INPUTS = POINTS * 5 + 30 + POINTS;

/** The weights, as they were saved: for each layer its size, its scale for every column, and bytes. */
export class Network {
  readonly #layers: { weights: Float32Array; bias: Float32Array; from: number; to: number }[] = [];
  constructor(bytes: ArrayBuffer) {
    const view = new DataView(bytes);
    let at = 0;
    for (let l = 0; l < 4; l++) {
      const from = view.getUint32(at, true), to = view.getUint32(at + 4, true);
      at += 8;
      const scale = new Float32Array(bytes.slice(at, at + to * 4)), bias = new Float32Array(bytes.slice(at + to * 4, at + to * 8));
      at += to * 8;
      const small = new Int8Array(bytes, at, from * to), weights = new Float32Array(from * to);
      for (let i = 0; i < weights.length; i++) weights[i] = small[i]! * scale[i % to]!;
      at += (from * to + 3) & ~3;
      this.#layers.push({ weights, bias, from, to });
    }
  }
  #through(l: number, x: Float32Array, bend = true): Float32Array {
    const { weights, bias, from, to } = this.#layers[l]!, y = bias.slice();
    for (let i = 0; i < from; i++) { const v = x[i]!; if (v) for (let j = 0, k = i * to; j < to; j++, k++) y[j] = y[j]! + v * weights[k]!; }
    if (bend) for (let j = 0; j < to; j++) y[j] = y[j]! / (1 + Math.exp(-y[j]!));
    return y;
  }
  /** One moment on its own. Nine of these make an answer, and neighbours share eight. */
  moment(x: Float32Array): Float32Array { return this.#through(0, x); }
  answer(moments: readonly Float32Array[]): Float32Array {
    const wide = moments[0]!.length, all = new Float32Array(wide * moments.length);
    moments.forEach((m, i) => all.set(m, i * wide));
    const a = this.#through(1, all), b = this.#through(2, a);
    for (let i = 0; i < a.length; i++) b[i] = b[i]! + a[i]!;
    return this.#through(3, b, false);
  }
}

const v = new Vector3(), u = new Vector3();
const point = (world: Float32Array, i: number, to = new Vector3()) => to.set(world[i * 3]!, -world[i * 3 + 1]!, -world[i * 3 + 2]!);

/** How long the limbs are: as the model sees them most of the time, and the same left and right. */
export function lengthsOf(seen: readonly Seen[]): Lengths {
  const each = PAIRS.map(([a, b]) => {
    const all = seen.map(({ world }) => point(world, b).distanceTo(point(world, a, u))).sort((x, y) => x - y);
    const at = 0.6 * (all.length - 1), low = Math.floor(at);
    return all[low]! + (all[Math.min(low + 1, all.length - 1)]! - all[low]!) * (at - low);
  });
  return Object.fromEntries(LIMBS.map((limb, i) => [limb, (each[i]! + each[TWIN[i]!]!) / 2])) as Lengths;
}

interface Moment {
  /** From the camera's own directions to ones where the hips are straight ahead. */
  turn: Quaternion;
  far: number;
  /** Points of the picture, one metre ahead. */
  flat: Float32Array;
  world: Float32Array;
}

function look({ image, world }: Seen, aspect: number, spread: number): Moment {
  const ray = (i: number, to: Vector3) => to.set((image[i * 3]! - 0.5) * 2 * spread * aspect, (0.5 - image[i * 3 + 1]!) * 2 * spread, -1);
  const back = ray(23, v).add(ray(24, u)).normalize().negate().clone();
  const right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right);
  const flat = new Float32Array(POINTS * 2), depth = (p: Vector3) => Math.max(-p.dot(back), 0.1);
  for (let i = 0; i < POINTS; i++) { ray(i, v); flat[i * 2] = v.dot(right) / depth(v); flat[i * 2 + 1] = v.dot(up) / depth(v); }
  const turn = quaternionOf(right, up, back).invert();
  return { turn, flat, world, far: distance(flat, world) };
}
function quaternionOf(x: Vector3, y: Vector3, z: Vector3): Quaternion {
  const t = x.x + y.y + z.z;
  // The hips are always somewhere ahead, so this turn is always a small one.
  const w = Math.sqrt(Math.max(1e-9, 1 + t)) / 2;
  return new Quaternion((y.z - z.y) / (4 * w), (z.x - x.z) / (4 * w), (x.y - y.x) / (4 * w), w);
}

/** From the camera to the hips: how large the body is in the picture, against how large it is. */
function distance(flat: Float32Array, world: Float32Array): number {
  const cx = (flat[46]! + flat[48]!) / 2, cy = (flat[47]! + flat[49]!) / 2, m = point(world, 23).add(point(world, 24, u)).multiplyScalar(0.5);
  let far = 2.5;
  for (let n = 0; n < 6; n++) {
    let top = 0, all = 0;
    for (const i of SOLID) {
      point(world, i, v).sub(m);
      const near = Math.max(far - v.z, 0.3), x = flat[i * 2]! - cx, y = flat[i * 2 + 1]! - cy;
      top += (v.x / near) * x + (v.y / near) * y;
      all += x * x + y * y;
    }
    far *= top / Math.max(all, 1e-9);
  }
  return far;
}

/** What the network is given about one moment. */
function inputs({ flat, world }: Moment, visible: Float32Array, far: number, lengths: Lengths): Float32Array {
  const x = new Float32Array(INPUTS), cx = (flat[46]! + flat[48]!) / 2, cy = (flat[47]! + flat[49]!) / 2;
  let size = 0, whole = 0;
  for (let i = 0; i < POINTS; i++) size += (flat[i * 2]! - cx) ** 2 + (flat[i * 2 + 1]! - cy) ** 2;
  for (let i = 0; i < POINTS * 3; i++) whole += world[i]! ** 2;
  size = Math.sqrt(size / POINTS);
  whole = Math.sqrt(whole / POINTS);
  for (let i = 0; i < POINTS; i++) {
    x[i * 2] = (flat[i * 2]! - cx) / size;
    x[i * 2 + 1] = (flat[i * 2 + 1]! - cy) / size;
    point(world, i, v).divideScalar(whole).toArray(x, POINTS * 2 + i * 3);
    x[POINTS * 5 + 30 + i] = visible[i * 3 + 2]!;
  }
  PAIRS.forEach(([a, b], i) => {
    const long = lengths[LIMBS[i]!];
    const dx = ((flat[b * 2]! - flat[a * 2]!) * far) / long, dy = ((flat[b * 2 + 1]! - flat[a * 2 + 1]!) * far) / long;
    x[POINTS * 5 + i * 2] = Math.min(Math.max(dx, -1.6), 1.6);
    x[POINTS * 5 + i * 2 + 1] = Math.min(Math.max(dy, -1.6), 1.6);
    // What does not show of its length points towards the camera, or away from it.
    x[POINTS * 5 + 20 + i] = Math.sqrt(Math.min(Math.max(1 - dx * dx - dy * dy, 0), 1));
  });
  return x;
}

/** How the body stands going by the model alone. */
function first(world: Float32Array): Float32Array {
  const p = (i: number) => point(world, i), ways = new Float32Array(WAYS.length * 3);
  const put = (i: number, d: Vector3) => d.normalize().toArray(ways, i * 3);
  PAIRS.forEach(([a, b], i) => put(i, p(b).sub(p(a))));
  const up = p(11).add(p(12)).sub(p(23)).sub(p(24)), ears = p(7).sub(p(8)).normalize(), ahead = p(0).sub(p(7).add(p(8)).multiplyScalar(0.5)).normalize();
  put(10, p(23).sub(p(24)));
  put(11, up.clone());
  put(12, p(11).sub(p(12)));
  put(13, up);
  put(14, ears.clone());
  put(15, ahead.cross(ears));
  return ways;
}

function at(seen: readonly Seen[], t: number): Seen {
  let i = seen.length - 1;
  while (i > 0 && seen[i - 1]!.t >= t) i--;
  const b = seen[i]!, a = seen[i - 1];
  if (!a || t >= b.t || t <= a.t) return t <= (a?.t ?? b.t) ? a ?? b : b;
  const share = (t - a.t) / (b.t - a.t), mix = (x: Float32Array, y: Float32Array) => x.map((n, k) => n + (y[k]! - n) * share);
  return { t, image: mix(a.image, b.image), world: mix(a.world, b.world) };
}

/** Works out the pose at a moment, from what was seen around it. */
export function poseFrom(network: Network, seen: readonly Seen[], t: number, lengths: Lengths, aspect: number, spread = SPREAD): Pose {
  const first_ = seen[0]!.t, last = seen.at(-1)!.t;
  const around = Array.from({ length: HALF * 2 + 1 }, (_, i) => at(seen, Math.min(Math.max(t + (i - HALF) * APART, first_), last)));
  const moments = around.map((s) => look(s, aspect, spread));
  // One picture alone can be far off about how far away someone is.
  const far = moments.map((m) => m.far).sort((a, b) => a - b)[HALF]!, now = moments[HALF]!;
  const answer = network.answer(moments.map((m, i) => network.moment(inputs(m, around[i]!.image, far, lengths))));
  const guess = first(now.world), pose: Pose = { t, ways: new Float32Array(WAYS.length * 3), hips: [0, 0, 0] };
  // Then back to the camera's directions.
  const back = now.turn.clone().invert();
  for (let i = 0; i < guess.length; i++) pose.ways[i] = guess[i]! + answer[i]!;
  for (const w of WAYS) setWay(pose, w, way(pose, w, v).normalize().applyQuaternion(back));
  pose.hips = new Vector3((now.flat[46]! + now.flat[48]!) / 2, (now.flat[47]! + now.flat[49]!) / 2, -1).multiplyScalar(far).applyQuaternion(back).toArray();
  return pose;
}

/** The turn that stands someone upright who was seen standing still, so that a tilted webcam does not matter. */
export function levelFrom(poses: readonly Pose[]): Quaternion {
  const up = new Vector3();
  for (const p of poses) for (const s of ['L', 'R'] as const) up.sub(way(p, `upperLeg.${s}`, v)).sub(way(p, `lowerLeg.${s}`, v)).add(way(p, 'chest.up', v));
  return new Quaternion().setFromUnitVectors(up.normalize(), new Vector3(0, 1, 0));
}

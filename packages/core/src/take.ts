import type { Take } from './format.ts';
import type { Pose } from './journey.ts';

/** What a hand-held camera did: where it was and how it was turned, many times a second. */

type Vec3 = [number, number, number];
/** A rotation as x, y, z and w. A camera that is not turned looks along -Z, with +Y up. */
export type Turn = [number, number, number, number];
export interface Moment { /** In seconds. */ t: number; position: Vec3; turn: Turn }

/** Numbers for each picture of a take: three for the place and four for the turn. */
export const PER_PICTURE = 7;
export const TAKE_RATE = 30;
/** How wide the steadying reaches at most, in seconds. More would cut the corners off a walk. */
const WIDEST = 0.4;

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);
const unit = <T extends number[]>(v: T): T => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l) as T; };

/** A direction after a turn. */
export function turnedBy([x, y, z, w]: Turn, v: Vec3): Vec3 {
  const c = cross([x, y, z], v).map((n) => n * 2) as Vec3, d = cross([x, y, z], c);
  return [v[0] + w * c[0] + d[0], v[1] + w * c[1] + d[1], v[2] + w * c[2] + d[2]];
}
/** One turn after another: first b, then a. */
export const twice = (a: Turn, b: Turn): Turn => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** The compass direction of what a camera sees, as an angle around +Y. Looking up or down, the top or foot of the picture says it. */
export function headingOf(turn: Turn): number {
  let ahead = turnedBy(turn, [0, 0, -1]);
  if (Math.abs(ahead[1]) > 0.95) { const up = turnedBy(turn, [0, 1, 0]); ahead = ahead[1] > 0 ? [-up[0], 0, -up[2]] : up; }
  return Math.atan2(-ahead[0], -ahead[2]);
}
export const aroundUp = (angle: number): Turn => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];

/** The pose of a camera that stands somewhere and is turned some way. The target is only as far away as asked. */
export function poseFrom(position: Vec3, turn: Turn, far: number, fov: number): Pose {
  let ahead = turnedBy(turn, [0, 0, -1]);
  const up = turnedBy(turn, [0, 1, 0]);
  // Straight up or down, "level" means nothing, and the target alone cannot say how the picture is turned.
  if (Math.hypot(ahead[0], ahead[2]) < 1e-3) ahead = unit([ahead[0] + up[0] * 2e-3, ahead[1], ahead[2] + up[2] * 2e-3]);
  const right = unit(cross(ahead, [0, 1, 0])), above = cross(right, ahead);
  return {
    position, fov, roll: Math.atan2(-dot(up, right), dot(up, above)),
    target: [position[0] + ahead[0] * far, position[1] + ahead[1] * far, position[2] + ahead[2] * far],
  };
}

const short = (v: number, digits: number) => Number(v.toFixed(digits)) || 0;

/** Keeps moments that came at any pace as even ones, measured from where the first one was. */
export function takeOf(moments: readonly Moment[], steady: number): Take {
  const first = moments[0]!, last = moments.at(-1)!.t;
  const count = Math.max(2, Math.floor((last - first.t) * TAKE_RATE) + 1);
  const moves: number[] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    const t = Math.min(first.t + n / TAKE_RATE, last);
    while (i < moments.length - 2 && moments[i + 1]!.t <= t) i++;
    const a = moments[i]!, b = moments[i + 1] ?? a;
    const x = b.t > a.t ? Math.min(Math.max((t - a.t) / (b.t - a.t), 0), 1) : 0;
    const side = dot(a.turn, b.turn) < 0 ? -1 : 1;
    const turn = unit(a.turn.map((v, j) => v * (1 - x) + b.turn[j]! * x * side));
    moves.push(...a.position.map((v, j) => short(v + (b.position[j]! - v) * x - first.position[j]!, 4)), ...turn.map((v) => short(v, 5)));
  }
  return { rate: TAKE_RATE, steady, moves };
}

export const secondsOf = (take: Take): number => (take.moves.length / PER_PICTURE - 1) / take.rate;

const done = new WeakMap<Take, readonly number[]>();

/** The movement with its shake taken out, as far as the take asks for that. */
export function steadied(take: Take): readonly number[] {
  if (!take.steady) return take.moves;
  let moves = done.get(take);
  if (!moves) done.set(take, moves = smooth(take.moves, take.steady * WIDEST * take.rate));
  return moves;
}

function smooth(moves: readonly number[], width: number): number[] {
  const last = moves.length / PER_PICTURE - 1, reach = Math.ceil(width * 3);
  const at = (i: number, j: number) => moves[i * PER_PICTURE + j]!;
  // Half turns are stored as one of two opposite numbers, which would cancel each other out.
  const side = new Array<number>(last + 1).fill(1);
  for (let i = 1; i <= last; i++) {
    let same = 0;
    for (let j = 3; j < PER_PICTURE; j++) same += at(i, j) * at(i - 1, j);
    side[i] = same < 0 ? -side[i - 1]! : side[i - 1]!;
  }
  const held = moves.map((v, n) => (n % PER_PICTURE < 3 ? v : v * side[Math.floor(n / PER_PICTURE)]!));
  const once = lineThrough(held, width, reach);
  // What that took away holds the shake, and also a little of every bend in the walk. The bends are put back.
  const bends = lineThrough(held.map((v, n) => v - once[n]!), width, reach);
  const out = once.map((v, n) => v + bends[n]!);
  for (let n = 3; n < out.length; n += PER_PICTURE) out.splice(n, 4, ...unit(out.slice(n, n + 4)));
  return out;
}

/** For each picture, a line through the ones near it. At both ends there is only one side, and a plain middle would pull them inwards. */
function lineThrough(moves: readonly number[], width: number, reach: number): number[] {
  const last = moves.length / PER_PICTURE - 1, out: number[] = [];
  for (let i = 0; i <= last; i++) {
    let s0 = 0, s1 = 0, s2 = 0;
    const t0 = new Array<number>(PER_PICTURE).fill(0), t1 = new Array<number>(PER_PICTURE).fill(0);
    for (let k = Math.max(0, i - reach); k <= Math.min(last, i + reach); k++) {
      const d = k - i, w = Math.exp(-((d / width) ** 2) / 2);
      s0 += w; s1 += w * d; s2 += w * d * d;
      for (let j = 0; j < PER_PICTURE; j++) { const v = w * moves[k * PER_PICTURE + j]!; t0[j]! += v; t1[j]! += v * d; }
    }
    const flat = s0 * s2 - s1 * s1;
    out.push(...t0.map((v, j) => (s2 * v - s1 * t1[j]!) / flat));
  }
  return out;
}

/** What a filmed camera sees some seconds after it began. After the end it stays where it was. */
export function poseInTake(shot: Pose, take: Take, played: number): Pose {
  const moves = steadied(take), last = moves.length / PER_PICTURE - 1;
  const at = Math.min(Math.max(played * take.rate, 0), last), i = Math.min(Math.floor(at), last - 1), x = at - i;
  const a = moves.slice(i * PER_PICTURE, (i + 1) * PER_PICTURE), b = moves.slice((i + 1) * PER_PICTURE, (i + 2) * PER_PICTURE);
  const side = dot(a.slice(3), b.slice(3)) < 0 ? -1 : 1;
  const mix = (j: number) => a[j]! * (1 - x) + b[j]! * x * (j < 3 ? 1 : side);
  const far = Math.hypot(...shot.target.map((v, j) => v - shot.position[j]!)) || 1;
  return poseFrom([0, 1, 2].map((j) => shot.position[j]! + mix(j)) as Vec3, unit([3, 4, 5, 6].map(mix)) as Turn, far, shot.fov);
}

import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { nearestRotation, type Key, type Track } from '@veyra/core';
import { between, setWay, way, WAYS, type Pose } from './body.ts';
import { perform, type Actor, type Performance, type Pins, type Placed } from './perform.ts';
import type { Joint, Skeleton } from './skeleton.ts';

/** From what an actor did to an animation: smoothed, cut, with feet that stand still, in as few keys as will do. */

export interface Take { poses: Pose[]; actor: Actor }

export interface Edits {
  /** Seconds of the recording to begin and to end at. */
  from: number;
  to: number;
  /** 2 is twice as fast. */
  speed: number;
  /** From 0, as recorded, to 1. */
  smooth: number;
  /** Ends as it begins, so that it can repeat. */
  loop: boolean;
  /** Which part of the body acts. The rest stays as the model stands. */
  only: 'all' | 'arms';
  /** Whether the character also goes where the actor went. */
  walks: boolean;
}
export const asRecorded = ({ poses }: Take): Edits => ({ from: 0, to: poses.at(-1)?.t ?? 0, speed: 1, smooth: 0.35, loop: false, only: 'all', walks: true });

/** How often the finished take is worked out, in pictures a second. */
export const RATE = 30;
/** How long the end takes to become the beginning again. */
const JOIN = 0.4;

export function poseAt(poses: readonly Pose[], t: number): Pose {
  let i = 0, j = poses.length - 1;
  if (t <= poses[0]!.t) return poses[0]!;
  if (t >= poses[j]!.t) return poses[j]!;
  while (j - i > 1) { const m = (i + j) >> 1; if (poses[m]!.t <= t) i = m; else j = m; }
  const a = poses[i]!, b = poses[j]!;
  return between(a, b, (t - a.t) / Math.max(1e-6, b.t - a.t));
}

/** Takes out what trembles. Hips are followed less surely than directions, most of all towards the camera. */
export function smoothed(poses: readonly Pose[], seconds: number): Pose[] {
  const v = new Vector3(), blur = (i: number, wide: number, add: (p: Pose, share: number) => void) => {
    const { t } = poses[i]!;
    let all = 0;
    for (const step of [-1, 1]) for (let j = step < 0 ? i : i + 1; j >= 0 && j < poses.length; j += step) {
      const d = (poses[j]!.t - t) / wide;
      if (Math.abs(d) > 3) break;
      const share = Math.exp(-d * d / 2);
      all += share;
      add(poses[j]!, share);
    }
    return all;
  };
  return poses.map((pose, i) => {
    const next: Pose = { t: pose.t, ways: new Float32Array(pose.ways.length), hips: [0, 0, 0] };
    blur(i, Math.max(1e-3, seconds), (p, share) => { for (let k = 0; k < next.ways.length; k++) next.ways[k] = next.ways[k]! + p.ways[k]! * share; });
    for (const w of WAYS) setWay(next, w, way(next, w, v).normalize());
    [Math.max(0.04, seconds), Math.max(0.04, seconds * 0.7), Math.max(0.16, seconds)].forEach((wide, axis) => {
      let sum = 0;
      const all = blur(i, wide, (p, share) => { sum += p.hips[axis]! * share; });
      next.hips[axis] = sum / all;
    });
    return next;
  });
}

/** What the edits leave of a recording, at an even rate. */
export function edited(take: Take, { from, to, speed, smooth, loop }: Edits): Pose[] {
  const steady = smoothed(take.poses, smooth * 0.2);
  const seconds = Math.max(1 / RATE, (to - from) / speed), n = Math.max(1, Math.round(seconds * RATE));
  const poses = Array.from({ length: n + 1 }, (_, i) => ({ ...poseAt(steady, from + ((to - from) * i) / n), t: (seconds * i) / n }));
  if (!loop || seconds < JOIN * 1.5) return poses;
  // The way there stays, in a loop as well: only how the body is held comes back.
  const first = poses[0]!, last = poses.at(-1)!;
  return poses.map((p) => {
    const share = Math.max(0, 1 - (seconds - p.t) / JOIN), k = share * share * (3 - 2 * share);
    return k ? { ...between(p, { ...first, hips: last.hips }, k), t: p.t } : p;
  });
}

/** A foot this near to the floor, and this slow, stands on it. In parts of a leg's length, and of it a second. */
const NEAR = 0.07, SLOW = 0.5;
/** How long a foot takes to come to rest, and to leave. */
const SETTLE = 0.1;

/** Has a character play the poses, with every foot that stands kept where it is. */
export function play(skeleton: Skeleton, poses: readonly Pose[], actor: Actor, walks = true): Performance[] {
  const up = new Vector3(0, 1, 0).applyQuaternion(skeleton.faces), { legs } = skeleton;
  const sides = ['L', 'R'] as const;
  const from = walks ? poses : poses.map((p) => ({ ...p, hips: [actor.stands[0], p.hips[1], actor.stands[2]] as Pose['hips'] }));
  const first = from.map((p) => perform(skeleton, p, actor));
  const floor = Math.min(...sides.map((s) => (skeleton.by[`foot.${s}`] ?? skeleton.by[`lowerLeg.${s}`] ?? skeleton.by[`upperLeg.${s}`])!.at.dot(up)));
  const high = first.map((f) => Math.min(f.ankles.L.dot(up), f.ankles.R.dot(up)) - floor);
  // Close to the ground is on the ground. Only a real jump leaves it.
  const lifted = high.map((h) => { const far = h / legs; return far < 0.05 ? 0 : far > 0.12 ? h : ((far - 0.05) / 0.07) * h; });
  const heights = first.map((f, i) => f.hips.dot(up) - high[i]! + lifted[i]!);
  const steady = first.map((_, i) => perform(skeleton, from[i]!, actor, { height: heights[i]! }));

  const pins: Pins[] = poses.map(() => ({}));
  for (const s of sides) {
    const at = steady.map((f) => f.ankles[s]);
    const stands = at.map((p, i) => {
      const a = at[Math.max(0, i - 2)]!, b = at[Math.min(at.length - 1, i + 2)]!, dt = Math.max(1e-3, poses[Math.min(at.length - 1, i + 2)]!.t - poses[Math.max(0, i - 2)]!.t);
      return lifted[i]! === 0 && p.dot(up) - floor < NEAR * legs && b.clone().sub(a).length() / dt < SLOW * legs;
    });
    // Between two moments on the same spot it did not leave for a tenth of a second.
    for (let i = 1; i < at.length; i++) {
      if (stands[i] || !stands[i - 1]) continue;
      const next = stands.indexOf(true, i);
      if (next > 0 && poses[next]!.t - poses[i]!.t <= 0.14 && at[next]!.distanceTo(at[i - 1]!) < 0.12 * legs) stands.fill(true, i, next);
    }
    for (let i = 0; i < at.length; i++) {
      if (!stands[i]) continue;
      let j = i;
      while (j + 1 < at.length && stands[j + 1]) j++;
      if (poses[j]!.t - poses[i]!.t >= 0.12) {
        const spot = at.slice(i, j + 1).reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(j - i + 1);
        spot.addScaledVector(up, floor - spot.dot(up));
        for (let k = 0; k < at.length; k++) {
          const away = k < i ? poses[i]!.t - poses[k]!.t : k > j ? poses[k]!.t - poses[j]!.t : 0;
          if (away >= SETTLE) continue;
          const share = 1 - away / SETTLE, before = pins[k]![s];
          if (!before || before.share < share) pins[k]![s] = { at: spot, share: share * share * (3 - 2 * share) };
        }
      }
      i = j;
    }
    // A foot that nothing holds still never goes through the floor.
    at.forEach((p, i) => { const low = floor - p.dot(up); if (!pins[i]![s] && low > 1e-4) pins[i]![s] = { at: p.clone().addScaledVector(up, low), share: 1 }; });
  }
  return steady.map((_, i) => perform(skeleton, from[i]!, actor, { height: heights[i]!, pins: pins[i]! }));
}

interface Line { part: Object3D; times: number[]; turns: [number, number, number][]; places: Vector3[] | null }

const DEG = 180 / Math.PI;
/** How far a joint may be from what was recorded, in degrees. */
export const CLOSE = 3;
/** The three angles of a turn first agree on moments, then each leaves out those that it can do without. */
const TOGETHER = 1.7, ALONE = 0.8;

/** Where a part is in the model's own space, moved along by whatever holds it. */
function worldOf({ rest }: Skeleton, part: Object3D, placed: Placed): Matrix4 {
  const there = placed.get(part);
  if (there) return there;
  const before = rest.get(part)!, parent = part.parent;
  if (!parent || !rest.has(parent)) return before;
  return worldOf({ rest } as Skeleton, parent, placed).clone().multiply(rest.get(parent)!.clone().invert()).multiply(before);
}
/** Where a part is in what holds it, as three.js keeps it. */
const inParent = (skeleton: Skeleton, part: Object3D, placed: Placed, to = new Matrix4()): Matrix4 =>
  to.copy(worldOf(skeleton, part.parent!, placed)).invert().multiply(placed.get(part)!);

/** Shows one moment on the model itself. */
export function show(skeleton: Skeleton, { placed }: Performance): void {
  for (const part of placed.keys()) inParent(skeleton, part, placed).decompose(part.position, part.quaternion, new Vector3());
}

/** Each joint's own turn from picture to picture, as the timeline keeps it. */
function lines(skeleton: Skeleton, played: readonly Performance[], times: readonly number[], joints: readonly Joint[]): Line[] {
  const place = new Vector3(), turn = new Quaternion(), size = new Vector3(), own = new Matrix4(), euler = new Euler();
  return joints.map(({ part }) => {
    const turns: Line['turns'] = [], places: Vector3[] = [];
    for (const { placed } of played) {
      inParent(skeleton, part, placed, own).decompose(place, turn, size);
      euler.setFromQuaternion(turn, part.rotation.order);
      const angles = [euler.x * DEG, euler.y * DEG, euler.z * DEG];
      turns.push(nearestRotation(turns.at(-1) ?? [part.rotation.x * DEG, part.rotation.y * DEG, part.rotation.z * DEG], angles));
      places.push(place.clone());
    }
    const far = Math.max(...places.map((p) => p.distanceTo(part.position)));
    const unit = skeleton.legs / new Vector3().setFromMatrixScale(skeleton.rest.get(part.parent!) ?? new Matrix4()).x;
    return { part, times: [...times], turns, places: far > 0.002 * unit ? places : null };
  });
}

/** The fewest moments that leave a line within reach of all the others. */
function moments(n: number, off: (i: number, a: number, b: number) => number): number[] {
  const kept = new Set([0, n - 1]), work: [number, number][] = [[0, n - 1]];
  while (work.length) {
    const [a, b] = work.pop()!;
    let most = 1, worst = -1;
    for (let i = a + 1; i < b; i++) { const d = off(i, a, b); if (d > most) { most = d; worst = i; } }
    if (worst < 0) continue;
    kept.add(worst);
    work.push([a, worst], [worst, b]);
  }
  return [...kept].sort((a, b) => a - b);
}

/** The tracks of a timeline that play a take on a character. */
export function tracksOf(skeleton: Skeleton, node: string, played: readonly Performance[], times: readonly number[], only: Edits['only'] = 'all'): Track[] {
  const acts = skeleton.joints.filter((j) => played[0]!.placed.has(j.part) && (only === 'all' || (j.role && /Arm|hand/.test(j.role))));
  const round = (v: number, to: number) => Math.round(v * to) / to;
  const mix = (a: number, b: number, i: number) => (times[i]! - times[a]!) / Math.max(1e-6, times[b]! - times[a]!);
  const fewer = (at: readonly number[], value: (i: number) => number) => moments(at.length, (i, a, b) => Math.abs(value(at[a]!) + (value(at[b]!) - value(at[a]!)) * mix(at[a]!, at[b]!, at[i]!) - value(at[i]!))).map((i) => at[i]!);
  const euler = new Euler(), p = new Quaternion(), q = new Quaternion(), v = new Vector3();
  const tracks: Track[] = [];
  const track = (part: Object3D, property: Track['property'], at: readonly number[], value: (i: number) => number, to: number) => {
    let keys: Key[] = at.map((i) => ({ t: round(times[i]!, 1000), v: round(value(i), to), ease: 'linear' }));
    if (keys.every((k) => k.v === keys[0]!.v)) keys = [keys[0]!];
    tracks.push({ node, part: part.name, property, keys });
  };
  // As long as the legs of a person of this height would be: a robot's may be very short.
  const up = new Vector3(0, 1, 0).applyQuaternion(skeleton.faces), heights = skeleton.joints.map((j) => j.at.dot(up)), big = Math.max(skeleton.legs, (Math.max(...heights) - Math.min(...heights)) * 0.6);
  for (const { part, turns, places } of lines(skeleton, played, times, acts)) {
    const order = part.rotation.order;
    const turn = (e: readonly number[], to: Quaternion) => to.setFromEuler(euler.set(e[0]! / DEG, e[1]! / DEG, e[2]! / DEG, order));
    const at = moments(times.length, (i, a, b) => {
      const k = mix(a, b, i), x = turns[a]!, y = turns[b]!;
      return (turn(turns[i]!, p).angleTo(turn([0, 1, 2].map((n) => x[n]! + (y[n]! - x[n]!) * k), q)) * DEG) / TOGETHER;
    });
    (['x', 'y', 'z'] as const).forEach((axis, n) => track(part, `rotation.${axis}`, fewer(at, (i) => turns[i]![n]! / ALONE), (i) => turns[i]![n]!, 10));
    if (!places) continue;
    const size = Math.max(1e-6, big / new Vector3().setFromMatrixScale(skeleton.rest.get(part.parent!) ?? new Matrix4()).x);
    const spots = moments(times.length, (i, a, b) => v.copy(places[a]!).lerp(places[b]!, mix(a, b, i)).distanceTo(places[i]!) / (0.012 * size));
    for (const axis of ['x', 'y', 'z'] as const) track(part, `position.${axis}`, fewer(spots, (i) => places[i]![axis] / (0.008 * size)), (i) => places[i]![axis], 10 ** Math.max(0, 4 - Math.round(Math.log10(size))));
  }
  return tracks;
}

const joints = (ways: Float32Array, from: Float32Array, arms: boolean) => { if (!arms) return from; const to = ways.slice(); to.set(from.subarray(0, 12)); return to; };
/** How long a part that was acted again takes to come in, and to go. */
const BLEND = 0.5;
/** A take with one part of it acted again, for the whole body or for the arms alone. */
export function patched(take: Take, again: readonly Pose[], from: number, arms: boolean): Take {
  const to = Math.min(take.poses.at(-1)!.t, from + again.at(-1)!.t);
  const start = poseAt(take.poses, from), first = again[0]!;
  // They may stand elsewhere in the room by now.
  const moved = [0, 1, 2].map((i) => (i === 1 ? 0 : start.hips[i]! - first.hips[i]!));
  const times = [...new Set([...take.poses.map((p) => p.t), ...again.map((p) => p.t + from).filter((t) => t < to)])].sort((a, b) => a - b);
  const last = poseAt(again, to - from), left = poseAt(take.poses, to);
  const after = [0, 1, 2].map((i) => (arms || i === 1 ? 0 : last.hips[i]! + moved[i]! - left.hips[i]!));
  return {
    ...take,
    poses: times.map((t) => {
      const old = poseAt(take.poses, t), go = (p: Pose, by: readonly number[]): Pose => ({ ...p, hips: p.hips.map((v, i) => v + by[i]!) as Pose['hips'] });
      if (t < from) return old;
      if (t > to) return go(old, after);
      const seen = go(poseAt(again, t - from), moved), wanted: Pose = { t, ways: joints(old.ways, seen.ways, arms), hips: arms ? old.hips : seen.hips };
      const share = Math.min(1, (t - from) / BLEND, to < take.poses.at(-1)!.t ? (to - t) / BLEND : 1), k = share * share * (3 - 2 * share);
      // Near its end it goes over to what follows, which has moved along with it.
      return { ...between(t > from + (to - from) / 2 ? go(old, after) : old, wanted, k), t };
    }),
  };
}

/** How the actor stands, from the take itself: where the floor is, and how long their legs are. */
export function actorOf(poses: readonly Pose[], legs: { upper: number; lower: number }): Actor {
  const v = new Vector3(), low = poses.map((p) => p.hips[1] + Math.min(...(['L', 'R'] as const).map((s) => way(p, `upperLeg.${s}`, v).y * legs.upper + way(p, `lowerLeg.${s}`, v).y * legs.lower)));
  // They stand on it for a good part of the time, also in a take full of jumps.
  const floor = [...low].sort((a, b) => a - b)[Math.floor(low.length * 0.25)]!, first = poses[0]!;
  return { stands: [first.hips[0], floor + legs.upper + legs.lower, first.hips[2]], legs: legs.upper + legs.lower };
}

/** Everything that keeping a take puts on the timeline. */
export function finished(skeleton: Skeleton, node: string, take: Take, edits: Edits): { tracks: Track[]; duration: number } {
  const poses = edited(take, edits), first = poses[0]!;
  const played = play(skeleton, poses, { ...take.actor, stands: [first.hips[0], take.actor.stands[1], first.hips[2]] }, edits.walks && edits.only === 'all');
  return { tracks: tracksOf(skeleton, node, played, poses.map((p) => p.t), edits.only), duration: Math.max(0.1, Math.round(poses.at(-1)!.t * 1000) / 1000) };
}

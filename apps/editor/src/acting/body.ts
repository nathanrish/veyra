import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * How someone stands, whoever they are: which way each part of the body points, and where the hips are.
 * Directions are seen from the camera: x to its right, y up, z towards it. Someone who faces it has their left at x.
 */
export interface Pose {
  /** Seconds since the take began. */
  t: number;
  /** One direction of three numbers for each of WAYS. */
  ways: Float32Array;
  /** The middle of the hips, in metres. */
  hips: [number, number, number];
}

export const WAYS = [
  'upperArm.L', 'lowerArm.L', 'upperArm.R', 'lowerArm.R', 'upperLeg.L', 'lowerLeg.L', 'upperLeg.R', 'lowerLeg.R', 'foot.L', 'foot.R',
  // The left and the top of what does not bend.
  'hips.left', 'hips.up', 'chest.left', 'chest.up', 'head.left', 'head.up',
] as const;
export type Way = (typeof WAYS)[number];
export type Limb = Extract<Way, `${string}.L` | `${string}.R`>;
const AT = Object.fromEntries(WAYS.map((w, i) => [w, i * 3])) as Record<Way, number>;

/** Limb lengths in metres. */
export type Lengths = Record<Limb, number>;
export const LIMBS = WAYS.slice(0, 10) as readonly Limb[];

export const way = ({ ways }: Pick<Pose, 'ways'>, w: Way, to = new Vector3()): Vector3 => to.fromArray(ways, AT[w]);

export function setWay({ ways }: Pick<Pose, 'ways'>, w: Way, v: Vector3): void {
  v.toArray(ways, AT[w]);
}

const x = new Vector3(), y = new Vector3(), z = new Vector3(), basis = new Matrix4();
/** The turn from standing straight, facing the camera, to how the hips, chest or head are held. */
export function turnOf(pose: Pick<Pose, 'ways'>, what: 'hips' | 'chest' | 'head', to = new Quaternion()): Quaternion {
  way(pose, `${what}.left`, x);
  way(pose, `${what}.up`, y);
  // Both are measured, so neither is exactly square to the other. The error is shared.
  z.crossVectors(x, y).normalize();
  x.normalize();
  y.normalize();
  const half = x.clone().add(y).normalize(), side = new Vector3().crossVectors(half, z);
  x.copy(half).add(side).normalize();
  y.crossVectors(z, x);
  return to.setFromRotationMatrix(basis.makeBasis(x, y, z));
}

/** Turns a whole pose, for example to undo that a webcam looks down. */
export function turned(pose: Pose, by: Quaternion): Pose {
  const v = new Vector3(), next: Pose = { t: pose.t, ways: new Float32Array(pose.ways.length), hips: v.fromArray(pose.hips).applyQuaternion(by).toArray() };
  for (const w of WAYS) setWay(next, w, way(pose, w, v).applyQuaternion(by));
  return next;
}

/** One pose part of the way to another. */
export function between(a: Pose, b: Pose, share: number): Pose {
  const ways = new Float32Array(a.ways.length), v = new Vector3(), u = new Vector3();
  const mix = (p: number, q: number) => p + (q - p) * share;
  for (const w of WAYS) setWay({ ways }, w, way(a, w, v).lerp(way(b, w, u), share).normalize());
  return { t: mix(a.t, b.t), ways, hips: [0, 1, 2].map((i) => mix(a.hips[i]!, b.hips[i]!)) as [number, number, number] };
}
